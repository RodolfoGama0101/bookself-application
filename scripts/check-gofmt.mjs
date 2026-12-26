/* global console, process */
import { execFileSync } from 'node:child_process';

const files = process.argv.slice(2);
if (files.length === 0) {
  process.exit(0);
}

try {
  const out = execFileSync('gofmt', ['-l', ...files], { encoding: 'utf8' }).trim();
  if (out) {
    console.error(`Unformatted Go files:\n${out}`);
    process.exit(1);
  }
} catch (error) {
  if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
    console.warn('gofmt not found in PATH; skipping local check (CI enforces gofmt).');
    process.exit(0);
  }
  throw error;
}
