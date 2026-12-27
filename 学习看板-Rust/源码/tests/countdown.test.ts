import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COUNTDOWN_DURATION_PRESETS,
  COUNTDOWN_PRESETS,
  countdownProgressRatio,
  countdownRemainingMs,
  countdownTargetMs,
  formatCountdownLabel,
  formatMiniTimerTooltip,
  isCountdownReached,
  isPresetCountdown,
  miniModeLabel,
  normalizeCountdownMinutes,
  parseCountdownMinutes,
  parseCustomCountdownInput,
} from '../src/lib/countdown.ts';

test('倒计时分钟数只接受有限的正数，非法值回到正计时', () => {
  assert.equal(normalizeCountdownMinutes(25), 25);
  assert.equal(normalizeCountdownMinutes(25.6), 26);
  assert.equal(normalizeCountdownMinutes('45'), 45);
  assert.equal(normalizeCountdownMinutes(0), 0);
  assert.equal(normalizeCountdownMinutes(-10), 0);
  assert.equal(normalizeCountdownMinutes(Number.NaN), 0);
  assert.equal(normalizeCountdownMinutes('abc'), 0);
  assert.equal(normalizeCountdownMinutes(99_999), 1440);
});

test('读取已保存的倒计时设置，损坏数据不抛错', () => {
  assert.equal(parseCountdownMinutes(null), 0);
  assert.equal(parseCountdownMinutes(''), 0);
  assert.equal(parseCountdownMinutes('25'), 25);
  assert.equal(parseCountdownMinutes('oops'), 0);
  assert.equal(parseCountdownMinutes('-5'), 0);
});

test('剩余时间按已用时间递减，结束后截断到 0', () => {
  const target = countdownTargetMs(25);
  assert.equal(target, 25 * 60_000);
  assert.equal(countdownRemainingMs(target, 0), target);
  assert.equal(countdownRemainingMs(target, 10 * 60_000), 15 * 60_000);
  assert.equal(countdownRemainingMs(target, target), 0);
  assert.equal(countdownRemainingMs(target, target + 90_000), 0);
  assert.equal(countdownRemainingMs(target, -5_000), target);
  assert.equal(countdownRemainingMs(0, 10_000), 0);
});

test('到点判断只在设置倒计时后成立', () => {
  assert.equal(isCountdownReached(0, 10_000), false);
  assert.equal(isCountdownReached(60_000, 59_999), false);
  assert.equal(isCountdownReached(60_000, 60_000), true);
  assert.equal(isCountdownReached(60_000, 61_000), true);
});

test('计时模式标签便于用户辨认', () => {
  assert.equal(formatCountdownLabel(0), '正计时');
  assert.equal(formatCountdownLabel(1), '1 分钟');
  assert.equal(formatCountdownLabel(45), '45 分钟');
  assert.equal(formatCountdownLabel(60), '1 小时');
  assert.equal(formatCountdownLabel(90), '1 小时 30 分');
  assert.equal(formatCountdownLabel(35), '35 分钟');
  assert.equal(formatCountdownLabel(75), '1 小时 15 分');
});

test('倒计时预设精简为常用四档，保留正计时与自定义输入', () => {
  assert.deepEqual(
    COUNTDOWN_DURATION_PRESETS.map((item) => item.minutes),
    [15, 25, 45, 60],
  );
  assert.deepEqual(
    COUNTDOWN_PRESETS.map((item) => item.minutes),
    [0, 15, 25, 45, 60],
  );
  for (const minutes of [15, 25, 45, 60]) {
    assert.equal(isPresetCountdown(minutes), true);
  }
  for (const minutes of [1, 5, 90]) {
    assert.equal(isPresetCountdown(minutes), false);
  }
});

