const test = require('node:test');
const assert = require('node:assert/strict');
const {
  sanitizeAccounts,
  parseUnreadCount,
  isAllowedHost,
} = require('../src/accounts');

test('parseUnreadCount reads common chat titles', () => {
  assert.equal(parseUnreadCount('(3) Messenger'), 3);
  assert.equal(parseUnreadCount('Zalo (12)'), 12);
  assert.equal(parseUnreadCount('Telegram'), 0);
  assert.equal(parseUnreadCount('(999) Zalo'), 999);
  assert.equal(parseUnreadCount('Bài viết (2026)', 'zalo'), 0);
  assert.equal(parseUnreadCount('(7) Zalo', 'zalo'), 7);
  assert.equal(parseUnreadCount('(2) Instagram', 'instagram'), 2);
  assert.equal(parseUnreadCount('WhatsApp (5)', 'whatsapp'), 5);
});

test('sanitizeAccounts removes invalid and duplicate accounts', () => {
  const result = sanitizeAccounts([
    { id: 'zalo-1', platform: 'zalo', name: ' Zalo chính ' },
    { id: 'zalo-1', platform: 'zalo', name: 'Trùng' },
    { id: 'bad id', platform: 'zalo', name: 'Sai' },
    { id: 'other-1', platform: 'unknown', name: 'Sai nền tảng' },
  ]);
  assert.deepEqual(result, [{ id: 'zalo-1', platform: 'zalo', name: 'Zalo chính', lastActiveAt: 0 }]);
});

test('isAllowedHost only allows platform and auth hosts', () => {
  assert.equal(isAllowedHost('zalo', 'chat.zalo.me'), true);
  assert.equal(isAllowedHost('messenger', 'www.facebook.com'), true);
  assert.equal(isAllowedHost('instagram', 'www.instagram.com'), true);
  assert.equal(isAllowedHost('whatsapp', 'web.whatsapp.com'), true);
  assert.equal(isAllowedHost('telegram', 'evil.example'), false);
});
