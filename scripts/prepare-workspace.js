import { mkdirSync, writeFileSync } from 'node:fs';
mkdirSync('.vscode-test', { recursive: true });
writeFileSync('.vscode-test/sandbox.code-workspace',
  JSON.stringify({ folders: [{ path: '../tests/fixture' }] }, null, 2));
