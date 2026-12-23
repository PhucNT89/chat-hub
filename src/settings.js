const { clampRailWidth, RAIL_DEFAULT_WIDTH } = require('./layout');

const DEFAULT_SETTINGS = {
  autoClearCacheThresholdBytes: 500 * 1024 * 1024,
  openAtLogin: false,
  showMenuBar: true,
  showMenuBarUnread: true,
  showDockIcon: true,
  showDockUnread: true,
  globalShortcut: 'CommandOrControl+Shift+M',
  askBeforeQuit: false,
  appearance: 'system',
  sidebar: 'expanded',
  sidebarWidth: 252,
  railWidth: RAIL_DEFAULT_WIDTH,
  showAddressBar: false,
  externalLinks: 'browser',
  notifications: {
    enabled: true,
    showContent: true,
    showAvatar: true,
    sound: true,
    storeContent: true,
    retentionDays: 30,
    replyLabel: false,
  },
  privacy: {
    blockTrackers: false,
    hideSponsored: false,
  },
  performance: {
    mode: 'balanced',
    sleepAfterMinutes: 30,
  },
  focus: {
    enabled: false,
    until: 0,
  },
  lock: {
    enabled: false,
    passwordHash: '',
    salt: '',
    autoLockMinutes: 0,
  },
  accountSettings: {},
};

function isPlainObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function mergeSettings(input = {}) {
  const merged = structuredClone(DEFAULT_SETTINGS);
  if (!isPlainObject(input)) return merged;
  for (const [key, value] of Object.entries(input)) {
    if (isPlainObject(merged[key]) && isPlainObject(value)) {
      merged[key] = { ...merged[key], ...value };
    } else if (key in merged) {
      merged[key] = value;
    }
  }
  if (!['system', 'light', 'dark'].includes(merged.appearance)) merged.appearance = 'system';
  if (!['expanded', 'collapsed'].includes(merged.sidebar)) merged.sidebar = 'expanded';
  merged.sidebarWidth = Math.min(420, Math.max(180, Math.round(Number(merged.sidebarWidth) || 252)));
  // Cài đặt cũ 64px (0.7.1) tự nâng lên tối thiểu 83px của 0.7.2.
  merged.railWidth = clampRailWidth(merged.railWidth);
  if (!['browser', 'chrome', 'coccoc', 'edge', 'app'].includes(merged.externalLinks)) merged.externalLinks = 'browser';
  if (!['performance', 'balanced', 'saver'].includes(merged.performance.mode)) {
    merged.performance.mode = 'balanced';
  }
  if (![0, 5, 15, 30, 60].includes(Number(merged.performance.sleepAfterMinutes))) {
    merged.performance.sleepAfterMinutes = 30;
  }
  if (![7, 30, 90, 365].includes(Number(merged.notifications.retentionDays))) {
    merged.notifications.retentionDays = 30;
  }
  for (const key of ['openAtLogin','showMenuBar','showMenuBarUnread','showDockIcon','showDockUnread','askBeforeQuit','showAddressBar']) merged[key] = Boolean(merged[key]);
  for (const key of ['enabled','showContent','showAvatar','sound','storeContent','replyLabel']) merged.notifications[key] = Boolean(merged.notifications[key]);
  for (const key of ['blockTrackers','hideSponsored']) merged.privacy[key] = Boolean(merged.privacy[key]);
  merged.focus.enabled = Boolean(merged.focus.enabled);
  merged.focus.until = Math.max(0, Number(merged.focus.until) || 0);
  merged.lock.enabled = Boolean(merged.lock.enabled && merged.lock.passwordHash && merged.lock.salt);
  if (![0,5,15,30,60].includes(Number(merged.lock.autoLockMinutes))) merged.lock.autoLockMinutes = 0;
  if (!isPlainObject(merged.accountSettings)) merged.accountSettings = {};
  return merged;
}

function accountSetting(settings, accountId) {
  return {
    notifications: true,
    showContent: true,
    blockTrackers: null,
    hideSponsored: null,
    sleepExempt: false,
    ...(settings.accountSettings?.[accountId] || {}),
  };
}

const TRACKER_SUFFIXES = [
  'doubleclick.net',
  'googletagmanager.com',
  'google-analytics.com',
  'analytics.google.com',
  'connect.facebook.net',
  'ads.facebook.com',
  'ads-twitter.com',
  'analytics.twitter.com',
  'bat.bing.com',
  'clarity.ms',
  'hotjar.com',
  'fullstory.com',
  'segment.io',
  'mixpanel.com',
  'amplitude.com',
  'scorecardresearch.com',
  'quantserve.com',
  'criteo.com',
  'taboola.com',
  'outbrain.com',
];

function isTrackerHost(hostname = '') {
  const host = String(hostname).toLowerCase();
  return TRACKER_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
}

function needsReply(text = '') {
  const normalized = String(text).toLowerCase();
  return /(\?|trả lời|phản hồi|cho (anh|em|mình) biết|được không|ok không|khi nào|bao giờ|gửi giúp|xác nhận|chốt|deadline|gấp|please reply|let me know|can you|could you)/i.test(normalized);
}

module.exports = {
  DEFAULT_SETTINGS,
  mergeSettings,
  accountSetting,
  isTrackerHost,
  needsReply,
};
