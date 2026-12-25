const test = require('node:test');
const assert = require('node:assert/strict');
const {
  USER_LINK_INTENT_MS,
  EXTERNAL_DEDUPE_MS,
  ABOUT_BLANK_TIMEOUT_MS,
  WRAPPER_HOSTS,
  WRAPPER_PARAMS,
  decideLink,
  decidePopup,
  decideExplicitBrowserOpen,
  unwrapWrapperUrl,
  createExternalOpenDeduper,
  isAuthUrl,
  isAppShellUrl,
  BUILD_TAG,
  createLoginModeTracker,
} = require('../src/external-links');

const browser = { externalLinks: 'browser' };
const inApp = { externalLinks: 'app' };

test('hằng số link ngoài: dedupe 600ms, timeout about:blank 30 giây, wrapper Meta', () => {
  assert.equal(USER_LINK_INTENT_MS, 2000);
  assert.equal(EXTERNAL_DEDUPE_MS, 600);
  assert.equal(ABOUT_BLANK_TIMEOUT_MS, 30000);
  assert.deepEqual(WRAPPER_HOSTS, [
    'l.facebook.com',
    'lm.facebook.com',
    'l.messenger.com',
    'l.instagram.com',
  ]);
  assert.deepEqual(WRAPPER_PARAMS, ['u', 'url', 'target', 'redirect']);
});

test('link http/https ngoài mở trình duyệt mặc định khi setting browser', () => {
  for (const url of ['https://example.com/bai-viet', 'http://example.com/a?b=1']) {
    const result = decideLink({ url, platform: 'zalo', ...browser });
    assert.equal(result.action, 'open-external', url);
    assert.equal(result.kind, 'external', url);
    assert.equal(result.url, url);
    assert.equal(result.host, 'example.com');
  }
});

test('link ngoài hiện trong app khi setting externalLinks=app', () => {
  const result = decideLink({ url: 'https://example.com/', platform: 'zalo', ...inApp });
  assert.equal(result.action, 'open-in-app');
  assert.equal(result.kind, 'external');
  assert.equal(result.reason, 'setting-app');
});

test('điều hướng nội bộ thật trong vỏ ứng dụng ở trong app (0.7.8)', () => {
  const cases = [
    ['zalo', 'https://chat.zalo.me/'],
    ['telegram', 'https://web.telegram.org/a/#123'],
    ['messenger', 'https://www.messenger.com/t/123'],
    ['messenger', 'https://www.facebook.com/messages/t/123'],
    ['messenger', 'https://business.facebook.com/inbox'],
    ['instagram', 'https://www.instagram.com/direct/inbox/'],
    ['whatsapp', 'https://web.whatsapp.com/'],
  ];
  for (const [platform, url] of cases) {
    const result = decideLink({
      url, platform, context: 'main',
      currentUrl: 'https://www.messenger.com/t/999', ...browser,
    });
    assert.equal(result.action, 'open-in-app', `${platform} ${url}`);
    assert.equal(result.kind, 'internal', `${platform} ${url}`);
    assert.equal(isAppShellUrl(platform, new URL(url)), true, url);
  }
});

test('link nội dung nền tảng ngoài vỏ ứng dụng ra trình duyệt đã chọn (0.7.8)', () => {
  // Anh báo 0.7.7: chọn Chrome mà bấm link facebook từ Messenger vẫn
  // mở trình duyệt Chat Hub vì facebook.com bị coi nội bộ.
  const cases = [
    ['messenger', 'https://www.facebook.com/groups/123/posts/456', 'https://www.messenger.com/t/1'],
    ['messenger', 'https://www.facebook.com/some.page', 'https://www.facebook.com/messages/t/1'],
    ['instagram', 'https://www.instagram.com/p/abc/', 'https://www.instagram.com/direct/inbox/'],
    ['zalo', 'https://zalo.me/g/abc', 'https://chat.zalo.me/'],
    ['telegram', 'https://t.me/kenh', 'https://web.telegram.org/a/'],
    ['telegram', 'https://telegram.org/faq', 'https://web.telegram.org/a/'],
    ['whatsapp', 'https://api.whatsapp.com/send?phone=8490', 'https://web.whatsapp.com/'],
  ];
  for (const [platform, url, currentUrl] of cases) {
    for (const externalLinks of ['browser', 'chrome', 'coccoc', 'edge']) {
      const result = decideLink({ url, platform, externalLinks, context: 'main', currentUrl, userLink: true });
      assert.equal(result.action, 'open-external', `${platform} ${url} ${externalLinks}`);
      assert.equal(result.kind, 'platform-link', `${platform} ${url}`);
    }
    // Setting mở trong app vẫn hiện trong app.
    assert.equal(decideLink({ url, platform, context: 'main', currentUrl, ...inApp }).action, 'open-in-app', url);
  }
});

test('popup link facebook trong tin nhắn Messenger ra trình duyệt, không cửa sổ Chat Hub (0.7.8)', () => {
  for (const externalLinks of ['browser', 'chrome', 'coccoc', 'edge']) {
    const result = decidePopup({
      url: 'https://www.facebook.com/groups/123/posts/456',
      platform: 'messenger', externalLinks, userLink: true,
    });
    assert.equal(result.action, 'open-external', externalLinks);
    assert.equal(result.kind, 'platform-link');
    assert.equal(result.reason, 'user-link-popup');
    assert.equal(result.popup, 'allow');
  }
  // QR-fix-3: không có tín hiệu bấm link, popup tới host nền tảng
  // ở lại app (có thể là luồng đăng nhập), không ra trình duyệt.
  assert.equal(decidePopup({
    url: 'https://www.facebook.com/post/1', platform: 'messenger', externalLinks: 'chrome',
  }).action, 'open-in-app');
  // Cmd+bấm/chuột giữa (background-tab) cũng ra trình duyệt.
  const background = decidePopup({
    url: 'https://www.facebook.com/post/1', platform: 'messenger',
    externalLinks: 'chrome', disposition: 'background-tab', userLink: true,
  });
  assert.equal(background.action, 'open-external');
  assert.equal(background.showInactive, true);
});

test('popup chức năng vỏ ứng dụng có kích thước/tên riêng ở trong app (0.7.8)', () => {
  const call = decidePopup({
    url: 'https://www.messenger.com/call/123', platform: 'messenger',
    externalLinks: 'chrome', features: 'width=900,height=700',
  });
  assert.equal(call.action, 'open-in-app');
  assert.equal(call.reason, 'app-popup');
  const named = decidePopup({
    url: 'https://chat.zalo.me/viewer/file', platform: 'zalo',
    externalLinks: 'chrome', frameName: 'zalo-file-viewer',
  });
  assert.equal(named.action, 'open-in-app');
  // Đích vỏ ứng dụng không phải link nội dung rõ ràng: ở lại app
  // kể cả có click intent (tránh đẩy luồng đăng nhập ra Chrome).
  assert.equal(decidePopup({
    url: 'https://chat.zalo.me/viewer/file', platform: 'zalo',
    externalLinks: 'chrome', features: 'width=900,height=700', userLink: true,
  }).action, 'open-in-app');
});

