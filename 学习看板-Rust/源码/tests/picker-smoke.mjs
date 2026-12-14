import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { preview } from 'vite';
import { checkWorkbenchInteractions } from './workbench-interactions.mjs';

async function until(message, check) {
  const deadline = Date.now() + 8_000;
  while (Date.now() < deadline) {
    if (await check()) return;
    await delay(50);
  }
  throw new Error(message);
}

const server = await preview({ logLevel: 'silent', preview: { host: '127.0.0.1', port: 0 } });
const profile = await mkdtemp(join(tmpdir(), 'workbench-picker-test-'));
const executable = process.env.CHROME_PATH ?? join(process.env.ProgramFiles ?? 'C:/Program Files', 'Google/Chrome/Application/chrome.exe');
const browser = spawn(executable, [
  '--headless=new', '--disable-background-networking', '--no-first-run',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
], { windowsHide: true, stdio: 'ignore' });
const browserExited = new Promise((resolve) => browser.once('close', resolve));
let connection;
try {
  const startError = new Promise((_, reject) => browser.once('error', reject));
  let port;
  await Promise.race([startError, until('Chrome 调试端口未启动', async () => {
    port = await readFile(join(profile, 'DevToolsActivePort'), 'utf8').then((text) => text.split(/\r?\n/)[0]).catch(() => null);
    return Boolean(port);
  })]);
  const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  connection = new WebSocket(tabs.find((tab) => tab.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    connection.addEventListener('open', resolve, { once: true });
    connection.addEventListener('error', reject, { once: true });
  });
  const pending = new Map();
  let sequence = 0;
  connection.addEventListener('message', ({ data }) => {
    const response = JSON.parse(data);
    pending.get(response.id)?.(response);
    pending.delete(response.id);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timeout = setTimeout(() => { pending.delete(id); reject(new Error(method)); }, 4_000);
    pending.set(id, (response) => {
      clearTimeout(timeout);
      if (response.error) reject(new Error(response.error.message));
      else resolve(response.result);
    });
    connection.send(JSON.stringify({ id, method, params }));
  });
  const read = async (expression) => {
    const response = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text);
    return response.result.value;
  };
  const press = async (key, windowsVirtualKeyCode) => {
    for (const type of ['keyDown', 'keyUp']) {
      const text = type === 'keyDown' && key === 'Enter' ? '\r' : undefined;
      await send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode, text });
    }
  };
  const click = async (selector) => {
    const center = () => read(`(() => {
      const element = document.querySelector(${JSON.stringify(selector)});
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
      return element.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
    })()`);
    let point = await center();
    assert.ok(point, `${selector} 的中心应可点击`);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
    await read('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
    point = await center();
    assert.ok(point, `${selector} 悬停后的中心应可点击`);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
    }
  };
  const resize = (width, height) => send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile: false,
  });
  let navigation = 0;
  const navigate = async (view) => {
    const visit = ++navigation;
    await send('Page.navigate', { url: `http://127.0.0.1:${server.httpServer.address().port}/?demo=1&view=${view}&visit=${visit}` });
    const page = view === 'today' ? '.today-hero' : '.focus-page';
    await until(`${view} 未加载`, () => read(`new URLSearchParams(location.search).get('visit') === '${visit}'
      && Boolean(document.querySelector('${page} .topic-trigger'))`));
  };
  const menuClosed = (picker) => until(`${picker} 未关闭`, () => read(`!document.querySelector('.${picker}-menu')`));

  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await resize(1120, 780);
  await navigate('today');

  await click('.topic-trigger');
  await until('学习内容菜单未打开', () => read('Boolean(document.querySelector(".topic-menu"))'));
  const overlap = await read(`(() => {
    const panel = document.querySelector('.today-week-panel').getBoundingClientRect();
    const points = [...document.querySelectorAll('.topic-menu button')].flatMap(button => {
      const bounds = button.getBoundingClientRect();
      const left = Math.max(panel.left, bounds.left), right = Math.min(panel.right, bounds.right);
      const top = Math.max(panel.top, bounds.top), bottom = Math.min(panel.bottom, bounds.bottom);
      if (right <= left || bottom <= top) return [];
      return [button.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2))];
    });
    return points;
  })()`);
  assert.ok(overlap.length, '测试布局必须覆盖周节奏与菜单按钮的交叠区域');
  assert.ok(overlap.every(Boolean), '周节奏卡片不能盖住菜单按钮（命中测试）');
  await press('Escape', 27);
  await menuClosed('topic');
  assert.equal(await read(`document.activeElement.classList.contains('topic-trigger')`), true);

  await click('.topic-trigger');
  await click('.topic-menu-foot button:first-child');
  await until('添加未展开并聚焦名称输入框', () => read('document.activeElement.id === "new-subject-name"'));
  await send('Input.insertText', { text: '弹层测试内容' });
  assert.equal(await read('document.activeElement.value'), '弹层测试内容');
  await click('.add-subject-form button[type="submit"]');
  await until('测试内容没有保存', () => read('document.querySelector(".subject-list").textContent.includes("弹层测试内容")'));
  await press('Escape', 27);
  await until('设置未返回今天页', () => read('Boolean(document.querySelector(".today-hero"))'));

  await click('.topic-trigger');
  assert.equal(await read('document.querySelector(".topic-menu-list").textContent.includes("弹层测试内容")'), true);
  await click('.topic-menu-foot button:last-child');
  await until('管理未跳到学习内容', () => read('document.activeElement.id === "subjects-title"'));
  assert.equal(await read('!document.querySelector("#new-subject-name")'), true);
  await press('Escape', 27);
  await until('设置未返回今天页', () => read('Boolean(document.querySelector(".today-hero"))'));

  await click('.topic-trigger');
  await press('ArrowDown', 40);
  const nextTopic = await read('document.activeElement.querySelector("span:nth-child(2)").textContent');
  await press('Enter', 13);
  await menuClosed('topic');
  await until('键盘未切换学习内容', () => read(`document.querySelector('.topic-name').textContent === ${JSON.stringify(nextTopic)}`));

  await click('.topic-trigger');
  await click('.countdown-trigger');
  await menuClosed('topic');
  await press('ArrowDown', 40);
  await press('Enter', 13);
  await menuClosed('countdown');
  await until('键盘未切换倒计时模式', () => read('document.querySelector(".countdown-trigger").dataset.active === "true"'));
  await click('.today-actions .wb-btn-primary');
  await until('测试计时未开始', () => read('document.querySelector(".today-status").dataset.status === "running"'));
  await click('.topic-trigger');
  await press('Escape', 27);
  await menuClosed('topic');
  assert.equal(await read(`!document.querySelector('dialog[open]') && document.querySelector('.today-status').dataset.status === 'running'`), true);
  await click('.today-actions .wb-btn-primary');
  await until('测试计时未暂停', () => read('document.querySelector(".today-status").dataset.status === "paused"'));

  for (const [width, height] of [[960, 680], [1076, 768]]) {
    await resize(width, height);
    for (const view of ['today', 'focus']) {
      await navigate(view);
      for (const picker of ['countdown', 'topic']) {
        await click(`.${picker}-trigger`);
        const visible = await read(`(() => {
          const menu = document.querySelector('.${picker}-menu');
          const rect = menu.getBoundingClientRect();
          return rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight
            && menu.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
        })()`);
        assert.equal(visible, true, `${view}/${picker} 应在视窗内且位于顶层`);
        await press('Escape', 27);
        await menuClosed(picker);
      }
    }
  }
  await resize(960, 680);
  await navigate('today');
  await click('.topic-trigger');
  await press('Tab', 9);
  await menuClosed('topic');
  assert.equal(await read(`document.activeElement === document.querySelector('.today-actions button:enabled')`), true);
  await click('.topic-trigger');
  await read(`document.querySelector('.wb-content').scrollBy(0, 40)`);
  await menuClosed('topic');

  await read(`(() => {
    const storageKey = 'study-board:v5-local';
    const state = JSON.parse(localStorage.getItem(storageKey));
    state.subjects.push(...Array.from({ length: 24 }, (_, index) => ({
      id: 'picker-fixture-' + index, name: '测试主题 ' + index, color: '#245cff',
    })));
    localStorage.setItem(storageKey, JSON.stringify(state));
  })()`);
  await navigate('focus');
  await click('.topic-trigger');
  await press('Home', 36);
  const scrollPoint = await read(`(() => {
    const list = document.querySelector('.topic-menu-list');
    const rect = list.getBoundingClientRect();
    return list.scrollHeight > list.clientHeight
      ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : null;
  })()`);
  assert.ok(scrollPoint, '长主题列表应可滚动');
  await send('Input.dispatchMouseEvent', { type: 'mouseWheel', ...scrollPoint, deltaX: 0, deltaY: 200 });
  await until('菜单内部无法滚动或意外关闭', () => read('document.querySelector(".topic-menu-list")?.scrollTop > 0'));
  await click('.topic-menu-foot button:last-child');
  await until('沉浸页管理未定位到学习内容', () => read('document.activeElement.id === "subjects-title"'));
  console.log('PASS: 卡片交叠点击、添加与管理、键盘选择、进行中 Esc、焦点顺序及两页窗口边界');
  await checkWorkbenchInteractions({ read, send, click, navigate, press, until });
} finally {
  if (connection?.readyState === WebSocket.OPEN) {
    connection.send(JSON.stringify({ id: 999_999, method: 'Browser.close' }));
    connection.close();
  }
  const closed = await Promise.race([browserExited.then(() => true), delay(1_000, false, { ref: false })]);
  if (!closed) browser.kill();
  await browserExited;
  await new Promise((resolve) => server.httpServer.close(resolve));
  if (dirname(resolve(profile)) === resolve(tmpdir()) && basename(profile).startsWith('workbench-picker-test-')) {
    await rm(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 });
  }
}
