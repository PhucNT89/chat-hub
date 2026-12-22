const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

test('version 0.7.0 và tên file icon bundle kèm version', () => {
  assert.equal(pkg.version, '0.7.0');
  assert.equal(pkg.build.mac.icon, 'build/ChatHubIcon-0.7.0.icns');
  assert.equal(pkg.build.mac.extendInfo.CFBundleIconFile, 'ChatHubIcon-0.7.0.icns');
});

test('file .icns hợp lệ và khớp bản Base64 khôi phục', () => {
  const icns = fs.readFileSync(path.join(root, 'build/ChatHubIcon-0.7.0.icns'));
  assert.equal(icns.subarray(0, 4).toString('ascii'), 'icns');
  assert.equal(icns.readUInt32BE(4), icns.length);
  const encoded = fs.readFileSync(path.join(root, 'build/assets/ChatHubIcon-0.7.0.icns.b64'), 'utf8');
  assert.deepEqual(Buffer.from(encoded, 'base64'), icns);
});

test('icon nền tảng đóng gói mang tên kèm version và khớp Base64', () => {
  for (const platform of ['zalo', 'telegram', 'messenger', 'instagram', 'whatsapp']) {
    const icon = fs.readFileSync(path.join(root, `build/notification-icons/${platform}-0.7.0.png`));
    const encoded = fs.readFileSync(path.join(root, `build/assets/${platform}-0.7.0.png.b64`), 'utf8');
    assert.deepEqual(Buffer.from(encoded, 'base64'), icon, platform);
  }
});