test('popup đăng nhập/xác thực thật ở trong app mọi nền tảng (0.7.8)', () => {
  const cases = [
    ['messenger', 'https://www.facebook.com/dialog/oauth?client_id=1&response_type=code'],
    ['messenger', 'https://www.facebook.com/login.php'],
    ['messenger', 'https://www.facebook.com/checkpoint/123'],
    ['messenger', 'https://accountscenter.facebook.com/'],
    ['instagram', 'https://www.instagram.com/accounts/login/'],
    ['zalo', 'https://id.zalo.me/account'],
    ['telegram', 'https://oauth.telegram.org/auth'],
  ];
  for (const [platform, url] of cases) {
    const result = decidePopup({ url, platform, externalLinks: 'chrome', userLink: true });
    assert.equal(result.action, 'open-in-app', url);
    assert.equal(result.kind, 'auth', url);
    assert.equal(isAuthUrl(new URL(url), platform), true, url);
  }
  // example.com/login không phải auth của nền tảng.
  assert.equal(decidePopup({
    url: 'https://example.com/login', platform: 'messenger', externalLinks: 'chrome',
  }).action, 'open-external');
});

test('cửa sổ con đã hiện: nội bộ ở lại, link ngoài ra trình duyệt giữ cửa sổ (0.7.8)', () => {
  assert.equal(decideLink({
    url: 'https://www.facebook.com/messages/t/1', platform: 'messenger',
    externalLinks: 'chrome', context: 'child', childShown: true,
  }).action, 'open-in-app');
  assert.equal(decideLink({
    url: 'https://example.com/', platform: 'messenger',
    externalLinks: 'chrome', context: 'child', childShown: true,
  }).action, 'open-external');
  // Cửa sổ con còn ẩn được gán location link facebook không click
  // intent: ở lại app (QR-fix-3).
  assert.equal(decideLink({
    url: 'https://www.facebook.com/post/1', platform: 'messenger',
    externalLinks: 'chrome', context: 'child', childShown: false,
  }).action, 'open-in-app');
});

test('host của nền tảng khác vẫn là link ngoài', () => {
  assert.equal(
    decideLink({ url: 'https://www.messenger.com/', platform: 'zalo', ...browser }).action,
    'open-external',
  );
  assert.equal(
    decideLink({ url: 'https://chat.zalo.me/', platform: 'telegram', ...browser }).action,
    'open-external',
  );
  assert.equal(
    decideLink({ url: 'https://web.whatsapp.com/', platform: 'instagram', ...browser }).action,
    'open-external',
  );
});

test('host giả mạo giống nền tảng không được coi là nội bộ', () => {
  for (const url of [
    'https://chat.zalo.me.evil.example/',
    'https://evilzalo.me.example/',
    'https://www.facebook.com.evil.example/',
    'https://notmessenger.com/',
  ]) {
    const platform = url.includes('facebook') || url.includes('messenger') ? 'messenger' : 'zalo';
    assert.equal(decideLink({ url, platform, ...browser }).action, 'open-external', url);
  }
});

test('popup auth Google/Apple/Microsoft ở trong app đúng phiên mọi nền tảng', () => {
  for (const platform of ['zalo', 'telegram', 'messenger', 'instagram', 'whatsapp']) {
    for (const url of [
      'https://accounts.google.com/o/oauth2/auth',
      'https://appleid.apple.com/auth/authorize',
      'https://login.microsoftonline.com/common/oauth2/authorize',
    ]) {
      const result = decidePopup({ url, platform, ...browser });
      assert.equal(result.popup, 'allow', `${platform} ${url}`);
      assert.equal(result.action, 'open-in-app', `${platform} ${url}`);
      assert.equal(result.kind, 'auth', `${platform} ${url}`);
    }
  }
});

test('about:blank chờ trang gán location, không deny popup', () => {
  const result = decidePopup({ url: 'about:blank', platform: 'zalo', ...browser });
  assert.equal(result.popup, 'allow');
  assert.equal(result.action, 'wait-blank');
  assert.equal(result.kind, 'about-blank');
  assert.equal(decideLink({ url: 'about:srcdoc', platform: 'zalo', ...browser }).action, 'wait-blank');
  assert.equal(decidePopup({ url: 'about:config', platform: 'zalo', ...browser }).popup, 'deny');
});

test('mailto/tel mở ứng dụng mặc định kể cả setting app', () => {
  for (const setting of [browser, inApp]) {
    assert.equal(decideLink({ url: 'mailto:ai@example.com', platform: 'zalo', ...setting }).action, 'open-external');
    assert.equal(decideLink({ url: 'tel:+84901234567', platform: 'zalo', ...setting }).action, 'open-external');
    assert.equal(decidePopup({ url: 'mailto:ai@example.com', platform: 'zalo', ...setting }).popup, 'allow');
  }
});

test('scheme file/javascript/data và scheme lạ bị chặn an toàn', () => {
  for (const url of [
    'file:///etc/passwd',
    'javascript:alert(1)',
    'data:text/html,<script>1</script>',
    'vbscript:msgbox',
    'chrome://settings',
    'view-source:https://example.com/',
    'ftp://example.com/file',
    'sms:+84901234567',
    'x-apple.systempreferences:com.apple.preference',
    'khong-phai-url',
    '',
  ]) {
    const result = decidePopup({ url, platform: 'zalo', ...browser });
    assert.equal(result.action, 'block', url);
    assert.equal(result.popup, 'deny', url);
  }
});

test('blob nội bộ hiện trong app, blob origin ngoài bị chặn', () => {
  const internal = decidePopup({
    url: 'blob:https://chat.zalo.me/550e8400-e29b-41d4-a716-446655440000',
    platform: 'zalo',
    ...browser,
  });
  assert.equal(internal.action, 'open-in-app');
  assert.equal(internal.popup, 'allow');
  assert.equal(internal.reason, 'blob-internal');
  const external = decidePopup({
    url: 'blob:https://example.com/550e8400-e29b-41d4-a716-446655440000',
    platform: 'zalo',
    ...browser,
  });
  assert.equal(external.action, 'block');
  assert.equal(external.popup, 'deny');
  assert.equal(external.reason, 'blob-external');
});

test('gỡ wrapper Messenger l.facebook.com/l.php?u= mở thẳng đích ngoài', () => {
  const target = 'https://example.com/bai-viet?x=1';
  const wrapper = `https://l.facebook.com/l.php?u=${encodeURIComponent(target)}&h=abc`;
  const result = decideLink({ url: wrapper, platform: 'messenger', ...browser });
  assert.equal(result.action, 'open-external');
  assert.equal(result.url, target);
  assert.equal(result.unwrapped, true);
  assert.equal(result.reason, 'wrapper-external');
});

