// Logic thuần quyết định mở liên kết (0.7.8).
//
// Nguyên nhân lỗi cũ: handler popup trả { action: 'deny' } cho link
// ngoài nên window.open() trong trang nhận null và trang (Zalo) báo
// "kiểm tra lại quyền mở popup". Module này chỉ quyết định; main.js
// luôn cho phép tạo cửa sổ con ẩn với http/https/about:blank/mailto/
// tel/blob nội bộ rồi mới quyết định theo điều hướng thật của cửa sổ
// con, nên trang không bao giờ nhận null vì link ngoài.
const { PLATFORMS, AUTH_HOSTS } = require('./accounts');

// Ý định bấm link người dùng (preload báo khi bấm thẻ <a>) còn hiệu
// lực 2 giây để nối cú bấm với popup mà trang mở ngay sau đó, kể cả
// khi trang tự dựng URL đích khác href (Zalo/Messenger hay làm vậy).
const USER_LINK_INTENT_MS = 2000;
// Chống mở trùng khi một cú bấm kích hoạt cả will-navigate lẫn
// window.open: cùng tài khoản + cùng URL đích trong 600ms chỉ mở một
// lần; bấm chủ động sau cửa sổ này vẫn mở tiếp.
const EXTERNAL_DEDUPE_MS = 600;
// Cửa sổ con about:blank ẩn chờ trang gán location; quá 30 giây không
// điều hướng thì đóng lặng lẽ, không hiện cửa sổ trống.
const ABOUT_BLANK_TIMEOUT_MS = 30 * 1000;
// Host trung gian chuyển hướng đã biết của Meta: link đích nằm trong
// tham số u/url/target/redirect, phải gỡ ra mở thẳng đích thay vì kẹt
// trang cảnh báo trong app.
const WRAPPER_HOSTS = [
  'l.facebook.com',
  'lm.facebook.com',
  'l.messenger.com',
  'l.instagram.com',
];
const WRAPPER_PARAMS = ['u', 'url', 'target', 'redirect'];
// Trên host nền tảng chỉ gỡ tham số khi đường dẫn trông như chuyển
// hướng (l.php, redirect, out, away, exit, goto, link, jump,
// external) hoặc tham số tên là "redirect", để không gỡ nhầm link
// nội bộ thật (vd trang chia sẻ có ?u= là nội dung, không phải đích).
const REDIRECT_PATH_PATTERN =
  /(^|\/)(l\.php|redirect|redir|out|away|exit|goto|link|links|jump|external)(\/|$|\.)/i;
const MAX_UNWRAP_DEPTH = 3;

function normalizeHost(hostname = '') {
  return String(hostname || '').trim().toLowerCase().replace(/\.$/, '');
}

function hostMatches(hostname, allowedHosts = []) {
  const host = normalizeHost(hostname);
  if (!host) return false;
  return allowedHosts.some((allowed) => {
    const entry = normalizeHost(allowed);
    return host === entry || host.endsWith(`.${entry}`);
  });
}

function isAuthHost(hostname) {
  return hostMatches(hostname, AUTH_HOSTS);
}

function isPlatformHost(platform, hostname) {
  return hostMatches(hostname, PLATFORMS[platform]?.hosts || []);
}

function isInternalHost(platform, hostname, extraAllowedHosts = []) {
  return (
    isPlatformHost(platform, hostname) ||
    isAuthHost(hostname) ||
    hostMatches(hostname, extraAllowedHosts)
  );
}


// Host đăng nhập riêng của từng nền tảng: popup tới đây là luồng
// đăng nhập/xác thực thật, luôn ở trong app đúng phiên tài khoản.
const PLATFORM_AUTH_HOSTS = {
  zalo: ['id.zalo.me'],
  telegram: ['oauth.telegram.org'],
  instagram: ['accountscenter.facebook.com'],
  whatsapp: [],
  messenger: ['accountscenter.facebook.com'],
};
// Đường dẫn đăng nhập/xác thực trên host nền tảng. Chỉ xét trên host
// nền tảng/auth, nên link example.com/login vẫn là link ngoài.
const AUTH_PATH_PATTERN =
  /(^|\/)(login|login\.php|signin|sign-in|oauth|authorize|auth|checkpoint|two_factor|two-factor|2fa|recover|password|verify|verification)(\/|$|\.)/i;

