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
};

const AUTH_HOSTS = [
  'accounts.google.com',
  'appleid.apple.com',
  'login.microsoftonline.com',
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

function isValidAccount(account) {
  return Boolean(
    account &&
      typeof account.id === 'string' &&
      /^[a-z0-9-]{3,80}$/.test(account.id) &&
      PLATFORMS[account.platform] &&
      typeof account.name === 'string' &&
      account.name.trim().length > 0 &&
      account.name.trim().length <= 40,
  );
}

function sanitizeAccounts(value) {
  if (!Array.isArray(value)) return defaultAccounts();
  const seen = new Set();
  const accounts = [];
  for (const item of value) {
    if (!isValidAccount(item) || seen.has(item.id)) continue;
    seen.add(item.id);
    accounts.push({
      id: item.id,
      platform: item.platform,
      name: item.name.trim(),
      lastActiveAt: Number.isFinite(item.lastActiveAt) ? item.lastActiveAt : 0,
    });
  }
  return accounts.length ? accounts : defaultAccounts();
}

function parseUnreadCount(title = '', platform = '') {
  const text = String(title).trim();
  const platformLabel = PLATFORMS[platform]?.label;
  const patterns = [
    /^\((\d{1,3})\)\s+(?:Zalo|Telegram|Messenger|Instagram|WhatsApp|Facebook)\b/i,
    /^(?:Zalo|Telegram|Messenger|Instagram|WhatsApp|Facebook)\s*\((\d{1,3})\)\s*$/i,
    /^(\d{1,3})\s+(?:tin nhắn|thông báo|unread|messages?)\b/i,
  ];
  if (platformLabel) {
    patterns.unshift(new RegExp(`^\\((\\d{1,3})\\)\\s+${platformLabel}\\b`, 'i'));
    patterns.unshift(new RegExp(`^${platformLabel}\\s*\\((\\d{1,3})\\)\\s*$`, 'i'));
  }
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

module.exports = {
  PLATFORMS,
  defaultAccounts,
  sanitizeAccounts,
  parseUnreadCount,
  isAllowedHost,
};
