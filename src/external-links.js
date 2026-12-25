// Logic thuần quyết định mở liên kết (0.8.9 settings-view-fix-1; giữ sửa cửa sổ trắng 0.8.4).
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
const BUILD_TAG = 'settings-view-fix-1';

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
  muse: ['auth.muse.ai', 'auth.meta.com', 'accountscenter.facebook.com'],
  chatgpt: ['auth.openai.com'],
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
  const pathnameEarly = parsed.pathname || '/';
  // Muse (log máy thật 0.8.9): chuỗi xác nhận mã đi qua
  // auth.muse.ai/aymh -> facebook/instagram /aymh/redirect-cycle ->
  // auth.meta.com/aymh -> muse.ai, rồi bootstrap phiên
  // auth.meta.com/hatch/session/bootstrap. Chỉ nhận diện đúng các
  // đường auth này cho tài khoản Muse; không biến facebook/instagram/
  // meta thành host nội bộ cho mọi tài khoản/link nội dung.
  if (platform === 'muse') {
    if (['www.facebook.com', 'facebook.com', 'm.facebook.com', 'www.instagram.com', 'instagram.com'].includes(host)
      && /^\/aymh(\/|$)/i.test(pathnameEarly)) return true;
    if ((host === 'muse.ai' || host === 'www.muse.ai')
      && /^\/(aymh|hatch\/session\/bootstrap)(\/|$)/i.test(pathnameEarly)) return true;
  }
  // ChatGPT/OpenAI bootstrap/callback/session trên host chính thức.
  if (platform === 'chatgpt'
    && ['chatgpt.com', 'www.chatgpt.com', 'chat.openai.com'].includes(host)
    && /^\/(api\/auth|auth|oauth|session|bootstrap|callback)(\/|$)/i.test(pathnameEarly)) return true;
  // Bootstrap/callback phiên tự động của AI trên host đồng bộ lạ:
  // chỉ đường dẫn rất hẹp, không nhận diện mọi /login của link nội dung.
  if (['muse', 'chatgpt'].includes(platform)
    && /^\/(hatch\/session\/bootstrap|session\/bootstrap|auth\/callback|oauth\/callback)(\/|$)/i.test(pathnameEarly)) return true;
  if (!isPlatformHost(platform, host)) return false;
  const pathname = parsed.pathname || '/';
  if (host === 'www.facebook.com' || host === 'facebook.com' || host === 'm.facebook.com') {
    if (/^\/dialog\/oauth(\/|$)/i.test(pathname)) return true;
  }
  if ((host === 'www.instagram.com' || host === 'instagram.com') && /^\/accounts(\/|$)/i.test(pathname)) {
    return true;
  }
  if (AUTH_PATH_PATTERN.test(pathname)) return true;
  // Luồng đăng nhập Zalo QR: id.zalo.me/account?continue=chat.zalo.me
  // và các trang trung gian zalo.me/pc|account có continue về vỏ ứng
  // dụng. Nhận diện qua tham số continue/next/redirect_uri trỏ về vỏ
  // ứng dụng/host nền tảng để không bị coi link nội dung ngoài vỏ và
  // đẩy ra trình duyệt ngoài, làm QR quét xong không vào được app.
  if (platform === 'zalo' && (host === 'zalo.me' || host === 'www.zalo.me')
    && /^\/(pc|account|login)(\/|$)/i.test(pathname)) return true;
  for (const param of ['continue', 'next', 'redirect_uri', 'return_url']) {
    const raw = parsed.searchParams.get(param);
    if (!raw) continue;
    let target = null;
    try { target = new URL(raw, parsed.origin); } catch {}
    if (target && (isAppShellUrl(platform, target)
      || hostMatches(normalizeHost(target.hostname), PLATFORM_AUTH_HOSTS[platform] || []))) {
      return true;
    }
  }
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
    case 'muse':
      return host === 'muse.ai' || host === 'www.muse.ai';
    case 'chatgpt':
      return host === 'chatgpt.com' || host === 'www.chatgpt.com' || host === 'chat.openai.com';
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
  if (isAuthHost(host) || isAuthUrl(parsed, platform)) return null;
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
    path: '',
    scheme: '',
    reason: 'blocked-scheme',
    unwrapped: false,
    // Chỉ auth/popup chức năng/setting-app mới duyệt hiện cửa sổ con.
    // Bước trung gian nền tảng (redirect.zalo.me) là tạm giữ ẩn chờ
    // redirect tới đích cuối, tuyệt đối không hiện trang trắng.
    showChild: false,
    ...fields,
  };
}


