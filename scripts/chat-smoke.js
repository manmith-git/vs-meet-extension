import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CHAT_HISTORY, CHAT_LIMIT } from '../shared/social.js';

const executable = process.argv[2];
assert.ok(executable, 'Pass the path of a Chromium-based browser.');
const dir = await mkdtemp(join(tmpdir(), 'vsmeet-chat-'));

// Use the actual sidebar in a disposable page. Only the VS Code message
// channel is simulated. No meeting, microphone or network access is needed.
function exercise() {
  const get = id => document.getElementById(id);
  const emit = data => window.dispatchEvent(new MessageEvent('message', { data }));
  const room = self => emit({ type: 'state', state: {
    phase: 'active', serverName: 'VS Meet · Singapore', terminal: null, workspaceMode: 'ready', social: true, self, host: self, canRemove: true,
    members: [{ id: self, name: 'Host', color: 0 }, { id: 'two', name: 'Guest', color: 1 }],
    requests: [], workspace: null, editable: false,
  } });
  const check = (condition, name) => {
    if (!condition) {
      document.body.textContent = 'FAIL ' + name;
      throw new Error(name);
    }
  };
  const endpoint = 'https://vs-meet-rooms.onrender.com';
  emit({ type: 'state', state: { phase: 'connecting', serverName: 'VS Meet · Singapore',
    origin: endpoint, remote: true, problem: 'The server returned HTTP 502.', attempts: 1 } });
  check(!get('status').textContent.includes(endpoint) && get('status').textContent.includes('Retrying'), 'connecting');
  room('one');
  check(!get('status').textContent.includes('http') && get('status').textContent.includes('Singapore'), 'connected');
  check(!get('shareOutput').hidden && get('watchOutput').hidden, 'host terminal controls');
  const incoming = {
    id: 'a', name: '<b>Guest</b>', text: '<img src=x> hello', color: 2, sender: 'two', sentAt: 123,
  };
  const receive = messages => emit({ type: 'chat', messages, self: 'one' });
  receive([incoming]);
  receive([incoming]);
  const log = get('messages');
  check(log.childElementCount === 1 && get('unread').textContent === '1 new', 'unread or duplicate');
  check(!log.querySelector('img,b') && log.textContent.includes(incoming.text), 'plain text');
  get('chat').open = true;
  const input = get('message');
  const type = value => {
    input.value = value;
    input.dispatchEvent(new Event('input'));
  };
  type('first');
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true }));
  check(window.last.type === 'ready', 'shift enter');
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  check(window.last.text === 'first' && window.last.self === 'one', 'send');
  type('next');
  emit({ type: 'chatResult', self: 'one', result: 'sent' });
  check(input.value === 'next', 'preserve draft');
  get('send').click();
  emit({ type: 'chatResult', self: 'one', result: 'slow' });
  check(input.value === 'next' && get('chat-error').textContent, 'reject');
  const limit = Number(log.dataset.limit);
  receive(Array.from({ length: limit + 3 }, (_, i) => ({ ...incoming, id: String(i) })));
  check(log.childElementCount === limit, 'history limit');
  check(get('members').querySelectorAll('.remove').length === 1, 'only guests removable');
  get('members').querySelector('.remove').click();
  check(window.last.decision === 'remove' && window.last.id === 'two', 'remove guest');
  const retry = { name: 'Host', mode: 'create', origin: endpoint, serverName: 'VS Meet · Singapore' };
  emit({ type: 'state', state: { phase: 'idle', retry, draftCount: 1, notice: 'Connection lost' } });
  check(!get('recovery').hidden && !get('reviewDrafts').hidden, 'drafts available');
  check(!get('retry-hint').textContent.includes(endpoint), 'recovery endpoint');
  get('reviewDrafts').click();
  check(window.last.type === 'reviewDrafts', 'review');
  emit({ type: 'state', state: { phase: 'idle', retry: { ...retry, mode: 'join' } } });
  check(get('reviewDrafts').hidden && get('retry').textContent === 'Request to rejoin', 'rejoin');
  get('retry').click();
  check(window.last.type === 'retry', 'retry');
  room('new session');
  check(get('recovery').hidden, 'hide recovery');
  receive([incoming]);
  check(log.childElementCount === 0 && !input.value && get('unread').hidden, 'session cleanup');
  document.body.textContent = 'VS_MEET_CHAT_PASSED';
}

try {
  const media = join(import.meta.dirname, '..', 'extension', 'media');
  const template = await readFile(join(media, 'sidebar.html'), 'utf8');
  const nonce = 'dGVzdC1zaWRlYmFy';
  const values = { chatHistory: CHAT_HISTORY, chatLimit: CHAT_LIMIT, nonce, capacity: 4,
    microphone: false, script: 'sidebar.js', style: 'sidebar.css', source: "'self'" };
  const page = template.replace(/{{(\w+)}}/g, (_, key) => String(values[key]))
    .replace('<body>', '<body><script nonce="' + nonce + '">window.acquireVsCodeApi = () => ' +
      '({ postMessage(value) { window.last = value; } });</script>')
    .replace('</body>', '<script nonce="' + nonce + '">(' + exercise.toString() + ')()</script></body>');
  for (const file of ['sidebar.js', 'sidebar.css']) {
    await writeFile(join(dir, file), await readFile(join(media, file)));
  }
  const path = join(dir, 'index.html');
  await writeFile(path, page);
  const result = spawnSync(executable, ['--headless', '--disable-gpu', '--no-first-run',
    '--disable-background-networking', '--disable-extensions', '--user-data-dir=' + join(dir, 'profile'),
    '--dump-dom', pathToFileURL(path).href], { encoding: 'utf8', timeout: 30000, windowsHide: true });
  assert.equal(result.status, 0, result.error?.message || result.stderr?.slice(-400));
  assert.match(result.stdout, /<body>\s*VS_MEET_CHAT_PASSED\s*<\/body>/, result.stdout.slice(-240));
  console.log('Passed: chat, plain text, drafts, limits, guest removal, recovery and cleanup.');
} finally {
  await rm(dir, { recursive: true, force: true, maxRetries: 4 });
}
