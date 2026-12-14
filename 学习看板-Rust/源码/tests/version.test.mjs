import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('前端、Rust 和安装包的发布版本保持一致', () => {
  const { version } = JSON.parse(read('package.json'));
  const npmLock = JSON.parse(read('package-lock.json'));
  assert.equal(npmLock.version, version, 'package-lock.json');
  assert.equal(npmLock.packages[''].version, version, 'package-lock.json 根包');
  assert.equal(JSON.parse(read('src-tauri/tauri.conf.json')).version, version, 'Tauri');
  assert.equal(read('src-tauri/Cargo.toml').match(/^version = "([^"]+)"/m)?.[1], version, 'Cargo.toml');
  assert.equal(read('src-tauri/Cargo.lock').match(/^name = "study-board"\r?\nversion = "([^"]+)"/m)?.[1], version, 'Cargo.lock');
});
