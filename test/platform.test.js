const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  modifierLabel,
  chromeUserAgent,
  mainWindowOptions,
  defaultUserDataPath,
  notificationSettingsUrl,
  unreadOverlayBitmap,
} = require('../src/platform');

const root = path.resolve(__dirname, '..');

test('Windows dùng Ctrl, macOS dùng ⌘ trong giao diện', () => {
  assert.equal(modifierLabel('win32'), 'Ctrl+');
  assert.equal(modifierLabel('darwin'), '⌘');
});

test('User-Agent đúng hệ điều hành, Windows không giả Macintosh', () => {
  assert.match(chromeUserAgent('win32', '140.0.0.0'), /Windows NT 10\.0; Win64; x64.*Chrome\/140/);
  assert.doesNotMatch(chromeUserAgent('win32', '140.0.0.0'), /Macintosh|Electron/);
  assert.match(chromeUserAgent('darwin', '140.0.0.0'), /Macintosh.*Chrome\/140/);
});

test('cửa sổ Windows khung chuẩn nút minimize/maximize/close, macOS hiddenInset', () => {
  const win = mainWindowOptions('win32', { iconPath: 'icon.png' });
  assert.equal(win.frame, true);
  assert.equal(win.titleBarStyle, 'default');
  assert.equal(win.autoHideMenuBar, true);
  assert.equal(win.trafficLightPosition, undefined);
  const mac = mainWindowOptions('darwin', { trafficLightPosition: { x: 16, y: 16 } });
  assert.equal(mac.titleBarStyle, 'hiddenInset');
  assert.deepEqual(mac.trafficLightPosition, { x: 16, y: 16 });
});

test('dữ liệu Windows ở %APPDATA%\\Chat Hub, macOS ở Application Support', () => {
  assert.equal(
    defaultUserDataPath('win32', { APPDATA: 'C:\\Users\\anh\\AppData\\Roaming' }),
    'C:\\Users\\anh\\AppData\\Roaming\\Chat Hub',
  );
  assert.equal(
    defaultUserDataPath('darwin', {}, '/Users/anh'),
    '/Users/anh/Library/Application Support/Chat Hub',
  );
});

test('cài đặt thông báo hệ điều hành đúng từng platform', () => {
  assert.equal(notificationSettingsUrl('win32'), 'ms-settings:notifications');
  assert.match(notificationSettingsUrl('darwin'), /^x-apple\.systempreferences:/);
});

test('overlay taskbar Windows: 0 thì không hiện, số chưa đọc vẽ vòng đỏ kèm số', () => {
  assert.equal(unreadOverlayBitmap(0), null);
  const one = unreadOverlayBitmap(1);
  assert.equal(one.width, 16);
  assert.equal(one.buffer.length, 16 * 16 * 4);
  assert.equal(one.label, '1');
  assert.equal(one.description, '1 tin chưa đọc');
  // Tâm vòng là pixel trắng của chữ số, góc ngoài trong suốt.
  const center = (8 * 16 + 8) * 4;
  assert.deepEqual([...one.buffer.subarray(center, center + 4)], [255, 255, 255, 255]);
  assert.equal(one.buffer[3], 0);
  assert.equal(unreadOverlayBitmap(25).label, '9+');
});

test('main process nối Windows: AppUserModelID, overlay, tray màu, đóng xuống khay', () => {
  const main = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
  assert.match(main, /setAppUserModelId\('vn\.chathub\.desktop'\)/);
  assert.match(main, /setOverlayIcon\(/);
  assert.match(main, /tray-icon-win-0.8.8\.png/);
  assert.match(main, /isWindows\(PLATFORM\) && appSettings\.showMenuBar && !explicitQuit/);
  assert.match(main, /ms-settings|notificationSettingsUrl\(PLATFORM\)/);
});