function isAuthUrl(parsed, platform = '') {
  if (!parsed) return false;
  const host = normalizeHost(parsed.hostname);
  if (isAuthHost(host)) return true;
  if (hostMatches(host, PLATFORM_AUTH_HOSTS[platform] || [])) return true;
  if (!isPlatformHost(platform, host)) return false;
  const pathname = parsed.pathname || '/';
  if (host === 'www.facebook.com' || host === 'facebook.com' || host === 'm.facebook.com') {
    if (/^\/dialog\/oauth(\/|$)/i.test(pathname)) return true;
  }
  if ((host === 'www.instagram.com' || host === 'instagram.com') && /^\/accounts(\/|$)/i.test(pathname)) {
    return true;
  }
  if (AUTH_PATH_PATTERN.test(pathname)) return true;
  // Luồng OAuth nhận diện qua tham số chuẩn, kể cả đường dẫn lạ.
  if (parsed.searchParams.has('client_id')
    && ['code', 'token'].includes(parsed.searchParams.get('response_type') || '')) {
    return true;
  }
  return false;
}

// "Vỏ ứng dụng" của dịch vụ: điều hướng nội bộ thật (danh sách chat,
// chuyển hội thoại, trang chính). Link nền tảng ngoài vỏ này
// (facebook.com/bai-viet, instagram.com/p/..., zalo.me/g/...,
// t.me/kenh) là link nội dung người dùng bấm trong tin nhắn, phải ra
// trình duyệt đã chọn chứ không mở trình duyệt Chat Hub (0.7.8).
function isAppShellUrl(platform, parsed) {
  if (!parsed) return false;
  const host = normalizeHost(parsed.hostname);
  const pathname = parsed.pathname || '/';
  switch (platform) {
    case 'zalo':
      return host === 'chat.zalo.me';
    case 'telegram':
      return host === 'web.telegram.org';
    case 'whatsapp':
      return host === 'web.whatsapp.com';
    case 'instagram':
      return (host === 'www.instagram.com' || host === 'instagram.com')
        && /^\/direct(\/|$)/i.test(pathname);
    case 'messenger':
      if (host === 'www.messenger.com' || host === 'messenger.com') return true;
      if (['www.facebook.com', 'facebook.com', 'm.facebook.com'].includes(host)) {
        return /^\/(messages|messenger)(\/|$)/i.test(pathname);
      }
      if (host === 'business.facebook.com') {
        return /^\/(inbox|messages|messenger)(\/|$)/i.test(pathname);
      }
      return false;
    default:
      return false;
  }
}

function parseUrl(value) {
  try {
    return new URL(String(value || ''));
  } catch {
    return null;
  }
}

function wrapperTarget(parsed, platform) {
  const host = normalizeHost(parsed.hostname);
  const knownWrapper = WRAPPER_HOSTS.includes(host);
  if (!knownWrapper && !isPlatformHost(platform, host)) return null;
  // Không bao giờ gỡ tham số trên host đăng nhập: redirect của luồng
  // auth là một phần của đăng nhập, gỡ ra sẽ phá phiên.
  if (isAuthHost(host)) return null;
  const redirectPath = REDIRECT_PATH_PATTERN.test(parsed.pathname || '');
  for (const param of WRAPPER_PARAMS) {
    if (!knownWrapper && !redirectPath && param !== 'redirect') continue;
    const raw = parsed.searchParams.get(param);
    if (!raw) continue;
    const candidates = [raw];
    try {
      const decoded = decodeURIComponent(raw);
      if (decoded !== raw) candidates.push(decoded);
    } catch {}
    for (const candidate of candidates) {
      const value = candidate.startsWith('//') ? `https:${candidate}` : candidate;
      const target = parseUrl(value);
      if (target && ['http:', 'https:'].includes(target.protocol)) {
        return target.href;
      }
    }
  }
  return null;
}