test('gỡ wrapper lm.facebook.com, l.messenger.com, l.instagram.com', () => {
  const target = 'https://example.com/dich';
  for (const host of ['lm.facebook.com', 'l.messenger.com', 'l.instagram.com']) {
    const wrapper = `https://${host}/l.php?u=${encodeURIComponent(target)}`;
    assert.equal(unwrapWrapperUrl(wrapper, 'messenger').url, target, host);
    assert.equal(decideLink({ url: wrapper, platform: 'instagram', ...browser }).url, target, host);
  }
});

test('gỡ tham số redirect/url/target/u trên host nền tảng khi đường dẫn chuyển hướng', () => {
  const target = 'https://example.com/dich';
  const cases = [
    ['zalo', `https://chat.zalo.me/redirect?url=${encodeURIComponent(target)}`],
    ['zalo', `https://zalo.me/out?target=${encodeURIComponent(target)}`],
    ['telegram', `https://web.telegram.org/redirect?redirect=${encodeURIComponent(target)}`],
    ['messenger', `https://www.facebook.com/l.php?u=${encodeURIComponent(target)}`],
    ['whatsapp', `https://web.whatsapp.com/away?url=${encodeURIComponent(target)}`],
    ['zalo', `https://chat.zalo.me/?redirect=${encodeURIComponent(target)}`],
  ];
  for (const [platform, wrapper] of cases) {
    const result = decideLink({ url: wrapper, platform, ...browser });
    assert.equal(result.action, 'open-external', wrapper);
    assert.equal(result.url, target, wrapper);
    assert.equal(result.unwrapped, true, wrapper);
  }
});

test('wrapper trỏ về host nội bộ/auth thì ở trong app với URL đích', () => {
  const internal = 'https://www.messenger.com/t/123';
  const result = decideLink({
    url: `https://l.facebook.com/l.php?u=${encodeURIComponent(internal)}`,
    platform: 'messenger', context: 'main',
    currentUrl: 'https://www.messenger.com/t/999',
    ...browser,
  });
  assert.equal(result.action, 'open-in-app');
  assert.equal(result.kind, 'internal');
  assert.equal(result.url, internal);
  // Cùng link nhưng bấm mở popup trong tin nhắn thì ra trình duyệt.
  assert.equal(decidePopup({
    url: `https://l.facebook.com/l.php?u=${encodeURIComponent(internal)}`,
    platform: 'messenger', externalLinks: 'chrome', userLink: true,
  }).action, 'open-external');
  const auth = 'https://accounts.google.com/';
  const authResult = decideLink({
    url: `https://l.facebook.com/l.php?u=${encodeURIComponent(auth)}`,
    platform: 'messenger',
    ...browser,
  });
  assert.equal(authResult.action, 'open-in-app');
  assert.equal(authResult.kind, 'auth');
  assert.equal(authResult.url, auth);
});

test('wrapper với setting app hiện đích trong app, không kẹt trang cảnh báo', () => {
  const target = 'https://example.com/dich';
  const result = decideLink({
    url: `https://l.facebook.com/l.php?u=${encodeURIComponent(target)}`,
    platform: 'messenger',
    ...inApp,
  });
  assert.equal(result.action, 'open-in-app');
  assert.equal(result.url, target);
  assert.equal(result.reason, 'wrapper-setting-app');
});

test('không gỡ nhầm link nội bộ thật có tham số u/url không phải chuyển hướng', () => {
  const share = 'https://www.facebook.com/sharer/sharer.php?u=https%3A%2F%2Fexample.com%2Fbai';
  const result = decideLink({
    url: share, platform: 'messenger', context: 'main',
    currentUrl: 'https://www.messenger.com/t/1', userLink: true, ...browser,
  });
  // Không gỡ nhầm tham số u, nhưng link chia sẻ ngoài vỏ ứng dụng
  // vẫn ra trình duyệt đã chọn nguyên URL.
  assert.equal(result.action, 'open-external');
  assert.equal(result.kind, 'platform-link');
  assert.equal(result.url, share);
  assert.equal(result.unwrapped, false);
  const search = 'https://chat.zalo.me/search?url=https%3A%2F%2Fexample.com';
  assert.equal(decideLink({ url: search, platform: 'zalo', ...browser }).unwrapped, false);
});

test('không gỡ tham số redirect trên host auth để không phá đăng nhập', () => {
  const url = `https://accounts.google.com/signin?redirect=${encodeURIComponent('https://example.com/')}`;
  const result = decideLink({ url, platform: 'zalo', ...browser });
  assert.equal(result.action, 'open-in-app');
  assert.equal(result.kind, 'auth');
  assert.equal(result.url, url);
  assert.equal(result.unwrapped, false);
});

test('wrapper lồng nhau gỡ tối đa ba lớp tới đích cuối', () => {
  const target = 'https://example.com/cuoi';
  const layer1 = `https://l.facebook.com/l.php?u=${encodeURIComponent(target)}`;
  const layer2 = `https://lm.facebook.com/l.php?u=${encodeURIComponent(layer1)}`;
  const result = decideLink({ url: layer2, platform: 'messenger', ...browser });
  assert.equal(result.action, 'open-external');
  assert.equal(result.url, target);
});

test('wrapper đích không phải http/https thì không gỡ, xử lý như host wrapper', () => {
  const wrapper = `https://l.facebook.com/l.php?u=${encodeURIComponent('javascript:alert(1)')}`;
  const result = decideLink({ url: wrapper, platform: 'messenger', ...browser });
  assert.equal(result.unwrapped, false);
  assert.equal(result.url, wrapper);
  // QR-fix-3: không gỡ được đích nguy hiểm và không click intent rõ
  // ràng thì trang trung gian nền tảng ở lại app, không ra Chrome.
  assert.equal(result.action, 'open-in-app');
});

test('popup mọi disposition foreground/background/new-window đều allow link ngoài', () => {
  for (const disposition of ['foreground-tab', 'background-tab', 'new-window', 'default']) {
    const result = decidePopup({
      url: 'https://example.com/',
      platform: 'zalo',
      disposition,
      ...browser,
    });
    assert.equal(result.popup, 'allow', disposition);
    assert.equal(result.action, 'open-external', disposition);
    assert.equal(result.showInactive, disposition === 'background-tab', disposition);
  }
});

test('menu mở bằng trình duyệt gỡ wrapper và chặn scheme nguy hiểm', () => {
  const target = 'https://example.com/dich';
  const unwrapped = decideExplicitBrowserOpen({
    url: `https://l.facebook.com/l.php?u=${encodeURIComponent(target)}`,
    platform: 'messenger',
  });
  assert.equal(unwrapped.action, 'open-external');
  assert.equal(unwrapped.url, target);
  // Chọn rõ bằng trình duyệt thì link nội bộ cũng ra trình duyệt.
  assert.equal(
    decideExplicitBrowserOpen({ url: 'https://chat.zalo.me/', platform: 'zalo' }).action,
    'open-external',
  );
  assert.equal(
    decideExplicitBrowserOpen({ url: 'mailto:ai@example.com', platform: 'zalo' }).action,
    'open-external',
  );
  for (const url of ['javascript:alert(1)', 'file:///etc/passwd', 'data:image/png;base64,AAAA', 'blob:https://chat.zalo.me/x', 'about:blank']) {
    assert.equal(decideExplicitBrowserOpen({ url, platform: 'zalo' }).action, 'block', url);
  }
});

