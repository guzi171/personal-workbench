import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DRAG_THRESHOLD_PX,
  isWindowDragPath,
  shouldStartWindowDrag,
  type DragElementLike,
} from '../src/lib/windowDrag.ts';

function el(
  tagName: string,
  attrs: Record<string, string> = {},
): DragElementLike {
  return {
    tagName,
    hasAttribute: (name) => Object.prototype.hasOwnProperty.call(attrs, name),
    getAttribute: (name) =>
      Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null,
  };
}

test('顶栏和侧栏品牌空白及标题文本应允许拖动窗口', () => {
  const topbar = el('header', { 'data-window-drag': 'deep' });
  const titleSpan = el('span');
  const spacer = el('span');
  const brand = el('div', { 'data-window-drag': 'deep' });
  const brandName = el('strong');

  assert.equal(isWindowDragPath([topbar]), true);
  assert.equal(isWindowDragPath([titleSpan, topbar]), true);
  assert.equal(isWindowDragPath([spacer, topbar]), true);
  assert.equal(isWindowDragPath([brandName, brand]), true);
});

test('顶栏与侧栏内的按钮及禁用拖动区域不得触发窗口拖动', () => {
  const topbar = el('header', { 'data-window-drag': 'deep' });
  const searchBtn = el('button');
  const svgIcon = el('svg');
  const timerCluster = el('div', { 'data-window-drag': 'false' });
  const timerStatusText = el('span');
  const windowControls = el('div', { 'data-window-drag': 'false' });
  const brand = el('div', { 'data-window-drag': 'deep' });
  const collapseBtn = el('button');

  assert.equal(isWindowDragPath([svgIcon, searchBtn, topbar]), false);
  assert.equal(isWindowDragPath([timerStatusText, timerCluster, topbar]), false);
  assert.equal(isWindowDragPath([windowControls, topbar]), false);
  assert.equal(isWindowDragPath([svgIcon, collapseBtn, brand]), false);
});

test('只有在左键按住且位移达到阈值时才启动窗口拖动', () => {
  assert.equal(shouldStartWindowDrag({ x: 100, y: 20 }, { x: 102, y: 21 }, 1), false);
  assert.equal(
    shouldStartWindowDrag({ x: 100, y: 20 }, { x: 100 + DRAG_THRESHOLD_PX, y: 20 }, 1),
    true,
  );
  assert.equal(
    shouldStartWindowDrag({ x: 100, y: 20 }, { x: 100, y: 20 + DRAG_THRESHOLD_PX }, 0),
    false,
  );
});
