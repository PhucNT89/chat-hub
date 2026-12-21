const test = require('node:test');
const assert = require('node:assert/strict');
const {
  mergeSettings,
  accountSetting,
  isTrackerHost,
  needsReply,
} = require('../src/settings');

test('mergeSettings giữ mặc định và sửa giá trị không hợp lệ', () => {
  const settings = mergeSettings({
    appearance: 'neon',
    notifications: { sound: false },
    performance: { mode: 'saver', sleepAfterMinutes: 999 },
    sidebarWidth: 999,
  });
  assert.equal(settings.appearance, 'system');
  assert.equal(settings.notifications.sound, false);
  assert.equal(settings.notifications.showContent, true);
  assert.equal(settings.performance.mode, 'saver');
  assert.equal(settings.performance.sleepAfterMinutes, 30);
  assert.equal(settings.sidebarWidth, 420);
});

test('accountSetting có mặc định theo tài khoản', () => {
  const settings = mergeSettings({ accountSettings: { 'zalo-1': { notifications: false } } });
  assert.equal(accountSetting(settings, 'zalo-1').notifications, false);
  assert.equal(accountSetting(settings, 'zalo-2').notifications, true);
});

test('isTrackerHost chỉ chặn tên miền theo dõi đã biết', () => {
  assert.equal(isTrackerHost('www.google-analytics.com'), true);
  assert.equal(isTrackerHost('chat.zalo.me'), false);
  assert.equal(isTrackerHost('www.messenger.com'), false);
});

test('needsReply nhận diện tin cần phản hồi bằng heuristic cục bộ', () => {
  assert.equal(needsReply('Anh xác nhận giúp em trước 16h nhé?'), true);
  assert.equal(needsReply('Đã gửi file rồi'), false);
});
