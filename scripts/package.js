// Local and Marketplace VSIX builds. Only the explicitly named project
// files and production packages from the lockfile enter these archives.
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, readFileSync, readdirSync, writeFileSync, lstatSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { zipSync } from 'fflate';

const marketplace = process.argv.includes('--marketplace');
const pkg = JSON.parse(readFileSync('package.json'));
const lock = JSON.parse(readFileSync('package-lock.json'));
const json = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const xml = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const metadata = Object.fromEntries(Object.entries(pkg).map(([key, value]) => [key, xml(value)]));
const { name, publisher, version, displayName, description, license, homepage, icon } = metadata;
if (!/^[a-z0-9-]+$/.test(name) || !/^\d+\.\d+\.\d+$/.test(version) || lock.version !== version) {
  throw new Error('Check the package name, version and lockfile');
}

function read(path) {
  if (!lstatSync(path).isFile()) throw new Error('Expected a regular file at ' + path);
  return readFileSync(path);
}
function files(paths) {
  return Object.fromEntries(paths.map(path => [path, read(path)]));
}
function runtime(directory) {
  if (!lstatSync(directory).isDirectory()) throw new Error('Expected directory ' + directory);
  const result = {};
  for (const item of readdirSync(directory, { withFileTypes: true })) {
    if (item.name.startsWith('.') || /^(node_modules|tests?|examples?|coverage)$/i.test(item.name)) continue;
    const path = directory + '/' + item.name;
    if (item.isDirectory()) Object.assign(result, runtime(path));
    else if (/\.(m?js|cjs|json)$|^licen[cs]e(\.md)?$/i.test(item.name)) result[path] = read(path);
  }
  return result;
}

const common = files(['LICENSE', 'shared/constants.js', 'shared/edit.js', 'shared/setup.js',
  'shared/social.js', 'shared/terminal.js', 'shared/workspace.js']);
for (const [path, entry] of Object.entries(lock.packages)) {
  if (!path || entry.dev) continue;
  if (!/^node_modules\/(?:[@a-zA-Z0-9_.-]+\/)*[a-zA-Z0-9_.-]+$/.test(path) ||
      path.split('/').includes('..') || entry.link) throw new Error('Invalid dependency ' + path);
  const manifest = JSON.parse(read(path + '/package.json'));
  if (manifest.version !== entry.version || !('/' + path).endsWith('/node_modules/' + manifest.name)) {
    throw new Error('Run npm ci before packaging ' + path);
  }
  const content = runtime(path);
  if (!Object.keys(content).some(file => /\/licen[cs]e(\.md)?$/i.test(file))) {
    throw new Error('Missing dependency license for ' + path);
  }
  Object.assign(common, content);
}

const client = files([
  'README.md', 'SUPPORT.md', 'CHANGELOG.md', 'SECURITY.md', 'extension/media/icon.png', 'extension/media/meet.svg',
  'CONTRIBUTING.md', 'CODE_OF_CONDUCT.md', 'ROADMAP.md', 'meeting/README.md', 'extension/README.md',
  'extension/media/sidebar.css', 'extension/media/sidebar.js', 'extension/media/sidebar.html',
  'meeting/index.html', 'meeting/call.js', 'meeting/call.css', 'meeting/mesh.js',
  ...['connection', 'cursors', 'editing', 'explorer', 'extension', 'folders', 'terminal', 'liveEditor',
    'presence', 'recovery', 'snapshot', 'voice', 'workspace'].map(module => 'extension/src/' + module + '.js'),
  ...['architecture', 'development', 'editing', 'presence', 'reliability', 'workspace',
    'distribution', 'portable-server', 'terminal'].map(doc => 'docs/' + doc + '.md'),
]);
const { scripts, devDependencies, ...installed } = pkg;
const payload = { ...client, ...common, 'package.json': json(installed) };
if (!payload[pkg.icon] || !payload[pkg.main.slice(2)]) throw new Error('Missing client entry point or icon');

// Source-only references in the guides must not point at absent local files.
function linkSources(entries) {
  for (const [file, content] of Object.entries(entries)) {
    if (!file.endsWith('.md') || file.startsWith('node_modules/')) continue;
    entries[file] = Buffer.from(content.toString().replace(/\]\((?!https?:|#)([^)\s]+)\)/g, (match, target) => {
      const relative = posix.join(posix.dirname(file), target);
      if (entries[relative.split('#')[0]]) return match;
      const view = relative === 'tests/fixture' ? 'tree' : 'blob';
      return '](' + homepage + '/' + view + '/v' + version + '/' + relative + ')';
    }));
  }
}
linkSources(payload);

