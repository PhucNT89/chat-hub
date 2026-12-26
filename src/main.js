const {
  app,
  BrowserWindow,
  View,
  WebContentsView,
  Menu,
  Notification,
  clipboard,
  ClipboardItem,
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
  migratedMuseAccountId,
  accountPartitionId,
  parseUnreadCount,
  isAllowedHost,
  platformSupportsNotifications,
} = require('./accounts');
const {
  USER_LINK_INTENT_MS,
  ABOUT_BLANK_TIMEOUT_MS,
  EXTERNAL_DEDUPE_MS,
  decideLink,
  decidePopup,
  decideExplicitBrowserOpen,
  createExternalOpenDeduper,
  BUILD_TAG,
  isAppShellUrl,
  createLoginModeTracker,
} = require('./external-links');
const {
  BROWSERS,
  browserById,
  detectBrowsers,
  openWithBrowser,
} = require('./browsers');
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
const { clampRailWidth, trafficLightPosition, computeViewLayout, boundsIntersectWindow, accountViewVisibility, shouldDeferBackgroundWake, desiredAccountLayer, absoluteViewBounds, nativeTransitionNeedsHide } = require('./layout');
const {
  isMac,
  isWindows,
  modifierLabel,
  osLabel,
  chromeUserAgent,
  mainWindowOptions,
  notificationSettingsUrl,
  unreadOverlayBitmap,
} = require('./platform');
const { copyImageFromContext } = require('./copy-image');
const {
  notificationsEnabledForAccount,
  shouldKeepBackgroundAccountAwake,
  shouldAutoSleepAccount,
  shouldLoadBackgroundAccount,
  backgroundThrottlingForAccount,
  withTimeout,
} = require('./background-policy');
const {
  NOTIFICATION_TIMING,
  isReallyViewing,
  cleanPreviewText,
  isGenericContent,
  conversationKey,
  createNotificationGate,
  decideDomPoll,
} = require('./notification-watch');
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
// DOM poll + cổng chống trùng (0.7.4): baseline chữ ký giữ kèm thời
// gian, một cổng duy nhất cho web/fallback/dom-poll, chẩn đoán không
// chứa nội dung tin.
const domWatch = new Map();
const notificationGate = createNotificationGate();
const duplicateSuppressedByAccount = new Map();
const circuitBlockedByAccount = new Map();
// Hàng đợi thử lại khi cầu dao 8/30 giây chặn: tin hợp lệ vượt hạn
// không bị mất, alias cùng hội thoại + nội dung chỉ một mục hàng đợi.
const circuitRetryQueue = new Map();
const lastExtractStatsByAccount = new Map();
const domPollTimers = new Map();
const lastNotificationInfo = new Map();
const activeNativeNotifications = new Set();
const configuredSessions = new Set();
let settingsOpen = false;
let accountDialogOpen = false;
let inboxOpen = false;
let inboxView = null;
let backgroundContainer = null;
let unknownNativeChildrenRemoved = 0;
let inboxViewReady = false;
let accountMenuOpen = false;
let findOpen = false;
let previewRailWidth = null;
let appliedTrafficLightX = null;
const layoutStats = { settingsSaves: 0, broadcasts: 0, railPreviews: 0 };
// Log UI an toàn (0.9.1): chỉ trạng thái native view/bounds/z-order,
// không URL, query, token hay nội dung tin nhắn.
const recentUiLayoutEvents = [];
let lastUiLayoutSignature = '';
let lastUiLayoutLogAt = 0;
let menuSignature = "";
let traySignature = "";
let accountLoadGeneration = 0;
let appSettings = structuredClone(DEFAULT_SETTINGS);
let tray = null;
let notificationInbox = [];
let activeDownloads = 0;
let locked = false;
const pendingBackgroundWake = new Set();
let quittingConfirmed = false;
let explicitQuit = false;
let lastUserActivityAt = Date.now();
const sleepingAccounts = new Set();
const loadedAccounts = new Set();
const isE2E = process.env.CHAT_HUB_E2E === '1';
// E2E có thể mô phỏng giao diện/logic Windows trên máy build Linux
// bằng CHAT_HUB_E2E_PLATFORM=win32; bản thật luôn là process.platform.
const PLATFORM = isE2E && ['darwin', 'win32', 'linux'].includes(process.env.CHAT_HUB_E2E_PLATFORM)
  ? process.env.CHAT_HUB_E2E_PLATFORM
  : process.platform;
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

// --- Mở liên kết (0.7.8) ---
// Handler cũ deny popup link ngoài nên window.open() nhận null và
// trang báo lỗi quyền popup. Nay popup http/https/about:blank luôn
// được tạo cửa sổ con thật cùng partition tài khoản nhưng chưa được
// duyệt hiện thì tuyệt đối không nhìn thấy được: show:false,
// opacity 0, không focus được, không taskbar, trang tự gọi
// focus()/show() cũng bị ẩn lại ngay. Chỉ popup đăng nhập/xác thực,
// popup chức năng của dịch vụ và setting mở trong app mới được duyệt
// hiện (opacity 1 + focusable). Link người dùng bấm trong tin nhắn,
// kể cả facebook.com, mở đúng một tab trình duyệt đã chọn rồi đóng
// cửa sổ con ẩn, không cửa sổ trắng kèm theo, không dự phòng hiện
// cửa sổ Chat Hub khi mở trình duyệt thất bại (báo rõ bằng thông báo).
const externalOpenDeduper = createExternalOpenDeduper();
// Chế độ đăng nhập theo tài khoản (QR-fix-3): xem external-links.js.
const loginModeTracker = createLoginModeTracker();
const loginModeTimers = new Map();
function loginModeActive(account) {
  return loginModeTracker.isActive(account.id);
}
if (isE2E) {
  globalThis.__chatHubSetLoginMode = (accountId, active) => {
    if (active) loginModeTracker.enter(accountId);
    else loginModeTracker.forceExit(accountId);
    return loginModeTracker.isActive(accountId);
  };
  globalThis.__chatHubInjectUnknownNativeChild = () => {
    const { View: NativeView, WebContentsView: NativeWebContentsView } = require('electron');
    const stray = new NativeWebContentsView({ webPreferences: { sandbox: true } });
    stray.setBounds({ x: 0, y: 0, width: 300, height: 860 });
    stray.setVisible(true);
    mainWindow.contentView.addChildView(stray);
    stray.webContents.loadURL('data:text/html,<body style="background:rgb(0,200,120)">stray-telegram</body>');
    layoutViews('e2e-unknown-child');
    return { attached: mainWindow.contentView.children.includes(stray), unknownRemovedTotal: unknownNativeChildrenRemoved };
  };
  globalThis.__chatHubSeedInbox = (count, options = {}) => {
    const account = accounts[0];
    const unread = Number.isFinite(options.unread) ? options.unread : count;
    notificationInbox = Array.from({ length: count }, (_, index) => ({
      id: `e2e-seed-${index}`,
      accountId: account.id,
      accountName: account.name,
      platform: account.platform,
      title: options.long && index === 0
        ? 'Cộng đồng: Trang Trang - Săn sale giảm giá cực dài không được tràn ra ngoài ô thông báo của Chat Hub'
        : options.long && index === 1
          ? `Cộng đồng: ${'VIETNAM-ECOMMERCE-SUMMIT-'.repeat(12)}`
          : `Thông báo kiểm thử ${index + 1}`,
      body: options.long && index < 2
        ? `Nội dung xem trước rất dài ${'không tràn ngang '.repeat(24)}${'x'.repeat(180)}`
        : 'Nội dung kiểm thử',
      conversationTitle: options.long && index === 0 ? 'Back THP' : '',
      createdAt: Date.now() - index * 1000,
      read: index >= unread,
      needsReply: Boolean(options.long && index === 0),
    }));
    saveNotificationInbox();
    broadcastState();
    return notificationInbox.length;
  };
  globalThis.__chatHubContextMenu = async (accountIndex, params, clickLabel = '') => {
    const account = accounts[accountIndex];
    const view = views.get(account?.id);
    if (!account || !view) throw new Error('Không thấy tài khoản/view kiểm thử');
    const template = buildContextMenuTemplate(account, view.webContents, params);
    const labels = template.map((item) => item.label || item.type || item.role || '');
    let clickResult = null;
    if (clickLabel) {
      const item = template.find((entry) => entry.label === clickLabel);
      if (!item) throw new Error(`Không thấy mục menu ${clickLabel}`);
      clickResult = await item.click();
    }
    const clipboardItems = await clipboard.read().catch(() => []);
    const clipboardFormats = clipboardItems.flatMap((item) => item.types || []);
    let clipboardImageSize = { width: 0, height: 0 };
    const imageItem = clipboardItems.find((item) => (item.types || []).some((type) => type.startsWith('image/')));
    if (imageItem) {
      const type = imageItem.types.find((entry) => entry.startsWith('image/'));
      const blob = await imageItem.getType(type).catch(() => null);
      if (blob) {
        const image = nativeImage.createFromBuffer(Buffer.from(await blob.arrayBuffer()));
        if (!image.isEmpty()) clipboardImageSize = image.getSize();
      }
    }
    return {
      labels,
      clickResult,
      clipboardText: await clipboard.readText().catch(() => ''),
      clipboardImageEmpty: !clipboardFormats.some((type) => type.startsWith('image/')),
      clipboardImageSize,
      clipboardFormats,
    };
  };
  globalThis.__chatHubSetClipboardText = async (text) => {
    await clipboard.writeText(String(text || ''));
    return clipboard.readText();
  };
}
// Ý định bấm link <a> do remote-preload báo (chỉ URL đích + cách bấm,
// không nội dung tin), theo webContentsId, để nối cú bấm với popup
// trang mở ngay sau đó kể cả khi URL đích bị trang dựng lại.
const userLinkIntents = new Map();
// Quyết định popup đã tính ở setWindowOpenHandler (nơi duy nhất thấy
// ý định bấm link) chờ did-create-window dùng lại nguyên vẹn, không
// xét lại mất userLink khiến popup chức năng/link nền tảng lệch nhau.
const pendingPopupDecisions = new Map();

