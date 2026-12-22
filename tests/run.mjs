// SPDX-License-Identifier: AGPL-3.0-or-later
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';

// Keep the runtime module model-test.js out of Node's automatic test discovery.
// Expand paths here for Windows shells and Node 20 versions without glob support.
const files = readdirSync(new URL('./', import.meta.url))
  .filter(name => name.endsWith('.test.mjs'))
  .sort()
  .map(name => 'tests/' + name);
if (!files.length) throw Error('No tests found.');

const result = spawnSync(process.execPath, ['--experimental-vm-modules', '--test', ...files], {
  cwd: new URL('../', import.meta.url),
  stdio: 'inherit',
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