test('dedupe 600ms: kích hoạt trùng chỉ mở một lần, bấm lại sau cửa sổ mở tiếp', () => {
  const deduper = createExternalOpenDeduper();
  assert.equal(deduper.windowMs, 600);
  assert.equal(deduper.shouldOpen('zalo-1', 'https://example.com/', 1000), true);
  assert.equal(deduper.shouldOpen('zalo-1', 'https://example.com/', 1000), false);
  assert.equal(deduper.shouldOpen('zalo-1', 'https://example.com/', 1599), false);
  // Kích hoạt trùng không gia hạn cửa sổ: đúng 600ms từ lần đầu mở tiếp.
  assert.equal(deduper.shouldOpen('zalo-1', 'https://example.com/', 1600), true);
  assert.equal(deduper.shouldOpen('zalo-1', 'https://example.com/', 2201), true);
});

test('dedupe tách theo tài khoản và URL, không chặn link khác', () => {
  const deduper = createExternalOpenDeduper();
  assert.equal(deduper.shouldOpen('zalo-1', 'https://example.com/a', 1000), true);
  assert.equal(deduper.shouldOpen('zalo-2', 'https://example.com/a', 1000), true);
  assert.equal(deduper.shouldOpen('zalo-1', 'https://example.com/b', 1000), true);
  assert.equal(deduper.shouldOpen('zalo-1', 'https://example.com/a', 1100), false);
});

test('luồng QR Zalo id.zalo.me/account?continue=chat.zalo.me ở trong app mọi ngữ cảnh (0.8.1)', () => {
  const authUrl = 'https://id.zalo.me/account?continue=https%3A%2F%2Fchat.zalo.me%2F';
  for (const externalLinks of ['browser', 'chrome', 'coccoc', 'edge']) {
    for (const context of ['main', 'child', 'address-bar']) {
      const result = decideLink({
        url: authUrl, platform: 'zalo', externalLinks, context,
        userLink: true, currentUrl: 'https://chat.zalo.me/',
      });
      assert.equal(result.action, 'open-in-app', `${externalLinks} ${context}`);
      assert.equal(result.kind, 'auth', `${externalLinks} ${context}`);
      assert.equal(result.url, authUrl);
    }
    const popup = decidePopup({
      url: authUrl, platform: 'zalo', externalLinks, userLink: true,
      currentUrl: 'https://chat.zalo.me/',
    });
    assert.equal(popup.action, 'open-in-app', externalLinks);
    assert.equal(popup.popup, 'allow', externalLinks);
  }
  // Trang trung gian zalo.me/pc có continue về vỏ ứng dụng cũng là auth.
  assert.equal(decidePopup({
    url: 'https://zalo.me/pc?continue=https%3A%2F%2Fchat.zalo.me%2F',
    platform: 'zalo', externalLinks: 'edge', userLink: true,
  }).action, 'open-in-app');
  // Đang ở trang QR auth, redirect sau đăng nhập về chat.zalo.me ở lại app.
  const afterAuth = decideLink({
    url: 'https://chat.zalo.me/', platform: 'zalo', externalLinks: 'edge',
    context: 'main', currentUrl: authUrl,
  });
  assert.equal(afterAuth.action, 'open-in-app');
  // Không gỡ wrapper trên URL auth dù có tham số redirect.
  const withRedirect = `${authUrl}&redirect=${encodeURIComponent('https://example.com/')}`;
  assert.equal(unwrapWrapperUrl(withRedirect, 'zalo').url, withRedirect);
  assert.equal(decideLink({
    url: withRedirect, platform: 'zalo', externalLinks: 'edge', context: 'main',
  }).action, 'open-in-app');
  // Menu chuột phải không đẩy link auth ra trình duyệt ngoài.
  assert.equal(decideExplicitBrowserOpen({ url: authUrl, platform: 'zalo' }).action, 'open-in-app');
  // Link nội dung Zalo/Facebook trong tin nhắn vẫn ra trình duyệt.
  assert.equal(decideLink({
    url: 'https://zalo.me/g/abc', platform: 'zalo', externalLinks: 'edge',
    context: 'main', userLink: true, currentUrl: 'https://chat.zalo.me/',
  }).action, 'open-external');
  assert.equal(decidePopup({
    url: 'https://www.facebook.com/groups/123/posts/456', platform: 'messenger',
    externalLinks: 'edge', userLink: true, currentUrl: 'https://www.messenger.com/t/1',
  }).action, 'open-external');
});