const types = { js: 'application/javascript', mjs: 'application/javascript', cjs: 'application/javascript',
  json: 'application/json', css: 'text/css', html: 'text/html', md: 'text/markdown',
  png: 'image/png', svg: 'image/svg+xml', vsixmanifest: 'text/xml' };
const defaults = Object.entries(types).map(([ext, type]) =>
  '<Default Extension="' + ext + '" ContentType="' + type + '"/>');
const overrides = Object.keys(payload).filter(path => path.endsWith('LICENSE')).map(path =>
  '<Override PartName="/extension/' + xml(path) + '" ContentType="text/plain"/>');
const contentTypes = '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  [...defaults, ...overrides].join('\n') + '</Types>';
const properties = {
  'Microsoft.VisualStudio.Code.Engine': pkg.engines.vscode,
  'Microsoft.VisualStudio.Code.ExtensionKind': pkg.extensionKind.join(','),
  'Microsoft.VisualStudio.Services.Links.Source': pkg.homepage,
  'Microsoft.VisualStudio.Services.Links.GitHub': pkg.homepage,
  'Microsoft.VisualStudio.Services.Links.Support': pkg.bugs.url,
  'Microsoft.VisualStudio.Services.Branding.Color': pkg.galleryBanner.color,
  'Microsoft.VisualStudio.Services.Branding.Theme': pkg.galleryBanner.theme,
};
const manifest = `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
  <Metadata>
    <Identity Language="en-US" Id="${name}" Version="${version}" Publisher="${publisher}"/>
    <DisplayName>${displayName}</DisplayName>
    <Description xml:space="preserve">${description}</Description>
    <Tags>${xml(pkg.keywords.join(','))}</Tags>
    <Categories>${xml(pkg.categories.join(','))}</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <License>extension/LICENSE</License>
    <Icon>extension/${icon}</Icon>
    <Properties>${Object.entries(properties).map(([id, value]) =>
      '<Property Id="' + id + '" Value="' + xml(value) + '"/>').join('\n')}</Properties>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation>
  <Dependencies/>
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Content.Changelog" Path="extension/CHANGELOG.md" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/${icon}" Addressable="true"/>
  </Assets>
</PackageManifest>`;

const output = 'dist';
mkdirSync(output, { recursive: true });
const sums = [];
function marketplaceBuild(filename) {
  // Run vsce outside the checkout against the same allowlist as the offline
  // build. npm resolves production modules from the staged node_modules.
  const stage = mkdtempSync(join(tmpdir(), 'vsmeet-vsce-'));
  try {
    for (const [file, bytes] of Object.entries(payload)) {
      const path = join(stage, file);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, bytes, { flag: 'wx' });
    }
    writeFileSync(join(stage, '.vscodeignore'), '# Only reviewed files are staged.\n');
    const out = join(stage, filename);
    execFileSync(process.execPath, [process.env.npm_execpath, 'exec', '--yes',
      '--package=@vscode/vsce@4.1.1', '--', 'vsce', 'package', '--pre-release',
      '--githubBranch', 'v' + version, '--out', out],
    { cwd: stage, stdio: 'inherit' });
    return read(out);
  } finally {
    rmSync(stage, { recursive: true, force: true, maxRetries: 4 });
  }
}

function build(filename, entries) {
  // Stable ordering and timestamp make repeated builds comparable on one machine.
  const sorted = Object.fromEntries(Object.keys(entries).sort().map(key => [key, entries[key]]));
  const bytes = marketplace && filename.endsWith('.vsix') ? marketplaceBuild(filename)
    : zipSync(sorted, { level: 6, mtime: new Date(2000, 0, 1) });
  writeFileSync(join(output, filename), bytes);
  sums.push(createHash('sha256').update(bytes).digest('hex') + '  ' + filename);
  console.log(filename, bytes.length, 'bytes');
}
build(name + '-' + version + '.vsix', {
  '[Content_Types].xml': Buffer.from(contentTypes),
  'extension.vsixmanifest': Buffer.from(manifest),
  ...Object.fromEntries(Object.entries(payload).map(([path, data]) => ['extension/' + path, data])),
});
const portable = {
  ...common,
  ...files(['server/index.js', 'server/server.js', 'server/rooms.js', 'server/social.js',
    'server/terminal.js', 'server/voice.js', 'server/workspace.js', 'SECURITY.md']),
  'README.md': read('docs/portable-server.md'),
  'package.json': json({ name: 'vs-meet-server', version, private: true, type: 'module',
    license, homepage, engines: { node: pkg.engines.node }, scripts: { start: scripts.start },
    dependencies: pkg.dependencies }),
};
linkSources(portable);
build('vs-meet-server-' + version + '.zip', portable);
writeFileSync(join(output, 'SHA256SUMS.txt'), sums.join('\n') + '\n');
