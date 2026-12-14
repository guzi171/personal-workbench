import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLauncherSections,
  filterLauncherItems,
  findSpatialTarget,
  getJLinkItems,
  groupLauncherItems,
  mergeLauncherRecent,
  mergeLauncherRunning,
  sortLauncherItems,
  type SpatialCandidate,
} from '../src/lib/launcherView.ts';
import type { LauncherCategory, LauncherItem } from '../src/lib/launcher.ts';

const categories: LauncherCategory[] = [
  { id: 'study', name: '学习', order: 0 },
  { id: 'music', name: '音乐', order: 1 },
];

const items: LauncherItem[] = [
  {
    id: 'code',
    name: 'Visual Studio Code',
    path: 'C:/Apps/VSCode/Code.exe',
    args: '',
    categoryId: 'study',
    pinned: true,
    order: 0,
  },
  {
    id: 'music',
    name: 'QQ音乐',
    path: 'C:/Apps/QQMusic/QQMusic.exe',
    args: '',
    categoryId: 'music',
    pinned: false,
    order: 1,
  },
];

test('启动器搜索保留分类过滤，并能匹配不在卡片上显示的路径', () => {
  assert.deepEqual(filterLauncherItems(items, categories, 'vscode', 'all').map((item) => item.id), ['code']);
  assert.deepEqual(filterLauncherItems(items, categories, 'qqmusic', 'music').map((item) => item.id), ['music']);
  assert.deepEqual(filterLauncherItems(items, categories, 'qqmusic', 'study'), []);
});

test('J-Link 分组弹窗只包含当前分类里的成员，搜索仍展示单项', () => {
  const family = [
    { ...items[0], id: 'link', name: 'J-Link Commander' },
    { ...items[0], id: 'flash', name: 'J-Flash' },
    { ...items[1], id: 'segger', name: 'SEGGER SystemView' },
  ];
  const all = [...items, ...family];
  const filtered = filterLauncherItems(all, categories, '', 'study');
  const { displayItems, members } = groupLauncherItems(filtered, '');
  assert.deepEqual(displayItems.map((item) => item.id), ['code', 'group:jlink']);
  assert.equal(displayItems[1].groupCount, 2);
  assert.deepEqual(members.map((item) => item.id), ['link', 'flash']);
  assert.equal(getJLinkItems(all).length, 3);
  assert.equal(groupLauncherItems(filtered, 'j').displayItems, filtered);
});

test('未变化的运行状态不替换列表，缺席的应用不被误标为已退出', () => {  const state = { dir: '', categories, items: [{ ...items[0], running: true }, items[1]] };
  assert.equal(mergeLauncherRunning(state, { code: true, music: false }), state);
  assert.equal(mergeLauncherRunning(state, { music: false }), state);
  const updated = mergeLauncherRunning(state, { code: false });
  assert.notEqual(updated, state);
  assert.equal(updated.items[0].running, false);
  assert.equal(updated.items[1], state.items[1]);
});

test('启动台按置顶、运行中、分类顺序和名称排列', () => {
  const grouped: LauncherCategory[] = [
    { id: 'office', name: '办公', order: 0 },
    { id: 'dev', name: '开发', order: 1 },
    { id: 'music', name: '音乐', order: 2 },
  ];
  const base = { path: '', args: '' };
  const ordered = sortLauncherItems(
    [
      { ...base, id: 'music-1', name: 'QQ音乐', categoryId: 'music', pinned: false, order: 0 },
      { ...base, id: 'dev-2', name: 'VS Code', categoryId: 'dev', pinned: false, order: 2 },
      { ...base, id: 'dev-1', name: 'Keil', categoryId: 'dev', pinned: false, order: 1, running: true },
      { ...base, id: 'office-1', name: '飞书', categoryId: 'office', pinned: false, order: 1 },
      { ...base, id: 'office-0', name: 'OneDrive', categoryId: 'office', pinned: false, order: 0, running: true },
      { ...base, id: 'dev-0', name: 'Cursor', categoryId: 'dev', pinned: true, order: 0 },
    ],
    grouped,
  );
  assert.deepEqual(ordered.map((item) => item.id), ['dev-0', 'office-0', 'dev-1', 'office-1', 'dev-2', 'music-1']);
});

test('同一分类序号内的中文名称按拼音排序，而不是按码点', () => {
  const ordered = sortLauncherItems(
    [
      { id: 'wang', name: '网易云音乐', path: '', args: '', categoryId: 'music', pinned: false, order: 0 },
      { id: 'fei', name: '飞书', path: '', args: '', categoryId: 'music', pinned: false, order: 0 },
    ],
    categories,
  );
  assert.deepEqual(ordered.map((item) => item.id), ['fei', 'wang']);
});

const rect = (left: number, top: number, width = 100, height = 80) => ({
  left,
  right: left + width,
  top,
  bottom: top + height,
});

