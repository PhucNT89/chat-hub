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
  // Không có tín hiệu bấm link, popup link thường target=_blank vẫn
  // là link nội dung, không phải popup chức năng.
  assert.equal(decidePopup({
    url: 'https://www.facebook.com/post/1', platform: 'messenger', externalLinks: 'chrome',
  }).action, 'open-external');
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
  // Cùng URL nhưng người dùng bấm link rõ ràng thì ra trình duyệt.
  assert.equal(decidePopup({
    url: 'https://chat.zalo.me/viewer/file', platform: 'zalo',
    externalLinks: 'chrome', features: 'width=900,height=700', userLink: true,
  }).action, 'open-external');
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
  // Cửa sổ con còn ẩn được gán location link facebook: xét như popup.
  assert.equal(decideLink({
    url: 'https://www.facebook.com/post/1', platform: 'messenger',
    externalLinks: 'chrome', context: 'child', childShown: false,
  }).action, 'open-external');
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
  // Không gỡ được đích nguy hiểm; bản thân trang trung gian là link
  // nội dung ngoài vỏ ứng dụng nên ra trình duyệt, Meta tự chặn ở đó.
  assert.equal(result.action, 'open-external');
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