test('login-mode QR-fix-3: chuỗi trung gian lạ khi đăng nhập Zalo ở lại app, sau đăng nhập link nội dung ra trình duyệt', () => {
  assert.equal(BUILD_TAG, 'settings-view-fix-1');
  let now = 100000;
  const tracker = createLoginModeTracker({ now: () => now });
  // Bắt đầu chưa đăng nhập: login-mode bật.
  assert.equal(tracker.isActive('zalo-1'), true);
  // Chuỗi thật có thể qua bước trung gian không nhận diện được auth:
  // chat.zalo.me -> zalo.me/<path lạ>?<param lạ> -> id.zalo.me QR.
  const chain = [
    'https://chat.zalo.me/',
    'https://zalo.me/buoc-trung-gian-la?dich=https%3A%2F%2Fid.zalo.me%2Faccount',
    'https://id.zalo.me/account?continue=https%3A%2F%2Fchat.zalo.me%2F',
    'https://zalo.me/pc?x=1',
    'https://chat.zalo.me/',
  ];
  for (const externalLinks of ['browser', 'chrome', 'coccoc', 'edge']) {
    for (const url of chain) {
      for (const context of ['main', 'child', 'address-bar']) {
        const result = decideLink({
          url, platform: 'zalo', externalLinks, context,
          userLink: true, currentUrl: 'https://chat.zalo.me/',
          loginMode: tracker.isActive('zalo-1'),
        });
        assert.equal(result.action, 'open-in-app', `${externalLinks} ${context} ${url}`);
      }
      const popup = decidePopup({
        url, platform: 'zalo', externalLinks, userLink: true,
        currentUrl: 'https://chat.zalo.me/', loginMode: true,
      });
      assert.equal(popup.action, 'open-in-app', `${externalLinks} popup ${url}`);
      assert.equal(popup.popup, 'allow');
    }
  }
  // Link ngoài bấm thật đúng href trong lúc login vẫn ra trình duyệt, scheme nguy hiểm vẫn chặn.
  assert.equal(decideLink({ url: 'https://example.com/x', platform: 'zalo', externalLinks: 'chrome', loginMode: true, userLink: true, userLinkExact: true }).action, 'open-external');
  assert.equal(decideLink({ url: 'javascript:alert(1)', platform: 'zalo', externalLinks: 'chrome', loginMode: true }).action, 'block');
  // Vỏ chat tải xong nhưng DOM còn QR: chưa thoát login-mode.
  tracker.observe('zalo-1', 'zalo', 'https://chat.zalo.me/', { domLoginLike: true });
  now += 10000;
  assert.equal(tracker.observe('zalo-1', 'zalo', 'https://chat.zalo.me/', { domLoginLike: true }), true);
  // Vỏ ổn định + DOM hết đăng nhập: thoát, link nội dung ra trình duyệt một tab.
  assert.equal(tracker.observe('zalo-1', 'zalo', 'https://chat.zalo.me/', { domLoginLike: false }), false);
  assert.equal(decideLink({
    url: 'https://zalo.me/g/abc', platform: 'zalo', externalLinks: 'chrome',
    context: 'main', userLink: true, currentUrl: 'https://chat.zalo.me/',
    loginMode: tracker.isActive('zalo-1'),
  }).action, 'open-external');
  assert.equal(decidePopup({
    url: 'https://www.facebook.com/groups/1/posts/2', platform: 'messenger',
    externalLinks: 'chrome', userLink: true, loginMode: false,
  }).action, 'open-external');
  // Gặp lại trang auth (hết phiên) thì vào lại login-mode.
  assert.equal(tracker.observe('zalo-1', 'zalo', 'https://id.zalo.me/account'), true);
  // QR-fix-3: DOM còn QR hoặc không rõ thì không tự thoát dù quá
  // 60 giây ở vỏ (trang QR nằm ngay trên chat.zalo.me).
  tracker.observe('zalo-1', 'zalo', 'https://chat.zalo.me/', { domLoginLike: true });
  now += 61000;
  assert.equal(tracker.observe('zalo-1', 'zalo', 'https://chat.zalo.me/', { domLoginLike: true }), true);
  assert.equal(tracker.observe('zalo-1', 'zalo', 'https://chat.zalo.me/', { domLoginLike: null }), true);
  assert.equal(tracker.observe('zalo-1', 'zalo', 'https://chat.zalo.me/', { domLoginLike: false }), false);
});


test('QR-fix-3 kịch bản anh báo: 1 Zalo đã đăng nhập, thêm Zalo thứ 2 QR ở lại app đúng partition', () => {
  let now = 500000;
  const tracker = createLoginModeTracker({ now: () => now });
  // Zalo 1 đã đăng nhập: vỏ ổn định + DOM hết đăng nhập -> thoát.
  tracker.observe('zalo-1', 'zalo', 'https://chat.zalo.me/', { domLoginLike: false });
  now += 10000;
  assert.equal(tracker.observe('zalo-1', 'zalo', 'https://chat.zalo.me/', { domLoginLike: false }), false);
  // Thêm Zalo thứ 2: login-mode riêng theo accountId, không bị
  // tài khoản đầu đã thoát tắt theo.
  tracker.enter('zalo-moi');
  assert.equal(tracker.isActive('zalo-moi'), true);
  assert.equal(tracker.isActive('zalo-1'), false);
  // Trang QR nằm trên vỏ chat.zalo.me, chờ quét lâu >60 giây vẫn
  // giữ login-mode; mọi bước trung gian/popup ở lại app.
  tracker.observe('zalo-moi', 'zalo', 'https://chat.zalo.me/', { domLoginLike: true });
  now += 120000;
  assert.equal(tracker.observe('zalo-moi', 'zalo', 'https://chat.zalo.me/', { domLoginLike: true }), true);
  for (const url of [
    'https://zalo.me/buoc-la?x=1',
    'https://id.zalo.me/account?continue=https%3A%2F%2Fchat.zalo.me%2F',
    'https://chat.zalo.me/dang-nhap-qr',
  ]) {
    for (const context of ['main', 'child']) {
      assert.equal(decideLink({
        url, platform: 'zalo', externalLinks: 'chrome', context,
        userLink: true, currentUrl: 'https://chat.zalo.me/',
        loginMode: tracker.isActive('zalo-moi'),
      }).action, 'open-in-app', `${context} ${url}`);
    }
    assert.equal(decidePopup({
      url, platform: 'zalo', externalLinks: 'chrome', userLink: true,
      currentUrl: 'https://chat.zalo.me/', loginMode: tracker.isActive('zalo-moi'),
    }).action, 'open-in-app', `popup ${url}`);
  }
  // Ngay cả khi login-mode lỡ tắt, đích nền tảng không rõ nội dung
  // và popup không click intent vẫn không ra Chrome.
  assert.equal(decidePopup({
    url: 'https://zalo.me/buoc-la', platform: 'zalo', externalLinks: 'chrome',
    userLink: true, currentUrl: 'https://chat.zalo.me/', loginMode: false,
  }).action, 'open-in-app');
  assert.equal(decideLink({
    url: 'https://zalo.me/buoc-la', platform: 'zalo', externalLinks: 'chrome',
    context: 'main', userLink: false, currentUrl: 'https://chat.zalo.me/', loginMode: false,
  }).action, 'open-in-app');
  // Link nội dung rõ ràng trong tin nhắn của cả hai tài khoản vẫn
  // ra trình duyệt khi bấm thật từ vỏ chat.
  for (const loginMode of [false]) {
    assert.equal(decideLink({
      url: 'https://zalo.me/g/nhom', platform: 'zalo', externalLinks: 'chrome',
      context: 'main', userLink: true, currentUrl: 'https://chat.zalo.me/', loginMode,
    }).action, 'open-external');
    assert.equal(decidePopup({
      url: 'https://www.facebook.com/groups/1/posts/2', platform: 'messenger',
      externalLinks: 'chrome', userLink: true, currentUrl: 'https://www.messenger.com/t/1', loginMode,
    }).action, 'open-external');
  }
});


