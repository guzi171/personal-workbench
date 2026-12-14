import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sourceRoot = path.resolve(__dirname, '..');
const workspaceRoot = path.resolve(sourceRoot, '..', '..');

const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry-run');
const allTarget = args.has('--all-target');
const debugOnly = args.has('--debug-only') || (!allTarget && !args.has('--no-target'));
const pruneBundles = args.has('--prune-bundles');

function measureSize(targetPath) {
  if (!fs.existsSync(targetPath)) return 0;
  const stat = fs.lstatSync(targetPath);
  if (!stat.isDirectory()) return stat.size;
  let total = 0;
  for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
    total += measureSize(path.join(targetPath, entry.name));
  }
  return total;
}

function removePath(targetPath, label) {
  if (!fs.existsSync(targetPath)) return 0;
  const bytes = measureSize(targetPath);
  if (!dryRun) {
    fs.rmSync(targetPath, { recursive: true, force: true });
  }
  const mb = (bytes / (1024 * 1024)).toFixed(2);
  console.log(`${dryRun ? '[预演] ' : ''}已清理 ${label}: ${mb} MB`);
  return bytes;
}

function pruneDirectoryByMtime(dirPath, keepCount, matcher, label) {
  if (!fs.existsSync(dirPath)) return 0;
  const files = fs
    .readdirSync(dirPath, { withFileTypes: true })
    .filter((entry) => entry.isFile() && matcher(entry.name))
    .map((entry) => {
      const fullPath = path.join(dirPath, entry.name);
      const stat = fs.statSync(fullPath);
      return { name: entry.name, fullPath, mtimeMs: stat.mtimeMs, size: stat.size };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  let freed = 0;
  for (const file of files.slice(keepCount)) {
    if (!dryRun) {
      fs.rmSync(file.fullPath, { force: true });
    }
    freed += file.size;
    console.log(`${dryRun ? '[预演] ' : ''}移除旧文件 (${label}): ${file.name}`);
  }
  return freed;
}

let totalFreed = 0;

if (allTarget) {
  totalFreed += removePath(path.join(sourceRoot, 'src-tauri', 'target'), 'src-tauri/target');
} else if (debugOnly) {
  totalFreed += removePath(
    path.join(sourceRoot, 'src-tauri', 'target', 'debug'),
    'src-tauri/target/debug',
  );
}

if (pruneBundles) {
  if (!allTarget) {
    totalFreed += pruneDirectoryByMtime(
      path.join(sourceRoot, 'src-tauri', 'target', 'release', 'bundle', 'nsis'),
      1,
      (name) => name.endsWith('.exe'),
      'target/release/bundle/nsis',
    );
  }
  totalFreed += pruneDirectoryByMtime(
    path.join(workspaceRoot, '安装包'),
    2,
    (name) => name.endsWith('.exe'),
    '安装包',
  );
  totalFreed += pruneDirectoryByMtime(
    path.join(workspaceRoot, '_旧版本'),
    2,
    (name) => name.endsWith('.exe'),
    '_旧版本 exe',
  );
  totalFreed += pruneDirectoryByMtime(
    path.join(workspaceRoot, '_旧版本'),
    0,
    (name) => name.endsWith('.zip'),
    '_旧版本 源码zip',
  );
  totalFreed += removePath(
    path.join(workspaceRoot, '_旧版本', '安装包'),
    '_旧版本/安装包',
  );
}

console.log(
  `${dryRun ? '[预演] 预计可释放' : '合计释放空间'}: ${(totalFreed / (1024 * 1024)).toFixed(2)} MB`,
);
