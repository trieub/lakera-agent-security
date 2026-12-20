// The MCP image copies individual backend modules: every file it imports must be listed in mcp/Dockerfile.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('mcp/Dockerfile copies every module the MCP server imports, and nothing that is missing', () => {
  const copied = readFileSync(path.join(ROOT, 'mcp', 'Dockerfile'), 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('COPY '))
    .flatMap((line) => line.split(/\s+/).slice(1, -1));
  for (const source of copied) assert.ok(existsSync(path.join(ROOT, source)), `${source} does not exist`);

  const seen = new Set();
  const visit = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    const source = readFileSync(path.join(ROOT, file), 'utf8');
    for (const [, specifier] of source.matchAll(/from '(\.[^']+)'/g)) {
      visit(path.join(path.dirname(file), specifier));
    }
  };
  visit('mcp/server.js');
  for (const file of seen) {
    assert.ok(
      copied.some((source) => file === source || file.startsWith(`${source}/`)),
      `${file} is imported but not copied into the image`
    );
  }
});