test('QR-fix-4 log máy thật: checksession redirect jr.zaloapp.com/syncsession ở lại app trong login-mode', () => {
  assert.equal(BUILD_TAG, 'settings-view-fix-1');
  let now = 900000;
  const tracker = createLoginModeTracker({ now: () => now });
  // Zalo đầu đã đăng nhập, thoát login-mode.
  tracker.observe('zalo-1', 'zalo', 'https://chat.zalo.me/', { domLoginLike: false });
  now += 10000;
  assert.equal(tracker.observe('zalo-1', 'zalo', 'https://chat.zalo.me/', { domLoginLike: false }), false);
  // Thêm Zalo thứ 2: chuỗi đúng log máy thật 0.8.2 QR-fix-3, cộng
  // host sync lạ tiếp theo rồi về vỏ chat. Mọi bước tự động ở app.
  tracker.enter('zalo-2');
  const chain = [
    ['https://id.zalo.me/account', 'https://chat.zalo.me/', false],
    ['https://id.zalo.me/account/checksession', 'https://id.zalo.me/account', false],
    ['https://jr.zaloapp.com/jr/syncsession', 'https://id.zalo.me/account/checksession', true],
    ['https://sync-la.example.net/buoc-tiep', 'https://jr.zaloapp.com/jr/syncsession', true],
    ['https://chat.zalo.me/', 'https://sync-la.example.net/buoc-tiep', true],
  ];
  for (const externalLinks of ['browser', 'chrome', 'coccoc', 'edge']) {
    for (const [url, currentUrl, automatic] of chain) {
      for (const context of ['main', 'child']) {
        const result = decideLink({
          url, platform: 'zalo', externalLinks, context, currentUrl,
          loginMode: tracker.isActive('zalo-2'), automatic,
        });
        assert.equal(result.action, 'open-in-app', `${externalLinks} ${context} ${currentUrl} -> ${url}`);
      }
      // Popup tự động không click intent trong login-mode cũng ở app,
      // kể cả host hệ sinh thái chưa biết.
      assert.equal(decidePopup({
        url, platform: 'zalo', externalLinks, currentUrl,
        loginMode: true, userLink: false,
      }).action, 'open-in-app', `${externalLinks} popup ${url}`);
      // Click intent lỏng (trang tự dựng đích khác href) không đủ để
      // đẩy host lạ ra Chrome trong login-mode.
      assert.equal(decidePopup({
        url, platform: 'zalo', externalLinks, currentUrl,
        loginMode: true, userLink: true, userLinkExact: false,
      }).action, 'open-in-app', `${externalLinks} popup-loose ${url}`);
    }
  }
  // Redirect tự động từ trang auth ở lại app kể cả login-mode lỡ tắt.
  assert.equal(decideLink({
    url: 'https://jr.zaloapp.com/jr/syncsession', platform: 'zalo',
    externalLinks: 'chrome', context: 'main', automatic: true,
    currentUrl: 'https://id.zalo.me/account/checksession', loginMode: false,
  }).action, 'open-in-app');
  // Tracker giữ login-mode qua host sync lạ, chỉ thoát khi vỏ chat
  // ổn định + DOM chắc chắn đã đăng nhập; tài khoản đầu không đổi.
  for (const url of ['https://id.zalo.me/account', 'https://jr.zaloapp.com/jr/syncsession', 'https://sync-la.example.net/x']) {
    assert.equal(tracker.observe('zalo-2', 'zalo', url), true, url);
  }
  tracker.observe('zalo-2', 'zalo', 'https://chat.zalo.me/', { domLoginLike: true });
  now += 10000;
  assert.equal(tracker.observe('zalo-2', 'zalo', 'https://chat.zalo.me/', { domLoginLike: false }), false);
  assert.equal(tracker.isActive('zalo-1'), false);
  // Sau đăng nhập link nội dung hai tài khoản vẫn ra trình duyệt;
  // bấm thật đúng href link ngoài trong login-mode vẫn ra ngoài.
  assert.equal(decideLink({
    url: 'https://zalo.me/g/nhom', platform: 'zalo', externalLinks: 'chrome',
    context: 'main', userLink: true, userLinkExact: true,
    currentUrl: 'https://chat.zalo.me/', loginMode: false,
  }).action, 'open-external');
  assert.equal(decidePopup({
    url: 'https://www.facebook.com/groups/1/posts/2', platform: 'messenger',
    externalLinks: 'chrome', userLink: true, userLinkExact: true,
    currentUrl: 'https://www.messenger.com/t/1', loginMode: false,
  }).action, 'open-external');
  assert.equal(decideLink({
    url: 'https://example.com/tro-giup', platform: 'zalo', externalLinks: 'chrome',
    context: 'main', userLink: true, userLinkExact: true,
    currentUrl: 'https://id.zalo.me/account', loginMode: true,
  }).action, 'open-external');
  assert.equal(decideLink({
    url: 'javascript:alert(1)', platform: 'zalo', externalLinks: 'chrome', loginMode: true,
  }).action, 'block');
});

test('link-fix-1 log máy thật: redirect.zalo.me trung gian không duyệt hiện cửa sổ con', () => {
  // Chuỗi anh báo 0.8.3: about:blank -> redirect.zalo.me/v3/verifyv2/pc
  // (platform-popup-in-app/internal) -> github.com (open-external).
  // Bước trung gian chỉ là tạm giữ ẩn chờ redirect, không phải auth/
  // chức năng/setting-app nên tuyệt đối không duyệt hiện.
  for (const context of ['popup', 'child']) {
    const intermediate = context === 'popup'
      ? decidePopup({
        url: 'https://redirect.zalo.me/v3/verifyv2/pc', platform: 'zalo',
        externalLinks: 'chrome', userLink: true, userLinkExact: false,
        currentUrl: 'https://chat.zalo.me/', loginMode: false,
      })
      : decideLink({
        url: 'https://redirect.zalo.me/v3/verifyv2/pc', platform: 'zalo',
        externalLinks: 'chrome', context, childShown: false,
        currentUrl: 'about:blank', loginMode: false, automatic: true,
      });
    assert.equal(intermediate.action, 'open-in-app', context);
    assert.equal(intermediate.showChild, false, context);
  }
  const final = decideLink({
    url: 'https://github.com/PhucNT89/chat-hub/releases/tag/v0.8.3',
    platform: 'zalo', externalLinks: 'chrome', context: 'child',
    childShown: false, currentUrl: 'https://redirect.zalo.me/v3/verifyv2/pc',
    loginMode: false, automatic: true,
  });
  assert.equal(final.action, 'open-external');
  assert.equal(final.showChild, false);
  // Chỉ auth, popup chức năng vỏ ứng dụng và setting mở trong app
  // mới duyệt hiện cửa sổ con.
  assert.equal(decidePopup({
    url: 'https://id.zalo.me/account', platform: 'zalo', externalLinks: 'chrome',
  }).showChild, true);
  assert.equal(decidePopup({
    url: 'https://chat.zalo.me/viewer/file', platform: 'zalo',
    externalLinks: 'chrome', frameName: 'zalo-file-viewer',
  }).showChild, true);
  assert.equal(decidePopup({
    url: 'https://example.com/trong-app', platform: 'zalo', externalLinks: 'app',
  }).showChild, true);
  assert.equal(decidePopup({
    url: 'https://jr.zaloapp.com/jr/syncsession', platform: 'zalo',
    externalLinks: 'chrome', loginMode: true,
  }).showChild, true);
});


