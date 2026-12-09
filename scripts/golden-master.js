/** Run the Node acceptance scenario and save its normalized API transcript. */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = process.env.GOLDEN_OUTPUT || 'rust/tests/golden/node-api-test.json';
const env = { ...process.env, GOLDEN_OUTPUT: output };
const child = spawn(process.execPath, [path.join(root, 'scripts', 'api-test.js')], {
  cwd: root,
  env,
  stdio: 'inherit',
});

child.once('error', (error) => {
  console.error(`Gagal menjalankan skenario golden master: ${error.message}`);
  process.exitCode = 1;
});
child.once('exit', (code, signal) => {
  if (signal) {
    console.error(`Skenario golden master dihentikan oleh ${signal}.`);
    process.exitCode = 1;
  } else {
    process.exitCode = code ?? 1;
  }
});