// Link nội dung rõ ràng trong tin nhắn (QR-fix-3): chỉ những đích
// này mới được ra trình duyệt khi là host nền tảng. Đường dẫn nền
// tảng lạ/không rõ (bước trung gian đăng nhập, đổi tài khoản, QR)
// luôn ở trong app, kể cả khi có click intent, vì máy thật cho thấy
// nhận diện từng URL auth là không đủ chắc.
function isClearContentLink(platform, parsed) {
  if (!parsed) return false;
  const host = normalizeHost(parsed.hostname);
  const pathname = parsed.pathname || '/';
  if (platform === 'zalo') return host === 'zalo.me' && /^\/g\//i.test(pathname);
  if (platform === 'telegram') {
    return (host === 't.me' && /^\/[^/]+/i.test(pathname))
      || (host === 'telegram.org' && pathname !== '/');
  }
  if (platform === 'whatsapp') {
    return host === 'api.whatsapp.com' || (host === 'whatsapp.com' && pathname !== '/');
  }
  if (platform === 'instagram') {
    return (host === 'www.instagram.com' || host === 'instagram.com')
      && /^\/(p|reel|reels|stories|tv)\//i.test(pathname);
  }
  if (platform === 'muse') {
    return (host === 'muse.ai' || host === 'www.muse.ai') && /^\/share\//i.test(pathname);
  }
  if (platform === 'chatgpt') {
    return (host === 'chatgpt.com' || host === 'www.chatgpt.com' || host === 'chat.openai.com')
      && /^\/share\//i.test(pathname);
  }
  if (platform === 'messenger') {
    if (host === 'www.messenger.com' || host === 'messenger.com') return /^\/t\//i.test(pathname);
    if (['www.facebook.com','facebook.com','m.facebook.com','business.facebook.com'].includes(host)) {
      if (/^\/(groups|post|posts|watch|reel|reels|photo|photos|videos|events|marketplace|pages|share|profile\.php|sharer|story\.php|permalink\.php)(\/|$|\.)/i.test(pathname)) return true;
      // Trang cá nhân/page một đoạn: facebook.com/some.page
      return /^\/[-A-Za-z0-9._]+\/?$/i.test(pathname) && pathname !== '/';
    }
  }
  return false;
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
  loginMode = false,
  automatic = false,
  userLinkExact = null,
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
        showChild: true,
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
  const inApp = (kind, reason, showChild = kind === 'auth') => decision({
    action: 'open-in-app', kind, url: finalUrl, host: finalHost, path: finalParsed?.pathname || '/', scheme,
    reason: unwrapped ? `wrapper-${reason}` : reason, unwrapped, showChild,
  });
  const external = (kind, reason) => decision({
    action: 'open-external', kind, url: finalUrl, host: finalHost, path: finalParsed?.pathname || '/', scheme,
    reason: unwrapped ? `wrapper-${reason}` : reason, unwrapped,
  });

  const clearContentLink = isClearContentLink(platform, finalParsed);
  // Share/Reels là đích nội dung không thể là bước auth/chức năng.
  // Chỉ nhóm hẹp này được ra trình duyệt khi intent đã mất qua
  // redirect; link nền tảng tự động khác vẫn ở app như QR-fix-3.
  const unambiguousContentLink = platform === 'messenger'
    && ['www.facebook.com', 'facebook.com', 'm.facebook.com'].includes(finalHost)
    && /^\/(share|reel|reels)(\/|$)/i.test(finalParsed?.pathname || '/');
  const currentParsedForShell = parseUrl(currentUrl);
  const currentIsAppShell = Boolean(currentParsedForShell
    && (isAppShellUrl(platform, currentParsedForShell)
      || hostMatches(normalizeHost(currentParsedForShell.hostname), extraAllowedHosts)));
  // Đăng nhập/xác thực thật luôn trong app đúng phiên, mọi ngữ cảnh,
  // kể cả khi người dùng vừa bấm link kích hoạt popup auth.
  if (auth) return inApp('auth', 'auth');
  // Đang ở trang đăng nhập/xác thực (vd QR Zalo id.zalo.me) thì mọi
  // điều hướng/popup tới host nền tảng là một phần của luồng đăng
  // nhập, ở lại app đúng phiên; link ngoài nền tảng vẫn ra trình
  // duyệt như thường, link nội dung trong tin nhắn không bị ảnh hưởng
  // vì trang hiện tại lúc đó là vỏ ứng dụng, không phải trang auth.
  const currentParsed = parseUrl(currentUrl);
  const currentIsAuth = Boolean(currentParsed && isAuthUrl(currentParsed, platform));
  if (currentIsAuth && (platformHost || (!userLink && context !== 'address-bar' && context !== 'popup'))) {
    return inApp('auth', 'auth-flow');
  }
  // QR-fix-4 (log máy thật 0.8.2): id.zalo.me/account/checksession
  // redirect máy chủ sang jr.zaloapp.com/jr/syncsession — host hệ
  // sinh thái đồng bộ phiên chưa từng biết, không thuộc danh sách
  // host nền tảng/auth nên bị đẩy sang Chrome giữa luồng QR.
  // Redirect máy chủ không phải cú bấm của người dùng: từ trang
  // auth, mọi redirect tự động ở lại app đúng partition bất kể host
  // đích lạ, kể cả login-mode lỡ tắt.
  if (automatic && currentIsAuth && context !== 'address-bar') {
    return inApp('auth', 'auth-redirect');
  }
  // Chế độ đăng nhập theo tài khoản (QR-fix-4): khi tài khoản chưa
  // tới vỏ chat ổn định, mọi điều hướng/redirect/popup tự động là
  // một phần của luồng login/QR/đồng bộ phiên, ở lại app đúng
  // partition bất kể host đích (kể cả host hệ sinh thái chưa biết
  // như jr.zaloapp.com), URL trung gian hay lựa chọn trình duyệt.
  // Chỉ hai ngoại lệ ra trình duyệt: link nội dung rõ ràng bấm thật,
  // và link ngoài bấm thật đúng href (userLinkExact) không qua
  // redirect. Click intent lỏng do trang tự dựng đích khác href
  // không đủ, vì nút đăng nhập cũng tạo intent như vậy.
  if (loginMode && context !== 'address-bar') {
    const exactUserLink = userLink && (userLinkExact ?? context !== 'popup');
    // Link nội dung Facebook rõ ràng (share/reel/...) từ vỏ Messenger
    // hoặc trong chuỗi cửa sổ con của cú bấm đó là nội dung, không
    // phải bước đăng nhập, kể cả login-mode chưa kịp thoát và ý định
    // bấm đã bị tiêu thụ ở popup-initial trước redirect sang reel.
    const clearContent = clearContentLink
      && (userLink || (unambiguousContentLink && (context === 'child' || currentIsAppShell)));
    const exactExternal = exactUserLink && !automatic && !platformHost
      && !extraAllowed && !isAuthHost(finalHost);
    if (!clearContent && !exactExternal) {
      return inApp('auth', 'login-mode');
    }
  }
  if (externalLinks === 'app') {
    return inApp(platformHost || extraAllowed ? 'internal' : 'external', 'setting-app', true);
  }

  const popupLike = context === 'popup' || (context === 'child' && !childShown);
  if (popupLike) {
    if (extraAllowed) return inApp('internal', 'internal', true);
    // Host nền tảng/auth: chỉ link nội dung rõ ràng + cú bấm thật
    // mới ra trình duyệt. Popup tự động/redirect/about:blank gán
    // location tới host nền tảng luôn ở app (luồng đăng nhập/QR).
    if (platformHost || isAuthHost(finalHost)) {
      if (clearContentLink && (userLink || (unambiguousContentLink && (context === 'child' || currentIsAppShell)))) {
        return external('platform-link', 'user-link-popup');
      }
      const hasSize = /(^|,)\s*(width|height)\s*=/.test(String(features || ''));
      const named = frameName && !['_blank','_top','_parent','_self'].includes(String(frameName).toLowerCase());
      return inApp('internal', appShell && (hasSize || named) ? 'app-popup' : 'platform-popup-in-app', Boolean(appShell && (hasSize || named)));
    }
    if (userLink) return external('external', 'user-link-popup');
    // Popup chức năng của vỏ ứng dụng (gọi điện, xem file...) thường
    // kèm kích thước hoặc tên cửa sổ riêng; giữ trong app đúng phiên.
    const hasWindowSize = /(^|,)\s*(width|height)\s*=/.test(String(features || ''));
    const namedAppWindow = frameName
      && !['_blank', '_top', '_parent', '_self'].includes(String(frameName).toLowerCase());
    if (appShell && (hasWindowSize || namedAppWindow)) {
      return inApp('internal', 'app-popup', true);
    }
    return external('external', 'popup-link');
  }

  if (context === 'child' && childShown) {
    // Cửa sổ con đã hiện (auth/chức năng): điều hướng nội bộ ở lại để
    // không phá luồng, link ngoài ra trình duyệt, giữ cửa sổ con.
    if (platformHost || extraAllowed) return inApp('internal', 'internal', true);
    return external('external', 'external');
  }

  if (context === 'address-bar') {
    if (platformHost || extraAllowed) return inApp('internal', 'internal');
    return external('external', 'external');
  }

  // Điều hướng khung chính của view tài khoản.
  if (appShell) return inApp('internal', 'internal');
  if (platformHost || isAuthHost(finalHost)) {
    // Chỉ link nội dung rõ ràng, bấm thật, từ vỏ chat mới ra trình
    // duyệt. Điều hướng/redirect tự động tới host nền tảng (kể cả
    // bước trung gian đăng nhập lạ) ở lại app đúng phiên.
    const current = parseUrl(currentUrl);
    if (clearContentLink && (userLink || unambiguousContentLink)
      && current && (isAppShellUrl(platform, current) || hostMatches(normalizeHost(current.hostname), extraAllowedHosts))) {
      return external('platform-link', 'platform-link-navigation');
    }
    return inApp('internal', 'platform-navigation-in-app');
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
function decideExplicitBrowserOpen({ url, platform = '', loginMode = false } = {}) {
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
  const finalParsed = parseUrl(finalUrl);
  const finalHost = normalizeHost(finalParsed?.hostname || '');
  if (isAuthUrl(finalParsed, platform) || (loginMode && (isPlatformHost(platform, finalHost) || isAuthHost(finalHost)))) {
    return decision({
      action: 'open-in-app', kind: 'auth', url: finalUrl, host: finalHost,
      path: finalParsed?.pathname || '', scheme,
      reason: loginMode ? 'login-mode' : 'auth', unwrapped, showChild: true,
    });
  }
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

// --- Chế độ đăng nhập theo tài khoản (QR-fix-4) ---
// Bản auth-flow trước chỉ nhận diện từng URL auth/trung gian; máy
// thật vẫn có bước trung gian lạ bị chốt quyết định mở trình duyệt
// ngoài trước khi tới id.zalo.me. Nay trạng thái theo tài khoản:
// bắt đầu ở login-mode, chỉ thoát khi vỏ chat chính thức tải xong,
// ổn định một lúc và DOM không còn dấu hiệu QR/đăng nhập. Gặp lại
// URL auth thì vào lại login-mode. Nhờ vậy chuỗi trung gian nào
// trong lúc đăng nhập cũng ở lại đúng phiên, còn sau đăng nhập link
// nội dung vẫn ra trình duyệt đã chọn.
const LOGIN_SHELL_STABLE_MS = 3000;
const LOGIN_MODE_MAX_SHELL_MS = 60000;

function isLoginEntryUrl(platform, url, extraAllowedHosts = []) {
  const parsed = parseUrl(url);
  if (!parsed || !['http:', 'https:'].includes(parsed.protocol)) return false;
  if (isAuthUrl(parsed, platform)) return true;
  const host = normalizeHost(parsed.hostname);
  // Đang ở host nền tảng nhưng ngoài vỏ chat (vd zalo.me/pc lạ,
  // facebook.com/login biến thể) khi chưa đăng nhập: coi là luồng
  // đăng nhập, trừ khi đã biết chắc đang ở vỏ chat (caller quyết).
  return isPlatformHost(platform, host) && !isAppShellUrl(platform, parsed)
    && !hostMatches(host, extraAllowedHosts);
}

function createLoginModeTracker({ now = () => Date.now() } = {}) {
  const states = new Map();
  const get = (accountId) => {
    if (!states.has(accountId)) {
      states.set(accountId, { active: true, shellSince: null, enteredAt: now() });
    }
    return states.get(accountId);
  };
  return {
    isActive(accountId) { return get(accountId).active; },
    enter(accountId) {
      const state = get(accountId);
      if (!state.active) { state.active = true; state.enteredAt = now(); }
      state.shellSince = null;
      return state.active;
    },
    // Quan sát URL khung chính. Trả trạng thái sau quan sát.
    // shellStableMs/domLoginLike do caller (main) cung cấp khi vỏ
    // chat đã tải xong; tracker thuần để test đỏ/xanh chuỗi sự kiện.
    observe(accountId, platform, url, { extraAllowedHosts = [], domLoginLike = null } = {}) {
      const state = get(accountId);
      const parsed = parseUrl(url);
      if (!parsed || !['http:', 'https:'].includes(parsed.protocol)) return state.active;
      const host = normalizeHost(parsed.hostname);
      const shell = hostMatches(host, extraAllowedHosts) || isAppShellUrl(platform, parsed);
      if (!shell) {
        // Ngoài vỏ chat: host nền tảng/auth là luồng đăng nhập.
        // Host lạ (vd jr.zaloapp.com đồng bộ phiên) trong lúc đang
        // login-mode cũng là một bước của chuỗi auth: giữ nguyên
        // login-mode và không tính thời gian ở vỏ chat.
        if (isPlatformHost(platform, host) || isAuthHost(host) || isAuthUrl(parsed, platform)) {
          state.active = true;
        }
        if (state.active) state.shellSince = null;
        return state.active;
      }
      if (!state.active) return false;
      if (state.shellSince === null) state.shellSince = now();
      const shellFor = now() - state.shellSince;
      // QR-fix-3: trang QR Zalo nằm ngay trên vỏ chat.zalo.me nên
      // vỏ ổn định không có nghĩa đã đăng nhập. Chỉ thoát khi DOM
      // xác nhận không còn QR/đăng nhập; DOM còn QR hoặc không rõ
      // thì giữ login-mode, không tự thoát sau 60 giây như QR-fix-3
      // (anh thêm Zalo thứ 2, chờ quét quá 60 giây là bị đẩy Chrome).
      if (shellFor >= LOGIN_SHELL_STABLE_MS && domLoginLike === false) {
        state.active = false;
        state.shellSince = null;
      }
      return state.active;
    },
    forceExit(accountId) { const st=get(accountId); st.active=false; st.shellSince=null; return false; },
    reset(accountId) { states.delete(accountId); },
  };
}

module.exports = {
  USER_LINK_INTENT_MS,
  EXTERNAL_DEDUPE_MS,
  ABOUT_BLANK_TIMEOUT_MS,
  WRAPPER_HOSTS,
  WRAPPER_PARAMS,
  MAX_UNWRAP_DEPTH,
  BUILD_TAG,
  LOGIN_SHELL_STABLE_MS,
  LOGIN_MODE_MAX_SHELL_MS,
  isLoginEntryUrl,
  createLoginModeTracker,
  AUTH_HOSTS,
  hostMatches,
  isAuthHost,
  isPlatformHost,
  isInternalHost,
  isAuthUrl,
  isAppShellUrl,
  isClearContentLink,
  unwrapWrapperUrl,
  decideLink,
  decidePopup,
  decideExplicitBrowserOpen,
  createExternalOpenDeduper,
};