function recordUserLinkIntent(contentsId, payload = {}) {
  const url = String(payload.url || '');
  if (!/^https?:\/\//i.test(url) && !/^(mailto|tel):/i.test(url)) return;
  userLinkIntents.set(contentsId, {
    at: Date.now(),
    url,
    target: String(payload.target || ''),
    button: Number(payload.button) || 0,
    modifier: Boolean(payload.modifier),
  });
}

// Popup xuất hiện ngay sau cú bấm link trong cùng webContents là link
// người dùng bấm; dùng một lần rồi xóa để popup chức năng sau đó
// không bị gắn nhầm ý định cũ.
function consumeUserLinkIntent(contentsId) {
  const intent = userLinkIntents.get(contentsId);
  if (!intent) return null;
  userLinkIntents.delete(contentsId);
  return Date.now() - intent.at <= USER_LINK_INTENT_MS ? intent : null;
}

// Điều hướng khung chính chỉ coi là bấm link khi URL đích khớp href
// đã bấm (trang chuyển hướng wrapper sẽ được gỡ ở decideLink), để
// bấm danh sách hội thoại nội bộ không bị đẩy ra trình duyệt.
function matchUserLinkIntent(contentsId, url) {
  const intent = userLinkIntents.get(contentsId);
  if (!intent) return false;
  if (Date.now() - intent.at > USER_LINK_INTENT_MS) {
    userLinkIntents.delete(contentsId);
    return false;
  }
  return intent.url === String(url || '');
}

// Trình duyệt cụ thể đã cài (0.7.7): cache phát hiện, làm mới khi mở
// Cài đặt/đổi lựa chọn/trước khi mở link (TTL ngắn để gỡ trình duyệt
// được nhận ra sớm mà không chạy mdfind liên tục).
let browsersDetected = BROWSERS.map((browser) => ({
  id: browser.id, label: browser.label, installed: false, appPath: '', bundleId: browser.bundleIds[0],
}));
let browsersDetectedAt = 0;
let browsersRefreshPromise = null;
const BROWSERS_CACHE_MS = 15000;
let lastBrowserFallbackNoticeAt = 0;

function e2eBrowsersOverride() {
  if (!isE2E) return null;
  if (globalThis.__chatHubBrowsersInstalled) return globalThis.__chatHubBrowsersInstalled;
  if (process.env.CHAT_HUB_E2E_BROWSERS) {
    try { return JSON.parse(process.env.CHAT_HUB_E2E_BROWSERS); } catch { return null; }
  }
  return null;
}

async function refreshBrowsers(force = false) {
  const override = e2eBrowsersOverride();
  if (override) {
    browsersDetected = BROWSERS.map((browser) => ({
      id: browser.id,
      label: browser.label,
      installed: Boolean(override[browser.id]),
      appPath: override[browser.id] ? `/Applications/${browser.appNames[0]}` : '',
      bundleId: browser.bundleIds[0],
    }));
    browsersDetectedAt = Date.now();
    return browsersDetected;
  }
  if (!force && Date.now() - browsersDetectedAt < BROWSERS_CACHE_MS) return browsersDetected;
  if (browsersRefreshPromise) return browsersRefreshPromise;
  browsersRefreshPromise = (async () => {
    try {
      browsersDetected = (isMac(PLATFORM) || isWindows(PLATFORM))
        ? await detectBrowsers({ platform: PLATFORM })
        : BROWSERS.map((browser) => ({
          id: browser.id, label: browser.label, installed: false, appPath: '', bundleId: browser.bundleIds[0],
        }));
    } catch {
      // Phát hiện lỗi thì giữ cache cũ, không chặn mở link.
    }
    browsersDetectedAt = Date.now();
    browsersRefreshPromise = null;
    return browsersDetected;
  })();
  return browsersRefreshPromise;
}

function detectedBrowser(id) {
  return browsersDetected.find((browser) => browser.id === id) || null;
}

// Nhãn đích mở link cho menu chuột phải theo lựa chọn hiện tại.
function externalBrowserLabel() {
  const browser = browserById(appSettings.externalLinks);
  return browser ? browser.label : 'trình duyệt mặc định';
}

function extraAllowedHosts() {
  return isE2E ? ['127.0.0.1', 'localhost'] : [];
}

function linkDecision(account, url, options = {}) {
  return decideLink({
    url,
    platform: account.platform,
    externalLinks: appSettings.externalLinks,
    extraAllowedHosts: extraAllowedHosts(),
    loginMode: loginModeActive(account),
    ...options,
  });
}

// Mở trình duyệt thất bại hẳn (kể cả dự phòng mặc định): báo rõ bằng
// thông báo macOS, tuyệt đối không hiện cửa sổ Chat Hub trắng thay
// thế như dự phòng cũ (anh báo ở 0.7.7).
let lastLinkFailureNoticeAt = 0;
function notifyLinkOpenFailed() {
  if (Date.now() - lastLinkFailureNoticeAt < 10000) return;
  lastLinkFailureNoticeAt = Date.now();
  if (!Notification.isSupported()) return;
  try {
    new Notification({
      title: 'Chat Hub',
      body: `Không mở được liên kết bằng ${externalBrowserLabel()}. Anh thử bấm lại liên kết nhé.`,
    }).show();
  } catch {}
}

// Log quyết định chỉ gồm host + scheme + action + accountId/platform,
// tuyệt đối không ghi toàn bộ URL/query/token.
const recentLinkDecisions = [];
function logLinkDecision(account, decision, source, extra = {}) {
  // Chỉ host + path (không query/token/nội dung) của đích và trang
  // hiện tại, để lần sau truy được đúng bước trung gian gây lỗi.
  let currentHost = '';
  let currentPath = '';
  try {
    const current = new URL(extra.currentUrl || '');
    currentHost = current.hostname;
    currentPath = current.pathname;
  } catch {}
  const { currentUrl: _omit, ...rest } = extra;
  const entry = {
    accountId: account.id,
    platform: account.platform,
    host: decision.host || '',
    path: decision.path || '',
    currentHost,
    currentPath,
    loginMode: loginModeActive(account),
    buildTag: BUILD_TAG,
    scheme: decision.scheme || '',
    action: decision.action === 'wait-blank' ? 'open-in-app' : decision.action,
    reason: decision.reason || '',
    source,
    ...rest,
  };
  recentLinkDecisions.push({ at: new Date().toISOString(), ...entry });
  if (recentLinkDecisions.length > 50) recentLinkDecisions.splice(0, recentLinkDecisions.length - 50);
  logDiagnostic('link-decision', entry);
}

// Mở ngoài đúng một lần trong cửa sổ dedupe 600ms; có catch + log kết
// quả thay vì lỗi im lặng như trước. http/https mở theo trình duyệt
// đã chọn ở Cài đặt chung (mặc định/Chrome/Cốc Cốc/Edge); mailto/tel
// luôn ứng dụng thư/gọi mặc định. Trình duyệt đã chọn bị gỡ hoặc mở
// lỗi thì tự quay về trình duyệt mặc định + báo rõ, không mất link.
async function openExternalOnce(account, decision, source) {
  if (!externalOpenDeduper.shouldOpen(account.id, decision.url)) {
    logLinkDecision(account, decision, source, { reason: 'duplicate-suppressed' });
    return { opened: false, duplicate: true };
  }
  const logResult = (fields) => logDiagnostic('link-open-external-result', {
    accountId: account.id,
    platform: account.platform,
    host: decision.host || '',
    scheme: decision.scheme || '',
    action: 'open-external',
    source,
    ...fields,
  });
  const chosen = ['http', 'https'].includes(decision.scheme)
    ? browserById(appSettings.externalLinks)
    : null;
  if (chosen) {
    await refreshBrowsers();
    const detected = detectedBrowser(chosen.id);
    if (detected?.installed) {
      try {
        if (isE2E) {
          globalThis.__browserOpens = globalThis.__browserOpens || [];
          globalThis.__browserOpens.push({ browser: chosen.id, url: decision.url });
        } else {
          await openWithBrowser(detected, decision.url, { platform: PLATFORM });
        }
        logResult({ ok: true, browser: chosen.id });
        return { opened: true, duplicate: false, browser: chosen.id };
      } catch (error) {
        logResult({ ok: false, browser: chosen.id, fallback: 'default', error: String(error?.message || error || '').slice(0, 200) });
      }
    } else {
      logResult({ ok: false, browser: chosen.id, fallback: 'default', reason: 'browser-not-installed' });
      if (Date.now() - lastBrowserFallbackNoticeAt > 60000 && Notification.isSupported()) {
        lastBrowserFallbackNoticeAt = Date.now();
        try {
          new Notification({
            title: 'Chat Hub',
            body: `${chosen.label} chưa được cài hoặc đã bị gỡ. Liên kết đã mở bằng trình duyệt mặc định.`,
          }).show();
        } catch {}
      }
    }
    // Dự phòng trình duyệt mặc định ngay bên dưới.
  }
  try {
    await shell.openExternal(decision.url);
    logResult({ ok: true, browser: chosen ? 'default-fallback' : 'default' });
    return { opened: true, duplicate: false, browser: 'default' };
  } catch (error) {
    logResult({
      ok: false,
      browser: chosen ? 'default-fallback' : 'default',
      error: String(error?.message || error || '').slice(0, 200),
    });
    return { opened: false, duplicate: false, error };
  }
}

function showChildWindow(state) {
  const child = state.window;
  if (!child || child.isDestroyed()) return;
  // Duyệt hiện: chỉ từ đây cửa sổ con mới nhìn thấy/focus được.
  state.approved = true;
  state.shown = true;
  try { child.setOpacity(1); } catch {}
  try { child.setFocusable(true); } catch {}
  try { child.setSkipTaskbar(false); } catch {}
  if (state.blankTimer) {
    clearTimeout(state.blankTimer);
    state.blankTimer = null;
  }
  if (state.closeTimer) {
    clearTimeout(state.closeTimer);
    state.closeTimer = null;
  }
  if (state.provisionalTimer) {
    clearTimeout(state.provisionalTimer);
    state.provisionalTimer = null;
  }
  if (!child.isVisible()) {
    if (state.showInactive) child.showInactive();
    else child.show();
  }
  if (!state.showInactive) child.focus();
}

// Đóng cửa sổ con ẩn ngay sau một nhịp rất ngắn: trang vừa gọi
// window.open thấy popup chưa đóng tức thì (không tưởng bị chặn),
// nhưng không giữ cửa sổ rỗng đủ lâu để chớp hiện trên Mac thật
// (0.7.7 giữ 500ms và cửa sổ trắng hiện kèm Chrome).
const CHILD_CLOSE_DELAY_MS = 120;
// Cửa sổ con tạm giữ ẩn qua bước trung gian nền tảng (link-fix-1,
// log redirect.zalo.me -> github.com): nếu quá hạn này mà không
// redirect ra đích cuối, không được duyệt auth/chức năng/setting-app
// thì đóng lặng lẽ, không để cửa sổ vô hình tồn tại mãi.
const PROVISIONAL_CHILD_TIMEOUT_MS = 15000;
function keepChildHidden(state) {
  const child = state.window;
  if (!child || child.isDestroyed() || state.approved) return;
  state.shown = false;
  try { child.setOpacity(0); } catch {}
  try { child.setFocusable(false); } catch {}
  try { child.setSkipTaskbar(true); } catch {}
  child.hide();
}
function closeHiddenChildWindow(state) {
  const child = state.window;
  if (state.blankTimer) {
    clearTimeout(state.blankTimer);
    state.blankTimer = null;
  }
  if (state.provisionalTimer) {
    clearTimeout(state.provisionalTimer);
    state.provisionalTimer = null;
  }
  // Cửa sổ đã duyệt hiện (auth/chức năng/setting-app) thì giữ nguyên;
  // cửa sổ chưa duyệt, kể cả lỡ bị hiện ở bước trung gian, phải ẩn
  // ngay và đóng sau khi mở trình duyệt ngoài (link-fix-1: bản cũ
  // xét state.shown nên cửa sổ trắng redirect.zalo.me không đóng).
  if (!child || child.isDestroyed() || state.approved || state.closeTimer) return;
  keepChildHidden(state);
  state.closeTimer = setTimeout(() => {
    state.closeTimer = null;
    if (!child.isDestroyed() && !state.approved) {
      keepChildHidden(state);
      child.close();
    }
  }, CHILD_CLOSE_DELAY_MS);
  if (typeof state.closeTimer.unref === 'function') state.closeTimer.unref();
}

// Xử lý một điều hướng của cửa sổ con theo quyết định đã tính.
// Trả về true nếu caller phải preventDefault điều hướng gốc (mở
// ngoài, bị chặn, hoặc đã gỡ wrapper sang URL đích khác).
function handleChildDecision(account, state, decision, source) {
  const child = state.window;
  if (!child || child.isDestroyed()) return true;
  // QR-fix-3: popup đã quyết mở trình duyệt ngoài thì điều hướng
  // thật của cửa sổ con (did-start-navigation) không được xét lại
  // thành trong app rồi hiện cửa sổ con.
  if (state.externalHandled && decision.action !== 'wait-blank') return true;
  // popup-initial và did-start-navigation của cùng một điều hướng
  // không phải hai cú bấm: chỉ xử lý một lần trong cửa sổ dedupe.
  if (decision.action === 'open-external') {
    const lastHandledAt = state.lastExternalAt?.get(decision.url) || 0;
    if (Date.now() - lastHandledAt < EXTERNAL_DEDUPE_MS) return true;
    state.lastExternalAt?.set(decision.url, Date.now());
  }
  logLinkDecision(account, decision, source, { currentUrl: decision.currentUrl || '' });

  if (decision.action === 'wait-blank') {
    // about:blank do chính app chuyển về để hủy tải link ngoài thì
    // không đặt hẹn chờ gán location nữa, cửa sổ sẽ đóng ngay khi mở
    // trình duyệt xong.
    if (state.externalHandled) return false;
    // about:blank: giữ cửa sổ ẩn chờ trang gán location; quá hạn mà
    // không điều hướng thì đóng lặng lẽ, không hiện cửa sổ trống.
    if (!state.shown && !state.blankTimer) {
      state.blankTimer = setTimeout(() => {
        state.blankTimer = null;
        logLinkDecision(account, decision, 'about-blank-timeout');
        closeHiddenChildWindow(state);
      }, ABOUT_BLANK_TIMEOUT_MS);
      if (typeof state.blankTimer.unref === 'function') state.blankTimer.unref();
    }
    return false;
  }
  if (state.blankTimer) {
    clearTimeout(state.blankTimer);
    state.blankTimer = null;
  }

  if (decision.action === 'block') {
    closeHiddenChildWindow(state);
    return true;
  }

  if (decision.action === 'open-in-app') {
    if (decision.showChild || state.approved) {
      showChildWindow(state);
    } else {
      // Bước trung gian nền tảng/wrapper chưa rõ đích cuối
      // (platform-popup-in-app/internal, vd redirect.zalo.me):
      // tạm giữ ẩn hoàn toàn chờ redirect, không duyệt hiện vì
      // host trung gian thuộc nền tảng (link-fix-1).
      keepChildHidden(state);
      if (state.provisionalTimer) clearTimeout(state.provisionalTimer);
      state.provisionalTimer = setTimeout(() => {
        state.provisionalTimer = null;
        if (!state.approved && !state.externalHandled) closeHiddenChildWindow(state);
      }, PROVISIONAL_CHILD_TIMEOUT_MS);
      if (typeof state.provisionalTimer.unref === 'function') state.provisionalTimer.unref();
    }
    if (decision.unwrapped && !child.webContents.isDestroyed()) {
      // Đã gỡ wrapper: tải thẳng đích, không kẹt trang cảnh báo.
      child.webContents.loadURL(decision.url).catch(() => {});
      return true;
    }
    return false;
  }

  // open-external: mở đúng một tab trình duyệt đã chọn rồi đóng cửa
  // sổ con ẩn. Cửa sổ con đã hiện (vd popup auth bấm link ngoài) thì
  // giữ nguyên, không phá luồng đăng nhập. Mở thất bại hẳn thì báo rõ
  // bằng thông báo và đóng cửa sổ ẩn, không hiện cửa sổ Chat Hub
  // trắng làm dự phòng như 0.7.7.
  if (state.pendingExternal?.url === decision.url) return true;
  state.externalHandled = true;
  const attempt = (async () => {
    const result = await openExternalOnce(account, decision, source);
    if (child.isDestroyed()) return;
    if (result.opened || result.duplicate) {
      closeHiddenChildWindow(state);
      return;
    }
    logLinkDecision(account, decision, 'open-external-failed');
    notifyLinkOpenFailed();
    closeHiddenChildWindow(state);
  })();
  state.pendingExternal = { url: decision.url, promise: attempt };
  attempt.finally(() => {
    if (state.pendingExternal?.promise === attempt) state.pendingExternal = null;
  });
  return true;
}

// Điều hướng khung chính của view tài khoản (không phải cửa sổ con).
function handleMainDecision(account, contents, decision, source) {
  logLinkDecision(account, decision, source, { currentUrl: decision.currentUrl || '' });
  if (decision.action === 'wait-blank') return false;
  if (decision.action === 'block') return true;
  if (decision.action === 'open-in-app') {
    if (decision.unwrapped) {
      contents.loadURL(decision.url).catch(() => {});
      return true;
    }
    return false;
  }
  // open-external
  (async () => {
    const result = await openExternalOnce(account, decision, source);
    if (!result.opened && !result.duplicate) {
      // Không tải link vào vùng chat thay thế (chiếm mất dịch vụ đang
      // dùng, hiện trình duyệt Chat Hub trái ý anh): báo rõ thất bại.
      logLinkDecision(account, decision, 'open-external-failed');
      notifyLinkOpenFailed();
    }
  })();
  return true;
}

function popupWindowSize(decision, features = '') {
  const read = (name) => {
    const match = new RegExp(`${name}=(\\d+)`).exec(String(features || ''));
    return match ? Number(match[1]) : null;
  };
  const clamp = (value, min, max, fallback) =>
    value ? Math.min(max, Math.max(min, value)) : fallback;
  if (decision.kind === 'auth') {
    return {
      width: clamp(read('width'), 360, 900, 520),
      height: clamp(read('height'), 480, 1100, 720),
    };
  }
  return {
    width: clamp(read('width'), 480, 1600, 1100),
    height: clamp(read('height'), 420, 1200, 800),
  };
}


function notifyCopyImage(notice) {
  if (!Notification.isSupported()) return;
  try {
    new Notification({ title: notice.title || 'Chat Hub', body: notice.body || '' }).show();
  } catch {}
}

// Menu chuột phải dùng chung mọi webview tài khoản/cửa sổ con
// (0.9.0 copy-image-1): ảnh có “Sao chép hình ảnh” thật vào clipboard
// và giữ riêng “Sao chép địa chỉ ảnh”. Trước đây chỉ có địa chỉ nên
// Zalo/Messenger không dán ảnh sang ứng dụng khác được.
function buildContextMenuTemplate(account, contents, params = {}) {
  const template = [];
  if (params.misspelledWord) {
    for (const suggestion of (params.dictionarySuggestions || []).slice(0, 5)) {
      template.push({
        label: suggestion,
        click: () => contents.replaceMisspelling(suggestion),
      });
    }
    if (params.dictionarySuggestions?.length) template.push({ type: 'separator' });
  }
  const explicitBrowserItem = (label, url) => {
    const decision = decideExplicitBrowserOpen({ url, platform: account.platform, loginMode: loginModeActive(account) });
    if (decision.action !== 'open-external') {
      logLinkDecision(account, decision, 'context-menu');
      return null;
    }
    return {
      label,
      click: () => {
        logLinkDecision(account, decision, 'context-menu');
        openExternalOnce(account, decision, 'context-menu');
      },
    };
  };
  if (params.mediaType === 'image' && params.srcURL) {
    template.push({
      label: 'Sao chép hình ảnh',
      click: () => copyImageFromContext({
        account,
        contents,
        params,
        clipboard,
        ClipboardItem,
        nativeImage,
        notify: notifyCopyImage,
        log: logDiagnostic,
      }),
    });
    const item = explicitBrowserItem(`Mở ảnh bằng ${externalBrowserLabel()}`, params.srcURL);
    if (item) template.push(item);
    template.push(
      { label: 'Sao chép địa chỉ ảnh', click: () => clipboard.writeText(params.srcURL) },
      { type: 'separator' },
    );
  }
  if (params.linkURL) {
    const item = explicitBrowserItem(`Mở liên kết bằng ${externalBrowserLabel()}`, params.linkURL);
    if (item) template.push(item);
    template.push(
      { label: 'Sao chép liên kết', click: () => clipboard.writeText(params.linkURL) },
      { type: 'separator' },
    );
  }
  template.push(
    { label: 'Quay lại', enabled: contents.canGoBack(), click: () => contents.goBack() },
    { label: 'Tiến tới', enabled: contents.canGoForward(), click: () => contents.goForward() },
    { label: 'Tải lại', click: () => contents.reload() },
    { type: 'separator' },
    { role: 'cut', label: 'Cắt' },
    { role: 'copy', label: 'Sao chép' },
    { role: 'paste', label: 'Dán' },
    { role: 'selectAll', label: 'Chọn tất cả' },
  );
  return template;
}

// Gắn handler liên kết cho một webContents: view tài khoản hoặc cửa
// sổ con (đệ quy, nên link ngoài từ popup auth vẫn ra trình duyệt).
// childState khác null khi contents thuộc cửa sổ con.
function attachLinkHandlers(account, contents, childState = null) {
  contents.setWindowOpenHandler(({ url, disposition, features, frameName }) => {
    const linkIntent = consumeUserLinkIntent(contents.id);
    const decision = decidePopup({
      url,
      platform: account.platform,
      externalLinks: appSettings.externalLinks,
      extraAllowedHosts: extraAllowedHosts(),
      loginMode: loginModeActive(account),
      disposition,
      features,
      frameName,
      currentUrl: contents.isDestroyed() ? '' : contents.getURL(),
      // Popup ngay sau cú bấm link <a> trong cùng trang là link người
      // dùng bấm trong tin nhắn, kể cả đích facebook.com. Phân biệt
      // bấm đúng href với intent lỏng trang tự dựng đích khác href:
      // trong login-mode chỉ bấm đúng href mới ra trình duyệt
      // (QR-fix-4, chuỗi đồng bộ phiên jr.zaloapp.com).
      userLink: Boolean(linkIntent),
      userLinkExact: Boolean(linkIntent && linkIntent.url === url),
    });
    decision.currentUrl = contents.isDestroyed() ? '' : contents.getURL();
    if (decision.popup === 'deny') {
      logLinkDecision(account, decision, 'popup');
      return { action: 'deny' };
    }
    const queue = pendingPopupDecisions.get(contents.id) || [];
    queue.push({ url, decision, at: Date.now(), userLink: Boolean(linkIntent), userLinkExact: Boolean(linkIntent && linkIntent.url === url) });
    pendingPopupDecisions.set(contents.id, queue);
    const size = popupWindowSize(decision, features);
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        width: size.width,
        height: size.height,
        // Chưa được duyệt hiện thì không nhìn thấy được bằng bất cứ
        // đường nào: ẩn + trong suốt + không focus + không taskbar +
        // không vẽ khi ẩn. Trang tự gọi focus()/show() cũng chỉ hiện
        // một cửa sổ trong suốt rồi bị ẩn lại ngay ở did-create-window.
        show: false,
        opacity: 0,
        focusable: false,
        skipTaskbar: true,
        paintWhenInitiallyHidden: false,
        autoHideMenuBar: true,
        icon: path.join(__dirname, '..', 'build', 'app-logo-0.9.1.png'),
        webPreferences: {
          partition: `persist:chat-hub-${accountPartitionId(account)}`,
          preload: path.join(__dirname, 'remote-preload.js'),
          additionalArguments: [`--chat-hub-platform=${account.platform}`],
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        },
      },
    };
  });

  contents.on('did-create-window', (child, details) => {
    const state = {
      window: child,
      approved: false,
      shown: false,
      externalHandled: false,
      showInactive: details.disposition === 'background-tab',
      blankTimer: null,
      provisionalTimer: null,
      closeTimer: null,
      pendingExternal: null,
      lastExternalAt: new Map(),
      userLink: false,
      userLinkExact: false,
    };
    // Ẩn ngay lập tức và chặn mọi lần hiện/focus chưa được duyệt:
    // Chromium/trang có thể tự show cửa sổ popup foreground-tab trên
    // macOS dù show:false (cửa sổ trắng kèm Chrome ở 0.7.7).
    child.hide();
    const recordChildVisibility = (eventName) => {
      if (!isE2E) return;
      globalThis.__childVisibilityLog = globalThis.__childVisibilityLog || [];
      globalThis.__childVisibilityLog.push({
        event: eventName,
        visible: !child.isDestroyed() && child.isVisible(),
        opacity: child.isDestroyed() ? 0 : child.getOpacity(),
        approved: state.approved,
      });
    };
    recordChildVisibility('created');
    child.on('show', () => {
      recordChildVisibility('show');
      if (!state.approved && !child.isDestroyed()) child.hide();
    });
    child.on('focus', () => {
      recordChildVisibility('focus');
      if (!state.approved && !child.isDestroyed()) {
        child.hide();
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.focus();
      }
    });
    attachLinkHandlers(account, child.webContents, state);
    child.on('closed', () => {
      recordChildVisibility('closed');
      if (state.blankTimer) clearTimeout(state.blankTimer);
      state.blankTimer = null;
      if (state.closeTimer) clearTimeout(state.closeTimer);
      state.closeTimer = null;
      if (state.provisionalTimer) clearTimeout(state.provisionalTimer);
      state.provisionalTimer = null;
    });
    const queue = pendingPopupDecisions.get(contents.id) || [];
    const pendingIndex = queue.findIndex((item) => item.url === details.url);
    const pending = pendingIndex >= 0 ? queue.splice(pendingIndex, 1)[0] : queue.shift();
    if (queue.length) pendingPopupDecisions.set(contents.id, queue);
    else pendingPopupDecisions.delete(contents.id);
    state.userLink = Boolean(pending?.userLink);
    state.userLinkExact = Boolean(pending?.userLinkExact);
    const decision = pending?.decision || linkDecision(account, details.url, {
      context: 'popup',
      features: details.features || '',
      frameName: details.frameName || '',
    });
    const prevent = handleChildDecision(account, state, decision, 'popup-initial');
    if (prevent && !child.isDestroyed() && !child.webContents.isDestroyed()) {
      // Điều hướng gốc của cửa sổ con (link ngoài/wrapper) không cần
      // tải trong app; chuyển về about:blank để hủy tải, không kẹt
      // trang cảnh báo. Không dùng webContents.stop(): E2E Electron
      // cho thấy stop() trên cửa sổ con mở từ WebContentsView làm
      // chết app. Cửa sổ vẫn trong suốt/ẩn trong lúc này.
      child.webContents.loadURL('about:blank').catch(() => {});
    }
  });

  const onNavigate = (source) => (event, legacyUrl, _isInPlace, legacyIsMainFrame) => {
    const url = legacyUrl || event.url;
    const isMainFrame = legacyIsMainFrame ?? event.isMainFrame;
    if (isMainFrame === false || !url) return;
    const exactUserLink = matchUserLinkIntent(contents.id, url);
    const decision = linkDecision(account, url, {
      context: childState ? 'child' : 'main',
      childShown: Boolean(childState?.approved),
      currentUrl: contents.isDestroyed() ? '' : contents.getURL(),
      // Ý định bấm ở popup-initial phải sống qua redirect của cửa
      // sổ con (facebook.com/share/r/... -> /reel/...): intent gốc
      // đã bị tiêu thụ ở setWindowOpenHandler, nếu không giữ trong
      // childState thì bước reel bị xét như điều hướng tự động lạ.
      userLink: exactUserLink || Boolean(childState?.userLink),
      userLinkExact: exactUserLink,
      // will-redirect là redirect máy chủ, không phải cú bấm: trong
      // login-mode/từ trang auth luôn ở lại app (QR-fix-4).
      automatic: source.includes('redirect'),
    });
    decision.currentUrl = contents.isDestroyed() ? '' : contents.getURL();
    const prevent = childState
      ? handleChildDecision(account, childState, decision, source)
      : handleMainDecision(account, contents, decision, source);
    if (prevent) event.preventDefault();
  };
  contents.on('will-navigate', onNavigate(childState ? 'child-will-navigate' : 'will-navigate'));
  contents.on('will-redirect', onNavigate(childState ? 'child-will-redirect' : 'will-redirect'));

  if (childState) {
    // Trang mở about:blank rồi gán location từ cửa sổ cha có thể
    // không bắn will-navigate trong cửa sổ con; did-start-navigation/
    // did-navigate của cửa sổ con còn ẩn là lưới bắt điều hướng đó.
    const onHiddenNavigation = (source) => (event, legacyUrl, _isInPlace, legacyIsMainFrame) => {
      const url = legacyUrl || event.url;
      const isMainFrame = legacyIsMainFrame ?? event.isMainFrame;
      if (isMainFrame === false || childState.shown || !url) return;
      const exactUserLink = matchUserLinkIntent(contents.id, url);
      const decision = linkDecision(account, url, {
        context: 'child',
        childShown: false,
        currentUrl: contents.isDestroyed() ? '' : contents.getURL(),
        userLink: exactUserLink || Boolean(childState.userLink),
        userLinkExact: exactUserLink,
        automatic: true,
      });
      decision.currentUrl = contents.isDestroyed() ? '' : contents.getURL();
      if (decision.action === 'wait-blank') return;
      const prevent = handleChildDecision(account, childState, decision, source);
      if (prevent && !contents.isDestroyed()) contents.loadURL('about:blank').catch(() => {});
    };
    contents.on('did-start-navigation', onHiddenNavigation('child-did-start-navigation'));
    contents.on('did-navigate', onHiddenNavigation('child-did-navigate'));
  }

  contents.on('context-menu', (_event, params) => {
    const template = buildContextMenuTemplate(account, contents, params);
    const menuWindow = childState?.window && !childState.window.isDestroyed()
      ? childState.window
      : mainWindow;
    Menu.buildFromTemplate(template).popup({ window: menuWindow });
  });
}

