import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, mkdir, writeFile, symlink, link } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { io } from 'socket.io-client';
import { fixture, until } from './fixture.js';
import { previewFolder, snapshot } from '../extension/src/snapshot.js';
import { CHUNK, FILE_LIMIT, safePath, validCatalog } from '../shared/workspace.js';

async function sandbox(t) {
  const directory = await mkdtemp(join(tmpdir(), 'vsmeet-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

const file = (path, value) => ({ path, data: Buffer.from(value) });

test('folder preview works without an ignore file and freezes only the selected bytes', async t => {
  const root = await sandbox(t);
  await writeFile(join(root, 'draft.txt'), 'draft');
  await writeFile(join(root, 'public.txt'), 'original');
  const files = await previewFolder(root);
  assert.equal(files.length, 2);
  const read = snapshot(files.filter(f => f.path === 'public.txt'));
  await writeFile(join(root, 'public.txt'), 'unreviewed change');
  const req = { id: randomUUID(), part: 0 };
  assert.deepEqual(read({ ...req, index: -1 }), [{ path: 'public.txt', size: 8 }]);
  assert.equal(Buffer.from(read({ ...req, index: 0 }), 'base64').toString(), 'original');
  assert.equal(read({ ...req, index: 1 }), null);
  assert.equal(read({ ...req, index: '../draft.txt' }), null);
  assert.equal(read({ ...req, index: 0, part: -1 }), null);
});

for (const type of ['symlink', 'hardlink']) {
  test('preview excludes ' + type + ' targets outside the chosen folder', async t => {
    const root = await sandbox(t);
    const other = await sandbox(t);
    await writeFile(join(other, 'private.txt'), 'outside');
    try {
      if (type === 'symlink') {
        await symlink(other, join(root, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
      } else {
        await link(join(other, 'private.txt'), join(root, 'hardlink'));
      }
    } catch (error) {
      if (process.platform === 'win32' && error.code === 'EPERM') {
        return t.skip('Windows denied creation of the ' + type + ' fixture');
      }
      throw error;
    }
    assert.deepEqual(await previewFolder(root), []);
  });
}

test('preview skips hidden files, credentials, dependencies, binary and oversized data', async t => {
  const root = await sandbox(t);
  for (const name of ['.git', '.vscode', 'node_modules', 'vendor', 'build', 'src']) {
    await mkdir(join(root, name));
    await writeFile(join(root, name, 'demo.js'), 'data');
  }
  for (const name of ['.env.local', 'server.KEY', 'credentials.json', 'id_rsa', 'my-secrets.yaml']) {
    await writeFile(join(root, name), 'sensitive');
  }
  await writeFile(join(root, 'binary'), Buffer.from([65, 0, 255]));
  await writeFile(join(root, 'large'), Buffer.alloc(FILE_LIMIT + 1, 65));
  assert.deepEqual((await previewFolder(root)).map(f => f.path), ['src/demo.js']);
});

test('ignore rules apply across nested directories and unsupported patterns block sharing', async t => {
  const root = await sandbox(t);
  await mkdir(join(root, 'src', 'more'), { recursive: true });
  for (const path of ['src/more/a.tmp', 'src/TEMP.txt', 'src/more/temp.txt',
    'src/more/keep.js', 'src/unit1.js', 'blocked', 'src/blocked']) {
    await writeFile(join(root, path), 'data');
  }
  await writeFile(join(root, '.vsmeetignore'), '# rules\n*.tmp\nsrc/**/temp.txt\nsrc/unit?.js\n/blocked\n');
  assert.deepEqual((await previewFolder(root)).map(f => f.path), ['src/blocked', 'src/more/keep.js']);
  await writeFile(join(root, '.vsmeetignore'), '!unsafe');
  await assert.rejects(previewFolder(root), /Invalid .vsmeetignore/);
});

test('paths and remote listings reject unsafe names, duplicates and conflicting file types', () => {
  for (const path of ['../x', '/tmp/foo', '.git/config', 'x\\y', 'c:/users', 'a//b', 'a:b', 'x/..', 'COM1.txt']) {
    assert.equal(safePath(path), false, path);
  }
  const first = { path: 'code', size: 1 };
  assert.equal(validCatalog([first, { path: 'Code', size: 1 }]), false);
  assert.equal(validCatalog([first, { path: 'code/x', size: 1 }]), false);
  assert.equal(validCatalog([{ path: 'x', size: FILE_LIMIT + 1 }]), false);
});

test('three guests read multi-part UTF-8 and empty files, then lose access on stop', async t => {
  const { host, admit } = await fixture(t);
  const text = 'x'.repeat(CHUNK - 1) + '⭐'.repeat(5100);
  host.workspace.share([file('src/demo.js', text), file('empty.txt', '')]);
  const guests = [await admit('A'), await admit('B'), await admit('C')];
  const views = await Promise.all(guests.map(g => g.workspace.browse()));
  await Promise.all(views.map(async view => {
    assert.deepEqual(view.files.map(f => f.path), ['src/demo.js', 'empty.txt']);
    assert.equal((await view.read(0)).toString(), text);
    assert.equal((await view.read(1)).length, 0);
    await assert.rejects(view.read(2));
  }));
  assert.equal(host.state.members.length, 4);
  host.workspace.stop();
  await until(() => guests.every(g => g.state.workspace === null));
  await assert.rejects(views[0].read(0));
  host.workspace.share([file('next.txt', 'new')]);
  await until(() => guests.every(g => g.state.workspace));
  await assert.rejects(views[0].read(0));
  assert.equal((await (await guests[0].workspace.browse()).read(0)).toString(), 'new');
  guests[0].leave();
  await assert.rejects(views[0].read(1));
  host.leave();
  await until(() => guests[1].state.phase === 'idle');
  await assert.rejects(views[1].read(0));
});

test('relay rejects waiting guests, guest publishing, invalid indexes and other rooms', async t => {
  const { host, url, code } = await fixture(t);
  host.workspace.share([file('demo.js', 'public')]);
  await until(() => host.state.workspace);
  const raw = io(url, { forceNew: true, reconnection: false });
  t.after(() => raw.disconnect());
  const id = host.state.workspace;
  const request = (index = -1) => raw.timeout(1200).emitWithAck('workspace:read', { id, index, part: 0 });
  raw.emit('room:enter', { name: 'Visitor', mode: 'join', code });
  await until(() => host.state.requests.length === 1);
  assert.equal(await request(), null);
  host.moderate(host.state.requests[0].id, 'approve');
  await until(() => host.state.members.length === 2);
  raw.emit('workspace:share', randomUUID());
  assert.equal(await request('../../x'), null);
  assert.equal(await request(500), null);
  assert.equal(host.state.workspace, id);
  assert.deepEqual(await request(), [{ path: 'demo.js', size: 6 }]);
  const other = io(url, { forceNew: true, reconnection: false });
  t.after(() => other.disconnect());
  other.emit('room:enter', { name: 'Other', mode: 'create' });
  assert.equal(await other.timeout(1200).emitWithAck('workspace:read', { id, index: 0, part: 0 }), null);
});
