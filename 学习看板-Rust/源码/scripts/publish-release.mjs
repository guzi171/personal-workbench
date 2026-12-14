import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const srcRoot = resolve(__dirname, '..');
const repoRoot = resolve(srcRoot, '..', '..');

const pkg = JSON.parse(readFileSync(join(srcRoot, 'package.json'), 'utf8'));
const version = pkg.version;
const shortTag = `v${version.replace(/\.0$/, '')}`;
const repo = 'guzi171/personal-workbench';

const portableSrc = join(repoRoot, '个人工作台.exe');
const installerSrc = join(repoRoot, '安装包', `个人工作台_${version}_x64-setup.exe`);

if (!existsSync(portableSrc)) {
  throw new Error(`找不到便携版程序：${portableSrc}`);
}
if (!existsSync(installerSrc)) {
  throw new Error(`找不到 NSIS 安装包：${installerSrc}`);
}

function sha256(filePath) {
  const hash = createHash('sha256');
  hash.update(readFileSync(filePath));
  return hash.digest('hex');
}

const portableHash = sha256(portableSrc);
const installerHash = sha256(installerSrc);

const notesArgIdx = process.argv.indexOf('--notes');
const notes =
  notesArgIdx !== -1 && process.argv[notesArgIdx + 1]
    ? process.argv[notesArgIdx + 1]
    : `个人工作台 ${shortTag} 发布`;

const stageDir = join(srcRoot, 'dist', 'release-stage');
mkdirSync(stageDir, { recursive: true });

const portableAsset = join(stageDir, 'personal-workbench-portable.exe');
const installerAsset = join(stageDir, 'personal-workbench-setup.exe');
copyFileSync(portableSrc, portableAsset);
copyFileSync(installerSrc, installerAsset);

const manifest = {
  version,
  tag: shortTag,
  publishedAt: new Date().toISOString(),
  notes,
  portable: {
    url: `https://github.com/${repo}/releases/download/${shortTag}/personal-workbench-portable.exe`,
    sha256: portableHash,
  },
  installer: {
    url: `https://github.com/${repo}/releases/download/${shortTag}/personal-workbench-setup.exe`,
    sha256: installerHash,
  },
};

const manifestPath = join(stageDir, 'latest.json');
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

console.log(`准备发布 ${shortTag} (${version}) 到 ${repo}`);
console.log(`  portable SHA256:  ${portableHash}`);
console.log(`  installer SHA256: ${installerHash}`);

if (process.argv.includes('--dry-run')) {
  console.log('dry-run 模式，仅生成 latest.json，未上传 GitHub Release。');
  process.exit(0);
}

execFileSync(
  'gh',
  [
    'release',
    'create',
    shortTag,
    portableAsset,
    installerAsset,
    manifestPath,
    '--repo',
    repo,
    '--title',
    `个人工作台 ${shortTag}`,
    '--notes',
    notes,
  ],
  { stdio: 'inherit' },
);