app.setName('Chat Hub');
if (isWindows(process.platform) && typeof app.setAppUserModelId === 'function') {
  // AppUserModelID ổn định để toast Windows, taskbar và shortcut NSIS
  // thuộc cùng một ứng dụng.
  app.setAppUserModelId('vn.chathub.desktop');
}
app.commandLine.appendSwitch('disk-cache-size', String(200 * 1024 * 1024));
app.commandLine.appendSwitch('media-cache-size', String(50 * 1024 * 1024));
app.commandLine.appendSwitch('disable-features', 'Translate,MediaRouter,OptimizationHints,AutofillServerCommunication,CalculateNativeWinOcclusion');
// View nền bật thông báo được giữ visible nhưng bị view đang xem che.
// Không cho Chromium coi view bị che là trang ẩn/background rồi giảm
// nhịp realtime hoặc ngừng bắn Notification (nghi phạm lỗi 0.7.2).
// Đánh đổi: tốn CPU nền hơn, bù bằng viewport nền tối đa 800x600.
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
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
      : loadedAccounts.some((item) => item.id === migratedMuseAccountId(parsed.activeAccountId))
        ? migratedMuseAccountId(parsed.activeAccountId)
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
      // Ghi lại ngay dạng đã migrate Muse để lần mở sau không còn
      // platform/id cũ trong accounts.json.
      saveState();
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
    let settingsMigrated = false;
    for (const account of accounts) {
      const oldId = account.partitionId;
      if (oldId && oldId !== account.id && appSettings.accountSettings[oldId]) {
        appSettings.accountSettings[account.id] = {
          ...appSettings.accountSettings[oldId],
          ...(appSettings.accountSettings[account.id] || {}),
        };
        delete appSettings.accountSettings[oldId];
        settingsMigrated = true;
      }
    }
    if (settingsMigrated) saveSettings();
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
  if (!isMac(PLATFORM) || !mainWindow || mainWindow.isDestroyed()) return;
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
    notificationInbox = Array.isArray(parsed) ? parsed.map((item) => {
      const account = accounts.find((candidate) => candidate.partitionId && candidate.partitionId === item.accountId);
      if (!account && item.platform !== 'claude') return item;
      return {
        ...item,
        accountId: account?.id || migratedMuseAccountId(item.accountId),
        accountName: item.accountName === 'Muse AI' ? 'Muse AI' : item.accountName,
        platform: 'muse',
        title: item.title === 'Muse AI' ? 'Muse AI' : item.title,
      };
    }) : [];
  } catch {
    notificationInbox = [];
  }
  pruneNotificationInbox();
}

function saveNotificationInbox() {
  try {
    pruneNotificationInbox();
    fs.mkdirSync(path.dirname(notificationsFile()), { recursive: true });
    fs.writeFileSync(notificationsFile(), JSON.stringify(notificationInbox, null, 2), 'utf8');
  } catch (error) {
    // Ghi hộp thư lỗi không được chặn banner; hộp trong bộ nhớ vẫn còn.
    logDiagnostic('notification-inbox-save-failed', { error: String(error?.message || error || '') });
  }
}