test('自动计时模式下的迷你计时器标签与提示清晰区分状态', () => {
  assert.equal(miniModeLabel(false, false, true), '自动计时');
  assert.equal(miniModeLabel(true, true, true), '自动计时');
  assert.match(
    formatMiniTimerTooltip({
      actionLabel: '暂停计时',
      subjectName: 'STM32',
      countdownMinutes: 0,
      showElapsed: false,
      autoTimer: true,
      autoTimerState: 'tracking',
    }),
    /自动计时中，5 分钟无操作自动暂停/,
  );
  assert.match(
    formatMiniTimerTooltip({
      actionLabel: '继续计时',
      subjectName: 'STM32',
      countdownMinutes: 0,
      showElapsed: false,
      autoTimer: true,
      autoTimerState: 'idle_paused',
    }),
    /已自动暂停，操作电脑自动继续/,
  );
});

test('自定义倒计时输入仅接受 1-1440 的整数分钟并区分预设', () => {
  assert.equal(isPresetCountdown(0), true);
  assert.equal(isPresetCountdown(25), true);
  assert.equal(isPresetCountdown(35), false);

  assert.deepEqual(parseCustomCountdownInput('35'), { ok: true, minutes: 35 });
  assert.deepEqual(parseCustomCountdownInput(' 1 '), { ok: true, minutes: 1 });
  assert.deepEqual(parseCustomCountdownInput('1440'), { ok: true, minutes: 1440 });

  assert.equal(parseCustomCountdownInput('').ok, false);
  assert.equal(parseCustomCountdownInput('0').ok, false);
  assert.equal(parseCustomCountdownInput('-5').ok, false);
  assert.equal(parseCustomCountdownInput('12.5').ok, false);
  assert.equal(parseCustomCountdownInput('1441').ok, false);
  assert.equal(parseCustomCountdownInput('abc').ok, false);
});

test('迷你计时器进度比例与提示文案随正/倒计时与显示模式变化', () => {
  assert.equal(countdownProgressRatio(0, 10_000), 0);
  assert.equal(countdownProgressRatio(20 * 60_000, -1000), 0);
  assert.equal(countdownProgressRatio(20 * 60_000, 10 * 60_000), 0.5);
  assert.equal(countdownProgressRatio(20 * 60_000, 25 * 60_000), 1);

  assert.equal(miniModeLabel(false, false), '正计时');
  assert.equal(miniModeLabel(false, true), '正计时');
  assert.equal(miniModeLabel(true, false), '倒计时');
  assert.equal(miniModeLabel(true, true), '已专注');

  assert.match(
    formatMiniTimerTooltip({
      actionLabel: '暂停计时',
      subjectName: '立芯嵌入式',
      countdownMinutes: 0,
      showElapsed: false,
    }),
    /正计时（右键切换模式）/,
  );
  assert.equal(miniModeLabel(false, false), '正计时');
  assert.equal(miniModeLabel(false, true), '正计时');
  assert.equal(miniModeLabel(true, false), '倒计时');
  assert.equal(miniModeLabel(true, true), '已专注');

  assert.match(
    formatMiniTimerTooltip({
      actionLabel: '暂停计时',
      subjectName: '立芯嵌入式',
      countdownMinutes: 20,
      showElapsed: false,
    }),
    /倒计时 20 分钟（当前显示剩余，右键切换）/,
  );
  assert.equal(miniModeLabel(false, false), '正计时');
  assert.equal(miniModeLabel(false, true), '正计时');
  assert.equal(miniModeLabel(true, false), '倒计时');
  assert.equal(miniModeLabel(true, true), '已专注');

  assert.match(
    formatMiniTimerTooltip({
      actionLabel: '继续计时',
      subjectName: '立芯嵌入式',
      countdownMinutes: 20,
      showElapsed: true,
      todayMinutes: 85,
    }),
    /今日 1时25分 · 倒计时 20 分钟（当前显示已专注，右键切换）/,
  );
  assert.match(
    formatMiniTimerTooltip({
      actionLabel: '暂停计时',
      subjectName: 'STM32',
      countdownMinutes: 0,
      showElapsed: false,
      autoTimer: true,
      autoTimerState: 'tracking',
      todayMinutes: 22,
    }),
    /今日 22分 · 自动计时中，5 分钟无操作自动暂停/,
  );
});
