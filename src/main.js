const {
  app,
  BrowserWindow,
  WebContentsView,
  Menu,
  Notification,
  clipboard,
  desktopCapturer,
  dialog,
  ipcMain,
  Tray,
  globalShortcut,
  nativeImage,
  nativeTheme,
  net,
  powerMonitor,
  session,
  shell,
  systemPreferences,
} = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {
  PLATFORMS,
  defaultAccounts,
  sanitizeAccounts,
  parseUnreadCount,
  isAllowedHost,
} = require('./accounts');
const { measureDirectory, formatBytes } = require('./storage');
const {
  DEFAULT_SETTINGS,
  mergeSettings,
  accountSetting,
  isTrackerHost,
  needsReply,
} = require('./settings');

// Rail icon co giãn 83–220px (0.7.2), mặc định 83px: không còn cột
// tài khoản rộng, phần còn lại của cửa sổ dành cho vùng chat.
const { clampRailWidth, trafficLightPosition } = require('./layout');
const {
  shouldKeepBackgroundAccountAwake,
  shouldAutoSleepAccount,
  shouldLoadBackgroundAccount,
  backgroundThrottlingForAccount,
  withTimeout,
} = require('./background-policy');
const ACCOUNT_MENU_WIDTH = 232;
const FIND_BAR_HEIGHT = 56;
const ADDRESS_BAR_HEIGHT = 46;
let mainWindow;
let accounts = [];
let activeAccountId = null;
const views = new Map();
const unreadCounts = new Map();
const lastWebNotificationAt = new Map();
const unreadFallbackTimers = new Map();
const activeNativeNotifications = new Set();
const configuredSessions = new Set();
let settingsOpen = false;
let accountDialogOpen = false;
let inboxOpen = false;
let accountMenuOpen = false;
let findOpen = false;
let previewRailWidth = null;
let appliedTrafficLightX = null;
const layoutStats = { settingsSaves: 0, broadcasts: 0, railPreviews: 0 };
let menuSignature = "";
let traySignature = "";
let accountLoadGeneration = 0;
let appSettings = structuredClone(DEFAULT_SETTINGS);
let tray = null;
let notificationInbox = [];
let activeDownloads = 0;
let locked = false;
let quittingConfirmed = false;
let lastUserActivityAt = Date.now();
const sleepingAccounts = new Set();
const loadedAccounts = new Set();
const isE2E = process.env.CHAT_HUB_E2E === '1';
let testUrls = {};
if (isE2E && process.env.CHAT_HUB_TEST_URLS) {
  try {
    testUrls = JSON.parse(process.env.CHAT_HUB_TEST_URLS);
  } catch {
    testUrls = {};
  }
}

function platformUrl(account) {
  return testUrls[account.platform] || PLATFORMS[account.platform].url;
}

function allowedHost(account, hostname) {
  return (
    isAllowedHost(account.platform, hostname) ||
    (isE2E && ['127.0.0.1', 'localhost'].includes(String(hostname).toLowerCase()))
  );
}

function chromeUserAgent() {
  const chromeVersion = process.versions.chrome || '131.0.0.0';
  const major = chromeVersion.split('.')[0];
  return `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
}

app.setName('Chat Hub');
app.commandLine.appendSwitch('disk-cache-size', String(200 * 1024 * 1024));
app.commandLine.appendSwitch('media-cache-size', String(50 * 1024 * 1024));
app.commandLine.appendSwitch('disable-features', 'Translate,MediaRouter,OptimizationHints,AutofillServerCommunication');
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('disable-domain-reliability');
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=512');
if (process.env.CHAT_HUB_USER_DATA) {
  app.setPath('userData', process.env.CHAT_HUB_USER_DATA);
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
}
app.on('second-instance', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
});

function stateFile() {
  return path.join(app.getPath('userData'), 'accounts.json');
}

function readStateFile(file) {
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  const loadedAccounts = sanitizeAccounts(parsed.accounts);
  return {
    accounts: loadedAccounts,
    activeAccountId: loadedAccounts.some((item) => item.id === parsed.activeAccountId)
      ? parsed.activeAccountId
      : loadedAccounts[0].id,
  };
}

function loadState() {
  const primary = stateFile();
  const backup = `${primary}.bak`;
  for (const file of [primary, backup]) {
    try {
      const loaded = readStateFile(file);
      accounts = loaded.accounts;
      activeAccountId = loaded.activeAccountId;
      if (file === backup) saveState();
      return;
    } catch {
      // Try the backup, then defaults.
    }
  }
  accounts = defaultAccounts();
  activeAccountId = accounts[0].id;
  saveState();
}

function saveState() {
  const destination = stateFile();
  const directory = path.dirname(destination);
  const temporary = `${destination}.tmp`;
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(
    temporary,
    JSON.stringify({ accounts, activeAccountId }, null, 2),
    'utf8',
  );
  fs.renameSync(temporary, destination);
  fs.copyFileSync(destination, `${destination}.bak`);
}

function settingsFile() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function loadSettings() {
  try {
    appSettings = mergeSettings(JSON.parse(fs.readFileSync(settingsFile(), 'utf8')));
  } catch {
    appSettings = structuredClone(DEFAULT_SETTINGS);
  }
}

function saveSettings() {
  layoutStats.settingsSaves += 1;
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  const temporary = `${settingsFile()}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(appSettings, null, 2), 'utf8');
  fs.renameSync(temporary, settingsFile());
}

function railWidth() {
  return previewRailWidth ?? clampRailWidth(appSettings.railWidth);
}

function applyTrafficLightPosition() {
  if (process.platform !== 'darwin' || !mainWindow || mainWindow.isDestroyed()) return;
  const position = trafficLightPosition(railWidth());
  if (position.x === appliedTrafficLightX) return;
  appliedTrafficLightX = position.x;
  mainWindow.setWindowButtonPosition?.(position);
}

function diagnosticsFile() {
  return path.join(app.getPath('userData'), 'diagnostics.log');
}

