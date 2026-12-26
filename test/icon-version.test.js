const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

test('version 0.9.1 và tên file icon bundle kèm version', () => {
  assert.equal(pkg.version, '0.9.1');
  assert.equal(pkg.build.mac.icon, 'build/ChatHubIcon-0.9.1.icns');
  assert.equal(pkg.build.mac.extendInfo.CFBundleIconFile, 'ChatHubIcon-0.9.1.icns');
  assert.equal(pkg.build.afterPack, 'scripts/after-pack.cjs');
});

test('afterPack đổi icon.icns electron-builder chuẩn hóa thành đúng CFBundleIconFile', () => {
  const { renameMacBundleIcon } = require('../scripts/after-pack.cjs');
  const appPath = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-hub-icon-'));
  try {
    const resources = path.join(appPath, 'Contents', 'Resources');
    fs.mkdirSync(resources, { recursive: true });
    const source = fs.readFileSync(path.join(root, 'build/ChatHubIcon-0.9.1.icns'));
    fs.writeFileSync(path.join(resources, 'icon.icns'), source);
    const renamed = renameMacBundleIcon(appPath, pkg.build.mac.extendInfo.CFBundleIconFile);
    assert.equal(path.basename(renamed), 'ChatHubIcon-0.9.1.icns');
    assert.deepEqual(fs.readFileSync(renamed), source);
    assert.equal(fs.existsSync(path.join(resources, 'icon.icns')), false);
  } finally {
    fs.rmSync(appPath, { recursive: true, force: true });
  }
});

test('file .icns hợp lệ và khớp bản Base64 khôi phục', () => {
  const icns = fs.readFileSync(path.join(root, 'build/ChatHubIcon-0.9.1.icns'));
  assert.equal(icns.subarray(0, 4).toString('ascii'), 'icns');
  assert.equal(icns.readUInt32BE(4), icns.length);
  const encoded = fs.readFileSync(path.join(root, 'build/assets/ChatHubIcon-0.9.1.icns.b64'), 'utf8');
  assert.deepEqual(Buffer.from(encoded, 'base64'), icns);
});

test('icon nền tảng đóng gói mang tên kèm version và khớp Base64', () => {
  for (const platform of ['zalo', 'telegram', 'messenger', 'instagram', 'whatsapp', 'muse', 'chatgpt']) {
    const icon = fs.readFileSync(path.join(root, `build/notification-icons/${platform}-0.9.1.png`));
    const encoded = fs.readFileSync(path.join(root, `build/assets/${platform}-0.9.1.png.b64`), 'utf8');
    assert.deepEqual(Buffer.from(encoded, 'base64'), icon, platform);
    assert.equal(icon.subarray(1, 4).toString('ascii'), 'PNG', platform);
  }
});


test('icon Windows .ico nhiều kích thước, metadata exe và target NSIS/portable x64', () => {
  assert.equal(pkg.build.win.icon, 'build/ChatHubIcon-0.9.1.ico');
  assert.deepEqual(pkg.build.win.target.map((t) => [t.target, t.arch]), [['nsis', ['x64']], ['portable', ['x64']]]);
  assert.equal(pkg.author, 'rYo - NTP'); // CompanyName exe
  assert.equal(pkg.build.productName, 'Chat Hub');
  assert.match(pkg.build.copyright, /rYo - NTP/);
  const ico = fs.readFileSync(path.join(root, 'build/ChatHubIcon-0.9.1.ico'));
  assert.equal(ico.readUInt16LE(0), 0);
  assert.equal(ico.readUInt16LE(2), 1);
  assert.equal(ico.readUInt16LE(4), 7);
  const sizes = [];
  for (let i = 0; i < 7; i += 1) sizes.push(ico[6 + i * 16] || 256);
  assert.deepEqual(sizes, [16, 24, 32, 48, 64, 128, 256]);
  const encoded = fs.readFileSync(path.join(root, 'build/assets/ChatHubIcon-0.9.1.ico.b64'), 'utf8');
  assert.deepEqual(Buffer.from(encoded, 'base64'), ico);
});