test('方向键优先选择同一视觉行或列中最近的卡片', () => {
  const current = rect(0, 0);
  const candidates: SpatialCandidate[] = [
    { index: 1, rect: rect(120, 0) },
    { index: 2, rect: rect(0, 100) },
    { index: 3, rect: rect(240, 0) },
  ];
  assert.equal(findSpatialTarget(current, candidates, 'ArrowRight'), 1);
  assert.equal(findSpatialTarget(current, candidates, 'ArrowDown'), 2);
});

test('没有目标方向时不劫持键盘滚动', () => {
  const current = rect(0, 0);
  const candidates: SpatialCandidate[] = [{ index: 1, rect: rect(-120, 0) }];
  assert.equal(findSpatialTarget(current, candidates, 'ArrowRight'), null);
});

const sectionCategories: LauncherCategory[] = [
  { id: 'office', name: '办公', order: 0 },
  { id: 'dev', name: '开发', order: 1 },
  { id: 'music', name: '音乐', order: 2 },
];

const sectionItems: LauncherItem[] = [
  { id: 'dev-code', name: 'VS Code', path: '', args: '', categoryId: 'dev', pinned: false, order: 2 },
  { id: 'dev-keil', name: 'Keil', path: '', args: '', categoryId: 'dev', pinned: false, order: 1, running: true },
  { id: 'office-feishu', name: '飞书', path: '', args: '', categoryId: 'office', pinned: false, order: 1 },
  { id: 'office-onedrive', name: 'OneDrive', path: '', args: '', categoryId: 'office', pinned: false, order: 0, running: true },
  { id: 'dev-cursor', name: 'Cursor', path: '', args: '', categoryId: 'dev', pinned: true, order: 0 },
  { id: 'music-cloud', name: '网易云音乐', path: '', args: '', categoryId: 'music', pinned: false, order: 1 },
  { id: 'music-qq', name: 'QQ音乐', path: '', args: '', categoryId: 'music', pinned: false, order: 0 },
];

test('启动台按置顶、运行中、分类分区，区内按名称排序', () => {
  const sections = buildLauncherSections(sectionItems, sectionCategories);
  assert.deepEqual(sections.map((section) => section.title), ['置顶', '运行中', '办公', '开发', '音乐']);
  assert.deepEqual(
    sections.map((section) => section.items.map((item) => item.id)),
    [['dev-cursor'], ['dev-keil', 'office-onedrive'], ['office-feishu'], ['dev-code'], ['music-cloud', 'music-qq']],
  );
});

test('分区只保留有内容的段，没有置顶和运行项时按分类顺序排列', () => {
  const idle = sectionItems.map((item) => ({ ...item, pinned: false, running: false }));
  const sections = buildLauncherSections(idle, sectionCategories);
  assert.deepEqual(sections.map((section) => section.title), ['办公', '开发', '音乐']);
});

test('搜索支持拼音全拼与首字母，也能命中分类名', () => {
  const items: LauncherItem[] = [
    { id: 'feishu', name: '飞书', path: '', args: '', categoryId: 'office', pinned: false, order: 0 },
    { id: 'cloud', name: '网易云音乐', path: '', args: '', categoryId: 'music', pinned: false, order: 0 },
    { id: 'qq', name: 'QQ音乐', path: '', args: '', categoryId: 'music', pinned: false, order: 1 },
  ];
  const categories: LauncherCategory[] = [
    { id: 'office', name: '办公', order: 0 },
    { id: 'music', name: '音乐', order: 1 },
  ];
  const ids = (query: string) => filterLauncherItems(items, categories, query, 'all').map((item) => item.id);
  assert.deepEqual(ids('feishu'), ['feishu']);
  assert.deepEqual(ids('FS'), ['feishu']);
  assert.deepEqual(ids('fei shu'), ['feishu']);
  assert.deepEqual(ids('wangyiyun'), ['cloud']);
  assert.deepEqual(ids('qqyinyue'), ['qq']);
  assert.deepEqual(ids('bangong'), ['feishu']);
  assert.deepEqual(ids('vscode'), []);
});

test('手动排序的分类按 order 排列，其余分类仍按名称', () => {
  const sections = buildLauncherSections(sectionItems, sectionCategories, ['music']);
  const music = sections.find((section) => section.key === 'music');
  assert.deepEqual(music?.items.map((item) => item.id), ['music-qq', 'music-cloud']);
  const dev = sections.find((section) => section.key === 'dev');
  assert.deepEqual(dev?.items.map((item) => item.id), ['dev-code']);
});

test('最近启动时间只在变化时替换条目，没有记录的条目视为 0', () => {
  const state = { dir: '', categories, items: [{ ...items[0], lastLaunchedAt: 5 }, items[1]] };
  assert.equal(mergeLauncherRecent(state, { code: 5 }), state);
  const updated = mergeLauncherRecent(state, { code: 9, music: 3 });
  assert.notEqual(updated, state);
  assert.equal(updated.items[0].lastLaunchedAt, 9);
  assert.equal(updated.items[1].lastLaunchedAt, 3);
});
