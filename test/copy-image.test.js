const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MAX_IMAGE_BYTES,
  sniffImageType,
  parseDataUrl,
  loadImageBytes,
  copyImageFromContext,
} = require('../src/copy-image');

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 1]);
const GIF = Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(20, 1)]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([16, 0, 0, 0]), Buffer.from('WEBPVP8 '), Buffer.alloc(8, 2)]);

class FakeClipboardItem {
  constructor(values) { this.values = values; this.types = Object.keys(values); }
  async getType(type) { return this.values[type]; }
}

function fakeClipboard(initialText = 'cũ') {
  return {
    items: initialText ? [new FakeClipboardItem({ 'text/plain': initialText })] : [],
    clear() { this.items = []; },
    async write(items) { this.items = items; },
    async writeText(text) { this.items = [new FakeClipboardItem({ 'text/plain': text })]; },
    async read() { return this.items; },
    async readText() { return this.text; },
    get text() {
      return this.items.find((item) => item.types.includes('text/plain'))?.values['text/plain'] || '';
    },
    get hasImage() {
      return this.items.some((item) => item.types.some((type) => type.startsWith('image/')));
    },
  };
}

function fakeNativeImage({ emptyTypes = [] } = {}) {
  return {
    createFromBuffer(buffer) {
      const type = sniffImageType(buffer);
      if (!type || emptyTypes.includes(type)) return { isEmpty: () => true, getSize: () => ({ width: 0, height: 0 }) };
      return {
        isEmpty: () => false,
        getSize: () => ({ width: 12, height: 8 }),
        toPNG: () => PNG,
        buffer,
      };
    },
  };
}

test('copy-image nhận diện PNG/JPEG/GIF/WebP và data URL', () => {
  assert.equal(sniffImageType(PNG), 'png');
  assert.equal(sniffImageType(JPEG), 'jpeg');
  assert.equal(sniffImageType(GIF), 'gif');
  assert.equal(sniffImageType(WEBP), 'webp');
  assert.equal(parseDataUrl(`data:image/png;base64,${PNG.toString('base64')}`).type, 'png');
  assert.throws(() => parseDataUrl('data:text/plain;base64,aGk='), /không phải hình ảnh/);
});

test('copy-image tải http qua session đúng partition, giữ cookie/referer', async () => {
  const calls = [];
  const contents = {
    getURL: () => 'https://chat.zalo.me/',
    session: {
      async fetch(url, init) {
        calls.push({ url, init });
        return {
          ok: true,
          status: 200,
          headers: { get: (name) => name === 'content-type' ? 'image/jpeg' : String(JPEG.length) },
          arrayBuffer: async () => JPEG,
        };
      },
    },
  };
  const loaded = await loadImageBytes(contents, 'https://cdn.example/anh.jpg?token=rieng');
  assert.equal(loaded.type, 'jpeg');
  assert.equal(calls[0].init.credentials, 'include');
  assert.equal(calls[0].init.headers.Referer, 'https://chat.zalo.me/');
  assert.ok(calls[0].init.signal);
});

test('copy-image đọc blob trong page context và chặn ảnh quá lớn', async () => {
  const contents = {
    executeJavaScript: async () => ({ base64: PNG.toString('base64'), type: 'image/png' }),
  };
  assert.equal((await loadImageBytes(contents, 'blob:https://www.messenger.com/abc')).type, 'png');
  await assert.rejects(
    loadImageBytes({ executeJavaScript: async () => { throw new Error('IMAGE_TOO_LARGE'); } }, 'blob:x'),
    /lớn hơn/,
  );
  assert.ok(MAX_IMAGE_BYTES >= 10 * 1024 * 1024);
});

test('copy-image ghi bitmap thật vào clipboard, không ghi URL', async () => {
  const clipboard = fakeClipboard();
  const contents = {
    getURL: () => 'https://www.messenger.com/',
    session: {
      fetch: async () => ({
        ok: true,
        status: 200,
        headers: { get: () => 'image/png' },
        arrayBuffer: async () => PNG,
      }),
    },
  };
  const result = await copyImageFromContext({
    account: { id: 'messenger-1', platform: 'messenger' },
    contents,
    params: { mediaType: 'image', srcURL: 'https://cdn.example/anh.png', x: 10, y: 10 },
    clipboard,
    ClipboardItem: FakeClipboardItem,
    nativeImage: fakeNativeImage(),
  });
  assert.equal(result.ok, true);
  assert.equal(clipboard.text, '');
  assert.equal(clipboard.hasImage, true);
});

test('copy-image WebP/GIF nativeImage không đọc được thì chuyển PNG qua canvas', async () => {
  for (const [bytes, type] of [[WEBP, 'webp'], [GIF, 'gif']]) {
    const clipboard = fakeClipboard();
    const notices = [];
    const contents = {
      getURL: () => 'https://chat.zalo.me/',
      session: {
        fetch: async () => ({
          ok: true,
          status: 200,
          headers: { get: () => `image/${type}` },
          arrayBuffer: async () => bytes,
        }),
      },
      executeJavaScript: async () => `data:image/png;base64,${PNG.toString('base64')}`,
    };
    const result = await copyImageFromContext({
      account: { id: 'zalo-1', platform: 'zalo' },
      contents,
      params: { mediaType: 'image', srcURL: `https://cdn.example/anh.${type}`, x: 1, y: 1 },
      clipboard,
      ClipboardItem: FakeClipboardItem,
      nativeImage: fakeNativeImage({ emptyTypes: [type] }),
      notify: (notice) => notices.push(notice),
    });
    assert.equal(result.ok, true, type);
    assert.equal(clipboard.hasImage, true);
    if (type === 'gif') assert.match(notices[0].body, /khung đầu tiên/);
  }
});

test('copy-image lỗi rõ, khôi phục clipboard cũ và không âm thầm copy URL', async () => {
  const clipboard = fakeClipboard('giữ nguyên');
  const notices = [];
  const result = await copyImageFromContext({
    account: { id: 'zalo-1', platform: 'zalo' },
    contents: {
      getURL: () => 'https://chat.zalo.me/',
      session: { fetch: async () => ({ ok: false, status: 403, headers: { get: () => '' } }) },
      copyImageAt() {},
    },
    params: { mediaType: 'image', srcURL: 'https://cdn.example/bi-chan.png', x: 5, y: 5 },
    clipboard,
    ClipboardItem: FakeClipboardItem,
    nativeImage: fakeNativeImage(),
    notify: (notice) => notices.push(notice),
  });
  assert.equal(result.ok, false);
  assert.equal(clipboard.text, 'giữ nguyên');
  assert.notEqual(clipboard.text, 'https://cdn.example/bi-chan.png');
  assert.match(notices[0].body, /không thay bằng địa chỉ ảnh/);
});

test('copy-image fallback copyImageAt khi fetch session thất bại nhưng ảnh đang hiển thị', async () => {
  const clipboard = fakeClipboard();
  const contents = {
    getURL: () => 'https://www.messenger.com/',
    session: { fetch: async () => { throw new Error('network'); } },
    copyImageAt() {
      clipboard.items = [new FakeClipboardItem({
        'image/png': new Blob([PNG], { type: 'image/png' }),
      })];
    },
  };
  const result = await copyImageFromContext({
    account: { id: 'messenger-1', platform: 'messenger' },
    contents,
    params: { mediaType: 'image', srcURL: 'https://cdn.example/anh.webp', x: 3, y: 4 },
    clipboard,
    ClipboardItem: FakeClipboardItem,
    nativeImage: fakeNativeImage(),
  });
  assert.equal(result.ok, true);
  assert.equal(result.fallback, 'rendered');
});