function notificationDiagnostics() {
  return accounts.map((account) => {
    const watch = domWatch.get(account.id);
    const last = lastNotificationInfo.get(account.id);
    const view = views.get(account.id);
    return {
      accountId: account.id,
      accountName: account.name,
      platformLabel: PLATFORMS[account.platform].label,
      notificationsEnabled: notificationsEnabledForAccount(appSettings, account.id, account.platform),
      notificationsSupported: platformSupportsNotifications(account.platform),
      loaded: Boolean(view && !view.webContents.isDestroyed()),
      sleeping: sleepingAccounts.has(account.id),
      viewVisible: view ? view.getVisible() : false,
      visibilityState: watch?.visibilityState || '',
      lastPollAt: watch?.lastPollAt || 0,
      unreadDomCount: watch?.unreadDomCount ?? null,
      lastNotificationAt: last?.at || 0,
      lastNotificationSource: last?.source || '',
      duplicateSuppressed: duplicateSuppressedByAccount.get(account.id) || 0,
      circuitBlocked: circuitBlockedByAccount.get(account.id) || 0,
      extractScanned: lastExtractStatsByAccount.get(account.id)?.scanned ?? watch?.extractScanned ?? null,
      extractStyleChecks: lastExtractStatsByAccount.get(account.id)?.styleChecks ?? watch?.extractStyleChecks ?? null,
    };
  });
}

function publicState() {
  return {
    accounts: accounts.map((account) => ({
      ...account,
      platformLabel: PLATFORMS[account.platform].label,
      platformKind: PLATFORMS[account.platform].kind || 'chat',
      notificationsSupported: platformSupportsNotifications(account.platform),
      shortLabel: PLATFORMS[account.platform].shortLabel,
      unread: unreadCounts.get(account.id) || 0,
      sleeping: sleepingAccounts.has(account.id),
      loaded: loadedAccounts.has(account.id),
      webContentsId: views.get(account.id)?.webContents?.id ?? null,
      viewVisible: views.get(account.id)?.getVisible() ?? false,
      viewBounds: views.get(account.id) ? absoluteBoundsOfView(views.get(account.id)) : null,
      viewParent: views.get(account.id) ? viewParentKind(views.get(account.id)) : 'detached',
      viewZIndex: views.get(account.id) ? nativeViewZIndex(views.get(account.id)) : -1,
      settings: accountSetting(appSettings, account.id),
    })),
    activeAccountId,
    settingsOpen,
    inboxOpen,
    inboxPopover: inboxView && !inboxView.webContents.isDestroyed() ? {
      visible: inboxView.getVisible(),
      bounds: inboxView.getBounds(),
      webContentsId: inboxView.webContents.id,
      url: inboxView.webContents.getURL(),
    } : null,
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
    platform: PLATFORM,
    modifierLabel: modifierLabel(PLATFORM),
    browsers: browsersDetected.map(({ id, label, installed }) => ({ id, label, installed })),
    notificationDiagnostics: notificationDiagnostics(),
    uiLayoutEventCount: recentUiLayoutEvents.length,
  };
}

function broadcastState() {
  layoutStats.broadcasts += 1;
  const state = publicState();
  if (isMac(PLATFORM)) {
    app.setBadgeCount(appSettings.showDockUnread ? state.totalUnread : 0);
  }
  if (isWindows(PLATFORM) && mainWindow && !mainWindow.isDestroyed()) {
    try {
      const overlay = appSettings.showDockUnread ? unreadOverlayBitmap(state.totalUnread) : null;
      mainWindow.setOverlayIcon(
        overlay ? nativeImage.createFromBitmap(overlay.buffer, { width: overlay.width, height: overlay.height }) : null,
        overlay ? overlay.description : '',
      );
    } catch {}
  }
  updateTray(state);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('state:changed', state);
  }
  if (inboxView && !inboxView.webContents.isDestroyed() && inboxViewReady) {
    inboxView.webContents.send('state:changed', state);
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
    const iconName = isWindows(PLATFORM) ? 'tray-icon-win-0.9.1.png' : 'tray-icon-0.9.1.png';
    const iconPath = path.join(__dirname, '..', 'build', iconName);
    const icon = fs.existsSync(iconPath)
      ? nativeImage.createFromPath(iconPath)
      : nativeImage.createEmpty();
    if (isMac(PLATFORM)) {
      // Icon phẳng đơn sắc: macOS tự hiện trắng trên thanh menu tối,
      // đen trên thanh menu sáng. Windows dùng icon màu 32x32.
      icon.setTemplateImage(true);
    }
    tray = new Tray(icon);
    tray.on('click', toggleMainWindow);
    tray.on('double-click', showMainWindow);
  }
  tray.setToolTip(state.totalUnread ? `Chat Hub — ${state.totalUnread} chưa đọc` : 'Chat Hub');
  // Số chưa đọc cạnh icon chỉ macOS hỗ trợ; Windows hiện trong tooltip
  // và overlay taskbar.
  if (isMac(PLATFORM)) {
    tray.setTitle(appSettings.showMenuBarUnread && state.totalUnread ? String(state.totalUnread) : '');
  }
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
    { label: 'Thoát Chat Hub', click: () => { explicitQuit = true; app.quit(); } },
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
      if (shouldDeferBackgroundWake({ overlayOpen: isOverlayOpen(), isActive: false })) pendingBackgroundWake.add(account.id);
      else createAccountView(account);
    }
  }
  layoutViews(isOverlayOpen() ? 'wake-deferred-overlay' : 'wake-notification-accounts');
}

function applyAppSettings(changedKeys = null) {
  const changed = (key) => !changedKeys || changedKeys.includes(key);
  if (changed('appearance')) nativeTheme.themeSource = appSettings.appearance;
  if (changed('openAtLogin') && (isMac(process.platform) || isWindows(process.platform))) {
    try {
      app.setLoginItemSettings({
        openAtLogin: appSettings.openAtLogin,
        openAsHidden: isMac(process.platform),
        // Bản portable Windows chạy từ thư mục tạm: đăng ký mở cùng
        // Windows phải trỏ file portable gốc, không phải exe tạm.
        path: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath,
        args: isWindows(process.platform) ? ['--hidden'] : [],
      });
    } catch {}
  }
  if (changed('showDockIcon') && isMac(PLATFORM) && app.dock) {
    if (appSettings.showDockIcon) app.dock.show();
    else app.dock.hide();
  }
  if (changed('showDockIcon') && isWindows(PLATFORM) && mainWindow && !mainWindow.isDestroyed()) {
    try { mainWindow.setSkipTaskbar(!appSettings.showDockIcon); } catch {}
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
        session: session.fromPartition(`persist:chat-hub-${accountPartitionId(account)}`),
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
  const iconPath = path.join(__dirname, '..', 'build', 'notification-icons', `${account.platform}-0.9.1.png`);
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
  inboxOpen = false;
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


// Đọc các hàng cuộc trò chuyện chưa đọc trong DOM. minScore cao cho DOM
// poll (chỉ nhận bằng chứng chưa đọc mạnh: aria unread, chấm xanh, chữ
// đậm) để tránh báo nhầm hàng đã đọc; lấy tên người gửi cho thông báo
// chung chung thì dùng ngưỡng thấp hơn.
async function extractUnreadConversations(account, { minScore = 35, limit = 10, timeoutMs = NOTIFICATION_TIMING.domExtractTimeoutMs } = {}) {
  const view = views.get(account.id);
  if (!view || view.webContents.isDestroyed()) return { items: [], visibilityState: '', scanned: 0, styleChecks: 0 };
  // Quét DOM Messenger nặng phải rẻ (0.7.4): giới hạn ứng viên, lọc
  // hình học trước, chỉ đọc aria/style khi cần, bỏ qua quét con khi
  // bằng chứng chưa đọc đã đủ mạnh (aria/class), và mỗi nút con chỉ
  // getComputedStyle tối đa một lần. scanned/styleChecks trả về để
  // chẩn đoán chứng minh phạm vi quét đã giảm.
  const script = `(() => {
    let scanned = 0; let styleChecks = 0;
    const clean = (v) => String(v || '').replace(/\\s+/g, ' ').trim();
    const isTime = (v) => /^(\\d{1,2}:\\d{2}|hôm qua|yesterday|\\d+\\s*(phút|giờ|ngày|tuần|tháng|năm|m|h|d|w)|vừa xong|now)$/i.test(v);
    const selectors = 'a,[role="link"],[role="row"],[role="gridcell"],[role="listitem"],[role="option"],li,[data-testid*="conversation" i],[class*="conversation" i]';
    const candidates = [];
    const seenElements = new Set();
    for (const el of document.querySelectorAll(selectors)) {
      if (scanned >= 140) break;
      const r = el.getBoundingClientRect();
      if (r.width < 170 || r.width > 560 || r.height < 42 || r.height > 140) continue;
      if (r.left > innerWidth * 0.58 || r.top < 36 || r.bottom < 0 || r.top > innerHeight) continue;
      scanned += 1;
      const rawLines = String(el.innerText || el.textContent || '').split(/\\n+/).map(clean).filter(Boolean);
      const lines = [...new Set(rawLines)].filter((line) => !isTime(line) && line.length <= 240);
      if (!lines.length) continue;
      const name = lines[0];
      if (/^(messenger|instagram|whatsapp|telegram|zalo|đoạn chat|chats?|tin nhắn|messages?)$/i.test(name)) continue;
      // Dòng trạng thái "Tin nhắn chưa đọc:" không phải preview; bỏ
      // qua để lấy nội dung thật ở dòng sau, không có thì preview rỗng
      // (thông báo chung chung theo đợt chưa đọc, không làm khóa).
      const statusLine = /^(tin nhắn chưa đọc|unread messages?|chưa đọc|unread|đang nhập|đang gõ|typing)\s*:?$/i;
      const previewLine = lines.slice(1).find((line) => line !== name && !statusLine.test(line)) || '';
      const preview = previewLine.replace(/^(tin nhắn chưa đọc|unread messages?|chưa đọc|unread)\s*:\s*/i, '').trim();
      const href = el.href || el.closest('a')?.href || '';
      const dedupeKey = name.toLowerCase() + '\\n' + href;
      if (seenElements.has(dedupeKey)) continue;
      seenElements.add(dedupeKey);
      let score = 0;
      const cls = String(el.className || '');
      if (/unread/i.test(cls)) score += 80;
      if (/\\/(t|direct|chat|chats)\\//i.test(href)) score += 25;
      if (score < 100) {
        const ariaParts = [el.getAttribute('aria-label')];
        for (const node of el.querySelectorAll('[aria-label]')) {
          if (ariaParts.length >= 8) break;
          ariaParts.push(node.getAttribute('aria-label'));
        }
        if (/chưa đọc|unread/i.test(clean(ariaParts.join(' ')))) score += 100;
      }
      if (score < 70) {
        // Chỉ khi bằng chứng chưa đủ mới quét nút con tìm chữ đậm/chấm
        // xanh, tối đa 40 nút và style mỗi nút một lần.
        let bold = 0; let blueDot = false; let checked = 0;
        for (const node of el.querySelectorAll('*')) {
          if (checked >= 40) break;
          const nr = node.getBoundingClientRect();
          if (!nr.width || !nr.height) continue;
          const text = clean(node.innerText || node.textContent);
          const smallDot = nr.width >= 6 && nr.width <= 18 && nr.height >= 6 && nr.height <= 18;
          if (text !== name && text !== preview && !smallDot) continue;
          checked += 1; styleChecks += 1;
          const style = getComputedStyle(node);
          if ((text === name || text === preview) && Number(style.fontWeight) >= 600) bold += 1;
          if (smallDot && /rgb\\((0, 132, 255|0, 102, 255|24, 119, 242)\\)/.test(style.backgroundColor)) blueDot = true;
          if (bold >= 3 && blueDot) break;
        }
        if (bold) score += Math.min(45, bold * 18);
        if (blueDot) score += 55;
      }
      score += Math.max(0, 20 - Math.round(r.top / 45));
      if (score < 35) continue;
      const img = el.querySelector('img');
      // Số chưa đọc của CHÍNH hội thoại (khác tổng tài khoản ở tiêu
      // đề): aria "2 tin nhắn chưa đọc" hoặc badge số nhỏ trong hàng.
      let convUnread = null;
      const ariaText = clean([el.getAttribute('aria-label'), ...[...el.querySelectorAll('[aria-label]')].slice(0, 8).map((n) => n.getAttribute('aria-label'))].join(' '));
      const ariaCount = ariaText.match(/(\d+)\s*(tin nhắn chưa đọc|unread messages?|chưa đọc)/i);
      if (ariaCount) convUnread = Number(ariaCount[1]);
      if (convUnread === null) {
        for (const node of el.querySelectorAll('span,div')) {
          const t = clean(node.innerText || node.textContent);
          if (/^\d{1,2}$/.test(t)) {
            const nr = node.getBoundingClientRect();
            if (nr.width >= 12 && nr.width <= 34 && nr.height >= 12 && nr.height <= 34) { convUnread = Number(t); break; }
          }
        }
      }
      const messageId = el.getAttribute('data-message-id') || el.getAttribute('data-mid')
        || el.querySelector('[data-message-id]')?.getAttribute('data-message-id') || '';
      candidates.push({ name, preview, href, icon: img?.currentSrc || img?.src || '', score, top: r.top, messageId, unreadCount: convUnread });
    }
    candidates.sort((a, b) => b.score - a.score || a.top - b.top);
    return { items: candidates, visibilityState: document.visibilityState, scanned, styleChecks };
  })()`;
  try {
    const result = await withTimeout(view.webContents.executeJavaScript(script, true), timeoutMs, null);
    const items = (Array.isArray(result?.items) ? result.items : [])
      .filter((entry) => entry?.name && Number(entry.score || 0) >= minScore)
      .slice(0, limit)
      .map((entry) => ({
        name: String(entry.name).slice(0, 300),
        preview: String(entry.preview || '').slice(0, 1000),
        href: String(entry.href || '').slice(0, 2000),
        icon: String(entry.icon || '').slice(0, 2000),
        score: Number(entry.score || 0),
        top: Number(entry.top || 0),
        messageId: String(entry.messageId || '').slice(0, 200),
        unreadCount: entry.unreadCount === null || entry.unreadCount === undefined ? null : Math.max(0, Number(entry.unreadCount) || 0),
      }));
    return {
      items,
      visibilityState: String(result?.visibilityState || ''),
      scanned: Number(result?.scanned || 0),
      styleChecks: Number(result?.styleChecks || 0),
    };
  } catch {
    return { items: [], visibilityState: '', scanned: 0, styleChecks: 0 };
  }
}

async function extractUnreadConversation(account) {
  const { items } = await extractUnreadConversations(account, {
    minScore: 35,
    limit: 1,
    timeoutMs: NOTIFICATION_TIMING.extractTimeoutMs,
  });
  return items[0] || null;
}

function isViewingAccount(account) {
  return isReallyViewing({
    accountId: account.id,
    activeAccountId,
    windowVisible: Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()),
    windowMinimized: Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isMinimized()),
    windowFocused: Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isFocused()),
    settingsOpen,
    accountDialogOpen,
    locked,
  });
}