// Gỡ link trung gian chuyển hướng (tối đa MAX_UNWRAP_DEPTH lớp lồng
// nhau). Trả URL đích cuối cùng; không gỡ được thì giữ nguyên URL gốc.
function unwrapWrapperUrl(url, platform = '') {
  let current = String(url || '');
  let unwrapped = false;
  for (let depth = 0; depth < MAX_UNWRAP_DEPTH; depth += 1) {
    const parsed = parseUrl(current);
    if (!parsed || !['http:', 'https:'].includes(parsed.protocol)) break;
    const target = wrapperTarget(parsed, platform);
    if (!target || target === current) break;
    current = target;
    unwrapped = true;
  }
  return { url: current, unwrapped };
}

function decision(fields) {
  return {
    action: 'block',
    kind: 'blocked',
    url: '',
    host: '',
    scheme: '',
    reason: 'blocked-scheme',
    unwrapped: false,
    ...fields,
  };
}

// Quyết định cho một URL sắp điều hướng (popup hoặc will-navigate).
// action: 'open-external' | 'open-in-app' | 'wait-blank' | 'block'.
// context phân biệt ngữ cảnh (0.7.8):
// - 'popup': window.open/target=_blank/Cmd+bấm/chuột giữa. Link người
//   dùng bấm (userLink từ preload, hoặc popup link thường không kèm
//   kích thước/tên cửa sổ ứng dụng) ra trình duyệt đã chọn kể cả khi
//   là facebook.com/instagram.com/zalo.me. Chỉ popup đăng nhập/xác
//   thực thật và popup chức năng của vỏ ứng dụng (có kích thước hoặc
//   tên cửa sổ riêng, vd gọi điện/xem file) mới ở trong app.
// - 'main': điều hướng khung chính của view tài khoản. Điều hướng
//   trong vỏ ứng dụng (chuyển hội thoại, trang chính) ở trong app;
//   bấm link nội dung nền tảng ngoài vỏ (facebook.com/bai-viet) ra
//   trình duyệt đã chọn.
// - 'child': điều hướng của cửa sổ con. Cửa sổ con đã hiện (auth/
//   chức năng/setting app) điều hướng nội bộ ở lại, link ngoài ra
//   trình duyệt và giữ cửa sổ con; cửa sổ con còn ẩn (about:blank
//   được gán location) xét như popup.
// - 'address-bar': người dùng tự gõ địa chỉ, host nền tảng ở trong
//   app, host ngoài ra trình duyệt đã chọn như trước.
// Tôn trọng setting externalLinks: 'browser'/'chrome'/'coccoc'/'edge'
// mở ra trình duyệt (main.js chọn đích cụ thể), 'app' hiện trong app.
function decideLink({
  url,
  platform = '',
  externalLinks = 'browser',
  extraAllowedHosts = [],
  context = 'main',
  currentUrl = '',
  userLink = false,
  features = '',
  frameName = '',
  childShown = false,
} = {}) {
  const raw = String(url || '');
  const parsed = parseUrl(raw);
  if (!parsed) {
    return decision({ url: raw, reason: 'invalid-url' });
  }
  const scheme = parsed.protocol.replace(/:$/, '').toLowerCase();
  const host = normalizeHost(parsed.hostname);

  if (scheme === 'about') {
    if (['about:blank', 'about:srcdoc'].includes(raw.trim().toLowerCase())) {
      return decision({
        action: 'wait-blank',
        kind: 'about-blank',
        url: raw,
        scheme,
        reason: 'about-blank',
      });
    }
    return decision({ url: raw, host, scheme, reason: 'blocked-scheme' });
  }

  if (scheme === 'mailto' || scheme === 'tel') {
    // mailto/tel không mở trong app được nên luôn ra ứng dụng mặc định,
    // kể cả khi setting externalLinks='app'.
    return decision({
      action: 'open-external',
      kind: scheme,
      url: raw,
      scheme,
      reason: scheme,
    });
  }

  if (scheme === 'blob') {
    // blob: chỉ hiện trong app khi origin bên trong thuộc nền tảng/
    // auth (xem file/ảnh nội bộ); blob của origin ngoài bị chặn vì
    // không mở ra trình duyệt được và không thuộc phiên tài khoản.
    const inner = parseUrl(raw.slice('blob:'.length));
    const innerHost = inner ? normalizeHost(inner.hostname) : '';
    if (
      inner &&
      ['http:', 'https:'].includes(inner.protocol) &&
      isInternalHost(platform, innerHost, extraAllowedHosts)
    ) {
      return decision({
        action: 'open-in-app',
        kind: 'blob',
        url: raw,
        host: innerHost,
        scheme,
        reason: 'blob-internal',
      });
    }
    return decision({ url: raw, host: innerHost, scheme, reason: 'blob-external' });
  }

  if (!['http', 'https'].includes(scheme)) {
    // file/javascript/data/vbscript/chrome/view-source/scheme lạ: chặn
    // an toàn, không treo và không mở ra ngoài.
    return decision({ url: raw, host, scheme, reason: 'blocked-scheme' });
  }

  const { url: finalUrl, unwrapped } = unwrapWrapperUrl(raw, platform);
  const finalParsed = parseUrl(finalUrl);
  const finalHost = normalizeHost(finalParsed?.hostname || '');
  const platformHost = isPlatformHost(platform, finalHost);
  const extraAllowed = hostMatches(finalHost, extraAllowedHosts);
  const auth = isAuthUrl(finalParsed, platform);
  const appShell = extraAllowed || isAppShellUrl(platform, finalParsed);
  const inApp = (kind, reason) => decision({
    action: 'open-in-app', kind, url: finalUrl, host: finalHost, scheme,
    reason: unwrapped ? `wrapper-${reason}` : reason, unwrapped,
  });
  const external = (kind, reason) => decision({
    action: 'open-external', kind, url: finalUrl, host: finalHost, scheme,
    reason: unwrapped ? `wrapper-${reason}` : reason, unwrapped,
  });

  // Đăng nhập/xác thực thật luôn trong app đúng phiên, mọi ngữ cảnh,
  // kể cả khi người dùng vừa bấm link kích hoạt popup auth.
  if (auth) return inApp('auth', 'auth');
  if (externalLinks === 'app') {
    return inApp(platformHost || extraAllowed ? 'internal' : 'external', 'setting-app');
  }

  const popupLike = context === 'popup' || (context === 'child' && !childShown);
  if (popupLike) {
    if (extraAllowed) return inApp('internal', 'internal');
    // Link người dùng bấm trong tin nhắn: ra trình duyệt đã chọn dù
    // đích là facebook.com hay host nền tảng nào khác.
    if (userLink) return external(platformHost ? 'platform-link' : 'external', 'user-link-popup');
    // Popup chức năng của vỏ ứng dụng (gọi điện, xem file...) thường
    // kèm kích thước hoặc tên cửa sổ riêng; giữ trong app đúng phiên.
    const hasWindowSize = /(^|,)\s*(width|height)\s*=/.test(String(features || ''));
    const namedAppWindow = frameName
      && !['_blank', '_top', '_parent', '_self'].includes(String(frameName).toLowerCase());
    if (appShell && (hasWindowSize || namedAppWindow)) {
      return inApp('internal', 'app-popup');
    }
    // Popup link thường còn lại (target=_blank, window.open không kèm
    // dấu hiệu chức năng ứng dụng) là link nội dung: ra trình duyệt.
    return external(platformHost ? 'platform-link' : 'external', 'popup-link');
  }

  if (context === 'child' && childShown) {
    // Cửa sổ con đã hiện (auth/chức năng): điều hướng nội bộ ở lại để
    // không phá luồng, link ngoài ra trình duyệt, giữ cửa sổ con.
    if (platformHost || extraAllowed) return inApp('internal', 'internal');
    return external('external', 'external');
  }

  if (context === 'address-bar') {
    if (platformHost || extraAllowed) return inApp('internal', 'internal');
    return external('external', 'external');
  }

  // Điều hướng khung chính của view tài khoản.
  if (appShell) return inApp('internal', 'internal');
  if (platformHost) {
    // Link nội dung nền tảng ngoài vỏ ứng dụng bấm từ trong dịch vụ
    // (vd facebook.com/bai-viet từ Messenger) ra trình duyệt đã chọn.
    // Chỉ khi trang hiện tại đã là trang nội dung cùng host trong app
    // và không có ý định bấm link rõ ràng mới ở lại, tránh kẹt luồng
    // chuyển hướng nội bộ của chính trang đó.
    const current = parseUrl(currentUrl);
    const currentHost = current ? normalizeHost(current.hostname) : '';
    if (!userLink && currentHost === finalHost && current && !isAppShellUrl(platform, current)) {
      return inApp('internal', 'internal');
    }
    return external('platform-link', 'platform-link-navigation');
  }
  return external('external', 'external');
}