test('Muse AI/ChatGPT: vỏ và auth ở app, link ngoài/share bấm thật ra trình duyệt', () => {
  assert.equal(BUILD_TAG, 'settings-view-fix-1');
  const shells = [
    ['muse', 'https://muse.ai/', 'https://muse.ai/chat/abc'],
    ['chatgpt', 'https://chatgpt.com/', 'https://chatgpt.com/c/abc'],
    ['chatgpt', 'https://chat.openai.com/', 'https://chat.openai.com/c/abc'],
  ];
  for (const [platform, currentUrl, url] of shells) {
    assert.equal(isAppShellUrl(platform, new URL(url)), true, url);
    assert.equal(decideLink({
      url, platform, externalLinks: 'chrome', context: 'main', currentUrl,
    }).action, 'open-in-app', url);
  }
  const authCases = [
    ['muse', 'https://muse.ai/login', 'https://muse.ai/'],
    ['muse', 'https://accounts.google.com/o/oauth2/v2/auth?client_id=x', 'https://muse.ai/login'],
    ['chatgpt', 'https://auth.openai.com/authorize?client_id=x', 'https://chatgpt.com/'],
    ['chatgpt', 'https://accounts.google.com/o/oauth2/v2/auth?client_id=x', 'https://auth.openai.com/authorize'],
    ['chatgpt', 'https://appleid.apple.com/auth/authorize?client_id=x', 'https://chatgpt.com/'],
  ];
  for (const [platform, url, currentUrl] of authCases) {
    const popup = decidePopup({ url, platform, externalLinks: 'chrome', currentUrl, loginMode: true });
    assert.equal(popup.action, 'open-in-app', url);
    assert.equal(popup.showChild, true, url);
    assert.equal(decideLink({
      url, platform, externalLinks: 'chrome', context: 'main', currentUrl,
      loginMode: true, automatic: true,
    }).action, 'open-in-app', url);
  }
  // Redirect tự động tới host đồng bộ lạ trong login-mode vẫn ở app.
  for (const platform of ['muse', 'chatgpt']) {
    assert.equal(decideLink({
      url: 'https://sync-la.example.net/buoc-tiep', platform,
      externalLinks: 'chrome', context: 'main', automatic: true,
      currentUrl: platform === 'muse' ? 'https://muse.ai/login' : 'https://auth.openai.com/authorize',
      loginMode: true,
    }).action, 'open-in-app', platform);
  }
  // Sau đăng nhập, link trong câu trả lời và link chia sẻ bấm thật mở
  // đúng trình duyệt đã chọn; điều hướng chính ra ngoài cũng vậy.
  for (const [platform, currentUrl, shareUrl] of [
    ['muse', 'https://muse.ai/chat/abc', 'https://muse.ai/share/abc'],
    ['chatgpt', 'https://chatgpt.com/c/abc', 'https://chatgpt.com/share/abc'],
  ]) {
    assert.equal(decidePopup({
      url: 'https://example.com/nguon', platform, externalLinks: 'chrome',
      currentUrl, userLink: true, userLinkExact: true, loginMode: false,
    }).action, 'open-external', platform);
    assert.equal(decidePopup({
      url: shareUrl, platform, externalLinks: 'chrome', currentUrl,
      userLink: true, userLinkExact: true, loginMode: false,
    }).action, 'open-external', shareUrl);
    assert.equal(decideLink({
      url: 'https://example.com/nguon', platform, externalLinks: 'chrome',
      context: 'main', currentUrl, userLink: true, userLinkExact: true,
      loginMode: false,
    }).action, 'open-external', platform);
  }
});

test('muse-link-fix-1 log máy thật: Messenger share/r -> reel ra trình duyệt, loginMode true/false', () => {
  assert.equal(BUILD_TAG, 'settings-view-fix-1');
  const currentUrl = 'https://www.messenger.com/e2ee/t/5888379484619918';
  const chains = [
    ['https://www.facebook.com/share/r/1Kb8fupE61/', 'https://www.facebook.com/reel/1044134918059246/'],
    ['https://www.facebook.com/share/r/1E8zMHStzG/', 'https://www.facebook.com/reel/1915764536505086/'],
  ];
  for (const loginMode of [true, false]) {
    for (const [shareUrl, reelUrl] of chains) {
      const initial = decidePopup({
        url: shareUrl, platform: 'messenger', externalLinks: 'chrome',
        currentUrl, userLink: true, userLinkExact: true, loginMode,
      });
      assert.equal(initial.action, 'open-external', `${loginMode} ${shareUrl}`);
      assert.equal(initial.showChild, false);
      for (const sourceContext of ['child-will-navigate', 'child-will-redirect', 'child-did-navigate']) {
        const redirected = decideLink({
          url: reelUrl, platform: 'messenger', externalLinks: 'chrome',
          context: 'child', childShown: false, currentUrl: shareUrl,
          // Intent đã tiêu thụ ở popup-initial; childState giữ userLink.
          userLink: true, userLinkExact: false, loginMode,
          automatic: sourceContext !== 'child-will-navigate',
        });
        assert.equal(redirected.action, 'open-external', `${loginMode} ${sourceContext} ${reelUrl}`);
        assert.equal(redirected.showChild, false);
      }
      // Kể cả intent không còn ở bước reel, nội dung Facebook rõ ràng
      // trong chuỗi cửa sổ con vẫn không bị giữ làm platform-popup.
      assert.equal(decideLink({
        url: reelUrl, platform: 'messenger', externalLinks: 'chrome',
        context: 'child', childShown: false, currentUrl: shareUrl,
        userLink: false, loginMode, automatic: true,
      }).action, 'open-external');
    }
  }
  // Auth Facebook vẫn trong app; Zalo redirect/Shopee vẫn external.
  assert.equal(decidePopup({
    url: 'https://www.facebook.com/dialog/oauth?client_id=123&response_type=code',
    platform: 'messenger', externalLinks: 'chrome', currentUrl, loginMode: true,
  }).action, 'open-in-app');
  assert.equal(decideLink({
    url: 'https://s.shopee.vn/80FDKtqTtl', platform: 'zalo', externalLinks: 'chrome',
    context: 'child', childShown: false, currentUrl: 'https://redirect.zalo.me/v3/verifyv2/pc',
    userLink: true, automatic: true,
  }).action, 'open-external');
});

