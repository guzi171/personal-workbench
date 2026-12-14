import test from 'node:test';
import assert from 'node:assert/strict';
import { toDatetimeLocal } from '../src/lib/format.ts';

test('编辑记录时保留秒数，短记录的结束时间不会等于开始时间', () => {
  const start = new Date(2026, 10, 22, 11, 17, 8, 500).getTime();
  const end = start + 12_000;
  const startText = toDatetimeLocal(start);
  const endText = toDatetimeLocal(end);
  assert.match(startText, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
  assert.equal(new Date(endText).getTime() - new Date(startText).getTime(), 12_000);
});