// Quyết định cho popup (window.open/target=_blank/Cmd+bấm/chuột giữa).
// http/https/about:blank/mailto/tel/blob nội bộ luôn 'allow' để trang
// nhận cửa sổ con thật (không null); main.js hiện ẩn rồi quyết định
// theo điều hướng. Chỉ scheme bị chặn mới 'deny'.
// disposition 'background-tab' (Cmd+bấm/chuột giữa) hiện không giành
// focus nếu cuối cùng ở trong app.
function decidePopup({ disposition = 'foreground-tab', ...input } = {}) {
  const result = decideLink({ ...input, context: 'popup' });
  return {
    ...result,
    popup: result.action === 'block' ? 'deny' : 'allow',
    showInactive: disposition === 'background-tab',
    disposition,
  };
}

// Quyết định cho menu chuột phải "Mở liên kết/ảnh bằng trình duyệt":
// người dùng chọn rõ mở bằng trình duyệt nên http/https (đã gỡ
// wrapper) và mailto/tel luôn ra ngoài; scheme khác bị chặn, không
// đưa vào menu.
function decideExplicitBrowserOpen({ url, platform = '' } = {}) {
  const raw = String(url || '');
  const parsed = parseUrl(raw);
  if (!parsed) return decision({ url: raw, reason: 'invalid-url' });
  const scheme = parsed.protocol.replace(/:$/, '').toLowerCase();
  if (scheme === 'mailto' || scheme === 'tel') {
    return decision({
      action: 'open-external',
      kind: scheme,
      url: raw,
      scheme,
      reason: scheme,
    });
  }
  if (!['http', 'https'].includes(scheme)) {
    return decision({
      url: raw,
      host: normalizeHost(parsed.hostname),
      scheme,
      reason: 'blocked-scheme',
    });
  }
  const { url: finalUrl, unwrapped } = unwrapWrapperUrl(raw, platform);
  const finalHost = normalizeHost(parseUrl(finalUrl)?.hostname || '');
  return decision({
    action: 'open-external',
    kind: isAuthHost(finalHost)
      ? 'auth'
      : isPlatformHost(platform, finalHost)
        ? 'internal'
        : 'external',
    url: finalUrl,
    host: finalHost,
    scheme,
    reason: unwrapped ? 'wrapper-external' : 'explicit-browser',
    unwrapped,
  });
}

