const PLATFORMS = {
  zalo: {
    label: 'Zalo',
    shortLabel: 'Z',
    url: 'https://chat.zalo.me/',
    hosts: ['chat.zalo.me', 'id.zalo.me', 'zalo.me'],
  },
  telegram: {
    label: 'Telegram',
    shortLabel: 'T',
    url: 'https://web.telegram.org/a/',
    hosts: ['web.telegram.org', 'telegram.org', 't.me'],
  },
  instagram: {
    label: 'Instagram',
    shortLabel: 'I',
    url: 'https://www.instagram.com/direct/inbox/',
    hosts: [
      'www.instagram.com',
      'instagram.com',
      'www.facebook.com',
      'facebook.com',
      'accountscenter.facebook.com',
    ],
  },
  whatsapp: {
    label: 'WhatsApp',
    shortLabel: 'W',
    url: 'https://web.whatsapp.com/',
    hosts: ['web.whatsapp.com', 'whatsapp.com', 'api.whatsapp.com'],
  },
  messenger: {
    label: 'Messenger',
    shortLabel: 'M',
    url: 'https://www.messenger.com/',
    hosts: [
      'www.messenger.com',
      'messenger.com',
      'www.facebook.com',
      'facebook.com',
      'm.facebook.com',
      'business.facebook.com',
    ],
  },
  muse: {
    label: 'Muse AI',
    shortLabel: 'M',
    url: 'https://muse.ai/',
    hosts: ['muse.ai', 'www.muse.ai', 'auth.muse.ai', 'auth.meta.com'],
    kind: 'ai',
    notifications: false,
  },
  chatgpt: {
    label: 'ChatGPT',
    shortLabel: 'G',
    url: 'https://chatgpt.com/',
    hosts: ['chatgpt.com', 'www.chatgpt.com', 'chat.openai.com', 'auth.openai.com'],
    kind: 'ai',
    notifications: false,
  },
};

const AUTH_HOSTS = [
  'accounts.google.com',
  'appleid.apple.com',
  'idmsa.apple.com',
  'login.microsoftonline.com',
  'login.live.com',
];

function defaultAccounts() {
  return [
    { id: 'zalo-1', platform: 'zalo', name: 'Zalo 1' },
    { id: 'zalo-2', platform: 'zalo', name: 'Zalo 2' },
    { id: 'zalo-3', platform: 'zalo', name: 'Zalo 3' },
    { id: 'telegram-1', platform: 'telegram', name: 'Telegram' },
    { id: 'messenger-1', platform: 'messenger', name: 'Messenger' },
  ];
}

// 0.8.5 gắn nhầm Muse AI với nền tảng cũ. Chỉ giữ mã cũ ở đây để
// migrate dữ liệu một lần: platform/id hiển thị chuyển sang muse,
// partitionId giữ nguyên mã cũ nên phiên/cookie/dữ liệu web không mất.
const LEGACY_MUSE_PLATFORM = 'claude';

function migratedMuseAccountId(id) {
  return String(id || '').replace(/^claude(?=-|$)/, 'muse');
}

function isValidAccount(account) {
  return Boolean(
    account &&
      typeof account.id === 'string' &&
      /^[a-z0-9-]{3,80}$/.test(account.id) &&
      (PLATFORMS[account.platform] || account.platform === LEGACY_MUSE_PLATFORM) &&
      typeof account.name === 'string' &&
      account.name.trim().length > 0 &&
      account.name.trim().length <= 40 &&
      (account.partitionId === undefined ||
        (typeof account.partitionId === 'string' && /^[a-z0-9-]{3,80}$/.test(account.partitionId))),
  );
}

