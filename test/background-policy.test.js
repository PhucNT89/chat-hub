const test = require('node:test');
const assert = require('node:assert/strict');
const { mergeSettings } = require('../src/settings');
const {
  notificationsEnabledForAccount,
  shouldKeepBackgroundAccountAwake,
  shouldAutoSleepAccount,
  shouldLoadBackgroundAccount,
  backgroundThrottlingForAccount,
  withTimeout,
} = require('../src/background-policy');

const messenger = { id: 'messenger-1', platform: 'messenger', name: 'Messenger', lastActiveAt: 0 };
const now = Date.UTC(2026, 11, 22, 10, 0, 0);

test('regression 0.7.2: tài khoản bật thông báo không tự ngủ dù lastActiveAt rất cũ', () => {
  const settings = mergeSettings({ performance: { mode: 'balanced', sleepAfterMinutes: 30 } });
  assert.equal(notificationsEnabledForAccount(settings, 'messenger-1'), true);
  assert.equal(shouldAutoSleepAccount({ settings, account: messenger, activeAccountId: 'zalo-1', now }), false);
  // Kể cả chế độ Tiết kiệm bộ nhớ cũng không tự ngủ tài khoản bật thông báo.
  const saver = mergeSettings({ performance: { mode: 'saver', sleepAfterMinutes: 5 } });
  assert.equal(shouldAutoSleepAccount({ settings: saver, account: messenger, activeAccountId: 'zalo-1', now }), false);
  assert.equal(shouldLoadBackgroundAccount(saver, messenger), true);
});

test('chỉ tự ngủ khi thông báo tắt (toàn cục hoặc riêng tài khoản) và quá hạn', () => {
  const perAccountOff = mergeSettings({
    performance: { mode: 'balanced', sleepAfterMinutes: 30 },
    accountSettings: { 'messenger-1': { notifications: false } },
  });
  assert.equal(shouldAutoSleepAccount({ settings: perAccountOff, account: messenger, activeAccountId: 'zalo-1', now }), true);
  assert.equal(shouldLoadBackgroundAccount(mergeSettings({ performance: { mode: 'saver' }, accountSettings: { 'messenger-1': { notifications: false } } }), messenger), false);

  const globalOff = mergeSettings({
    notifications: { enabled: false },
    performance: { mode: 'balanced', sleepAfterMinutes: 30 },
  });
  assert.equal(shouldAutoSleepAccount({ settings: globalOff, account: messenger, activeAccountId: 'zalo-1', now }), true);

  // Chưa quá hạn, đang xem, chế độ Hiệu năng, hoặc Luôn giữ hoạt động: không ngủ.
  const recent = { ...messenger, lastActiveAt: now - 5 * 60 * 1000 };
  assert.equal(shouldAutoSleepAccount({ settings: perAccountOff, account: recent, activeAccountId: 'zalo-1', now }), false);
  assert.equal(shouldAutoSleepAccount({ settings: perAccountOff, account: messenger, activeAccountId: 'messenger-1', now }), false);
  const exempt = mergeSettings({
    performance: { mode: 'balanced', sleepAfterMinutes: 30 },
    accountSettings: { 'messenger-1': { notifications: false, sleepExempt: true } },
  });
  assert.equal(shouldKeepBackgroundAccountAwake(exempt, messenger), true);
  assert.equal(shouldAutoSleepAccount({ settings: exempt, account: messenger, activeAccountId: 'zalo-1', now }), false);
});

test('tài khoản nền bật thông báo không bị background throttling', () => {
  const settings = mergeSettings({});
  assert.equal(backgroundThrottlingForAccount(settings, messenger, false), false);
  assert.equal(backgroundThrottlingForAccount(settings, messenger, true), false);
  const off = mergeSettings({ accountSettings: { 'messenger-1': { notifications: false } } });
  assert.equal(backgroundThrottlingForAccount(off, messenger, false), true);
  assert.equal(backgroundThrottlingForAccount(off, messenger, true), false);
});

test('withTimeout: extract treo không chặn banner, lỗi cũng trả fallback', async () => {
  const started = Date.now();
  const hung = await withTimeout(new Promise(() => {}), 30, null);
  assert.equal(hung, null);
  assert.ok(Date.now() - started < 1000);
  assert.equal(await withTimeout(Promise.resolve('ok'), 1000, null), 'ok');
  assert.equal(await withTimeout(Promise.reject(new Error('x')), 1000, null), null);
});

test('Muse AI/ChatGPT không giữ nền sống chỉ vì cài đặt thông báo mặc định', () => {
  const settings = mergeSettings({ performance: { mode: 'saver', sleepAfterMinutes: 5 } });
  for (const platform of ['muse', 'chatgpt']) {
    const account = { id: `${platform}-1`, platform, name: platform, lastActiveAt: 0 };
    assert.equal(notificationsEnabledForAccount(settings, account.id, platform), false);
    assert.equal(shouldKeepBackgroundAccountAwake(settings, account), false);
    assert.equal(shouldLoadBackgroundAccount(settings, account), false);
    assert.equal(backgroundThrottlingForAccount(settings, account, false), true);
  }
  const exempt = mergeSettings({
    performance: { mode: 'saver', sleepAfterMinutes: 5 },
    accountSettings: { 'muse-1': { sleepExempt: true } },
  });
  const muse = { id: 'muse-1', platform: 'muse', name: 'Muse AI', lastActiveAt: 0 };
  assert.equal(shouldKeepBackgroundAccountAwake(exempt, muse), true);
  assert.equal(shouldLoadBackgroundAccount(exempt, muse), true);
});
