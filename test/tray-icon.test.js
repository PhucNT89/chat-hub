const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');

test('icon thanh menu là PNG 25x25 theo yêu cầu của anh và khớp bản Base64 khôi phục', () => {
  const icon = fs.readFileSync(path.join(root, 'build/tray-icon-0.8.3.png'));
  const encoded = fs.readFileSync(path.join(root, 'build/assets/tray-icon-0.8.3.png.b64'), 'utf8').trim();

  assert.deepEqual([...icon.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(icon.readUInt32BE(16), 25);
  assert.equal(icon.readUInt32BE(20), 25);
  assert.deepEqual(Buffer.from(encoded, 'base64'), icon);
});

test('icon thanh menu được đặt là template image cho macOS', () => {
  const main = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
  assert.match(main, /if \(isMac\(PLATFORM\)\) \{[\s\S]*?icon\.setTemplateImage\(true\);/);
});


test('icon khay hệ thống Windows là PNG màu 32x32 khớp Base64', () => {
  const icon = fs.readFileSync(path.join(root, 'build/tray-icon-win-0.8.3.png'));
  const encoded = fs.readFileSync(path.join(root, 'build/assets/tray-icon-win-0.8.3.png.b64'), 'utf8').trim();
  assert.equal(icon.readUInt32BE(16), 32);
  assert.equal(icon.readUInt32BE(20), 32);
  assert.deepEqual(Buffer.from(encoded, 'base64'), icon);
});
