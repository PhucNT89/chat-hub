const test = require('node:test');
const assert = require('node:assert/strict');
const {
  PLATFORMS,
  defaultAccounts,
  sanitizeAccounts,
  parseUnreadCount,
  isAllowedHost,
  platformSupportsNotifications,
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

test('parseUnreadCount nhận biến thể tiêu đề Messenger thật (regression 0.7.2)', () => {
  assert.equal(parseUnreadCount('(1) Chats | Messenger', 'messenger'), 1);
  assert.equal(parseUnreadCount('(2) Messenger | Chats', 'messenger'), 2);
  assert.equal(parseUnreadCount('Messenger (3) | Chats', 'messenger'), 3);
  assert.equal(parseUnreadCount('Chats | Messenger (4)', 'messenger'), 4);
  assert.equal(parseUnreadCount('(1) Đoạn chat | Messenger', 'messenger'), 1);
  assert.equal(parseUnreadCount('(5) Facebook', 'messenger'), 5);
  assert.equal(parseUnreadCount('(1) Chats', 'messenger'), 1);
  assert.equal(parseUnreadCount('Chats (2)', 'messenger'), 2);
  // Tránh dương tính giả: năm, bài viết, nền tảng khác.
  assert.equal(parseUnreadCount('(2026) Messenger', 'messenger'), 0);
  assert.equal(parseUnreadCount('Bài viết (2026)', 'messenger'), 0);
  assert.equal(parseUnreadCount('(3) Bài viết hay', 'zalo'), 0);
  assert.equal(parseUnreadCount('Messenger', 'messenger'), 0);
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


test('Muse AI và ChatGPT là nền tảng web chính thức, không ép vào mặc định', () => {
  assert.equal(PLATFORMS.muse.label, 'Muse AI');
  assert.equal(PLATFORMS.muse.url, 'https://muse.ai/');
  assert.equal(PLATFORMS.chatgpt.label, 'ChatGPT');
  assert.equal(PLATFORMS.chatgpt.url, 'https://chatgpt.com/');
  assert.deepEqual(defaultAccounts().map((account) => account.platform), [
    'zalo', 'zalo', 'zalo', 'telegram', 'messenger',
  ]);
  const existing = sanitizeAccounts(defaultAccounts());
  assert.equal(existing.some((account) => account.platform === 'muse'), false);
  assert.equal(existing.some((account) => account.platform === 'chatgpt'), false);
  const withAi = sanitizeAccounts([
    ...defaultAccounts(),
    { id: 'muse-1', platform: 'muse', name: 'Muse AI' },
    { id: 'chatgpt-1', platform: 'chatgpt', name: 'ChatGPT' },
    { id: 'muse-2', platform: 'muse', name: 'Muse công việc' },
  ]);
  assert.deepEqual(withAi.slice(-3).map((account) => account.platform), ['muse', 'chatgpt', 'muse']);
});

test('tiêu đề Muse AI/ChatGPT không tạo unread hoặc thông báo giả', () => {
  assert.equal(platformSupportsNotifications('muse'), false);
  assert.equal(platformSupportsNotifications('chatgpt'), false);
  assert.equal(parseUnreadCount('(9) Muse AI', 'muse'), 0);
  assert.equal(parseUnreadCount('ChatGPT (9)', 'chatgpt'), 0);
  assert.equal(parseUnreadCount('(3) Chats | ChatGPT', 'chatgpt'), 0);
  assert.equal(isAllowedHost('muse', 'muse.ai'), true);
  assert.equal(isAllowedHost('muse', 'auth.muse.ai'), true);
  assert.equal(isAllowedHost('muse', 'auth.meta.com'), true);
  assert.equal(isAllowedHost('messenger', 'auth.meta.com'), false);
  assert.equal(isAllowedHost('chatgpt', 'login.live.com'), true);
  assert.equal(isAllowedHost('muse', 'chatgpt.com'), false);
  assert.equal(isAllowedHost('chatgpt', 'auth.openai.com'), true);
  assert.equal(isAllowedHost('chatgpt', 'muse.ai'), false);
});

test('migrate tài khoản Muse AI gắn nhầm ở 0.8.5 sang Muse, giữ thứ tự/tên/partition', () => {
  const migrated = sanitizeAccounts([
    { id: 'zalo-1', platform: 'zalo', name: 'Zalo chính' },
    { id: 'claude-abc123', platform: 'claude', name: 'Muse AI', lastActiveAt: 123 },
    { id: 'chatgpt-1', platform: 'chatgpt', name: 'ChatGPT' },
    { id: 'claude-def456', platform: 'claude', name: 'AI công việc' },
  ]);
  assert.deepEqual(migrated.map((account) => [account.id, account.platform, account.name]), [
    ['zalo-1', 'zalo', 'Zalo chính'],
    ['muse-abc123', 'muse', 'Muse AI'],
    ['chatgpt-1', 'chatgpt', 'ChatGPT'],
    ['muse-def456', 'muse', 'AI công việc'],
  ]);
  assert.equal(migrated[1].partitionId, 'claude-abc123');
  assert.equal(migrated[3].partitionId, 'claude-def456');
  assert.equal(migrated[1].lastActiveAt, 123);
  // Migrate lại dữ liệu đã migrate không đổi id/partition.
  assert.deepEqual(sanitizeAccounts(migrated), migrated);
});
