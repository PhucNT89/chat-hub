// Logic phụ thuộc hệ điều hành, tách khỏi main.js để test được bằng
// stub trên mọi máy build (0.8.1: macOS + Windows dùng chung lõi).
const path = require('node:path');

function isMac(platform = process.platform) {
  return platform === 'darwin';
}

function isWindows(platform = process.platform) {
  return platform === 'win32';
}

// Phím bổ trợ chính trong giao diện/hướng dẫn: ⌘ trên macOS, Ctrl
// trên Windows/Linux. Accelerator Electron vẫn dùng CmdOrCtrl.
function modifierLabel(platform = process.platform) {
  return isMac(platform) ? '⌘' : 'Ctrl+';
}

function modifierName(platform = process.platform) {
  return isMac(platform) ? 'Command' : 'Ctrl';
}

function deviceLabel(platform = process.platform) {
  if (isMac(platform)) return 'MacBook';
  if (isWindows(platform)) return 'máy Windows';
  return 'máy này';
}

function osLabel(platform = process.platform) {
  if (isMac(platform)) return 'macOS';
  if (isWindows(platform)) return 'Windows';
  return 'hệ điều hành';
}

// User-Agent Chrome theo đúng hệ điều hành để trang web chính thức
// không nhận diện sai nền tảng (bản Windows không giả Macintosh).
function chromeUserAgent(platform = process.platform, chromeVersion = process.versions.chrome || '131.0.0.0') {
  const major = String(chromeVersion).split('.')[0];
  const osPart = isWindows(platform)
    ? 'Windows NT 10.0; Win64; x64'
    : isMac(platform)
      ? 'Macintosh; Intel Mac OS X 10_15_7'
      : 'X11; Linux x86_64';
  return `Mozilla/5.0 (${osPart}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
}

// Tùy chọn cửa sổ chính theo platform: macOS ẩn thanh tiêu đề, nút
// traffic lights nằm trong rail; Windows dùng khung chuẩn có nút
// minimize/maximize/close ở góc phải, không chồng rail bên trái.
function mainWindowOptions(platform = process.platform, { iconPath = '', trafficLightPosition = null } = {}) {
  const options = {
    autoHideMenuBar: !isMac(platform),
    icon: iconPath || undefined,
  };
  if (isMac(platform)) {
    options.titleBarStyle = 'hiddenInset';
    if (trafficLightPosition) options.trafficLightPosition = trafficLightPosition;
  } else {
    options.frame = true;
    options.titleBarStyle = 'default';
  }
  return options;
}

// Thư mục dữ liệu mặc định Electron theo platform. Chỉ để hiển thị/
// kiểm thử: đường dẫn thật luôn lấy từ app.getPath('userData'), trên
// Windows là %APPDATA%\Chat Hub, macOS là ~/Library/Application
// Support/Chat Hub.
function defaultUserDataPath(platform = process.platform, env = process.env, home = '') {
  if (isWindows(platform)) {
    const appData = env.APPDATA || (home ? path.win32.join(home, 'AppData', 'Roaming') : '%APPDATA%');
    return path.win32.join(appData, 'Chat Hub');
  }
  if (isMac(platform)) {
    return path.posix.join(home || '~', 'Library', 'Application Support', 'Chat Hub');
  }
  return path.posix.join(home || '~', '.config', 'Chat Hub');
}

// Trang cài đặt thông báo của hệ điều hành.
function notificationSettingsUrl(platform = process.platform) {
  if (isMac(platform)) return 'x-apple.systempreferences:com.apple.preference.notifications';
  if (isWindows(platform)) return 'ms-settings:notifications';
  return '';
}

// Icon overlay số chưa đọc trên taskbar Windows: vòng tròn đỏ 16x16
// kèm số (1-9, trên 9 hiện 9+ rút gọn thành dấu + cạnh số 9). Trả về
// buffer RGBA thuần để main tạo nativeImage, test không cần Electron.
const DIGIT_PIXELS = {
  0: ['111', '101', '101', '101', '111'],
  1: ['010', '110', '010', '010', '111'],
  2: ['111', '001', '111', '100', '111'],
  3: ['111', '001', '111', '001', '111'],
  4: ['101', '101', '111', '001', '001'],
  5: ['111', '100', '111', '001', '111'],
  6: ['111', '100', '111', '101', '111'],
  7: ['111', '001', '010', '010', '010'],
  8: ['111', '101', '111', '101', '111'],
  9: ['111', '101', '111', '001', '111'],
  '+': ['000', '010', '111', '010', '000'],
};

function unreadOverlayBitmap(count, size = 16) {
  const total = Math.max(0, Math.floor(Number(count) || 0));
  if (!total) return null;
  const label = total > 9 ? '9+' : String(total);
  const buffer = Buffer.alloc(size * size * 4, 0);
  const center = (size - 1) / 2;
  const radius = size / 2 - 0.5;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const distance = Math.hypot(x - center, y - center);
      if (distance > radius) continue;
      const index = (y * size + x) * 4;
      // Viền trắng mỏng để tách khỏi icon taskbar tối/sáng.
      const border = distance > radius - 1.2;
      buffer[index] = border ? 255 : 229;
      buffer[index + 1] = border ? 255 : 57;
      buffer[index + 2] = border ? 255 : 53;
      buffer[index + 3] = 255;
    }
  }
  const glyphWidth = 3;
  const glyphHeight = 5;
  const scale = label.length > 1 ? 1 : 2;
  const textWidth = label.length * glyphWidth * scale + (label.length - 1) * scale;
  const textHeight = glyphHeight * scale;
  const startX = Math.round((size - textWidth) / 2);
  const startY = Math.round((size - textHeight) / 2);
  [...label].forEach((char, charIndex) => {
    const rows = DIGIT_PIXELS[char];
    rows.forEach((row, rowIndex) => {
      [...row].forEach((pixel, colIndex) => {
        if (pixel !== '1') return;
        for (let dy = 0; dy < scale; dy += 1) {
          for (let dx = 0; dx < scale; dx += 1) {
            const x = startX + charIndex * (glyphWidth + 1) * scale + colIndex * scale + dx;
            const y = startY + rowIndex * scale + dy;
            if (x < 0 || y < 0 || x >= size || y >= size) continue;
            const index = (y * size + x) * 4;
            buffer[index] = 255;
            buffer[index + 1] = 255;
            buffer[index + 2] = 255;
            buffer[index + 3] = 255;
          }
        }
      });
    });
  });
  return { buffer, width: size, height: size, label, description: `${total} tin chưa đọc` };
}

module.exports = {
  isMac,
  isWindows,
  modifierLabel,
  modifierName,
  deviceLabel,
  osLabel,
  chromeUserAgent,
  mainWindowOptions,
  defaultUserDataPath,
  notificationSettingsUrl,
  unreadOverlayBitmap,
};
