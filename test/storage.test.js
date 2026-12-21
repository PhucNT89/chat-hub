const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { isCachePath, measureDirectory, formatBytes } = require('../src/storage');

test('isCachePath nhận diện thư mục bộ đệm Chromium', () => {
  assert.equal(isCachePath(path.join('Cache', 'Cache_Data', 'index')), true);
  assert.equal(isCachePath(path.join('Service Worker', 'CacheStorage', 'x')), true);
  assert.equal(isCachePath(path.join('Local Storage', 'leveldb', 'CURRENT')), false);
  assert.equal(isCachePath('Cookies'), false);
});

test('measureDirectory tách dữ liệu và bộ đệm', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'chat-hub-storage-'));
  await fs.mkdir(path.join(root, 'Cache'), { recursive: true });
  await fs.mkdir(path.join(root, 'Local Storage'), { recursive: true });
  await fs.writeFile(path.join(root, 'Cache', 'a.bin'), Buffer.alloc(2048));
  await fs.writeFile(path.join(root, 'Local Storage', 'b.bin'), Buffer.alloc(1024));
  const result = await measureDirectory(root);
  assert.deepEqual(result, { dataBytes: 1024, cacheBytes: 2048, totalBytes: 3072 });
});

test('formatBytes dùng dấu phẩy thập phân kiểu Việt Nam', () => {
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(5.1 * 1024 * 1024), '5,1 MB');
  assert.equal(formatBytes(1.1 * 1024 * 1024 * 1024), '1,1 GB');
});