function sanitizeAccounts(value) {
  if (!Array.isArray(value)) return defaultAccounts();
  const seen = new Set();
  const accounts = [];
  for (const item of value) {
    if (!isValidAccount(item)) continue;
    const legacyMuse = item.platform === LEGACY_MUSE_PLATFORM;
    let id = legacyMuse ? migratedMuseAccountId(item.id) : item.id;
    if (seen.has(id)) {
      if (!legacyMuse) continue;
      let suffix = 2;
      while (seen.has(`${id}-${suffix}`)) suffix += 1;
      id = `${id}-${suffix}`;
    }
    seen.add(id);
    const partitionId = item.partitionId || (legacyMuse && id !== item.id ? item.id : undefined);
    const trimmedName = item.name.trim();
    const name = legacyMuse
      ? trimmedName.replace(/^Muse AI(?=\s+\d+$|$)/, 'Muse AI')
      : trimmedName;
    accounts.push({
      id,
      platform: legacyMuse ? 'muse' : item.platform,
      name,
      lastActiveAt: Number.isFinite(item.lastActiveAt) ? item.lastActiveAt : 0,
      ...(partitionId && partitionId !== id ? { partitionId } : {}),
    });
  }
  return accounts.length ? accounts : defaultAccounts();
}

function accountPartitionId(account) {
  return account?.partitionId || account?.id || '';
}

function parseUnreadCount(title = '', platform = '') {
  // Muse AI/ChatGPT không có khái niệm tin chưa đọc như chat: tiêu đề
  // hội thoại có số trong ngoặc không được biến thành badge/thông báo giả.
  if (PLATFORMS[platform]?.notifications === false) return 0;
  const text = String(title).trim();
  const platformLabel = PLATFORMS[platform]?.label;
  const labels = ['Zalo', 'Telegram', 'Messenger', 'Instagram', 'WhatsApp', 'Facebook'];
  // Messenger/Facebook còn dùng nhãn Facebook trong tiêu đề; các nền tảng
  // khác chỉ nhận nhãn của chính nó để tránh dương tính giả.
  const ownLabels = platformLabel
    ? (['messenger', 'instagram'].includes(platform) ? [platformLabel, 'Facebook'] : [platformLabel])
    : labels;
  const labelPattern = ownLabels.join('|');
  const chatWords = 'Chats?|Đoạn chat|Tin nhắn|Messages?|Inbox|Hộp thư';
  const patterns = [
    // "(3) Messenger", "(1) Chats | Messenger", "(2) Messenger | Chats"
    new RegExp(`^\\((\\d{1,3})\\)\\s*(?:[|•·\\-–—]\\s*)?.*\\b(?:${labelPattern})\\b`, 'i'),
    // "Messenger (3)", "Messenger (3) | Chats", "Chats | Messenger (3)"
    new RegExp(`\\b(?:${labelPattern})\\b[^()]*\\((\\d{1,3})\\)\\s*(?:$|[|•·\\-–—])`, 'i'),
    // "(1) Chats", "Chats (1) | ..." khi tiêu đề không kèm tên nền tảng.
    new RegExp(`^\\((\\d{1,3})\\)\\s+(?:${chatWords})\\b`, 'i'),
    new RegExp(`^(?:${chatWords})\\s*\\((\\d{1,3})\\)\\s*(?:$|[|•·\\-–—])`, 'i'),
    /^(\d{1,3})\s+(?:tin nhắn|thông báo|unread|messages?)\b/i,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) return Math.min(Number(match[1]), 999);
  }
  return 0;
}

function isAllowedHost(platform, hostname = '') {
  const host = hostname.toLowerCase();
  const platformHosts = PLATFORMS[platform]?.hosts || [];
  return [...platformHosts, ...AUTH_HOSTS].some(
    (allowed) => host === allowed || host.endsWith(`.${allowed}`),
  );
}

function platformSupportsNotifications(platform) {
  return PLATFORMS[platform]?.notifications !== false;
}

module.exports = {
  PLATFORMS,
  AUTH_HOSTS,
  defaultAccounts,
  sanitizeAccounts,
  migratedMuseAccountId,
  accountPartitionId,
  parseUnreadCount,
  isAllowedHost,
  platformSupportsNotifications,
};
