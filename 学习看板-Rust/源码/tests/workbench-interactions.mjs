import assert from 'node:assert/strict';

export async function checkWorkbenchInteractions({ read, send, click, navigate, press, until }) {
  await read('localStorage.clear()');
  await navigate('today');
  const nav = (index) => click(`.wb-nav button:nth-of-type(${index})`);
  const enterText = (text) => send('Input.insertText', { text });
  const waitFor = (message, expression) => until(message, () => read(expression));
  const composer = '.notes-composer textarea';
  await nav(2);
  await click(composer);
  await enterText('隔离测试草稿');
  await nav(1);
  await nav(2);
  assert.equal(await read(`document.querySelector('${composer}').value`), '隔离测试草稿');
  await read(`(() => {
    const write = Storage.prototype.setItem;
    window.rejectNotes = true;
    Storage.prototype.setItem = function(key, value) {
      if (window.rejectNotes && key === 'study-board:v5-local' && JSON.parse(value).notes.some(note => note.content === '隔离测试草稿')) throw new Error('isolated note write failure');
      return write.call(this, key, value);
    };
  })()`);
  await click('.notes-composer button');
  await waitFor('保存失败必须保留草稿并提示', `!!document.querySelector('.notes-error') && document.querySelector('${composer}').value === '隔离测试草稿'`);
  await read('window.rejectNotes = false');
  await click('.notes-composer button');
  await waitFor('只能成功保存一份笔记', `document.querySelector('${composer}').value === '' && [...document.querySelectorAll('.note-body')].filter(note => note.textContent === '隔离测试草稿').length === 1`);
  await click('.note-card button[aria-label="编辑记录"]');
  await click('.note-edit');
  await enterText('编辑中');
  const editing = await read('document.querySelector(".note-edit").value');
  await nav(1);
  await nav(2);
  assert.equal(await read('document.querySelector(".note-edit").value'), editing);
  console.log('PASS: 新建和编辑草稿切页保留，写入失败后可重试且不重复保存');

  await nav(3);
  const trigger = '.launch-grid article.launch-item-wrap:first-of-type .launch-more';
  await click(trigger);
  await waitFor('启动器菜单未获取焦点', `document.activeElement.matches('.anchored-menu.launch-menu [role="menuitem"]')`);
  assert.ok(await read(`parseFloat(getComputedStyle(document.querySelector('.anchored-menu.launch-menu')).animationDuration) < 0.001`));
  await press('End', 35);
  assert.equal(await read('document.activeElement.textContent'), '删除');
  await press('Escape', 27);
  await waitFor('Esc 必须关闭启动器菜单并归还焦点', `!document.querySelector('.anchored-menu.launch-menu') && document.activeElement === document.querySelector('${trigger}')`);
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await click(trigger);
  assert.equal(await read(`getComputedStyle(document.querySelector('.anchored-menu.launch-menu')).animationName`), 'menu-in');
  await press('Escape', 27);
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'k', code: 'KeyK', modifiers: 2, windowsVirtualKeyCode: 75 });
  await waitFor('按钮焦点下 Ctrl+K 应打开命令面板', `document.activeElement.matches('.cmdk-input input') && document.querySelector('.cmdk-layer:modal') !== null`);
  await press('Escape', 27);
  await waitFor('关闭命令面板后应返回原按钮', `document.activeElement === document.querySelector('${trigger}')`);
  console.log('PASS: 启动器菜单焦点、方向键、Esc、减少动效、命令面板快捷键');

  await nav(1);
  await click('.countdown-trigger');
  await click('#countdown-custom-input');
  await enterText('1');
  await click('.countdown-custom-apply');
  await waitFor('自定义 1 分钟倒计时未生效', `document.querySelector('.countdown-trigger').dataset.mode === 'countdown' && document.querySelector('.countdown-name').textContent.includes('1 分钟')`);
  await read(`(() => {
    const now = Date.now.bind(Date);
    window.timeShift = 0;
    Date.now = () => now() + window.timeShift;
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === 'study-board:v5-local' && window.pauseFailuresLeft > 0 && JSON.parse(value).timer.status === 'paused') {
        window.pauseFailuresLeft--;
        throw new Error('isolated pause failure');
      }
      return write.call(this, key, value);
    };
  })()`);
  for (const failures of [1, 2]) {
    await click('.today-actions .wb-btn-primary');
    await waitFor('测试倒计时未启动', `document.querySelector('.today-status').dataset.status === 'running'`);
    await read(`window.pauseFailuresLeft = ${failures}; window.timeShift += 65_000`);
    await waitFor('暂停失败后缺少明确反馈', `document.querySelector('.save-error-banner')?.textContent.includes('将自动重试')`);
    if (failures === 2) {
      await waitFor('连续失败没有留出手动重试入口', `document.querySelector('.save-error-banner')?.textContent.includes('检查磁盘空间')`);
      await click('.save-error-banner button');
    }
    await waitFor('重试后应暂停且只打开一个保存弹窗', `document.querySelector('.today-status').dataset.status === 'paused' && document.querySelectorAll('dialog[open]').length === 1 && !!document.querySelector('dialog[open] #end-title')`);
    assert.equal(await read(`document.querySelector('dialog[open] input[type="number"]').value`), '1');
    await click('dialog[open] .modal-actions .btn-primary');
    await waitFor('重试后保存未结束计时', `document.querySelector('.today-status').dataset.status === 'idle'`);
    assert.equal(await read(`JSON.parse(localStorage.getItem('study-board:v5-local')).sessions.at(-1).ms`), 60_000);
  }
  console.log('PASS: 倒计时瞬时失败自动恢复、连续失败手动重试，重试延迟不计入时长');

  await nav(4);
  await read('window.timeShift += 3_600_000');
  await click('.wb-head-aside .wb-btn-primary');
  await waitFor('补录应以打开时刻而非启动时刻为准', `Math.abs(Date.now() - new Date(document.querySelector('#manual-start').value).getTime() - 1_800_000) < 2_000`);
  await click('#manual-minutes');
  await read(`document.querySelector('#manual-minutes').select()`);
  await enterText('90');
  await click('.manual-submit');
  await waitFor('补录终点在未来时应就地提示', `document.querySelector('.manual-form .form-error')?.textContent.includes('未来')`);
  console.log('PASS: 补录默认时间和未来结束时间校验');
}
