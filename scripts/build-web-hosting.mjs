import { spawnSync } from 'node:child_process';
import console from 'node:console';
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(currentDir, '..');
const webDir = path.join(repoRoot, 'apps', 'web');
const outDir = path.join(webDir, 'out');
const hostingPublicDir = path.join(repoRoot, 'infra', 'firebase', 'public');

const requireFromWeb = createRequire(path.join(webDir, 'package.json'));
const nextBin = requireFromWeb.resolve('next/dist/bin/next');

rmSync(outDir, { recursive: true, force: true });
rmSync(hostingPublicDir, { recursive: true, force: true });

const buildResult = spawnSync(process.execPath, [nextBin, 'build'], {
  cwd: webDir,
  env: {
    ...process.env,
    NODE_ENV: 'production',
    NEXT_OUTPUT_MODE: 'export',
    NEXT_TELEMETRY_DISABLED: '1',
  },
  stdio: 'inherit',
});

if (buildResult.status !== 0) {
  process.exit(buildResult.status ?? 1);
}

if (!existsSync(path.join(outDir, 'index.html'))) {
  console.error('Expected static export output at apps/web/out/index.html');
  process.exit(1);
}

cpSync(outDir, hostingPublicDir, { recursive: true });

const swPath = path.join(hostingPublicDir, 'sw.js');
if (existsSync(swPath)) {
  const swVersion = `bookself-v${Date.now()}`;
  const swContent = readFileSync(swPath, 'utf8').replaceAll('__BOOKSELF_SW_VERSION__', swVersion);
  writeFileSync(swPath, swContent, 'utf8');
  console.log(`Service worker stamped with cache version ${swVersion}`);
}

console.log('Static web build copied to infra/firebase/public');