function logDiagnostic(event, details = {}) {
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    const file = diagnosticsFile();
    if (fs.existsSync(file) && fs.statSync(file).size > 2 * 1024 * 1024) {
      fs.renameSync(file, `${file}.old`);
    }
    fs.appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), event, ...details })}\n`, 'utf8');
  } catch {}
}

function notificationsFile() {
  return path.join(app.getPath('userData'), 'notifications.json');
}

function avatarCacheDirectory() {
  return path.join(app.getPath('userData'), 'notification-avatars');
}

function pruneNotificationInbox() {
  const cutoff = Date.now() - appSettings.notifications.retentionDays * 24 * 60 * 60 * 1000;
  notificationInbox = notificationInbox
    .filter((item) => item.createdAt >= cutoff)
    .slice(0, 1000);
}

function loadNotificationInbox() {
  try {
    const parsed = JSON.parse(fs.readFileSync(notificationsFile(), 'utf8'));
    notificationInbox = Array.isArray(parsed) ? parsed : [];
  } catch {
    notificationInbox = [];
  }
  pruneNotificationInbox();
}

function saveNotificationInbox() {
  pruneNotificationInbox();
  fs.mkdirSync(path.dirname(notificationsFile()), { recursive: true });
  fs.writeFileSync(notificationsFile(), JSON.stringify(notificationInbox, null, 2), 'utf8');
}

function publicState() {
  return {
    accounts: accounts.map((account) => ({
      ...account,
      platformLabel: PLATFORMS[account.platform].label,
      shortLabel: PLATFORMS[account.platform].shortLabel,
      unread: unreadCounts.get(account.id) || 0,
      sleeping: sleepingAccounts.has(account.id),
      loaded: loadedAccounts.has(account.id),
      settings: accountSetting(appSettings, account.id),
    })),
    activeAccountId,
    settingsOpen,
    inboxOpen,
    railWidth: railWidth(),
    trafficLightPosition: trafficLightPosition(railWidth()),
    layoutStats: { ...layoutStats },
    locked,
    settings: appSettings,
    inboxUnread: notificationInbox.filter((item) => !item.read).length,
    inboxVersion: `${notificationInbox[0]?.id || ''}:${notificationInbox.length}:${notificationInbox.filter((item) => !item.read).length}`,
    activeUrl: views.get(activeAccountId)?.webContents?.getURL() || '',
    canGoBack: views.get(activeAccountId)?.webContents?.canGoBack() || false,
    canGoForward: views.get(activeAccountId)?.webContents?.canGoForward() || false,
    totalUnread: [...unreadCounts.values()].reduce((sum, value) => sum + value, 0),
  };
}

function broadcastState() {
  layoutStats.broadcasts += 1;
  const state = publicState();
  if (process.platform === 'darwin') {
    app.setBadgeCount(appSettings.showDockUnread ? state.totalUnread : 0);
  }
  updateTray(state);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('state:changed', state);
  }
  if (app.isReady()) buildMenu();
  return state;
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function toggleMainWindow() {
  if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && mainWindow.isFocused()) {
    mainWindow.hide();
  } else {
    showMainWindow();
  }
}

function updateTray(state = publicState()) {
  if (!app.isReady()) return;
  if (!appSettings.showMenuBar) {
    tray?.destroy();
    tray = null;
    return;
  }
  if (!tray) {
    const iconPath = path.join(__dirname, '..', 'build', 'tray-icon-0.7.2.png');
    const icon = fs.existsSync(iconPath)
      ? nativeImage.createFromPath(iconPath)
      : nativeImage.createEmpty();
    // Icon phẳng đơn sắc: macOS tự hiện trắng trên thanh menu tối,
    // đen trên thanh menu sáng.
    icon.setTemplateImage(true);
    tray = new Tray(icon);
    tray.on('click', toggleMainWindow);
  }
  tray.setToolTip(state.totalUnread ? `Chat Hub — ${state.totalUnread} chưa đọc` : 'Chat Hub');
  tray.setTitle(appSettings.showMenuBarUnread && state.totalUnread ? String(state.totalUnread) : '');
  const nextTraySignature = accounts.map((account) => `${account.id}:${account.name}`).join('|');
  if (nextTraySignature === traySignature) return;
  traySignature = nextTraySignature;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Hiện Chat Hub', click: showMainWindow },
    { label: 'Cài đặt…', click: () => { showMainWindow(); mainWindow?.webContents.send('settings:open'); } },
    { type: 'separator' },
    ...accounts.slice(0, 9).map((account) => ({
      label: account.name,
      click: () => { showMainWindow(); activateAccount(account.id); },
    })),
    { type: 'separator' },
    { label: 'Thoát Chat Hub', click: () => app.quit() },
  ]));
}

function applyPerformanceMode() {
  if (appSettings.performance.mode === 'performance') {
    for (const account of accounts) createAccountView(account);
  } else if (appSettings.performance.mode === 'saver') {
    // Tiết kiệm bộ nhớ vẫn phải giữ tài khoản bật thông báo sống nền,
    // nếu không Messenger sẽ không nhận tin để báo (lỗi 0.7.1).
    for (const account of accounts) {
      if (account.id === activeAccountId) continue;
      if (shouldKeepBackgroundAccountAwake(appSettings, account)) createAccountView(account);
      else sleepAccount(account);
    }
  } else {
    const generation = ++accountLoadGeneration;
    accounts.filter((account) => account.id !== activeAccountId).forEach((account, index) => {
      setTimeout(() => {
        if (generation === accountLoadGeneration && appSettings.performance.mode === 'balanced' && accounts.some((item) => item.id === account.id)) {
          createAccountView(account);
          layoutViews();
          broadcastState();
        }
      }, 350 * (index + 1));
    });
  }
  layoutViews();
}

// Bật lại thông báo cho tài khoản đang ngủ (do Tối ưu ngay hoặc chế độ
// Tiết kiệm trước đó) thì tải nền lại ngay, không chờ anh mở tài khoản.
function wakeNotificationAccounts() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  for (const account of accounts) {
    if (account.id !== activeAccountId && shouldKeepBackgroundAccountAwake(appSettings, account)) {
      createAccountView(account);
    }
  }
  layoutViews();
}

function applyAppSettings(changedKeys = null) {
  const changed = (key) => !changedKeys || changedKeys.includes(key);
  if (changed('appearance')) nativeTheme.themeSource = appSettings.appearance;
  if (changed('openAtLogin') && (process.platform === 'darwin' || process.platform === 'win32')) {
    try {
      app.setLoginItemSettings({ openAtLogin: appSettings.openAtLogin, openAsHidden: true });
    } catch {}
  }
  if (changed('showDockIcon') && process.platform === 'darwin' && app.dock) {
    if (appSettings.showDockIcon) app.dock.show();
    else app.dock.hide();
  }
  if (changed('globalShortcut')) {
    globalShortcut.unregisterAll();
    if (appSettings.globalShortcut) {
      try { globalShortcut.register(appSettings.globalShortcut, toggleMainWindow); } catch {}
    }
  }
  if (changed('showMenuBar') || changed('showMenuBarUnread')) updateTray();
  if (changed('performance')) applyPerformanceMode();
  layoutViews();
}

function focusActive() {
  return appSettings.focus.enabled && (!appSettings.focus.until || appSettings.focus.until > Date.now());
}

async function downloadAvatar(account, iconUrl) {
  if (!iconUrl) return null;
  try {
    if (iconUrl.startsWith('data:image/')) return nativeImage.createFromDataURL(iconUrl);
    const parsed = new URL(iconUrl);
    if (!['https:', 'http:'].includes(parsed.protocol)) return null;
    const hash = crypto.createHash('sha256').update(iconUrl).digest('hex');
    const directory = avatarCacheDirectory();
    fs.mkdirSync(directory, { recursive: true });
    const file = path.join(directory, `${hash}.img`);
    if (!fs.existsSync(file)) {
      const response = await net.fetch(iconUrl, {
        session: session.fromPartition(`persist:chat-hub-${account.id}`),
        useSessionCookies: true,
      });
      if (!response.ok) return null;
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length > 2 * 1024 * 1024) return null;
      fs.writeFileSync(file, buffer);
    }
    const image = nativeImage.createFromPath(file);
    return image.isEmpty() ? null : image;
  } catch {
    return null;
  }
}

function platformNotificationIcon(account, avatar = null) {
  const iconPath = path.join(__dirname, '..', 'build', 'notification-icons', `${account.platform}-0.7.2.png`);
  const platformIcon = nativeImage.createFromPath(iconPath);
  if (platformIcon.isEmpty()) return avatar;
  if (!avatar || avatar.isEmpty()) return platformIcon.resize({ width: 256, height: 256 });

  try {
    const size = 256;
    const badgeSize = 96;
    const base = avatar.resize({ width: size, height: size });
    const badge = platformIcon.resize({ width: badgeSize, height: badgeSize });
    const baseBitmap = Buffer.from(base.getBitmap());
    const badgeBitmap = badge.getBitmap();
    const offsetX = size - badgeSize - 6;
    const offsetY = size - badgeSize - 6;

    for (let y = 0; y < badgeSize; y += 1) {
      for (let x = 0; x < badgeSize; x += 1) {
        const sourceIndex = (y * badgeSize + x) * 4;
        const destinationIndex = ((offsetY + y) * size + offsetX + x) * 4;
        const alpha = badgeBitmap[sourceIndex + 3] / 255;
        if (!alpha) continue;
        for (let channel = 0; channel < 3; channel += 1) {
          baseBitmap[destinationIndex + channel] = Math.round(
            badgeBitmap[sourceIndex + channel] * alpha +
              baseBitmap[destinationIndex + channel] * (1 - alpha),
          );
        }
        baseBitmap[destinationIndex + 3] = 255;
      }
    }
    return nativeImage.createFromBitmap(baseBitmap, { width: size, height: size });
  } catch {
    return platformIcon.resize({ width: 256, height: 256 });
  }
}

function showNativeNotification(options, handlers = {}) {
  const notification = new Notification(options);
  // macOS có thể gỡ thông báo khỏi Trung tâm thông báo nếu object bị GC.
  // Giữ tham chiếu mạnh trong suốt phiên chạy; chỉ bỏ khi người dùng đóng/bấm.
  activeNativeNotifications.add(notification);
  if (activeNativeNotifications.size > 100) {
    const oldest = activeNativeNotifications.values().next().value;
    if (oldest && oldest !== notification) activeNativeNotifications.delete(oldest);
  }
  notification.on('show', (...args) => handlers.onShow?.(...args));
  notification.on('failed', (...args) => {
    activeNativeNotifications.delete(notification);
    handlers.onFailed?.(...args);
  });
  notification.on('click', (...args) => {
    activeNativeNotifications.delete(notification);
    handlers.onClick?.(...args);
  });
  notification.on('close', (...args) => {
    activeNativeNotifications.delete(notification);
    handlers.onClose?.(...args);
  });
  notification.show();
  return notification;
}


function conversationTitleFromNotification(account, title) {
  let value = String(title || '').trim();
  value = value.replace(/^(nhóm|group|cộng đồng|community|kênh|channel)\s*:\s*/i, '').trim();
  if (!value || value === account.name || value === PLATFORMS[account.platform].label) return '';
  return value.slice(0, 200);
}

function notificationTargetUrl(account, payload = {}) {
  const candidates = [];
  const collect = (value, depth = 0) => {
    if (depth > 4 || value == null) return;
    if (typeof value === 'string') {
      if (/^(https?:\/\/|\/)/i.test(value)) candidates.push(value);
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((item) => collect(item, depth + 1));
      return;
    }
    if (typeof value === 'object') {
      for (const [key, item] of Object.entries(value)) {
        if (/^(url|link|href|deepLink|target|path|conversationUrl)$/i.test(key)) collect(item, depth + 1);
        else if (typeof item === 'object') collect(item, depth + 1);
      }
    }
  };
  collect(payload.url);
  collect(payload.data);
  for (const candidate of candidates) {
    try {
      const url = new URL(candidate, platformUrl(account));
      if (isE2E && url.hostname === '127.0.0.1') return url.toString();
      if (['http:', 'https:'].includes(url.protocol) && isAllowedHost(account.platform, url.hostname)) return url.toString();
    } catch {}
  }
  return '';
}

async function clickConversationInView(view, conversationTitle) {
  if (!view || view.webContents.isDestroyed() || !conversationTitle) return false;
  const script = `
    (async () => { try {
      const target = ${JSON.stringify(conversationTitle)};
      const normalize = (value) => String(value || '')
        .normalize('NFD').replace(/[\\u0300-\\u036f]/g, '')
        .replace(/đ/g, 'd').replace(/Đ/g, 'D')
        .toLowerCase().replace(/\\s+/g, ' ').trim();
      const wanted = normalize(target);
      const visible = (element) => {
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return rect.width > 20 && rect.height > 12 && rect.bottom > 0 && rect.top < innerHeight &&
          style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity || 1) > 0;
      };
      const findAndClick = () => {
        const elements = [...document.querySelectorAll('a, button, [role="option"], [role="listitem"], [role="button"], div, li, span')];
        const candidates = [];
        for (const element of elements) {
          if (!visible(element)) continue;
          const rect = element.getBoundingClientRect();
          if (rect.top < 54 && rect.left > innerWidth * 0.42) continue; // tiêu đề cuộc trò chuyện đang mở
          const raw = String(element.innerText || element.textContent || '').trim();
          if (!raw || raw.length > 500) continue;
          const lines = raw.split(/\\n+/).map((line) => normalize(line)).filter(Boolean);
          const text = normalize(raw);
          let score = 0;
          if (lines.includes(wanted)) score = 100;
          else if (lines.some((line) => line.startsWith(wanted))) score = 85;
          else if (text.startsWith(wanted)) score = 75;
          else if (text.includes(wanted)) score = 55;
          if (!score) continue;
          if (rect.left < innerWidth * 0.55) score += 18;
          if (element.matches('a, button, [role="option"], [role="listitem"], [role="button"]')) score += 10;
          score -= Math.min(25, Math.round((rect.width * rect.height) / 30000));
          candidates.push({ element, rect, score });
        }
        candidates.sort((a, b) => b.score - a.score || (a.rect.width * a.rect.height) - (b.rect.width * b.rect.height));
        const best = candidates[0];
        if (!best || best.score < 60) return false;
        const clickable = best.element.closest('a, button, [role="option"], [role="listitem"], [role="button"]') || best.element;
        clickable.scrollIntoView({ block: 'center' });
        for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
          clickable.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
        }
        if (typeof clickable.click === 'function') clickable.click();
        return true;
      };
      if (findAndClick()) return true;
      const search = [...document.querySelectorAll('input[type="search"], input[type="text"], input:not([type]), [contenteditable="true"]')]
        .find((element) => visible(element) && /tìm|tim|search/i.test(
          element.getAttribute('placeholder') || element.getAttribute('aria-label') || element.getAttribute('title') || ''));
      if (!search) return false;
      search.focus();
      if ('value' in search) {
        const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(search), 'value')?.set;
        if (setter) setter.call(search, target); else search.value = target;
      } else {
        search.textContent = target;
      }
      for (const type of ['input', 'change', 'keyup']) {
        search.dispatchEvent(new Event(type, { bubbles: true }));
      }
      await new Promise((resolve) => setTimeout(resolve, 900));
      return findAndClick();
      } catch (error) { return 'ERROR:' + String(error?.message || error); }
    })()
  `;
  try {
    const result = await view.webContents.executeJavaScript(script, true);
    if (typeof result === 'string' && result.startsWith('ERROR:')) {
      logDiagnostic('notification-open-error', { error: result.slice(6) });
      return false;
    }
    if (result !== true) logDiagnostic('notification-open-result', { result: String(result) });
    return Boolean(result);
  } catch (error) {
    logDiagnostic('notification-open-error', { error: String(error?.message || error || '') });
    return false;
  }
}

async function openNotificationItem(item) {
  if (!item) return publicState();
  item.read = true;
  saveNotificationInbox();
  showMainWindow();
  const state = activateAccount(item.accountId);
  const account = accounts.find((entry) => entry.id === item.accountId);
  const view = views.get(item.accountId);
  if (!account || !view) return state;
  const conversationTitle = item.conversationTitle || conversationTitleFromNotification(account, item.title);
  if (item.targetUrl && view.webContents.getURL() !== item.targetUrl) {
    try {
      await view.webContents.loadURL(item.targetUrl);
      logDiagnostic('notification-open', { accountId: account.id, platform: account.platform, method: 'url' });
      return broadcastState();
    } catch {}
  }
  for (const delay of [0, 700, 1800, 3500]) {
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    if (view.webContents.isDestroyed()) break;
    if (await clickConversationInView(view, conversationTitle)) {
      logDiagnostic('notification-open', { accountId: account.id, platform: account.platform, method: 'conversation' });
      break;
    }
  }
  return broadcastState();
}


async function extractUnreadConversation(account) {
  const view = views.get(account.id);
  if (!view || view.webContents.isDestroyed()) return null;
  const script = `(() => {
    const visible = (el) => {
      const r = el.getBoundingClientRect(); const st = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && st.display !== 'none' && st.visibility !== 'hidden';
    };
    const clean = (v) => String(v || '').replace(/\\s+/g, ' ').trim();
    const isTime = (v) => /^(\\d{1,2}:\\d{2}|hôm qua|yesterday|\\d+\\s*(phút|giờ|ngày|tuần|tháng|năm|m|h|d|w)|vừa xong|now)$/i.test(v);
    const selectors = 'a,[role="link"],[role="row"],[role="gridcell"],[role="listitem"],[role="option"],li,[data-testid*="conversation" i],[class*="conversation" i]';
    const candidates = [];
    for (const el of document.querySelectorAll(selectors)) {
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 170 || r.width > 560 || r.height < 42 || r.height > 140) continue;
      if (r.left > innerWidth * 0.58 || r.top < 36) continue;
      const rawLines = String(el.innerText || el.textContent || '').split(/\\n+/).map(clean).filter(Boolean);
      const lines = [...new Set(rawLines)].filter((line) => !isTime(line) && line.length <= 240);
      if (!lines.length) continue;
      const name = lines[0];
      if (/^(messenger|instagram|whatsapp|telegram|zalo|đoạn chat|chats?|tin nhắn|messages?)$/i.test(name)) continue;
      const preview = lines.slice(1).find((line) => line !== name) || '';
      const aria = clean([el.getAttribute('aria-label'), ...[...el.querySelectorAll('[aria-label]')].map((n) => n.getAttribute('aria-label'))].join(' '));
      const cls = String(el.className || '');
      let score = 0;
      if (/chưa đọc|unread/i.test(aria)) score += 100;
      if (/unread/i.test(cls)) score += 80;
      const href = el.href || el.closest('a')?.href || '';
      if (/\\/(t|direct|chat|chats)\\//i.test(href)) score += 25;
      let bold = 0; let blueDot = false;
      for (const node of [el, ...el.querySelectorAll('*')]) {
        const text = clean(node.innerText || node.textContent);
        if ((text === name || text === preview) && Number(getComputedStyle(node).fontWeight) >= 600) bold += 1;
        const nr = node.getBoundingClientRect(); const bg = getComputedStyle(node).backgroundColor;
        if (nr.width >= 6 && nr.width <= 18 && nr.height >= 6 && nr.height <= 18 && /rgb\\((0, 132, 255|0, 102, 255|24, 119, 242)\\)/.test(bg)) blueDot = true;
      }
      if (bold) score += Math.min(45, bold * 18);
      if (blueDot) score += 55;
      score += Math.max(0, 20 - Math.round(r.top / 45));
      if (score < 35) continue;
      const img = el.querySelector('img');
      candidates.push({ name, preview, href, icon: img?.currentSrc || img?.src || '', score, top: r.top });
    }
    candidates.sort((a, b) => b.score - a.score || a.top - b.top);
    return candidates[0] || null;
  })()`;
  try {
    // Trang nền bận/bị throttle có thể treo executeJavaScript; quá 2,5 giây
    // thì bỏ qua phần lấy tên người gửi để banner vẫn hiện đúng lúc.
    const result = await withTimeout(view.webContents.executeJavaScript(script, true), 2500, null);
    if (!result?.name) return null;
    return {
      name: String(result.name).slice(0, 300),
      preview: String(result.preview || '').slice(0, 1000),
      href: String(result.href || '').slice(0, 2000),
      icon: String(result.icon || '').slice(0, 2000),
    };
  } catch {
    return null;
  }
}

async function handleWebNotification(account, payload = {}, source = 'web') {
  lastWebNotificationAt.set(account.id, Date.now());
  const perAccount = accountSetting(appSettings, account.id);
  let rawTitle = String(payload.title || PLATFORMS[account.platform].label).slice(0, 300);
  let rawBody = String(payload.body || '').slice(0, 1000);
  const showContent = appSettings.notifications.showContent && perAccount.showContent;
  const genericTitle = [account.name, PLATFORMS[account.platform].label].includes(rawTitle.trim());
  const genericBody = !rawBody || /^(có tin nhắn mới|tin nhắn mới|new message)$/i.test(rawBody.trim());
  if ((showContent || appSettings.notifications.storeContent) && (genericTitle || genericBody)) {
    const unread = await extractUnreadConversation(account);
    if (unread) {
      if (genericTitle) rawTitle = unread.name;
      if (genericBody && unread.preview) rawBody = unread.preview;
      if (!payload.icon && unread.icon) payload = { ...payload, icon: unread.icon };
      if (!payload.url && unread.href) payload = { ...payload, url: unread.href };
    }
  }
  const title = showContent ? rawTitle : account.name;
  const body = showContent ? rawBody : 'Tin nhắn mới';
  const item = {
    id: crypto.randomUUID(),
    accountId: account.id,
    accountName: account.name,
    platform: account.platform,
    title: appSettings.notifications.storeContent ? rawTitle : account.name,
    body: appSettings.notifications.storeContent ? rawBody : '',
    icon: appSettings.notifications.showAvatar ? String(payload.icon || '').slice(0, 2000) : '',
    conversationTitle: appSettings.notifications.storeContent ? conversationTitleFromNotification(account, rawTitle) : '',
    targetUrl: appSettings.notifications.storeContent ? notificationTargetUrl(account, payload) : '',
    needsReply: appSettings.notifications.replyLabel && needsReply(`${rawTitle} ${rawBody}`),
    read: false,
    createdAt: Date.now(),
  };
  notificationInbox.unshift(item);
  saveNotificationInbox();
  logDiagnostic('notification', { accountId: account.id, platform: account.platform, iconPlatform: account.platform, source });

  const shouldNotify =
    appSettings.notifications.enabled &&
    perAccount.notifications &&
    !focusActive() &&
    !locked &&
    Notification.isSupported();
  if (shouldNotify) {
    const avatar = appSettings.notifications.showAvatar
      ? await Promise.race([
          downloadAvatar(account, payload.icon),
          new Promise((resolve) => setTimeout(() => resolve(null), 1500)),
        ])
      : null;
    const icon = platformNotificationIcon(account, avatar);
    showNativeNotification({
      title,
      subtitle: `${PLATFORMS[account.platform].label} · ${account.name}`,
      body,
      icon: icon || undefined,
      silent: !appSettings.notifications.sound,
    }, {
      onShow: () => logDiagnostic('notification-shown', { accountId: account.id, platform: account.platform, source }),
      onFailed: (_event, error) => logDiagnostic('notification-failed', { accountId: account.id, platform: account.platform, source, error: String(error || '') }),
      onClick: () => {
        openNotificationItem({
          ...item,
          conversationTitle: conversationTitleFromNotification(account, rawTitle),
          targetUrl: notificationTargetUrl(account, payload),
        }).catch(() => {});
      },
    });
  }
  broadcastState();
  return item;
}

function scheduleUnreadFallback(account, previous, next) {
  if (next <= previous) return;
  const windowVisible = mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && !mainWindow.isMinimized();
  if (account.id === activeAccountId && windowVisible && !settingsOpen) return;
  clearTimeout(unreadFallbackTimers.get(account.id));
  const timer = setTimeout(async () => {
    unreadFallbackTimers.delete(account.id);
    if ((unreadCounts.get(account.id) || 0) <= previous) return;
    if (Date.now() - (lastWebNotificationAt.get(account.id) || 0) < 10000) return;
    let unread = null;
    for (const delay of [0, 800, 1600]) {
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
      unread = await extractUnreadConversation(account);
      if (unread) break;
    }
    logDiagnostic('notification-fallback-extract', { accountId: account.id, platform: account.platform, found: Boolean(unread) });
    handleWebNotification(account, {
      title: unread?.name || account.name,
      body: unread?.preview || 'Có tin nhắn mới',
      icon: unread?.icon || '',
      url: unread?.href || '',
      tag: `unread-fallback-${account.id}`,
    }, 'unread-fallback').catch(() => {});
  }, 3000);
  unreadFallbackTimers.set(account.id, timer);
}

function configureSession(account) {
  const partition = `persist:chat-hub-${account.id}`;
  if (configuredSessions.has(partition)) return session.fromPartition(partition);
  configuredSessions.add(partition);

  const accountSession = session.fromPartition(partition);
  accountSession.setUserAgent(chromeUserAgent());
  const allowedPermissions = [
    'notifications',
    'media',
    'clipboard-read',
    'clipboard-sanitized-write',
    'fullscreen',
    'display-capture',
    'pointerLock',
  ];
  accountSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    let allowed = false;
    try {
      const url = new URL(details.requestingUrl || webContents.getURL());
      allowed =
        allowedHost(account, url.hostname) &&
        allowedPermissions.includes(permission) &&
        (permission !== 'notifications' ||
          (appSettings.notifications.enabled && accountSetting(appSettings, account.id).notifications));
    } catch {
      allowed = false;
    }
    callback(allowed);
  });
  accountSession.setPermissionCheckHandler((webContents, permission, requestingOrigin) => {
    try {
      const url = new URL(requestingOrigin || webContents.getURL());
      return (
        allowedHost(account, url.hostname) &&
        allowedPermissions.includes(permission) &&
        (permission !== 'notifications' ||
          (appSettings.notifications.enabled && accountSetting(appSettings, account.id).notifications))
      );
    } catch {
      return false;
    }
  });
  accountSession.webRequest.onBeforeRequest((details, callback) => {
    const perAccount = accountSetting(appSettings, account.id);
    const block = perAccount.blockTrackers ?? appSettings.privacy.blockTrackers;
    let cancel = false;
    if (block) {
      try {
        cancel = isTrackerHost(new URL(details.url).hostname);
      } catch {}
    }
    callback({ cancel });
  });
  accountSession.setDisplayMediaRequestHandler(async (_request, callback) => {
    try {
      const sources = await desktopCapturer.getSources({ types: ['screen'] });
      callback(sources[0] ? { video: sources[0] } : {});
    } catch {
      callback({});
    }
  });

  accountSession.on('will-download', (_event, item) => {
    const downloads = app.getPath('downloads');
    const filename = path.basename(item.getFilename() || 'download');
    const parsed = path.parse(filename);
    let destination = path.join(downloads, filename);
    let counter = 1;
    while (fs.existsSync(destination)) {
      destination = path.join(downloads, `${parsed.name} (${counter})${parsed.ext}`);
      counter += 1;
    }
    activeDownloads += 1;
    item.setSavePath(destination);
    item.once('done', (_doneEvent, state) => {
      activeDownloads = Math.max(0, activeDownloads - 1);
      if (state === 'completed' && Notification.isSupported()) {
        showNativeNotification({
          title: 'Đã tải xong',
          body: path.basename(destination),
        }, { onClick: () => showMainWindow() });
      }
    });
  });

  return accountSession;
}

function layoutViews() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const [width, height] = mainWindow.getContentSize();
  const left = railWidth();
  const top = appSettings.showAddressBar ? ADDRESS_BAR_HEIGHT : 0;
  const windowVisible = mainWindow.isVisible() && !mainWindow.isMinimized();
  for (const [id, view] of views) {
    const visible = windowVisible && !settingsOpen && !accountDialogOpen && !locked && id === activeAccountId;
    const fullWidth = Math.max(320, width - left);
    const fullHeight = Math.max(240, height - top);
    // Tài khoản nền vẫn chạy để nhận tin/thông báo, nhưng không cần giữ
    // bề mặt vẽ lớn như cửa sổ chính. Giới hạn viewport nền giúp giảm
    // bộ nhớ raster/GPU; khi mở lại, layoutViews khôi phục kích thước đầy đủ.
    // Panel trượt (hộp thông báo / menu tài khoản) nằm trong vùng renderer;
    // vùng chat native phải dịch sang phải đúng bề rộng panel để không che panel.
    const inboxPanelWidth = Math.min(430, Math.max(0, width - left - 24));
    const panelOffset = !visible ? 0
      : inboxOpen ? inboxPanelWidth + 24
      : accountMenuOpen ? ACCOUNT_MENU_WIDTH + 20
      : 0;
    const findOffset = visible && findOpen ? FIND_BAR_HEIGHT : 0;
    const bounds = {
      x: left + panelOffset,
      y: top + findOffset,
      width: visible ? Math.max(320, fullWidth - panelOffset) : Math.min(fullWidth, 800),
      height: visible ? Math.max(240, fullHeight - findOffset) : Math.min(fullHeight, 600),
    };
    const current = view.getBounds();
    if (current.x !== bounds.x || current.y !== bounds.y || current.width !== bounds.width || current.height !== bounds.height) {
      view.setBounds(bounds);
    }
    if (view.getVisible() !== visible) view.setVisible(visible);
    if (!view.webContents.isDestroyed()) {
      const viewAccount = accounts.find((item) => item.id === id) || { id };
      view.webContents.setBackgroundThrottling(
        backgroundThrottlingForAccount(appSettings, viewAccount, visible),
      );
      if (typeof view.webContents.setSpellCheckerEnabled === 'function') {
        view.webContents.setSpellCheckerEnabled(visible);
      }
    }
  }
}

function sleepAccount(account) {
  const view = views.get(account.id);
  if (!view || account.id === activeAccountId) return false;
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.contentView.removeChildView(view);
  view.webContents.close();
  views.delete(account.id);
  loadedAccounts.delete(account.id);
  sleepingAccounts.add(account.id);
  logDiagnostic('account-sleep', { accountId: account.id });
  return true;
}

// Ngoại lệ chủ động: anh bấm Tối ưu ngay thì tài khoản nền ngủ kể cả
// đang bật thông báo (trừ Luôn giữ hoạt động); giao diện đã cảnh báo
// tài khoản đang ngủ sẽ không báo tin cho tới khi mở lại.
function optimizeMemoryNow() {
  accountLoadGeneration += 1;
  let slept = 0;
  for (const account of accounts) {
    if (accountSetting(appSettings, account.id).sleepExempt) continue;
    if (sleepAccount(account)) slept += 1;
  }
  layoutViews();
  broadcastState();
  return slept;
}

function maybeSleepInactiveAccounts() {
  let changed = false;
  for (const account of accounts) {
    // shouldAutoSleepAccount loại trừ tài khoản đang bật thông báo:
    // lastActiveAt cũ từ phiên trước không được làm Messenger nền bị
    // hủy view rồi mất thông báo (nguyên nhân gốc của lỗi 0.7.1).
    if (shouldAutoSleepAccount({ settings: appSettings, account, activeAccountId }) && sleepAccount(account)) {
      changed = true;
    }
  }
  if (changed) broadcastState();
}

function activateAccount(id) {
  const account = accounts.find((item) => item.id === id);
  if (!account) return publicState();
  activeAccountId = id;
  account.lastActiveAt = Date.now();
  settingsOpen = false;
  inboxOpen = false;
  accountMenuOpen = false;
  lastUserActivityAt = Date.now();
  sleepingAccounts.delete(id);
  saveState();
  const view = createAccountView(account);
  layoutViews();
  if (view && !view.webContents.isDestroyed()) view.webContents.focus();
  return broadcastState();
}

function updateUnreadFromTitle(account, title, notify = true) {
  const next = parseUnreadCount(title, account.platform);
  const previous = unreadCounts.get(account.id) || 0;
  if (previous === next) return false;
  unreadCounts.set(account.id, next);
  if (notify) scheduleUnreadFallback(account, previous, next);
  broadcastState();
  return true;
}

// Lưới an toàn: page-title-updated có thể bị lỡ khi trang nền bận; kiểm tra
// định kỳ tiêu đề các view đang tải để badge/fallback vẫn kích hoạt.
// scheduleUnreadFallback tự chống trùng bằng lastWebNotificationAt và
// điều kiện tài khoản đang xem, nên poll không gây thông báo trùng.
function pollUnreadTitles() {
  for (const account of accounts) {
    const view = views.get(account.id);
    if (!view || view.webContents.isDestroyed()) continue;
    updateUnreadFromTitle(account, view.webContents.getTitle(), true);
  }
}

function attachViewHandlers(account, view) {
  const { webContents } = view;

  webContents.on('page-title-updated', (_event, title) => {
    updateUnreadFromTitle(account, title, true);
  });

  webContents.on('console-message', (_event, level, message) => { if (level >= 2) logDiagnostic('renderer-console-error', { accountId: account.id, message: String(message).slice(0, 300) }); });
  webContents.on('did-navigate', () => broadcastState());
  webContents.on('did-navigate-in-page', () => broadcastState());
  webContents.on('did-finish-load', () => {
    // Chỉ đồng bộ badge khi tải xong, không báo tin cũ lúc mở app.
    updateUnreadFromTitle(account, webContents.getTitle(), false);
    broadcastState();
  });

  webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      const authHosts = ['accounts.google.com', 'appleid.apple.com', 'login.microsoftonline.com'];
      if (authHosts.includes(parsed.hostname)) {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            parent: mainWindow,
            width: 520,
            height: 720,
            autoHideMenuBar: true,
            webPreferences: {
              partition: `persist:chat-hub-${account.id}`,
              contextIsolation: true,
              nodeIntegration: false,
              sandbox: true,
            },
          },
        };
      }
      if (allowedHost(account, parsed.hostname) || appSettings.externalLinks === 'app') {
        webContents.loadURL(url).catch(() => {});
      } else if (['https:', 'http:', 'mailto:', 'tel:'].includes(parsed.protocol)) {
        shell.openExternal(url);
      }
    } catch {
      // Ignore malformed popup URLs.
    }
    return { action: 'deny' };
  });

  webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3 || validatedURL.startsWith('file:')) return;
    logDiagnostic('load-failed', { accountId: account.id, errorCode });
    const retryUrl = platformUrl(account);
    webContents.loadFile(path.join(__dirname, 'renderer', 'error.html'), {
      query: {
        account: account.name,
        platform: PLATFORMS[account.platform].label,
        retry: retryUrl,
        detail: `${errorDescription} (${errorCode})`,
      },
    }).catch(() => {});
  });

  webContents.on('will-navigate', (event, url) => {
    try {
      const parsed = new URL(url);
      if (!allowedHost(account, parsed.hostname) && appSettings.externalLinks !== 'app') {
        event.preventDefault();
        if (['https:', 'http:', 'mailto:', 'tel:'].includes(parsed.protocol)) {
          shell.openExternal(url);
        }
      }
    } catch {
      event.preventDefault();
    }
  });

  webContents.on('context-menu', (_event, params) => {
    const template = [];
    if (params.misspelledWord) {
      for (const suggestion of params.dictionarySuggestions.slice(0, 5)) {
        template.push({
          label: suggestion,
          click: () => webContents.replaceMisspelling(suggestion),
        });
      }
      if (params.dictionarySuggestions.length) template.push({ type: 'separator' });
    }
    if (params.mediaType === 'image' && params.srcURL) {
      template.push(
        { label: 'Mở ảnh bằng trình duyệt', click: () => shell.openExternal(params.srcURL) },
        { label: 'Sao chép địa chỉ ảnh', click: () => clipboard.writeText(params.srcURL) },
        { type: 'separator' },
      );
    }
    if (params.linkURL) {
      template.push(
        { label: 'Mở liên kết bằng trình duyệt', click: () => shell.openExternal(params.linkURL) },
        { label: 'Sao chép liên kết', click: () => clipboard.writeText(params.linkURL) },
        { type: 'separator' },
      );
    }
    template.push(
      { label: 'Quay lại', enabled: webContents.canGoBack(), click: () => webContents.goBack() },
      { label: 'Tiến tới', enabled: webContents.canGoForward(), click: () => webContents.goForward() },
      { label: 'Tải lại', click: () => webContents.reload() },
      { type: 'separator' },
      { role: 'cut', label: 'Cắt' },
      { role: 'copy', label: 'Sao chép' },
      { role: 'paste', label: 'Dán' },
      { role: 'selectAll', label: 'Chọn tất cả' },
    );
    Menu.buildFromTemplate(template).popup({ window: mainWindow });
  });

  webContents.on('before-input-event', (event, input) => {
    lastUserActivityAt = Date.now();
    if (input.type !== 'keyDown') return;
    const command = process.platform === 'darwin' ? input.meta : input.control;
    if (!command) return;
    if (/^[1-9]$/.test(input.key)) {
      const target = accounts[Number(input.key) - 1];
      if (target) {
        event.preventDefault();
        activateAccount(target.id);
      }
    } else if (input.key.toLowerCase() === 'r') {
      event.preventDefault();
      webContents.reload();
    } else if (input.key === '[' && webContents.canGoBack()) {
      event.preventDefault();
      webContents.goBack();
    } else if (input.key === ']' && webContents.canGoForward()) {
      event.preventDefault();
      webContents.goForward();
    } else if (input.key.toLowerCase() === 'f') {
      event.preventDefault();
      mainWindow?.webContents.send('find:open');
      mainWindow?.webContents.focus();
    } else if (input.key === '=' || input.key === '+') {
      event.preventDefault();
      webContents.setZoomLevel(Math.min(3, webContents.getZoomLevel() + 0.5));
    } else if (input.key === '-') {
      event.preventDefault();
      webContents.setZoomLevel(Math.max(-3, webContents.getZoomLevel() - 0.5));
    } else if (input.key === '0') {
      event.preventDefault();
      webContents.setZoomLevel(0);
    }
  });
}

function createAccountView(account) {
  if (!mainWindow || mainWindow.isDestroyed()) return null;
  const existing = views.get(account.id);
  if (existing && !existing.webContents.isDestroyed()) {
    if (!mainWindow.contentView.children.includes(existing)) {
      mainWindow.contentView.addChildView(existing);
    }
    return existing;
  }
  views.delete(account.id);
  configureSession(account);
  const view = new WebContentsView({
    webPreferences: {
      partition: `persist:chat-hub-${account.id}`,
      preload: path.join(__dirname, 'remote-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: backgroundThrottlingForAccount(appSettings, account, account.id === activeAccountId),
      spellcheck: account.id === activeAccountId,
    },
  });
  view.setBackgroundColor('#ffffff');
  views.set(account.id, view);
  loadedAccounts.add(account.id);
  sleepingAccounts.delete(account.id);
  mainWindow.contentView.addChildView(view);
  attachViewHandlers(account, view);
  view.webContents.loadURL(platformUrl(account)).catch(() => {});
  return view;
}

function createAllViews() {
  const active = accounts.find((account) => account.id === activeAccountId) || accounts[0];
  if (active) createAccountView(active);
  const others = accounts.filter((account) => account.id !== active?.id);
  if (appSettings.performance.mode === 'performance') {
    for (const account of others) createAccountView(account);
  } else if (appSettings.performance.mode === 'balanced') {
    const generation = ++accountLoadGeneration;
    others.forEach((account, index) => {
      setTimeout(() => {
        if (generation === accountLoadGeneration && appSettings.performance.mode === 'balanced' && mainWindow && !mainWindow.isDestroyed() && accounts.some((item) => item.id === account.id)) {
          createAccountView(account);
          layoutViews();
          broadcastState();
        }
      }, 1200 * (index + 1));
    });
  } else {
    // Tiết kiệm bộ nhớ: chỉ tài khoản tắt thông báo mới ngủ ngay từ đầu;
    // tài khoản bật thông báo tải nền (so le nhẹ) để còn nhận tin.
    others.forEach((account, index) => {
      if (shouldLoadBackgroundAccount(appSettings, account)) {
        setTimeout(() => {
          if (appSettings.performance.mode === 'saver' && mainWindow && !mainWindow.isDestroyed() && accounts.some((item) => item.id === account.id)) {
            createAccountView(account);
            layoutViews();
            broadcastState();
          }
        }, 600 * (index + 1));
      } else {
        sleepingAccounts.add(account.id);
      }
    });
  }
  layoutViews();
}

function accountPartition(account) {
  return `persist:chat-hub-${account.id}`;
}

function accountDataDirectory(account) {
  return path.join(app.getPath('userData'), 'Partitions', `chat-hub-${account.id}`);
}

async function measureStorage() {
  const accountRows = await Promise.all(accounts.map(async (account) => {
    const measured = await measureDirectory(accountDataDirectory(account));
    return {
      id: account.id,
      name: account.name,
      platform: account.platform,
      platformLabel: PLATFORMS[account.platform].label,
      shortLabel: PLATFORMS[account.platform].shortLabel,
      lastActiveAt: account.lastActiveAt || 0,
      ...measured,
      dataLabel: formatBytes(measured.dataBytes),
      cacheLabel: formatBytes(measured.cacheBytes),
      totalLabel: formatBytes(measured.totalBytes),
    };
  }));

  const userData = app.getPath('userData');
  const whole = await measureDirectory(userData);
  const accountsTotal = accountRows.reduce(
    (sum, row) => ({
      dataBytes: sum.dataBytes + row.dataBytes,
      cacheBytes: sum.cacheBytes + row.cacheBytes,
      totalBytes: sum.totalBytes + row.totalBytes,
    }),
    { dataBytes: 0, cacheBytes: 0, totalBytes: 0 },
  );
  const appMeasured = {
    dataBytes: Math.max(0, whole.dataBytes - accountsTotal.dataBytes),
    cacheBytes: Math.max(0, whole.cacheBytes - accountsTotal.cacheBytes),
  };
  appMeasured.totalBytes = appMeasured.dataBytes + appMeasured.cacheBytes;

  return {
    measuredAt: Date.now(),
    userDataPath: userData,
    thresholdBytes: appSettings.autoClearCacheThresholdBytes,
    accounts: accountRows,
    app: {
      ...appMeasured,
      dataLabel: formatBytes(appMeasured.dataBytes),
      cacheLabel: formatBytes(appMeasured.cacheBytes),
      totalLabel: formatBytes(appMeasured.totalBytes),
    },
    total: {
      ...whole,
      dataLabel: formatBytes(whole.dataBytes),
      cacheLabel: formatBytes(whole.cacheBytes),
      totalLabel: formatBytes(whole.totalBytes),
    },
  };
}

async function clearAccountCache(account) {
  const accountSession = session.fromPartition(accountPartition(account));
  await accountSession.clearCache();
  if (typeof accountSession.clearCodeCaches === 'function') {
    await accountSession.clearCodeCaches({ urls: [] }).catch(() => {});
  }
  const root = accountDataDirectory(account);
  const cacheDirectories = [
    'Cache',
    'Code Cache',
    'GPUCache',
    'DawnCache',
    'DawnGraphiteCache',
    'DawnWebGPUCache',
    'ShaderCache',
    'GrShaderCache',
    path.join('Service Worker', 'CacheStorage'),
    'blob_storage',
  ];
  await Promise.all(cacheDirectories.map((relative) =>
    fs.promises.rm(path.join(root, relative), { recursive: true, force: true }).catch(() => {}),
  ));
}

async function autoClearCacheIfNeeded() {
  const storage = await measureStorage();
  let cacheBytes = storage.accounts.reduce((sum, row) => sum + row.cacheBytes, 0);
  if (cacheBytes <= appSettings.autoClearCacheThresholdBytes) return [];
  const cleared = [];
  const candidates = [...storage.accounts]
    .filter((row) => row.id !== activeAccountId && row.cacheBytes > 0)
    .sort((a, b) => a.lastActiveAt - b.lastActiveAt);
  for (const row of candidates) {
    if (cacheBytes <= appSettings.autoClearCacheThresholdBytes) break;
    const account = accounts.find((item) => item.id === row.id);
    if (!account) continue;
    await clearAccountCache(account);
    cacheBytes -= row.cacheBytes;
    cleared.push(account.name);
  }
  return cleared;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 980,
    minHeight: 640,
    title: 'Chat Hub',
    backgroundColor: '#111318',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: trafficLightPosition(clampRailWidth(appSettings.railWidth)),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  appliedTrafficLightX = trafficLightPosition(clampRailWidth(appSettings.railWidth)).x;
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.on('resize', layoutViews);
  mainWindow.on('hide', layoutViews);
  mainWindow.on('show', layoutViews);
  mainWindow.on('minimize', layoutViews);
  mainWindow.on('restore', layoutViews);
  mainWindow.on('focus', () => { lastUserActivityAt = Date.now(); });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.once('did-finish-load', () => {
    createAllViews();
    broadcastState();
  });
}

function buildMenu() {
  const nextSignature = `${activeAccountId}|${accounts.map((account) => `${account.id}:${account.name}`).join('|')}`;
  if (nextSignature === menuSignature) return;
  menuSignature = nextSignature;
  const template = [
    {
      label: 'Chat Hub',
      submenu: [
        { role: 'about', label: 'Giới thiệu Chat Hub' },
        {
          label: 'Cài đặt…',
          accelerator: 'CmdOrCtrl+,',
          click: () => mainWindow?.webContents.send('settings:open'),
        },
        { type: 'separator' },
        { role: 'hide', label: 'Ẩn Chat Hub' },
        { role: 'hideOthers', label: 'Ẩn ứng dụng khác' },
        { role: 'unhide', label: 'Hiện tất cả' },
        { type: 'separator' },
        { role: 'quit', label: 'Thoát Chat Hub' },
      ],
    },
    {
      label: 'Tài khoản',
      submenu: [
        ...accounts.slice(0, 9).map((account, index) => ({
          label: account.name,
          accelerator: `CmdOrCtrl+${index + 1}`,
          type: 'radio',
          checked: account.id === activeAccountId,
          click: () => activateAccount(account.id),
        })),
        { type: 'separator' },
        {
          label: 'Tải lại tài khoản hiện tại',
          accelerator: 'CmdOrCtrl+R',
          click: () => views.get(activeAccountId)?.webContents.reload(),
        },
        {
          label: 'Về trang chính của tài khoản',
          click: () => {
            const account = accounts.find((item) => item.id === activeAccountId);
            if (account) views.get(account.id)?.webContents.loadURL(platformUrl(account)).catch(() => {});
          },
        },
      ],
    },
    {
      label: 'Hiển thị',
      submenu: [
        {
          label: 'Tìm trong trang',
          accelerator: 'CmdOrCtrl+F',
          click: () => {
            mainWindow?.webContents.send('find:open');
            mainWindow?.webContents.focus();
          },
        },
        { type: 'separator' },
        {
          label: 'Phóng to nội dung',
          accelerator: 'CmdOrCtrl+Plus',
          click: () => {
            const contents = views.get(activeAccountId)?.webContents;
            if (contents) contents.setZoomLevel(Math.min(3, contents.getZoomLevel() + 0.5));
          },
        },
        {
          label: 'Thu nhỏ nội dung',
          accelerator: 'CmdOrCtrl+-',
          click: () => {
            const contents = views.get(activeAccountId)?.webContents;
            if (contents) contents.setZoomLevel(Math.max(-3, contents.getZoomLevel() - 0.5));
          },
        },
        {
          label: 'Kích thước thật',
          accelerator: 'CmdOrCtrl+0',
          click: () => views.get(activeAccountId)?.webContents.setZoomLevel(0),
        },
      ],
    },
    {
      label: 'Chỉnh sửa',
      submenu: [
        { role: 'undo', label: 'Hoàn tác' },
        { role: 'redo', label: 'Làm lại' },
        { type: 'separator' },
        { role: 'cut', label: 'Cắt' },
        { role: 'copy', label: 'Sao chép' },
        { role: 'paste', label: 'Dán' },
        { role: 'selectAll', label: 'Chọn tất cả' },
      ],
    },
    {
      label: 'Cửa sổ',
      submenu: [
        { role: 'close', label: 'Đóng cửa sổ' },
        { role: 'minimize', label: 'Thu nhỏ' },
        { role: 'zoom', label: 'Phóng to' },
        { role: 'togglefullscreen', label: 'Toàn màn hình' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

ipcMain.on('activity:ping', () => { lastUserActivityAt = Date.now(); });
ipcMain.handle('state:get', () => publicState());

ipcMain.handle('account:activate', (_event, id) => activateAccount(String(id)));

ipcMain.handle('account:add', (_event, input) => {
  const platform = String(input?.platform || '');
  if (!PLATFORMS[platform]) throw new Error('Nền tảng không hợp lệ');
  if (accounts.length >= 20) throw new Error('Tối đa 20 tài khoản');
  const samePlatform = accounts.filter((account) => account.platform === platform).length;
  const name = String(input?.name || '').trim().slice(0, 40) ||
    `${PLATFORMS[platform].label} ${samePlatform + 1}`;
  const account = {
    id: `${platform}-${crypto.randomUUID().slice(0, 8)}`,
    platform,
    name,
    lastActiveAt: Date.now(),
  };
  accounts.push(account);
  unreadCounts.set(account.id, 0);
  saveState();
  createAccountView(account);
  return activateAccount(account.id);
});

ipcMain.handle('account:rename', (_event, input) => {
  const account = accounts.find((item) => item.id === input?.id);
  const name = String(input?.name || '').trim().slice(0, 40);
  if (!account || !name) return publicState();
  account.name = name;
  saveState();
  return broadcastState();
});

ipcMain.handle('account:reorder', (_event, ids) => {
  if (!Array.isArray(ids) || ids.length !== accounts.length) return publicState();
  const byId = new Map(accounts.map((account) => [account.id, account]));
  if (new Set(ids).size !== ids.length || ids.some((id) => !byId.has(String(id)))) return publicState();
  accounts = ids.map((id) => byId.get(String(id)));
  saveState();
  return broadcastState();
});

ipcMain.handle('account:remove', async (_event, id) => {
  const account = accounts.find((item) => item.id === id);
  if (!account) return publicState();
  if (accounts.length === 1) {
    await dialog.showMessageBox(mainWindow, {
      type: 'info',
      message: 'Cần giữ lại ít nhất một tài khoản.',
      buttons: ['Đã hiểu'],
    });
    return publicState();
  }

  const result = await dialog.showMessageBox(mainWindow, {
    type: 'warning',
    message: `Xóa “${account.name}” khỏi Chat Hub?`,
    detail: 'Phiên đăng nhập và dữ liệu web của riêng tài khoản này trên máy sẽ bị xóa. Tài khoản gốc không bị xóa.',
    buttons: ['Hủy', 'Xóa tài khoản'],
    defaultId: 0,
    cancelId: 0,
  });
  if (result.response !== 1) return publicState();

  const view = views.get(account.id);
  if (view) {
    mainWindow.contentView.removeChildView(view);
    view.webContents.close();
    views.delete(account.id);
  }
  const partition = `persist:chat-hub-${account.id}`;
  const accountSession = session.fromPartition(partition);
  await accountSession.clearStorageData();
  await accountSession.clearCache();
  await accountSession.clearAuthCache();
  configuredSessions.delete(partition);
  unreadCounts.delete(account.id);
  accounts = accounts.filter((item) => item.id !== account.id);
  if (activeAccountId === account.id) activeAccountId = accounts[0].id;
  saveState();
  layoutViews();
  return broadcastState();
});

ipcMain.handle('account:reload', () => {
  views.get(activeAccountId)?.webContents.reload();
  return publicState();
});

ipcMain.handle('account:home', () => {
  const account = accounts.find((item) => item.id === activeAccountId);
  if (account) views.get(account.id)?.webContents.loadURL(platformUrl(account)).catch(() => {});
  return publicState();
});

ipcMain.handle('settings:get', () => ({
  settings: appSettings,
  notificationSupported: Notification.isSupported(),
  touchIdAvailable: process.platform === 'darwin' && systemPreferences.canPromptTouchID?.(),
  version: app.getVersion(),
}));

ipcMain.handle('settings:update', (_event, patch) => {
  const previousAvatar = appSettings.notifications.showAvatar;
  const previousStoreContent = appSettings.notifications.storeContent;
  const previousHideSponsored = appSettings.privacy.hideSponsored;
  if (patch?.globalShortcut !== undefined) {
    const shortcut = String(patch.globalShortcut || '');
    if (shortcut && !/(CommandOrControl|Command|Control|Alt|Shift)\+/.test(shortcut)) {
      throw new Error('Phím tắt cần có phím bổ trợ như ⌘, Option hoặc Shift');
    }
    if (shortcut && shortcut !== appSettings.globalShortcut) {
      globalShortcut.unregisterAll();
      let registered = false;
      try { registered = globalShortcut.register(shortcut, toggleMainWindow); } catch {}
      if (!registered) {
        try { globalShortcut.register(appSettings.globalShortcut, toggleMainWindow); } catch {}
        throw new Error('Tổ hợp phím này đang được ứng dụng khác dùng');
      }
      globalShortcut.unregister(shortcut);
    }
  }
  appSettings = mergeSettings({ ...appSettings, ...(patch || {}) });
  if (!appSettings.showMenuBar && !appSettings.showDockIcon) {
    appSettings.showMenuBar = true;
  }
  saveSettings();
  applyAppSettings(Object.keys(patch || {}));
  if (patch?.notifications?.enabled) wakeNotificationAccounts();
  if (previousHideSponsored !== appSettings.privacy.hideSponsored) {
    for (const view of views.values()) view.webContents.reload();
  }
  if (previousStoreContent && !appSettings.notifications.storeContent) {
    notificationInbox = notificationInbox.map((item) => ({ ...item, title: item.accountName, body: '', icon: '' }));
    saveNotificationInbox();
  }
  if (previousAvatar && !appSettings.notifications.showAvatar) {
    fs.rmSync(avatarCacheDirectory(), { recursive: true, force: true });
    notificationInbox = notificationInbox.map((item) => ({ ...item, icon: '' }));
    saveNotificationInbox();
  }
  pruneNotificationInbox();
  saveNotificationInbox();
  logDiagnostic('settings-updated', { keys: Object.keys(patch || {}) });
  return broadcastState();
});

ipcMain.handle('settings:update-account', (_event, input) => {
  const account = accounts.find((item) => item.id === input?.id);
  if (!account) return broadcastState();
  const previousHideSponsored = accountSetting(appSettings, account.id).hideSponsored ?? appSettings.privacy.hideSponsored;
  appSettings.accountSettings[account.id] = {
    ...accountSetting(appSettings, account.id),
    ...(input.patch || {}),
  };
  saveSettings();
  const nextHideSponsored = accountSetting(appSettings, account.id).hideSponsored ?? appSettings.privacy.hideSponsored;
  if (previousHideSponsored !== nextHideSponsored) views.get(account.id)?.webContents.reload();
  if (input.patch?.notifications || input.patch?.sleepExempt) wakeNotificationAccounts();
  layoutViews();
  return broadcastState();
});

ipcMain.handle('remote:settings', (event) => {
  const account = accounts.find((item) => views.get(item.id)?.webContents.id === event.sender.id);
  if (!account) return { hideSponsored: false };
  const perAccount = accountSetting(appSettings, account.id);
  return {
    hideSponsored: perAccount.hideSponsored ?? appSettings.privacy.hideSponsored,
  };
});

ipcMain.on('notification:received', (event, payload) => {
  const account = accounts.find((item) => views.get(item.id)?.webContents.id === event.sender.id);
  if (account) handleWebNotification(account, payload).catch(() => {});
});

ipcMain.handle('notifications:test', async () => {
  if (!Notification.isSupported()) return { ok: false, error: 'unsupported' };
  const account = accounts.find((item) => item.id === activeAccountId) || accounts[0];
  const result = await new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const timer = setTimeout(() => finish({ ok: false, error: 'timeout' }), 5000);
    showNativeNotification({
      title: 'Chat Hub',
      subtitle: account ? `${PLATFORMS[account.platform].label} · ${account.name}` : 'Thông báo thử',
      body: 'Thông báo macOS đang hoạt động.',
      icon: account ? platformNotificationIcon(account) || undefined : undefined,
      silent: !appSettings.notifications.sound,
    }, {
      onShow: () => {
        clearTimeout(timer);
        logDiagnostic('notification-test-shown', {});
        finish({ ok: true });
      },
      onFailed: (_event, error) => {
        clearTimeout(timer);
        logDiagnostic('notification-test-failed', { error: String(error || '') });
        finish({ ok: false, error: String(error || 'failed') });
      },
      onClick: () => showMainWindow(),
    });
  });
  let historyCount = null;
  if (process.platform === 'darwin' && typeof Notification.getHistory === 'function') {
    try {
      historyCount = (await Notification.getHistory()).length;
    } catch {}
  }
  return { ...result, historyCount };
});

ipcMain.handle('notifications:open-system-settings', async () => {
  if (process.platform !== 'darwin') return false;
  await shell.openExternal('x-apple.systempreferences:com.apple.preference.notifications');
  return true;
});

ipcMain.handle('notifications:get', async () => {
  pruneNotificationInbox();
  const avatarMeasured = await measureDirectory(avatarCacheDirectory());
  const inboxBytes = fs.existsSync(notificationsFile()) ? fs.statSync(notificationsFile()).size : 0;
  return {
    items: notificationInbox,
    count: notificationInbox.length,
    avatarCount: fs.existsSync(avatarCacheDirectory())
      ? fs.readdirSync(avatarCacheDirectory()).filter((name) => name.endsWith('.img')).length
      : 0,
    totalBytes: inboxBytes + avatarMeasured.totalBytes,
    totalLabel: formatBytes(inboxBytes + avatarMeasured.totalBytes),
  };
});

ipcMain.handle('notifications:clear', async () => {
  const result = await dialog.showMessageBox(mainWindow, {
    type: 'warning',
    message: 'Xóa toàn bộ hộp thông báo?',
    detail: 'Toàn bộ thông báo đã lưu và ảnh đại diện trong bộ đệm trên máy này sẽ bị xóa.',
    buttons: ['Hủy', 'Xóa toàn bộ'],
    defaultId: 0,
    cancelId: 0,
  });
  if (result.response !== 1) return { cleared: false };
  notificationInbox = [];
  saveNotificationInbox();
  fs.rmSync(avatarCacheDirectory(), { recursive: true, force: true });
  broadcastState();
  return { cleared: true };
});

ipcMain.handle('notifications:open', async (_event, id) => {
  const item = notificationInbox.find((entry) => entry.id === id);
  if (!item) return broadcastState();
  return openNotificationItem(item);
});

ipcMain.handle('notifications:mark-all-read', () => {
  notificationInbox = notificationInbox.map((item) => ({ ...item, read: true }));
  saveNotificationInbox();
  return broadcastState();
});

ipcMain.handle('performance:get', () => {
  const metrics = app.getAppMetrics();
  const workingSetKb = metrics.reduce((sum, metric) => sum + (metric.memory?.workingSetSize || 0), 0);
  return {
    processCount: metrics.length,
    memoryBytes: workingSetKb * 1024,
    memoryLabel: formatBytes(workingSetKb * 1024),
    loadedAccounts: loadedAccounts.size,
    sleepingAccounts: sleepingAccounts.size,
  };
});

ipcMain.handle('performance:optimize', () => {
  const slept = optimizeMemoryNow();
  return { slept };
});

ipcMain.handle('diagnostics:get', () => {
  const logBytes = fs.existsSync(diagnosticsFile()) ? fs.statSync(diagnosticsFile()).size : 0;
  return { logBytes, logLabel: formatBytes(logBytes) };
});

ipcMain.handle('diagnostics:show', () => {
  if (!fs.existsSync(diagnosticsFile())) logDiagnostic('diagnostics-created');
  shell.showItemInFolder(diagnosticsFile());
  return true;
});

ipcMain.handle('diagnostics:export', () => {
  if (!fs.existsSync(diagnosticsFile())) logDiagnostic('diagnostics-created');
  const destination = path.join(
    app.getPath('downloads'),
    `chat-hub-diagnostics-${new Date().toISOString().replace(/[:.]/g, '-')}.log`,
  );
  fs.copyFileSync(diagnosticsFile(), destination);
  shell.showItemInFolder(destination);
  return { path: destination };
});

ipcMain.handle('navigation:go', (_event, input) => {
  const account = accounts.find((item) => item.id === activeAccountId);
  const contents = views.get(activeAccountId)?.webContents;
  if (!account || !contents) return false;
  if (input?.action === 'back' && contents.canGoBack()) contents.goBack();
  else if (input?.action === 'forward' && contents.canGoForward()) contents.goForward();
  else if (input?.action === 'reload') contents.reload();
  else if (input?.action === 'home') contents.loadURL(platformUrl(account)).catch(() => {});
  else if (input?.action === 'url') {
    let url = String(input.url || '').trim();
    if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
    try {
      const parsed = new URL(url);
      if (allowedHost(account, parsed.hostname) || appSettings.externalLinks === 'app') {
        contents.loadURL(url).catch(() => {});
      } else {
        shell.openExternal(url);
      }
    } catch {
      return false;
    }
  }
  return true;
});

function hashPassword(password, salt) {
  return crypto.scryptSync(String(password), salt, 64).toString('hex');
}

ipcMain.handle('lock:set-password', (_event, input) => {
  const password = String(input?.password || '');
  if (password.length < 4) throw new Error('Mật khẩu cần ít nhất 4 ký tự');
  if (appSettings.lock.enabled) {
    const currentHash = hashPassword(input?.currentPassword || '', appSettings.lock.salt);
    if (currentHash !== appSettings.lock.passwordHash) throw new Error('Mật khẩu hiện tại không đúng');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  appSettings.lock = {
    ...appSettings.lock,
    enabled: true,
    salt,
    passwordHash: hashPassword(password, salt),
  };
  saveSettings();
  return broadcastState();
});

ipcMain.handle('lock:disable', (_event, input) => {
  if (appSettings.lock.enabled) {
    const hash = hashPassword(input?.password || '', appSettings.lock.salt);
    if (hash !== appSettings.lock.passwordHash) throw new Error('Mật khẩu không đúng');
  }
  appSettings.lock = { enabled: false, passwordHash: '', salt: '', autoLockMinutes: 0 };
  locked = false;
  saveSettings();
  layoutViews();
  return broadcastState();
});

ipcMain.handle('lock:now', () => {
  if (!appSettings.lock.enabled) return broadcastState();
  locked = true;
  layoutViews();
  return broadcastState();
});

ipcMain.handle('lock:unlock', (_event, input) => {
  const hash = hashPassword(input?.password || '', appSettings.lock.salt);
  if (hash !== appSettings.lock.passwordHash) throw new Error('Mật khẩu không đúng');
  locked = false;
  lastUserActivityAt = Date.now();
  layoutViews();
  views.get(activeAccountId)?.webContents.focus();
  return broadcastState();
});

ipcMain.handle('lock:touch-id', async () => {
  if (process.platform !== 'darwin' || !systemPreferences.canPromptTouchID?.()) {
    throw new Error('Touch ID không khả dụng');
  }
  await systemPreferences.promptTouchID('mở khóa Chat Hub');
  locked = false;
  lastUserActivityAt = Date.now();
  layoutViews();
  return broadcastState();
});

ipcMain.handle('account-dialog:set-open', (_event, open) => {
  accountDialogOpen = Boolean(open);
  if (accountDialogOpen) { inboxOpen = false; accountMenuOpen = false; }
  layoutViews();
  if (!accountDialogOpen && !settingsOpen) views.get(activeAccountId)?.webContents.focus();
  return publicState();
});

ipcMain.handle('inbox:set-open', (_event, open) => {
  inboxOpen = Boolean(open);
  if (inboxOpen) accountMenuOpen = false;
  layoutViews();
  if (!inboxOpen && !settingsOpen && !accountDialogOpen) views.get(activeAccountId)?.webContents.focus();
  return publicState();
});

ipcMain.handle('account-menu:set-open', (_event, open) => {
  accountMenuOpen = Boolean(open);
  if (accountMenuOpen) inboxOpen = false;
  layoutViews();
  return publicState();
});

ipcMain.handle('find:set-open', (_event, open) => {
  findOpen = Boolean(open);
  layoutViews();
  return publicState();
});

ipcMain.handle('settings:set-open', (_event, open) => {
  settingsOpen = Boolean(open);
  if (settingsOpen) { inboxOpen = false; accountMenuOpen = false; }
  layoutViews();
  if (!settingsOpen) views.get(activeAccountId)?.webContents.focus();
  return broadcastState();
});

// Kéo rail: preview chỉ đổi layout native, không lưu settings,
// không broadcast/rerender (bài học nháy viền 0.4.7). Thả chuột mới lưu 1 lần.
ipcMain.on('layout:preview-rail', (_event, width) => {
  const next = clampRailWidth(width);
  if (next === railWidth()) return;
  previewRailWidth = next;
  layoutStats.railPreviews += 1;
  applyTrafficLightPosition();
  layoutViews();
});

ipcMain.handle('layout:set-rail', (_event, width) => {
  previewRailWidth = null;
  appSettings.railWidth = clampRailWidth(width);
  saveSettings();
  applyTrafficLightPosition();
  layoutViews();
  return broadcastState();
});

ipcMain.handle('storage:get', async () => measureStorage());

ipcMain.handle('storage:open-folder', async () => {
  const error = await shell.openPath(app.getPath('userData'));
  return { ok: !error, error };
});

ipcMain.handle('storage:set-threshold', async (_event, thresholdBytes) => {
  const allowed = [500, 1024, 2048, 5120].map((mb) => mb * 1024 * 1024);
  if (!allowed.includes(Number(thresholdBytes))) throw new Error('Ngưỡng không hợp lệ');
  appSettings.autoClearCacheThresholdBytes = Number(thresholdBytes);
  saveSettings();
  const cleared = await autoClearCacheIfNeeded();
  return { storage: await measureStorage(), cleared };
});

ipcMain.handle('storage:clear-cache', async (_event, id) => {
  if (id === 'all') {
    const result = await dialog.showMessageBox(mainWindow, {
      type: 'warning',
      message: 'Xóa bộ đệm của mọi tài khoản?',
      detail: 'Bộ đệm là bản sao ảnh và mã trang để mở nhanh hơn. Xóa bộ đệm không làm mất đăng nhập hay tin nhắn.',
      buttons: ['Hủy', 'Xóa bộ đệm'],
      defaultId: 0,
      cancelId: 0,
    });
    if (result.response !== 1) return { storage: await measureStorage(), cleared: [] };
    for (const account of accounts) await clearAccountCache(account);
    return { storage: await measureStorage(), cleared: accounts.map((account) => account.name) };
  }
  const account = accounts.find((item) => item.id === id);
  if (!account) return { storage: await measureStorage(), cleared: [] };
  await clearAccountCache(account);
  return { storage: await measureStorage(), cleared: [account.name] };
});

ipcMain.handle('storage:clear-data', async (_event, id) => {
  const account = accounts.find((item) => item.id === id);
  if (!account) return { storage: await measureStorage(), cleared: [] };
  const result = await dialog.showMessageBox(mainWindow, {
    type: 'warning',
    message: `Xóa dữ liệu của “${account.name}”?`,
    detail: 'Thao tác này xóa phiên đăng nhập, cookie và dữ liệu trang web lưu trên máy. Anh sẽ cần đăng nhập lại tài khoản này. Tin nhắn trên máy chủ của nền tảng không bị xóa.',
    buttons: ['Hủy', 'Xóa dữ liệu'],
    defaultId: 0,
    cancelId: 0,
  });
  if (result.response !== 1) return { storage: await measureStorage(), cleared: [] };
  const accountSession = session.fromPartition(accountPartition(account));
  await accountSession.clearStorageData();
  await clearAccountCache(account);
  await accountSession.clearAuthCache();
  unreadCounts.set(account.id, 0);
  views.get(account.id)?.webContents.reload();
  broadcastState();
  return { storage: await measureStorage(), cleared: [account.name] };
});

ipcMain.handle('find:search', (_event, input) => {
  const contents = views.get(activeAccountId)?.webContents;
  const text = String(input?.text || '').slice(0, 200);
  if (!contents || contents.isDestroyed()) return false;
  if (!text) {
    contents.stopFindInPage('clearSelection');
    return false;
  }
  contents.findInPage(text, {
    forward: input?.forward !== false,
    findNext: Boolean(input?.findNext),
  });
  return true;
});

ipcMain.handle('find:close', () => {
  const contents = views.get(activeAccountId)?.webContents;
  if (contents && !contents.isDestroyed()) {
    contents.stopFindInPage('clearSelection');
    contents.focus();
  }
  return true;
});

app.whenReady().then(() => {
  if (!hasSingleInstanceLock) return;
  loadState();
  loadSettings();
  loadNotificationInbox();
  locked = Boolean(appSettings.lock.enabled && appSettings.lock.passwordHash);
  for (const account of accounts) unreadCounts.set(account.id, 0);
  buildMenu();
  createWindow();
  applyAppSettings();
  logDiagnostic('app-started', { version: app.getVersion(), accounts: accounts.length });
  setTimeout(() => autoClearCacheIfNeeded().catch(() => {}), 15000);
  let intervalTicks = 0;
  setInterval(() => {
    intervalTicks += 1;
    if (appSettings.focus.enabled && appSettings.focus.until && appSettings.focus.until <= Date.now()) {
      appSettings.focus = { enabled: false, until: 0 };
      saveSettings();
      broadcastState();
    }
    if (intervalTicks % 720 === 0) autoClearCacheIfNeeded().catch(() => {});
    pollUnreadTitles();
    maybeSleepInactiveAccounts();
    if (
      appSettings.lock.enabled &&
      appSettings.lock.autoLockMinutes > 0 &&
      Date.now() - lastUserActivityAt >= appSettings.lock.autoLockMinutes * 60 * 1000 &&
      !locked
    ) {
      locked = true;
      layoutViews();
      broadcastState();
    }
  }, 30 * 1000);
  powerMonitor.on('suspend', () => logDiagnostic('system-suspend'));
  powerMonitor.on('resume', () => {
    logDiagnostic('system-resume');
    layoutViews();
  });
  powerMonitor.on('lock-screen', () => {
    if (appSettings.lock.enabled) {
      locked = true;
      layoutViews();
      broadcastState();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});


app.on('before-quit', async (event) => {
  if (quittingConfirmed) return;
  if (!appSettings.askBeforeQuit && activeDownloads === 0) return;
  event.preventDefault();
  const result = await dialog.showMessageBox(mainWindow, {
    type: 'warning',
    message: activeDownloads > 0 ? 'Chat Hub đang tải file. Thoát ngay?' : 'Thoát Chat Hub?',
    detail: 'Thoát ứng dụng sẽ ngừng báo tin mới cho tới khi anh mở lại.',
    buttons: ['Ở lại', 'Thoát'],
    defaultId: 0,
    cancelId: 0,
  });
  if (result.response === 1) {
    quittingConfirmed = true;
    app.quit();
  }
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  tray?.destroy();
});
