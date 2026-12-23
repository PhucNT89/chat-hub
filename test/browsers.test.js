const test = require('node:test');
const assert = require('node:assert/strict');
const {
  BROWSERS,
  browserById,
  detectBrowser,
  openArgsForBrowser,
  openWithBrowser,
} = require('../src/browsers');
const { mergeSettings } = require('../src/settings');
const { decideLink } = require('../src/external-links');

test('registry đủ Chrome/Cốc Cốc/Edge với bundle ID đã đối chiếu', () => {
  assert.deepEqual(BROWSERS.map((b) => b.id), ['chrome', 'coccoc', 'edge']);
  assert.equal(browserById('chrome').bundleIds[0], 'com.google.Chrome');
  assert.equal(browserById('edge').bundleIds[0], 'com.microsoft.edgemac');
  // Cốc Cốc: không tin ID đoán, mẫu kiểm tra ID thật chứa coccoc.
  assert.ok(browserById('coccoc').bundleIdPattern.test('com.coccoc.Coccoc'));
  assert.ok(!browserById('coccoc').bundleIdPattern.test('com.google.Chrome'));
});

test('di trú cài đặt cũ giữ browser/app, nhận chrome/coccoc/edge, giá trị lạ về browser', () => {
  assert.equal(mergeSettings({ externalLinks: 'browser' }).externalLinks, 'browser');
  assert.equal(mergeSettings({ externalLinks: 'app' }).externalLinks, 'app');
  for (const value of ['chrome', 'coccoc', 'edge']) {
    assert.equal(mergeSettings({ externalLinks: value }).externalLinks, value);
  }
  assert.equal(mergeSettings({ externalLinks: 'safari' }).externalLinks, 'browser');
  assert.equal(mergeSettings({}).externalLinks, 'browser');
});

test('decideLink: chọn trình duyệt cụ thể vẫn open-external, app mới ở trong app, mailto/tel luôn ngoài', () => {
  for (const value of ['browser', 'chrome', 'coccoc', 'edge']) {
    const result = decideLink({ url: 'https://example.com/x', platform: 'zalo', externalLinks: value });
    assert.equal(result.action, 'open-external', value);
  }
  assert.equal(decideLink({ url: 'https://example.com/x', platform: 'zalo', externalLinks: 'app' }).action, 'open-in-app');
  for (const value of ['chrome', 'app']) {
    assert.equal(decideLink({ url: 'mailto:ai@example.com', platform: 'zalo', externalLinks: value }).kind, 'mailto');
    assert.equal(decideLink({ url: 'tel:+84901234567', platform: 'zalo', externalLinks: value }).kind, 'tel');
  }
});

function fakeExec(responses) {
  const calls = [];
  const impl = (command, args, _options, callback) => {
    calls.push([command, args]);
    const key = `${command} ${args.join(' ')}`;
    const hit = responses.find(([pattern]) => key.includes(pattern));
    if (hit) callback(null, hit[1], '');
    else callback(new Error('not found'), '', '');
  };
  impl.calls = calls;
  return impl;
}

test('phát hiện Chrome trong /Applications và xác minh Info.plist', async () => {
  const execFileImpl = fakeExec([['plutil', 'com.google.Chrome\n']]);
  const result = await detectBrowser(browserById('chrome'), {
    appDirectories: ['/Applications'],
    existsSync: (p) => p === '/Applications/Google Chrome.app',
    execFileImpl,
  });
  assert.equal(result.installed, true);
  assert.equal(result.bundleId, 'com.google.Chrome');
  assert.equal(result.appPath, '/Applications/Google Chrome.app');
});

test('phát hiện app ngoài Applications qua Spotlight theo bundle ID', async () => {
  const execFileImpl = fakeExec([
    ['mdfind kMDItemCFBundleIdentifier == "com.microsoft.edgemac"', '/Users/anh/Downloads/Microsoft Edge.app\n'],
    ['plutil', 'com.microsoft.edgemac\n'],
  ]);
  const result = await detectBrowser(browserById('edge'), {
    appDirectories: ['/Applications'],
    existsSync: (p) => p === '/Users/anh/Downloads/Microsoft Edge.app',
    execFileImpl,
  });
  assert.equal(result.installed, true);
  assert.equal(result.appPath, '/Users/anh/Downloads/Microsoft Edge.app');
});

test('Cốc Cốc: tên app + Info.plist ID thật chứa coccoc mới nhận, ID lạ bị loại', async () => {
  const okExec = fakeExec([['plutil', 'com.coccoc.Coccoc\n']]);
  const ok = await detectBrowser(browserById('coccoc'), {
    appDirectories: ['/Applications'],
    existsSync: (p) => p === '/Applications/CocCoc.app',
    execFileImpl: okExec,
    platform: 'linux',
  });
  assert.equal(ok.installed, true);
  assert.equal(ok.bundleId, 'com.coccoc.Coccoc');

  const badExec = fakeExec([['plutil', 'com.example.fake\n']]);
  const bad = await detectBrowser(browserById('coccoc'), {
    appDirectories: ['/Applications'],
    existsSync: (p) => p === '/Applications/CocCoc.app',
    execFileImpl: badExec,
    platform: 'linux',
  });
  assert.equal(bad.installed, false);
});

test('chưa cài thì installed=false, không ném lỗi', async () => {
  const result = await detectBrowser(browserById('chrome'), {
    appDirectories: ['/Applications'],
    existsSync: () => false,
    execFileImpl: fakeExec([]),
    platform: 'linux',
  });
  assert.equal(result.installed, false);
});

test('mở link: /usr/bin/open -b <bundleId> <url> tham số riêng, không shell', async () => {
  const url = 'https://example.com/a b?x=1&y=$(rm -rf)';
  assert.deepEqual(
    openArgsForBrowser({ bundleId: 'com.google.Chrome', appPath: '/Applications/Google Chrome.app' }, url),
    ['-b', 'com.google.Chrome', url],
  );
  const calls = [];
  await openWithBrowser({ bundleId: 'com.microsoft.edgemac' }, url, {
    execFileImpl: (command, args, _options, callback) => {
      calls.push([command, args]);
      callback(null, '', '');
    },
  });
  assert.deepEqual(calls, [['/usr/bin/open', ['-b', 'com.microsoft.edgemac', url]]]);
  await assert.rejects(() => openWithBrowser(null, url), /browser-not-installed/);
});