async function handleWebNotification(account, payload = {}, source = 'web') {
  if (!platformSupportsNotifications(account.platform)) return null;
  const perAccount = accountSetting(appSettings, account.id);
  let rawTitle = String(payload.title || PLATFORMS[account.platform].label).slice(0, 300);
  let rawBody = String(payload.body || '').slice(0, 1000);
  const showContent = appSettings.notifications.showContent && perAccount.showContent;
  const genericTitle = [account.name, PLATFORMS[account.platform].label].includes(rawTitle.trim());
  const genericBody = isGenericContent(rawBody);
  if ((showContent || appSettings.notifications.storeContent) && (genericTitle || genericBody)) {
    const unread = await extractUnreadConversation(account).catch(() => null);
    if (unread) {
      if (genericTitle) rawTitle = unread.name;
      if (genericBody && unread.preview) rawBody = unread.preview;
      if (!payload.icon && unread.icon) payload = { ...payload, icon: unread.icon };
      if (!payload.url && unread.href) payload = { ...payload, url: unread.href };
    }
  }
  // Cổng chốt theo đợt chưa đọc (0.7.5): mọi nguồn qua cùng một cổng,
  // không đường riêng cho title fallback. Chỉ log nguồn, thread đã
  // băm, số chưa đọc trước/sau và lý do — không ghi nội dung tin.
  const threadHash = crypto.createHash('sha256')
    .update(String(conversationKey({ name: rawTitle, url: notificationTargetUrl(account, payload) || String(payload.url || '') }) || rawTitle))
    .digest('hex').slice(0, 12);
  const gate = notificationGate.checkAndRemember({
    accountId: account.id,
    name: rawTitle,
    body: cleanPreviewText(rawBody) || rawBody,
    url: notificationTargetUrl(account, payload) || String(payload.url || ''),
    source,
    // conversationUnreadCount: của chính hội thoại (badge DOM, có
    // thể null). accountUnreadCount: tổng tài khoản từ tiêu đề.
    conversationUnreadCount: payload.conversationUnreadCount === undefined
      ? null
      : payload.conversationUnreadCount,
    accountUnreadCount: unreadCounts.get(account.id) || 0,
    unreadBefore: payload.unreadBefore === undefined ? null : payload.unreadBefore,
    messageId: payload.messageId || '',
  });
  if (gate.duplicate) {
    duplicateSuppressedByAccount.set(account.id, (duplicateSuppressedByAccount.get(account.id) || 0) + 1);
    if (gate.reason === 'circuit-breaker' && gate.retryKey) {
      circuitBlockedByAccount.set(account.id, (circuitBlockedByAccount.get(account.id) || 0) + 1);
      // Tin hợp lệ vượt cầu dao: xếp hàng thử lại sau cửa sổ, alias
      // cùng hội thoại + nội dung chỉ giữ một mục, tối đa 5 lần thử.
      const queueKey = `${account.id}\n${gate.retryKey}`;
      const attempts = Number(payload.circuitAttempts || 0);
      if (!circuitRetryQueue.has(queueKey) && attempts < 5) {
        const timer = setTimeout(() => {
          circuitRetryQueue.delete(queueKey);
          handleWebNotification(account, { ...payload, circuitAttempts: attempts + 1 }, source).catch(() => {});
        }, gate.retryAfterMs || 30000);
        circuitRetryQueue.set(queueKey, timer);
      }
    }
    if (gate.silentUpdate?.body && appSettings.notifications.storeContent) {
      // Preview thật đến muộn bổ sung lặng lẽ vào mục chung chung gần
      // nhất của cùng tài khoản/hội thoại, không banner mới.
      const target = notificationInbox.find((entry) => entry.accountId === account.id
        && isGenericContent(entry.body)
        && (!gate.silentUpdate.name || entry.title === gate.silentUpdate.name || entry.conversationTitle === gate.silentUpdate.name));
      if (target) {
        target.body = cleanPreviewText(gate.silentUpdate.body) || target.body;
        if (gate.silentUpdate.name) {
          target.title = gate.silentUpdate.name;
          target.conversationTitle = gate.silentUpdate.name;
        }
        saveNotificationInbox();
        broadcastState();
      }
    }
    logDiagnostic('notification-decision', {
      accountId: account.id,
      platform: account.platform,
      decision: 'blocked',
      source,
      threadHash,
      unreadBefore: gate.unreadBefore,
      unreadAfter: gate.unreadAfter,
      reason: gate.reason || '',
    });
    return null;
  }
  logDiagnostic('notification-decision', {
    accountId: account.id,
    platform: account.platform,
    decision: 'notified',
    source,
    threadHash,
    unreadBefore: gate.unreadBefore,
    unreadAfter: gate.unreadAfter,
    reason: gate.reason || '',
  });
  const title = showContent ? rawTitle : account.name;
  const body = showContent ? (cleanPreviewText(rawBody) || 'Có tin nhắn mới') : 'Tin nhắn mới';
  const item = {
    id: crypto.randomUUID(),
    accountId: account.id,
    accountName: account.name,
    platform: account.platform,
    title: appSettings.notifications.storeContent ? rawTitle : account.name,
    body: appSettings.notifications.storeContent ? (cleanPreviewText(rawBody) || 'Có tin nhắn mới') : '',
    icon: appSettings.notifications.showAvatar ? String(payload.icon || '').slice(0, 2000) : '',
    conversationTitle: appSettings.notifications.storeContent ? conversationTitleFromNotification(account, rawTitle) : '',
    targetUrl: appSettings.notifications.storeContent ? notificationTargetUrl(account, payload) : '',
    needsReply: appSettings.notifications.replyLabel && needsReply(`${rawTitle} ${rawBody}`),
    read: false,
    createdAt: Date.now(),
  };
  notificationInbox.unshift(item);
  saveNotificationInbox();
  // Chỉ ghi nhận "đã báo" sau khi hộp thư có mục: nếu khâu trước đó lỗi,
  // fallback/DOM poll vẫn được phép báo thay vì bị chặn chống trùng.
  lastWebNotificationAt.set(account.id, Date.now());
  lastNotificationInfo.set(account.id, { at: Date.now(), source });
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
          downloadAvatar(account, payload.icon).catch(() => null),
          new Promise((resolve) => setTimeout(() => resolve(null), NOTIFICATION_TIMING.avatarWaitMs)),
        ])
      : null;
    let icon = null;
    try {
      icon = platformNotificationIcon(account, avatar);
    } catch (error) {
      logDiagnostic('notification-icon-failed', { accountId: account.id, platform: account.platform, error: String(error?.message || error || '') });
    }
    try {
      showNativeNotification({
      // Toast Windows không có subtitle: ghép nền tảng/tài khoản vào
      // tiêu đề để vẫn rõ nguồn tin; macOS giữ subtitle riêng.
      title: isWindows(PLATFORM) ? `${title} · ${PLATFORMS[account.platform].label}` : title,
      subtitle: isMac(PLATFORM) ? `${PLATFORMS[account.platform].label} · ${account.name}` : undefined,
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
    } catch (error) {
      logDiagnostic('notification-native-failed', { accountId: account.id, platform: account.platform, source, error: String(error?.message || error || '') });
    }
  }
  broadcastState();
  return item;
}

function scheduleUnreadFallback(account, previous, next) {
  if (next <= previous) return;
  // Đang xem thật (gồm focus) thì không báo; Messenger active nhưng cửa
  // sổ mất focus vẫn phải báo (regression 0.7.3).
  if (isViewingAccount(account)) return;
  const existing = unreadFallbackTimers.get(account.id);
  if (existing) {
    existing.previous = Math.min(existing.previous, previous);
    return;
  }
  const scheduledAt = Date.now();
  const entry = { previous, timer: null };
  entry.timer = setTimeout(async () => {
    unreadFallbackTimers.delete(account.id);
    if ((unreadCounts.get(account.id) || 0) <= entry.previous) return;
    if (isViewingAccount(account)) return;
    // Nguồn nhanh hơn (web/DOM poll theo sự kiện) đã báo tin này rồi
    // thì thôi, khỏi extract thừa. Cổng chống trùng vẫn là lớp cuối.
    const lastAt = lastWebNotificationAt.get(account.id) || 0;
    if (lastAt >= scheduledAt - 2500) return;
    const unread = await extractUnreadConversation(account).catch(() => null);
    logDiagnostic('notification-fallback-extract', { accountId: account.id, platform: account.platform, found: Boolean(unread) });
    handleWebNotification(account, {
      title: unread?.name || account.name,
      body: unread?.preview || 'Có tin nhắn mới',
      icon: unread?.icon || '',
      url: unread?.href || '',
      tag: `unread-fallback-${account.id}`,
      conversationUnreadCount: unread?.unreadCount ?? null,
      unreadBefore: entry.previous,
      messageId: unread?.messageId || '',
    }, 'unread-fallback').catch((error) => {
      logDiagnostic('notification-fallback-failed', { accountId: account.id, platform: account.platform, error: String(error?.message || error || '') });
    });
  }, NOTIFICATION_TIMING.fallbackDelayMs);
  unreadFallbackTimers.set(account.id, entry);
}

// DOM poll theo sự kiện (0.7.4): tiêu đề/badge đổi hoặc MutationObserver
// Messenger báo danh sách thay đổi thì kiểm tra sau debounce ngắn, thay
// vì chờ chu kỳ 15 giây như 0.7.3 (nguyên nhân Messenger chậm hơn Zalo,
// nơi web tự bắn Notification gần realtime). Chu kỳ an toàn thưa hơn
// chỉ còn là lưới dự phòng.
function scheduleDomPoll(account, delayMs = NOTIFICATION_TIMING.domEventDebounceMs) {
  if (!account || !notificationsEnabledForAccount(appSettings, account.id, account.platform)) return;
  const existing = domPollTimers.get(account.id);
  if (existing) clearTimeout(existing);
  domPollTimers.set(account.id, setTimeout(() => {
    domPollTimers.delete(account.id);
    pollDomUnread(account.id).catch(() => {});
  }, isE2E ? Math.min(delayMs, 400) : delayMs));
}

// Lưới an toàn độc lập với Notification/tiêu đề: poll DOM hàng chưa đọc
// của tài khoản bật thông báo. Bắt cả tin mới trong cuộc trò chuyện đã
// chưa đọc sẵn (tổng số chưa đọc không tăng, chỉ preview thay đổi).
async function pollDomUnread(onlyAccountId = null) {
  if (locked || !mainWindow || mainWindow.isDestroyed()) return;
  for (const account of accounts) {
    if (onlyAccountId && account.id !== onlyAccountId) continue;
    if (!notificationsEnabledForAccount(appSettings, account.id, account.platform)) continue;
    const view = views.get(account.id);
    if (!view || view.webContents.isDestroyed()) continue;
    const watch = domWatch.get(account.id) || {
      seeded: false,
      baseline: new Map(),
      lastPollAt: 0,
      loadedAt: 0,
      unreadDomCount: null,
      visibilityState: '',
      extractScanned: null,
      extractStyleChecks: null,
      polling: false,
      pollPending: false,
    };
    if (watch.polling) {
      watch.pollPending = true;
      domWatch.set(account.id, watch);
      continue;
    }
    watch.polling = true;
    domWatch.set(account.id, watch);
    try {
      const { items, visibilityState, scanned, styleChecks } = await extractUnreadConversations(account, { minScore: 70, limit: 10 });
      const now = Date.now();
      // Chỉ seed lại khi baseline quá cũ (ngủ/khóa lâu hơn thời gian giữ
      // chữ ký), tránh báo hàng loạt tin cũ lúc thức dậy.
      const staleBaseline = watch.lastPollAt && now - watch.lastPollAt > 10 * 60 * 1000;
      const waitingForList = !watch.seeded && !items.length && watch.loadedAt && now - watch.loadedAt < 20000;
      watch.lastPollAt = now;
      watch.unreadDomCount = items.length;
      watch.visibilityState = visibilityState;
      watch.extractScanned = scanned;
      watch.extractStyleChecks = styleChecks;
      lastExtractStatsByAccount.set(account.id, { scanned, styleChecks });
      if (waitingForList) continue;
      // Mở chốt đợt chưa đọc chỉ khi có bằng chứng đã đọc; reload
      // webview không xóa chốt (trạng thái nằm ở main process).
      // Đã đọc ổn định: tiêu đề 0 + DOM 0 hai vòng liên tiếp, hoặc
      // đang xem thật. DOM tạm trống một vòng không xóa chốt.
      const accountTotal = unreadCounts.get(account.id) || 0;
      watch.readZeroStreak = (accountTotal === 0 && items.length === 0)
        ? (watch.readZeroStreak || 0) + 1
        : 0;
      notificationGate.observeState({
        accountId: account.id,
        accountUnreadCount: accountTotal,
        viewing: isViewingAccount(account),
        domUnreadCount: items.length,
        domConversationKeys: items.map((item) => conversationKey(item)),
        conversationCounts: items
          .filter((item) => item.unreadCount !== null && item.unreadCount !== undefined)
          .map((item) => ({ name: item.name, href: item.href, count: item.unreadCount })),
        readStable: isViewingAccount(account) || watch.readZeroStreak >= 2,
      });
      // Khởi động khi đã có chưa đọc: seed chốt lặng lẽ lần đầu tiên
      // thấy danh sách, tin cũ không báo lại, tin sau báo đúng 1 lần.
      // Reload không seed lại (everSeeded) để không nuốt tin mới.
      // Chỉ seed khi tiêu đề xác nhận đã có chưa đọc từ trước lúc mở
      // app; hàng DOM tồn tại mà tổng chưa đọc = 0 không phải tin cũ.
      if (!watch.seeded && !watch.everSeeded && !staleBaseline && accountTotal > 0) {
        for (const item of items) {
          notificationGate.seed({
            accountId: account.id,
            name: item.name,
            body: item.preview || '',
            href: item.href || '',
            conversationUnreadCount: item.unreadCount ?? null,
            messageId: item.messageId || '',
          });
        }
        watch.everSeeded = true;
      } else if (!watch.seeded && !staleBaseline && accountTotal === 0) {
        watch.everSeeded = true;
      }
      const decision = decideDomPoll({
        seeded: watch.seeded && !staleBaseline,
        baseline: watch.baseline,
        items,
        viewing: isViewingAccount(account),
        now,
      });
      watch.seeded = decision.seeded;
      watch.baseline = decision.nextBaseline;
      watch.lastUnreadCount = unreadCounts.get(account.id) || 0;
      if (decision.notify.length) {
        logDiagnostic('notification-dom-poll', {
          accountId: account.id,
          platform: account.platform,
          unreadDomCount: items.length,
          notifyCount: decision.notify.length,
          visibilityState,
          extractScanned: scanned,
          extractStyleChecks: styleChecks,
        });
      }
      for (const item of decision.notify) {
        await handleWebNotification(account, {
          title: item.name,
          body: item.preview || 'Có tin nhắn mới',
          icon: item.icon || '',
          url: item.href || '',
          tag: `dom-poll-${account.id}`,
          conversationUnreadCount: item.unreadCount ?? null,
          unreadBefore: watch.lastUnreadCount ?? null,
          messageId: item.messageId || '',
        }, 'dom-poll');
      }
    } catch (error) {
      logDiagnostic('notification-dom-poll-failed', { accountId: account.id, platform: account.platform, error: String(error?.message || error || '') });
    } finally {
      watch.polling = false;
      if (watch.pollPending) {
        watch.pollPending = false;
        scheduleDomPoll(account, 250);
      }
    }
  }
}

