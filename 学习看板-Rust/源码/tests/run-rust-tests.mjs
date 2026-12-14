import { copyFileSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const testsDir = dirname(fileURLToPath(import.meta.url));
const source = resolve(testsDir, '..', 'src-tauri');
const manifest = join(testsDir, 'common-controls.manifest');

function findManifestTool() {
  const fromPath = spawnSync('where.exe', ['mt.exe'], { encoding: 'utf8' });
  if (fromPath.status === 0) {
    const first = fromPath.stdout.split(/\r?\n/).find((line) => line.trim());
    if (first) return first.trim();
  }
  const kits = join(process.env['ProgramFiles(x86)'] ?? 'C:/Program Files (x86)', 'Windows Kits', '10', 'bin');
  if (!existsSync(kits)) return null;
  const versions = readdirSync(kits)
    .filter((name) => /^\d+\.\d+/.test(name))
    .sort((a, b) => (a === b ? 0 : a.localeCompare(b, undefined, { numeric: true })));
  for (const version of versions.reverse()) {
    const candidate = join(kits, version, 'x64', 'mt.exe');
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

const manifestTool = findManifestTool();
if (!manifestTool) {
  console.error('未找到 mt.exe，请安装 Windows SDK。');
  process.exit(1);
}

const build = spawnSync(
  'cargo',
  ['test', '--manifest-path', join(source, 'Cargo.toml'), '--lib', '--locked', '--no-run', '--message-format=json'],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
);
if (build.status !== 0) {
  for (const line of (build.stdout ?? '').split(/\r?\n/)) {
    if (!line.startsWith('{')) continue;
    try {
      const message = JSON.parse(line);
      if (message.message?.rendered) console.error(message.message.rendered);
    } catch {
      continue;
    }
  }
  process.exit(build.status ?? 1);
}

let harness = null;
for (const line of (build.stdout ?? '').split(/\r?\n/)) {
  if (!line.startsWith('{')) continue;
  try {
    const record = JSON.parse(line);
    if (record.reason === 'compiler-artifact' && record.target?.name === 'study_board_lib' && record.profile?.test && record.executable) {
      harness = record.executable;
    }
  } catch {
    continue;
  }
}
if (!harness) {
  console.error('未找到 Rust 测试程序。');
  process.exit(1);
}

const runDir = mkdtempSync(join(tmpdir(), 'study-board-tests-'));
const executable = join(runDir, 'study-board-tests.exe');
try {
  copyFileSync(harness, executable);
  const patch = spawnSync(manifestTool, ['-nologo', '-manifest', manifest, `-outputresource:${executable};#1`], { stdio: 'inherit' });
  if (patch.status !== 0) process.exit(patch.status ?? 1);
  const run = spawnSync(executable, process.argv.slice(2), { stdio: 'inherit' });
  process.exit(run.status ?? 1);
} finally {
  rmSync(runDir, { recursive: true, force: true });
}