test('muse-auth-fix-1 log máy thật 0.8.6: chuỗi mã Muse + bootstrap sau loginMode=false ở app', () => {
  assert.equal(BUILD_TAG, 'settings-view-fix-1');
  const chain = [
    'https://auth.muse.ai/aymh/',
    'https://www.facebook.com/aymh/redirect-cycle/',
    'https://www.instagram.com/aymh/redirect-cycle/',
    'https://auth.meta.com/aymh/redirect-cycle/',
    'https://auth.muse.ai/aymh/',
    'https://muse.ai/',
  ];
  let currentUrl = 'https://muse.ai/';
  for (const url of chain) {
    for (const loginMode of [true, false]) {
      for (const context of ['main', 'child']) {
        const result = decideLink({
          url, platform: 'muse', externalLinks: 'chrome', context,
          childShown: context === 'child', currentUrl, loginMode,
          automatic: true, userLink: false,
        });
        assert.equal(result.action, 'open-in-app', `${loginMode} ${context} ${url}`);
        assert.equal(result.showChild, true, `${loginMode} ${context} ${url}`);
      }
      const popup = decidePopup({
        url, platform: 'muse', externalLinks: 'chrome', currentUrl,
        loginMode, userLink: false,
      });
      assert.equal(popup.action, 'open-in-app', `popup ${loginMode} ${url}`);
      assert.equal(popup.showChild, true, `popup ${loginMode} ${url}`);
    }
    currentUrl = url;
  }
  // Điểm gãy 0.8.9: loginMode vừa false ở muse.ai/, script/form xác
  // nhận mã điều hướng bootstrap bị open-external. Nay auth/bootstrap
  // ở app mọi ngữ cảnh, kể cả will-navigate không automatic và popup.
  const bootstrap = 'https://auth.meta.com/hatch/session/bootstrap/';
  for (const context of ['main', 'child', 'address-bar']) {
    assert.equal(decideLink({
      url: bootstrap, platform: 'muse', externalLinks: 'chrome', context,
      childShown: context === 'child', currentUrl: 'https://muse.ai/',
      loginMode: false, automatic: false, userLink: false,
    }).action, 'open-in-app', context);
  }
  assert.equal(decidePopup({
    url: bootstrap, platform: 'muse', externalLinks: 'chrome',
    currentUrl: 'https://muse.ai/', loginMode: false, userLink: false,
  }).showChild, true);
  assert.equal(decideExplicitBrowserOpen({
    url: bootstrap, platform: 'muse', loginMode: false,
  }).action, 'open-in-app');
  // Tracker vào lại login-mode khi thấy auth/bootstrap, thoát chỉ khi
  // vỏ ổn định + DOM xác nhận hết mã/đăng nhập.
  let now = 900000;
  const tracker = createLoginModeTracker({ now: () => now });
  tracker.observe('muse-1', 'muse', 'https://muse.ai/', { domLoginLike: false });
  now += 4000;
  assert.equal(tracker.observe('muse-1', 'muse', 'https://muse.ai/', { domLoginLike: false }), false);
  assert.equal(tracker.observe('muse-1', 'muse', bootstrap), true);
  assert.equal(tracker.observe('muse-1', 'muse', 'https://www.facebook.com/aymh/redirect-cycle/'), true);
  tracker.observe('muse-1', 'muse', 'https://muse.ai/', { domLoginLike: true });
  now += 10000;
  assert.equal(tracker.observe('muse-1', 'muse', 'https://muse.ai/', { domLoginLike: true }), true);
  assert.equal(tracker.observe('muse-1', 'muse', 'https://muse.ai/', { domLoginLike: false }), false);
  // Không nới facebook/instagram/meta thành internal chung: link nội
  // dung bấm thật từ Muse vẫn external; Messenger share/reel vẫn external.
  assert.equal(decidePopup({
    url: 'https://www.facebook.com/reel/123/', platform: 'muse',
    externalLinks: 'chrome', currentUrl: 'https://muse.ai/chat/abc',
    loginMode: false, userLink: true, userLinkExact: true,
  }).action, 'open-external');
  assert.equal(decidePopup({
    url: 'https://www.instagram.com/reel/abc/', platform: 'muse',
    externalLinks: 'chrome', currentUrl: 'https://muse.ai/chat/abc',
    loginMode: false, userLink: true, userLinkExact: true,
  }).action, 'open-external');
  assert.equal(decidePopup({
    url: 'https://www.facebook.com/share/r/1Kb8fupE61/', platform: 'messenger',
    externalLinks: 'chrome', currentUrl: 'https://www.messenger.com/e2ee/t/1',
    loginMode: false, userLink: true, userLinkExact: true,
  }).action, 'open-external');
});

test('muse-auth-fix-1 ChatGPT: auth/bootstrap/popup Google-Apple-Microsoft ở app, share external', () => {
  const authCases = [
    'https://auth.openai.com/authorize?client_id=x',
    'https://auth.openai.com/u/login/identifier',
    'https://chatgpt.com/api/auth/callback/openai',
    'https://chatgpt.com/api/auth/session',
    'https://chat.openai.com/api/auth/callback/openai',
    'https://accounts.google.com/o/oauth2/v2/auth?client_id=x',
    'https://appleid.apple.com/auth/authorize?client_id=x',
    'https://idmsa.apple.com/appleauth/auth/signin',
    'https://login.microsoftonline.com/common/oauth2/v2.0/authorize?client_id=x',
    'https://login.live.com/oauth20_authorize.srf?client_id=x',
  ];
  for (const url of authCases) {
    for (const loginMode of [true, false]) {
      const popup = decidePopup({
        url, platform: 'chatgpt', externalLinks: 'chrome',
        currentUrl: 'https://chatgpt.com/', loginMode, userLink: false,
      });
      assert.equal(popup.action, 'open-in-app', `${loginMode} ${url}`);
      assert.equal(popup.showChild, true, `${loginMode} ${url}`);
      assert.equal(decideLink({
        url, platform: 'chatgpt', externalLinks: 'chrome', context: 'main',
        currentUrl: 'https://auth.openai.com/authorize', loginMode,
        automatic: false, userLink: false,
      }).action, 'open-in-app', `main ${loginMode} ${url}`);
    }
  }
  // Từ trang auth, script/form bootstrap tới host đồng bộ lạ (không
  // phải link bấm thật) ở app kể cả loginMode vừa false.
  assert.equal(decideLink({
    url: 'https://sync-la.example.net/session/bootstrap/', platform: 'chatgpt',
    externalLinks: 'chrome', context: 'main',
    currentUrl: 'https://auth.openai.com/authorize', loginMode: false,
    automatic: false, userLink: false,
  }).action, 'open-in-app');
  assert.equal(decideLink({
    url: 'https://sync-la.example.net/buoc-la', platform: 'chatgpt',
    externalLinks: 'chrome', context: 'child', childShown: true,
    currentUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    loginMode: false, automatic: false, userLink: false,
  }).action, 'open-in-app');
  // Link chia sẻ/nội dung bấm thật vẫn external.
  for (const url of ['https://chatgpt.com/share/abc', 'https://example.com/nguon']) {
    assert.equal(decidePopup({
      url, platform: 'chatgpt', externalLinks: 'chrome',
      currentUrl: 'https://chatgpt.com/c/abc', loginMode: false,
      userLink: true, userLinkExact: true,
    }).action, 'open-external', url);
  }
});

test('muse-auth-fix-1 popup link ngoài từ trang auth vẫn external, không giữ cửa sổ con thừa', () => {
  assert.equal(decidePopup({
    url: 'https://example.com/tu-popup-auth', platform: 'zalo',
    externalLinks: 'edge', currentUrl: 'https://accounts.google.com/',
    loginMode: false, userLink: false,
  }).action, 'open-external');
});