function configureSession(account) {
  const partition = `persist:chat-hub-${accountPartitionId(account)}`;
  if (configuredSessions.has(partition)) return session.fromPartition(partition);
  configuredSessions.add(partition);

  const accountSession = session.fromPartition(partition);
  accountSession.setUserAgent(chromeUserAgent(PLATFORM));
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
          (platformSupportsNotifications(account.platform) && appSettings.notifications.enabled && accountSetting(appSettings, account.id).notifications));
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
          (platformSupportsNotifications(account.platform) && appSettings.notifications.enabled && accountSetting(appSettings, account.id).notifications))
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


// --- Lớp native nền bị cắt (Chat Hub 0.9.1) ---
// Bằng chứng máy thật 0.9.1: log báo Telegram visible=true,
// bounds x=-832/w=800/intersects=false, Settings mở mọi view
// visible=false, nhưng pixel Telegram vẫn lộ cột trái. Hai lỗi cơ chế
// trong code cũ: (1) view nền gắn thẳng contentView với tọa độ âm —
// compositor/clamp có thể giữ frame cũ ở mép trái; (2) ensureViewOrder
// remove/add TOÀN BỘ view mỗi lần chuyển tài khoản SAU khi đổi bounds,
// tức reattach view đang visible mà không ép lại bounds/visible.
// Nay view nền nằm trong container View riêng đặt x=-832 (lớp cắt của
// Chromium Views), chỉ active gắn contentView; đổi parent luôn ẩn
// trước, đặt bounds khi đang ẩn, gắn, ép bounds, rồi mới hiện.
function ensureBackgroundContainer() {
  if (!mainWindow || mainWindow.isDestroyed()) return null;
  const { backgroundBounds } = computeViewLayout({
    contentWidth: mainWindow.getContentSize()[0],
    contentHeight: mainWindow.getContentSize()[1],
    railWidth: railWidth(),
  });
  if (!backgroundContainer) {
    backgroundContainer = new View();
    backgroundContainer.setBounds(backgroundBounds);
    backgroundContainer.setVisible(true);
  }
  if (!mainWindow.contentView.children.includes(backgroundContainer)) {
    backgroundContainer.setBounds(backgroundBounds);
    backgroundContainer.setVisible(true);
    // Thêm ở đáy: index 0 để không bao giờ phủ active/inbox/rail.
    mainWindow.contentView.addChildView(backgroundContainer, 0);
  } else {
    const current = backgroundContainer.getBounds();
    if (current.x !== backgroundBounds.x || current.y !== backgroundBounds.y
      || current.width !== backgroundBounds.width || current.height !== backgroundBounds.height) {
      backgroundContainer.setBounds(backgroundBounds);
    }
    if (!backgroundContainer.getVisible()) backgroundContainer.setVisible(true);
  }
  return backgroundContainer;
}
function viewParentKind(view) {
  if (!mainWindow || mainWindow.isDestroyed() || !view) return 'detached';
  if (backgroundContainer && backgroundContainer.children.includes(view)) return 'background-container';
  if (mainWindow.contentView.children.includes(view)) return 'content';
  return 'detached';
}
function absoluteBoundsOfView(view) {
  if (!view) return null;
  const parent = viewParentKind(view);
  return absoluteViewBounds(parent === 'background-container' && backgroundContainer ? backgroundContainer.getBounds() : null, view.getBounds());
}
function nativeViewZIndex(view) {
  if (!mainWindow || mainWindow.isDestroyed() || !view) return -1;
  const parent = viewParentKind(view);
  if (parent === 'background-container') return backgroundContainer.children.indexOf(view);
  if (parent === 'content') return mainWindow.contentView.children.indexOf(view);
  return -1;
}
function detachNativeView(view) {
  if (!view) return;
  try { view.setVisible(false); } catch {}
  if (backgroundContainer && backgroundContainer.children.includes(view)) backgroundContainer.removeChildView(view);
  if (mainWindow && !mainWindow.isDestroyed() && mainWindow.contentView.children.includes(view)) {
    mainWindow.contentView.removeChildView(view);
  }
}
// Child lạ/mặc định không thuộc tài khoản/inbox/container không được
// sống trong cây native: nó không có trong log cũ nên có thể lộ pixel
// mà mọi view đã biết đều báo đúng. Ẩn + đưa offscreen + gỡ, đếm vào log.
function pruneUnknownNativeChildren() {
  if (!mainWindow || mainWindow.isDestroyed()) return 0;
  ensureBackgroundContainer();
  const known = new Set([backgroundContainer, inboxView, ...views.values()].filter(Boolean));
  let removed = 0;
  for (const parent of [mainWindow.contentView, backgroundContainer].filter(Boolean)) {
    for (const child of [...parent.children]) {
      if (known.has(child)) continue;
      try { child.setVisible(false); } catch {}
      try { child.setBounds({ x: -832, y: 0, width: 800, height: 600 }); } catch {}
      parent.removeChildView(child);
      removed += 1;
    }
  }
  if (removed) {
    unknownNativeChildrenRemoved += removed;
    logDiagnostic('ui-unknown-native-child-removed', { removed, total: unknownNativeChildrenRemoved, buildTag: BUILD_TAG });
  }
  return removed;
}
function placeNativeView(view, parent, bounds, visible, { force = false } = {}) {
  if (!view || !parent) return;
  const [contentWidth, contentHeight] = mainWindow.getContentSize();
  const parentChanged = !parent.children.includes(view);
  const wasIntersecting = boundsIntersectWindow(absoluteBoundsOfView(view), contentWidth, contentHeight);
  const parentBounds = parent === backgroundContainer ? backgroundContainer.getBounds() : null;
  const willIntersect = boundsIntersectWindow(absoluteViewBounds(parentBounds, bounds), contentWidth, contentHeight);
  const hideFirst = nativeTransitionNeedsHide({ parentChanged, wasIntersecting, willIntersect, force });
  if (hideFirst || !visible) view.setVisible(false);
  if (parentChanged) {
    detachNativeView(view);
    view.setBounds(bounds);
    parent.addChildView(view);
  }
  view.setBounds(bounds);
  if (visible) view.setVisible(true);
  else view.setVisible(false);
  // Ép lại sau attach và verify native state thực tế.
  const actual = view.getBounds();
  if (actual.x !== bounds.x || actual.y !== bounds.y || actual.width !== bounds.width || actual.height !== bounds.height) view.setBounds(bounds);
  if (view.getVisible() !== visible) view.setVisible(visible);
}

function isOverlayOpen() { return settingsOpen || accountDialogOpen || locked; }
function flushPendingBackgroundWake() {
  if (isOverlayOpen() || !pendingBackgroundWake.size) return;
  const ids = [...pendingBackgroundWake];
  pendingBackgroundWake.clear();
  for (const id of ids) {
    const account = accounts.find((item) => item.id === id);
    if (account && account.id !== activeAccountId && (shouldKeepBackgroundAccountAwake(appSettings, account) || appSettings.performance.mode === 'performance')) createAccountView(account);
  }
  layoutViews('pending-wake-flush');
}

// Thứ tự lớp (0.9.1): container nền ở đáy, active trên container,
// inbox trên cùng. Tuyệt đối không remove/add view nền để xếp lớp;
// chỉ nâng active/inbox bằng addChildView khi thật sự bị lớp dưới phủ.
function ensureViewOrder() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  ensureBackgroundContainer();
  pruneUnknownNativeChildren();
  const children = mainWindow.contentView.children;
  const activeView = views.get(activeAccountId);
  if (!isOverlayOpen() && activeView && !activeView.webContents.isDestroyed()
    && children.includes(activeView)
    && children.indexOf(activeView) < children.indexOf(backgroundContainer)) {
    mainWindow.contentView.addChildView(activeView);
    // Nâng lớp là reattach: ép lại bounds/visible ngay sau đó.
    const bounds = activeView.getBounds();
    activeView.setBounds(bounds);
    if (!activeView.getVisible()) activeView.setVisible(true);
  }
  if (inboxView && !inboxView.webContents.isDestroyed()
    && mainWindow.contentView.children.at(-1) !== inboxView) {
    mainWindow.contentView.addChildView(inboxView);
    const bounds = inboxView.getBounds();
    inboxView.setBounds(bounds);
    inboxView.setVisible(Boolean(inboxOpen && !locked && mainWindow.isVisible() && !mainWindow.isMinimized()));
  }
}

function recordUiLayoutEvent(reason) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const [contentWidth, contentHeight] = mainWindow.getContentSize();
  const children = mainWindow.contentView.children;
  const activeAccount = accounts.find((account) => account.id === activeAccountId);
  const entry = {
    at: new Date().toISOString(),
    reason: String(reason || 'layout').slice(0, 80),
    version: app.getVersion(),
    buildTag: BUILD_TAG,
    activeAccountId,
    activePlatform: activeAccount?.platform || '',
    contentSize: { width: contentWidth, height: contentHeight },
    railWidth: railWidth(),
    flags: {
      settingsOpen, accountDialogOpen, inboxOpen, accountMenuOpen,
      findOpen, locked, addressBar: Boolean(appSettings.showAddressBar),
      windowVisible: mainWindow.isVisible(), minimized: mainWindow.isMinimized(),
      focused: mainWindow.isFocused(), fullScreen: mainWindow.isFullScreen(),
    },
    views: accounts.filter((account) => views.has(account.id)).map((account) => {
      const view = views.get(account.id);
      const bounds = absoluteBoundsOfView(view);
      return {
        accountId: account.id,
        platform: account.platform,
        active: account.id === activeAccountId,
        visible: view.getVisible(),
        parent: viewParentKind(view),
        bounds,
        localBounds: view.getBounds(),
        intersectsWindow: boundsIntersectWindow(bounds, contentWidth, contentHeight),
        zIndex: nativeViewZIndex(view),
        sleeping: sleepingAccounts.has(account.id),
      };
    }),
    backgroundContainer: backgroundContainer ? {
      visible: backgroundContainer.getVisible(),
      bounds: backgroundContainer.getBounds(),
      zIndex: children.indexOf(backgroundContainer),
      childCount: backgroundContainer.children.length,
    } : null,
    nativeChildren: {
      contentCount: children.length,
      unknownRemovedTotal: unknownNativeChildrenRemoved,
    },
    inbox: inboxView && !inboxView.webContents.isDestroyed() ? {
      visible: inboxView.getVisible(),
      bounds: inboxView.getBounds(),
      zIndex: children.indexOf(inboxView),
    } : null,
    loadedViews: views.size,
    sleepingAccounts: sleepingAccounts.size,
  };
  const signature = JSON.stringify({ ...entry, at: '' });
  if (signature === lastUiLayoutSignature && !/switch|media|fullscreen|lock|settings|popover|find|menu|dialog/.test(entry.reason)) return;
  lastUiLayoutSignature = signature;
  recentUiLayoutEvents.push(entry);
  if (recentUiLayoutEvents.length > 200) recentUiLayoutEvents.splice(0, recentUiLayoutEvents.length - 200);
  const now = Date.now();
  if (now - lastUiLayoutLogAt >= 500 || /switch|media|fullscreen/.test(entry.reason)) {
    lastUiLayoutLogAt = now;
    logDiagnostic('ui-layout', entry);
  }
}

function inboxPopoverBounds() {
  const [width, height] = mainWindow.getContentSize();
  const left = railWidth();
  return {
    x: left + 12,
    y: 14,
    width: Math.min(430, Math.max(280, width - left - 24)),
    height: Math.max(240, height - 28),
  };
}

function ensureInboxView() {
  if (!mainWindow || mainWindow.isDestroyed()) return null;
  if (inboxView && !inboxView.webContents.isDestroyed()) return inboxView;
  inboxViewReady = false;
  inboxView = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  inboxView.setBackgroundColor('#00000000');
  inboxView.setBounds(inboxPopoverBounds());
  inboxView.setVisible(false);
  mainWindow.contentView.addChildView(inboxView);
  ensureViewOrder();
  inboxView.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'Escape') {
      event.preventDefault();
      setInboxOpen(false);
      broadcastState();
      return;
    }
    const modifier = process.platform === 'darwin' ? input.meta : input.control;
    if (modifier && /^[1-9]$/.test(input.key)) {
      const account = accounts[Number(input.key) - 1];
      if (account) {
        event.preventDefault();
        activateAccount(account.id);
      }
    }
  });
  inboxView.webContents.once('did-finish-load', () => {
    inboxViewReady = true;
    syncInboxView();
    if (inboxView && !inboxView.webContents.isDestroyed()) {
      inboxView.webContents.send('state:changed', publicState());
      if (inboxOpen) inboxView.webContents.send('inbox:shown');
    }
  });
  inboxView.webContents.loadFile(path.join(__dirname, 'renderer', 'inbox.html'));
  return inboxView;
}