// Chống mở trùng cùng tài khoản + cùng URL đích trong cửa sổ ngắn.
// Lần kích hoạt trùng không gia hạn cửa sổ, nên bấm chủ động sau
// windowMs tính từ lần mở đầu vẫn mở tiếp.
function createExternalOpenDeduper({
  windowMs = EXTERNAL_DEDUPE_MS,
  now = () => Date.now(),
} = {}) {
  const lastOpenAt = new Map();
  return {
    windowMs,
    shouldOpen(accountId, url, at = now()) {
      for (const [key, openedAt] of lastOpenAt) {
        if (at - openedAt >= windowMs) lastOpenAt.delete(key);
      }
      const key = `${accountId}\n${url}`;
      const previous = lastOpenAt.get(key);
      if (previous !== undefined && at - previous < windowMs) return false;
      lastOpenAt.set(key, at);
      return true;
    },
    reset() {
      lastOpenAt.clear();
    },
  };
}

module.exports = {
  USER_LINK_INTENT_MS,
  EXTERNAL_DEDUPE_MS,
  ABOUT_BLANK_TIMEOUT_MS,
  WRAPPER_HOSTS,
  WRAPPER_PARAMS,
  MAX_UNWRAP_DEPTH,
  AUTH_HOSTS,
  hostMatches,
  isAuthHost,
  isPlatformHost,
  isInternalHost,
  isAuthUrl,
  isAppShellUrl,
  unwrapWrapperUrl,
  decideLink,
  decidePopup,
  decideExplicitBrowserOpen,
  createExternalOpenDeduper,
};