function syncInboxView() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (inboxOpen) ensureInboxView();
  if (!inboxView || inboxView.webContents.isDestroyed()) return;
  const bounds = inboxPopoverBounds();
  const current = inboxView.getBounds();
  if (
    current.x !== bounds.x || current.y !== bounds.y ||
    current.width !== bounds.width || current.height !== bounds.height
  ) inboxView.setBounds(bounds);
  const visible = Boolean(
    inboxOpen && !locked && mainWindow.isVisible() && !mainWindow.isMinimized(),
  );
  if (inboxView.getVisible() !== visible) inboxView.setVisible(visible);
  ensureViewOrder();
}

function setInboxOpen(open, { focus = true } = {}) {
  inboxOpen = Boolean(open) && !locked;
  if (inboxOpen) accountMenuOpen = false;
  layoutViews(inboxOpen ? 'popover-open' : 'popover-close');
  syncInboxView();
  if (inboxOpen) {
    if (inboxViewReady && inboxView && !inboxView.webContents.isDestroyed()) {
      inboxView.webContents.send('inbox:shown');
      inboxView.webContents.send('state:changed', publicState());
    }
    if (focus && inboxView && !inboxView.webContents.isDestroyed()) {
      inboxView.webContents.focus();
    }
  } else if (focus && !settingsOpen && !accountDialogOpen && !locked) {
    const active = views.get(activeAccountId);
    if (active && !active.webContents.isDestroyed()) active.webContents.focus();
  }
  return publicState();
}

function layoutViews(reason = 'layout') {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const [width, height] = mainWindow.getContentSize();
  const top = appSettings.showAddressBar ? ADDRESS_BAR_HEIGHT : 0;
  const windowVisible = mainWindow.isVisible() && !mainWindow.isMinimized();
  const overlayOpen = settingsOpen || accountDialogOpen || locked;
  const panelOffset = accountMenuOpen ? ACCOUNT_MENU_WIDTH + 20 : 0;
  const findOffset = findOpen ? FIND_BAR_HEIGHT : 0;
  const { activeBounds, backgroundLocalBounds } = computeViewLayout({
    contentWidth: width,
    contentHeight: height,
    railWidth: railWidth(),
    top,
    panelOffset,
    findOffset,
  });
  ensureBackgroundContainer();
  pruneUnknownNativeChildren();
  // Nền trước, active sau. Nền/overlay: container bị cắt x=-832 +
  // local bounds 0,0,800,600. Active ngoài overlay: contentView.
  // Đổi parent/giao cửa sổ luôn ẩn trước khi di chuyển (placeNativeView).
  const entries = [...views.entries()].sort(([a], [b]) =>
    Number(a === activeAccountId) - Number(b === activeAccountId));
  for (const [id, view] of entries) {
    const viewAccount = accounts.find((item) => item.id === id) || { id };
    const isActive = id === activeAccountId;
    const keepVisible = isActive || shouldKeepBackgroundAccountAwake(appSettings, viewAccount);
    const visible = accountViewVisibility({ overlayOpen, windowVisible, keepVisible });
    const layer = desiredAccountLayer({ isActive, overlayOpen });
    const parent = layer === 'content' ? mainWindow.contentView : backgroundContainer;
    const bounds = layer === 'content' ? activeBounds : backgroundLocalBounds;
    placeNativeView(view, parent, bounds, visible, { force: overlayOpen });
    if (!view.webContents.isDestroyed()) {
      view.webContents.setBackgroundThrottling(
        backgroundThrottlingForAccount(appSettings, viewAccount, isActive && visible && !overlayOpen),
      );
      if (typeof view.webContents.setSpellCheckerEnabled === 'function') {
        view.webContents.setSpellCheckerEnabled(isActive && visible && !overlayOpen);
      }
    }
  }
  ensureViewOrder();
  syncInboxView();
  recordUiLayoutEvent(reason);
}

function sleepAccount(account) {
  const view = views.get(account.id);
  if (!view || account.id === activeAccountId) return false;
  detachNativeView(view);
  view.webContents.close();
  views.delete(account.id);
  loadedAccounts.delete(account.id);
  domWatch.delete(account.id);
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
  layoutViews('switch-account');
  if (view && !view.webContents.isDestroyed()) view.webContents.focus();
  return broadcastState();
}

function updateUnreadFromTitle(account, title, notify = true) {
  const next = parseUnreadCount(title, account.platform);
  const previous = unreadCounts.get(account.id) || 0;
  if (previous === next) return false;
  unreadCounts.set(account.id, next);
  if (next === 0) {
    // Đang xem và hết chưa đọc là bằng chứng đã đọc: mở chốt đợt.
    // Chưa xem thì poll DOM xác nhận danh sách hết chưa đọc mới mở,
    // tiêu đề nhấp nháy về 0 một mình không mở chốt.
    notificationGate.observeState({
      accountId: account.id,
      accountUnreadCount: 0,
      viewing: isViewingAccount(account),
      readStable: isViewingAccount(account),
    });
    scheduleDomPoll(account, 600);
  }
  if (notify && next > previous) {
    scheduleUnreadFallback(account, previous, next);
    // Kiểm tra DOM ngay theo sự kiện để Messenger gần realtime như
    // Zalo, không chờ chu kỳ an toàn.
    scheduleDomPoll(account);
  }
  broadcastState();
  return true;
}

// Lưới an toàn: page-title-updated có thể bị lỡ khi trang nền bận; kiểm tra
// định kỳ tiêu đề các view đang tải để badge/fallback vẫn kích hoạt.
// Cổng chống trùng duy nhất xử lý bản sao giữa các nguồn.
function pollUnreadTitles() {
  for (const account of accounts) {
    const view = views.get(account.id);
    if (!view || view.webContents.isDestroyed()) continue;
    updateUnreadFromTitle(account, view.webContents.getTitle(), true);
  }
}

// Quan sát login-mode từ khung chính của view tài khoản: vào lại khi
// URL auth/ngoài vỏ, thoát khi vỏ chat ổn định + DOM hết QR/đăng nhập.
async function domLooksLikeLogin(webContents, platform = '') {
  try {
    return await webContents.executeJavaScript(`(() => {
      const platform = ${JSON.stringify(platform)};
      const text = (document.body?.innerText || '').slice(0, 12000);
      const prompt = document.querySelector('textarea, [contenteditable="true"]');
      // Muse nhập mã 6 số: vỏ muse.ai + ô prompt có thể xuất hiện
      // trước khi bootstrap phiên xong. Dấu hiệu mã/xác nhận phải
      // thắng prompt, nếu không login-mode thoát sớm và bước
      // auth.meta.com/hatch/session/bootstrap bị đẩy ra ngoài.
      const codeInputs = document.querySelectorAll('input[inputmode="numeric"], input[autocomplete="one-time-code"], input[maxlength="1"]');
      if (codeInputs.length >= 4) return true;
      if (/đang xác nhận|nhớ thiết bị|mã xác nhận|mã 6 số|nhập mã|verification code|enter (the )?code|confirming|remember this device|one-time code/i.test(text)) return true;
      if ((platform === 'muse' || platform === 'chatgpt') && prompt
        && /new chat|cuộc trò chuyện mới|how can i help|what can i help|ask anything|message muse|message chatgpt|nhắn cho muse|nhắn cho chatgpt/i.test(text)) return false;
      if (/quét mã|đăng nhập qua mã qr|chỉ dùng để đăng nhập|scan (the )?qr|log in to continue|đăng nhập để tiếp tục|đăng nhập tài khoản|continue with (google|apple|microsoft|email)|tiếp tục với (google|apple|microsoft|email)|sign in to (muse|chatgpt)|log in to (muse|chatgpt)/i.test(text)) return true;
      const password = document.querySelector('input[type="password"]');
      if (password && password.offsetParent !== null) return true;
      // Chỉ kết luận đã đăng nhập khi thấy dấu hiệu giao diện chat
      // thật; không thấy gì rõ ràng thì null để giữ login-mode.
      if (/tin nhắn|đoạn chat|cuộc trò chuyện|messages|chats/i.test(text)
        && document.querySelector('input, textarea, [contenteditable="true"]')) return false;
      return null;
    })()`, true);
  } catch { return null; }
}
function scheduleLoginModeCheck(account, view, delayMs = 3200) {
  const existing = loginModeTimers.get(account.id);
  if (existing) clearTimeout(existing);
  const timer = setTimeout(async () => {
    loginModeTimers.delete(account.id);
    if (!view || view.webContents.isDestroyed()) return;
    const url = view.webContents.getURL();
    let parsed = null;
    try { parsed = new URL(url); } catch {}
    const shell = parsed && (extraAllowedHosts().includes(parsed.hostname)
      || isAppShellUrl(account.platform, parsed));
    const domLoginLike = shell ? await domLooksLikeLogin(view.webContents, account.platform) : null;
    const wasActive = loginModeTracker.isActive(account.id);
    const active = loginModeTracker.observe(account.id, account.platform, url, {
      extraAllowedHosts: extraAllowedHosts(), domLoginLike,
    });
    if (wasActive !== active) {
      logDiagnostic('login-mode', { accountId: account.id, platform: account.platform, active, buildTag: BUILD_TAG });
    }
    // Còn login-mode mà đang ở vỏ: kiểm tra lại định kỳ tới khi DOM
    // xác nhận đã vào giao diện chính; không tự thoát theo thời gian.
    if (active && shell) scheduleLoginModeCheck(account, view, 5000);
  }, delayMs);
  if (typeof timer.unref === 'function') timer.unref();
  loginModeTimers.set(account.id, timer);
}

function observeLoginMode(account, view) {
  if (!view || view.webContents.isDestroyed()) return;
  const url = view.webContents.getURL();
  const wasActive = loginModeTracker.isActive(account.id);
  const active = loginModeTracker.observe(account.id, account.platform, url, {
    extraAllowedHosts: extraAllowedHosts(),
  });
  if (wasActive !== active) {
    logDiagnostic('login-mode', { accountId: account.id, platform: account.platform, active, buildTag: BUILD_TAG });
  }
  if (active) scheduleLoginModeCheck(account, view);
}

function attachViewHandlers(account, view) {
  const { webContents } = view;

  webContents.on('page-title-updated', (_event, title) => {
    updateUnreadFromTitle(account, title, true);
  });

  webContents.on('console-message', (_event, level, message) => { if (level >= 2) logDiagnostic('renderer-console-error', { accountId: account.id, message: String(message).slice(0, 300) }); });
  webContents.on('enter-html-full-screen', () => {
    logDiagnostic('ui-media-fullscreen', { accountId: account.id, platform: account.platform, active: account.id === activeAccountId, phase: 'enter', buildTag: BUILD_TAG });
    if (account.id !== activeAccountId) {
      webContents.executeJavaScript('document.exitFullscreen?.().catch?.(() => {})', true).catch(() => {});
    }
    setTimeout(() => layoutViews('media-fullscreen-enter'), 50);
  });
  webContents.on('leave-html-full-screen', () => {
    logDiagnostic('ui-media-fullscreen', { accountId: account.id, platform: account.platform, active: account.id === activeAccountId, phase: 'leave', buildTag: BUILD_TAG });
    setTimeout(() => layoutViews('media-fullscreen-leave'), 50);
  });
  webContents.on('media-started-playing', () => recordUiLayoutEvent('media-started'));
  webContents.on('media-paused', () => recordUiLayoutEvent('media-paused'));
  webContents.on('did-navigate', () => { observeLoginMode(account, view); layoutViews('view-navigated'); broadcastState(); });
  webContents.on('did-navigate-in-page', () => { observeLoginMode(account, view); broadcastState(); });
  webContents.on('did-finish-load', () => {
    // Chỉ đồng bộ badge khi tải xong, không báo tin cũ lúc mở app.
    updateUnreadFromTitle(account, webContents.getTitle(), false);
    // Tải lại trang thì DOM poll seed lại baseline, không báo tin cũ.
    // Chốt đợt chưa đọc ở main process giữ nguyên qua reload: reload
    // khi còn chưa đọc không báo lại, đọc xong mới xóa chốt.
    const watch = domWatch.get(account.id) || { baseline: new Map(), lastPollAt: 0, unreadDomCount: null, visibilityState: '', polling: false, pollPending: false };
    watch.seeded = false;
    watch.baseline = new Map();
    watch.loadedAt = Date.now();
    domWatch.set(account.id, watch);
    observeLoginMode(account, view);
    broadcastState();
  });

  attachLinkHandlers(account, webContents);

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

  webContents.on('before-input-event', (event, input) => {
    lastUserActivityAt = Date.now();
    if (input.type !== 'keyDown') return;
    const command = isMac(PLATFORM) ? input.meta : input.control;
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
  if (shouldDeferBackgroundWake({ overlayOpen: isOverlayOpen(), isActive: account.id === activeAccountId })) {
    pendingBackgroundWake.add(account.id);
    layoutViews('wake-deferred-overlay');
    return views.get(account.id) || null;
  }
  const existing = views.get(account.id);
  if (existing && !existing.webContents.isDestroyed()) {
    // Layout tự ẩn-trước-khi-đổi-parent nếu view đang detached/sai lớp.
    layoutViews('view-reattached');
    return existing;
  }
  views.delete(account.id);
  configureSession(account);
  const view = new WebContentsView({
    webPreferences: {
      partition: `persist:chat-hub-${accountPartitionId(account)}`,
      preload: path.join(__dirname, 'remote-preload.js'),
      additionalArguments: [`--chat-hub-platform=${account.platform}`],
      contextIsolation: true,
      nodeIntegration: false,
      // sandbox:true bắt buộc cho link ngoài (0.7.6): với
      // sandbox:false, window.open() trong WebContentsView luôn trả
      // null dù handler allow tạo cửa sổ con, nên Zalo báo lỗi quyền
      // popup và about:blank không gán location được. Preload chỉ
      // dùng contextBridge/ipcRenderer/webFrame nên chạy được trong
      // sandbox.
      sandbox: true,
      backgroundThrottling: backgroundThrottlingForAccount(appSettings, account, account.id === activeAccountId),
      spellcheck: account.id === activeAccountId,
    },
  });
  view.setBackgroundColor('#ffffff');
  // Không bao giờ để view mới ở bounds mặc định/lớp trên cùng trong lúc
  // tải: ẩn trước, gắn vào, layout đưa nền ra ngoài cửa sổ/active vào
  // vùng chat rồi mới load.
  view.setVisible(false);
  const { backgroundLocalBounds: initialBounds } = computeViewLayout({ contentWidth: mainWindow.getContentSize()[0], contentHeight: mainWindow.getContentSize()[1], railWidth: railWidth() });
  view.setBounds(initialBounds);
  views.set(account.id, view);
  loadedAccounts.add(account.id);
  sleepingAccounts.delete(account.id);
  ensureBackgroundContainer();
  backgroundContainer.addChildView(view);
  view.setVisible(false);
  view.setBounds(initialBounds);
  layoutViews('view-created');
  loginModeTracker.enter(account.id);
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
  return `persist:chat-hub-${accountPartitionId(account)}`;
}

function accountDataDirectory(account) {
  return path.join(app.getPath('userData'), 'Partitions', `chat-hub-${accountPartitionId(account)}`);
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
    // macOS: traffic lights trong rail. Windows: khung chuẩn với nút
    // minimize/maximize/close góc phải, menu ẩn sau phím Alt.
    ...mainWindowOptions(PLATFORM, {
      iconPath: path.join(__dirname, '..', 'build', 'app-logo-0.9.1.png'),
      trafficLightPosition: trafficLightPosition(clampRailWidth(appSettings.railWidth)),
    }),
    skipTaskbar: isWindows(PLATFORM) && !appSettings.showDockIcon,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  appliedTrafficLightX = trafficLightPosition(clampRailWidth(appSettings.railWidth)).x;
  ensureBackgroundContainer();
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.on('will-resize', () => recordUiLayoutEvent('window-will-resize'));
  mainWindow.on('resize', () => layoutViews('window-resize'));
  mainWindow.on('maximize', () => layoutViews('window-maximize'));
  mainWindow.on('unmaximize', () => layoutViews('window-unmaximize'));
  mainWindow.on('enter-full-screen', () => layoutViews('window-fullscreen-enter'));
  mainWindow.on('leave-full-screen', () => layoutViews('window-fullscreen-leave'));
  mainWindow.on('hide', () => layoutViews('window-hide'));
  mainWindow.on('show', () => layoutViews('window-show'));
  mainWindow.on('minimize', () => layoutViews('window-minimize'));
  mainWindow.on('restore', () => layoutViews('window-restore'));
  mainWindow.on('focus', () => { lastUserActivityAt = Date.now(); });
  mainWindow.on('blur', () => {
    // Vừa chuyển sang app khác: kiểm tra DOM sớm để tin đến trong lúc
    // không focus được báo, không chờ vòng poll định kỳ.
    const account = accounts.find((item) => item.id === activeAccountId);
    if (account) scheduleDomPoll(account, 700);
  });
  mainWindow.on('close', (event) => {
    // Windows: bấm X thu xuống khay hệ thống để vẫn nhận thông báo,
    // thoát hẳn bằng menu khay/Chuột phải icon taskbar. Tắt biểu tượng
    // khay thì X đóng app như thường để không kẹt tiến trình ẩn.
    if (isWindows(PLATFORM) && appSettings.showMenuBar && !explicitQuit && !quittingConfirmed) {
      event.preventDefault();
      mainWindow.hide();
      layoutViews();
    }
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
    backgroundContainer = null;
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
      label: isMac(PLATFORM) ? 'Chat Hub' : 'Tệp',
      submenu: [
        { role: 'about', label: 'Giới thiệu Chat Hub' },
        {
          label: 'Cài đặt…',
          accelerator: 'CmdOrCtrl+,',
          click: () => mainWindow?.webContents.send('settings:open'),
        },
        { type: 'separator' },
        ...(isMac(PLATFORM) ? [
          { role: 'hide', label: 'Ẩn Chat Hub' },
          { role: 'hideOthers', label: 'Ẩn ứng dụng khác' },
          { role: 'unhide', label: 'Hiện tất cả' },
          { type: 'separator' },
        ] : []),
        {
          label: 'Thoát Chat Hub',
          accelerator: isMac(PLATFORM) ? 'CmdOrCtrl+Q' : undefined,
          click: () => { explicitQuit = true; app.quit(); },
        },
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
        ...(isWindows(PLATFORM)
          ? [{ label: 'Phóng to / Khôi phục', click: () => {
            if (!mainWindow || mainWindow.isDestroyed()) return;
            if (mainWindow.isMaximized()) mainWindow.unmaximize();
            else mainWindow.maximize();
          } }]
          : [{ role: 'zoom', label: 'Phóng to' }]),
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
    detachNativeView(view);
    view.webContents.close();
    views.delete(account.id);
  }
  const partition = `persist:chat-hub-${accountPartitionId(account)}`;
  const accountSession = session.fromPartition(partition);
  await accountSession.clearStorageData();
  await accountSession.clearCache();
  await accountSession.clearAuthCache();
  configuredSessions.delete(partition);
  unreadCounts.delete(account.id);
  domWatch.delete(account.id);
  lastNotificationInfo.delete(account.id);
  duplicateSuppressedByAccount.delete(account.id);
  circuitBlockedByAccount.delete(account.id);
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

ipcMain.handle('settings:get', async () => {
  await refreshBrowsers(true);
  broadcastState();
  return {
  settings: appSettings,
  notificationSupported: Notification.isSupported(),
  touchIdAvailable: isMac(PLATFORM) && Boolean(systemPreferences.canPromptTouchID?.()),
  platform: PLATFORM,
  modifierLabel: modifierLabel(PLATFORM),
  osLabel: osLabel(PLATFORM),
  version: app.getVersion(),
  };
});

ipcMain.handle('settings:update', async (_event, patch) => {
  if (patch?.externalLinks !== undefined && browserById(patch.externalLinks)) {
    await refreshBrowsers(true);
    const detected = detectedBrowser(patch.externalLinks);
    if (!detected?.installed) {
      throw new Error(`${detected?.label || 'Trình duyệt này'} chưa được cài trên máy này`);
    }
  }
  const previousAvatar = appSettings.notifications.showAvatar;
  const previousStoreContent = appSettings.notifications.storeContent;
  const previousHideSponsored = appSettings.privacy.hideSponsored;
  if (patch?.globalShortcut !== undefined) {
    const shortcut = String(patch.globalShortcut || '');
    if (shortcut && !/(CommandOrControl|Command|Control|Alt|Shift)\+/.test(shortcut)) {
      throw new Error(`Phím tắt cần có phím bổ trợ như ${modifierLabel(PLATFORM)}, ${isMac(PLATFORM) ? 'Option' : 'Alt'} hoặc Shift`);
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

ipcMain.on('link:user-click', (event, payload) => {
  recordUserLinkIntent(event.sender.id, payload);
});

ipcMain.handle('remote:settings', (event) => {
  const account = accounts.find((item) => views.get(item.id)?.webContents.id === event.sender.id);
  if (!account) return { hideSponsored: false };
  const perAccount = accountSetting(appSettings, account.id);
  return {
    hideSponsored: perAccount.hideSponsored ?? appSettings.privacy.hideSponsored,
    // MutationObserver nhẹ chỉ cho Messenger: Zalo web tự bắn
    // Notification gần realtime, Messenger thì không nên cần tín hiệu
    // danh sách cuộc trò chuyện thay đổi để poll ngay.
    watchDomChanges: account.platform === 'messenger'
      && notificationsEnabledForAccount(appSettings, account.id, account.platform),
  };
});

ipcMain.on('notification:dom-changed', (event) => {
  const account = accounts.find((item) => views.get(item.id)?.webContents.id === event.sender.id);
  if (!account || account.platform !== 'messenger') return;
  if (isViewingAccount(account)) return;
  // Chỉ poll khi đang có chưa đọc: mutation do đang nhập/presence lúc
  // không có tin mới không được làm nặng trang/app.
  if ((unreadCounts.get(account.id) || 0) <= 0) return;
  scheduleDomPoll(account);
});

ipcMain.on('notification:received', (event, payload) => {
  const account = accounts.find((item) => views.get(item.id)?.webContents.id === event.sender.id);
  if (account) {
    handleWebNotification(account, payload).catch((error) => {
      logDiagnostic('notification-web-failed', { accountId: account.id, platform: account.platform, error: String(error?.message || error || '') });
    });
  }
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
      body: `Thông báo ${osLabel(PLATFORM)} đang hoạt động.`,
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
  if (isMac(PLATFORM) && typeof Notification.getHistory === 'function') {
    try {
      historyCount = (await Notification.getHistory()).length;
    } catch {}
  }
  return { ...result, historyCount };
});

ipcMain.handle('notifications:open-system-settings', async () => {
  const url = notificationSettingsUrl(PLATFORM);
  if (!url) return false;
  await shell.openExternal(url);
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

ipcMain.handle('diagnostics:copy-link-log', () => {
  const text = [
    `Chat Hub ${app.getVersion()}`,
    ...recentLinkDecisions.map((e) => JSON.stringify(e)),
  ].join('\n');
  clipboard.writeText(text);
  return { copied: recentLinkDecisions.length };
});

ipcMain.handle('diagnostics:copy-ui-log', () => {
  recordUiLayoutEvent('copy-ui-log');
  const text = [
    `Chat Hub ${app.getVersion()} — log giao diện`,
    ...recentUiLayoutEvents.map((entry) => JSON.stringify(entry)),
  ].join('\n');
  clipboard.writeText(text);
  return { copied: recentUiLayoutEvents.length };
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
    const decision = linkDecision(account, url, { context: 'address-bar' });
    if (decision.action === 'block') {
      logLinkDecision(account, decision, 'address-bar');
      return false;
    }
    if (decision.action === 'open-external') {
      logLinkDecision(account, decision, 'address-bar');
      openExternalOnce(account, decision, 'address-bar').then((result) => {
        if (!result.opened && !result.duplicate) notifyLinkOpenFailed();
      });
    } else {
      contents.loadURL(decision.url).catch(() => {});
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
  flushPendingBackgroundWake();
  layoutViews();
  return broadcastState();
});

ipcMain.handle('lock:now', () => {
  if (!appSettings.lock.enabled) return broadcastState();
  locked = true;
  inboxOpen = false;
  layoutViews();
  return broadcastState();
});

ipcMain.handle('lock:unlock', (_event, input) => {
  const hash = hashPassword(input?.password || '', appSettings.lock.salt);
  if (hash !== appSettings.lock.passwordHash) throw new Error('Mật khẩu không đúng');
  locked = false;
  lastUserActivityAt = Date.now();
  flushPendingBackgroundWake();
  layoutViews();
  views.get(activeAccountId)?.webContents.focus();
  return broadcastState();
});

ipcMain.handle('lock:touch-id', async () => {
  if (!isMac(PLATFORM) || !systemPreferences.canPromptTouchID?.()) {
    throw new Error('Touch ID không khả dụng');
  }
  await systemPreferences.promptTouchID('mở khóa Chat Hub');
  locked = false;
  lastUserActivityAt = Date.now();
  flushPendingBackgroundWake();
  layoutViews();
  return broadcastState();
});

ipcMain.handle('account-dialog:set-open', (_event, open) => {
  accountDialogOpen = Boolean(open);
  if (accountDialogOpen) { inboxOpen = false; accountMenuOpen = false; }
  if (!accountDialogOpen) flushPendingBackgroundWake();
  layoutViews(accountDialogOpen ? 'dialog-open' : 'dialog-close');
  if (!accountDialogOpen && !settingsOpen) views.get(activeAccountId)?.webContents.focus();
  return publicState();
});

ipcMain.handle('inbox:set-open', (_event, open) => {
  setInboxOpen(open);
  return broadcastState();
});

ipcMain.handle('account-menu:set-open', (_event, open) => {
  accountMenuOpen = Boolean(open);
  if (accountMenuOpen) inboxOpen = false;
  layoutViews(accountMenuOpen ? 'menu-open' : 'menu-close');
  return publicState();
});

ipcMain.handle('find:set-open', (_event, open) => {
  findOpen = Boolean(open);
  if (findOpen) inboxOpen = false;
  layoutViews(findOpen ? 'find-open' : 'find-close');
  return publicState();
});

ipcMain.handle('settings:set-open', (_event, open) => {
  settingsOpen = Boolean(open);
  if (settingsOpen) { inboxOpen = false; accountMenuOpen = false; }
  if (!settingsOpen) flushPendingBackgroundWake();
  layoutViews(settingsOpen ? 'settings-open' : 'settings-close');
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
  layoutViews('rail-resize');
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
  if (isWindows(PLATFORM) && process.argv.includes('--hidden') && appSettings.showMenuBar) {
    mainWindow?.hide();
  }
  applyAppSettings();
  logDiagnostic('app-started', { version: app.getVersion(), buildTag: BUILD_TAG, platform: PLATFORM, accounts: accounts.length });
  refreshBrowsers(true).then(() => broadcastState()).catch(() => {});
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
      inboxOpen = false;
      layoutViews();
      broadcastState();
    }
  }, 30 * 1000);
  // DOM poll theo sự kiện là đường chính; chu kỳ an toàn 30 giây chỉ
  // là lưới dự phòng (E2E rút xuống 2 giây).
  setTimeout(() => pollDomUnread().catch(() => {}), isE2E ? 3000 : 20000);
  setInterval(() => pollDomUnread().catch(() => {}), isE2E ? 2000 : NOTIFICATION_TIMING.domSafetyPollMs);
  powerMonitor.on('suspend', () => logDiagnostic('system-suspend'));
  powerMonitor.on('resume', () => {
    logDiagnostic('system-resume');
    layoutViews();
  });
  powerMonitor.on('lock-screen', () => {
    if (appSettings.lock.enabled) {
      locked = true;
      inboxOpen = false;
      layoutViews();
      broadcastState();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (!isMac(PLATFORM)) app.quit();
});


app.on('before-quit', async (event) => {
  // Thoát thật (menu/khay/hệ điều hành tắt máy): không để đóng-xuống-
  // khay của Windows chặn lệnh thoát. Bấm X đơn thuần không qua đây.
  if (quittingConfirmed) { explicitQuit = true; return; }
  if (!appSettings.askBeforeQuit && activeDownloads === 0) { explicitQuit = true; return; }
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
    explicitQuit = true;
    app.quit();
  }
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  tray?.destroy();
});
