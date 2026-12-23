// Phát hiện + mở trình duyệt cụ thể trên macOS (0.7.7) và Windows
// (0.8.1). Không ghép chuỗi lệnh shell: mọi lệnh qua execFile/spawn
// với mảng tham số, URL luôn là một tham số riêng.
const { execFile, spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const BROWSERS = [
  {
    id: 'chrome',
    label: 'Google Chrome',
    // Bundle ID ổn định của Chrome stable; đối chiếu BOFA (bảng
    // CFBundle Identifier trình duyệt macOS cập nhật hằng giờ) và
    // tài liệu Junction/default-browser.
    bundleIds: ['com.google.Chrome'],
    appNames: ['Google Chrome.app'],
    bundleIdPattern: /^com\.google\.Chrome$/i,
    windowsExeNames: ['chrome.exe'],
    windowsRelativePaths: ['Google\\Chrome\\Application\\chrome.exe'],
    windowsRegistryNames: ['chrome.exe'],
    windowsStartMenuNames: ['Google Chrome'],
    windowsPathPattern: /google|chrome/i,
  },
  {
    id: 'coccoc',
    label: 'Cốc Cốc',
    // Bundle ID Cốc Cốc macOS không có nguồn chính thức công khai xác
    // minh được khi tra cứu 23/12/2026, nên KHÔNG dựa duy nhất vào ID
    // đoán: phát hiện chính bằng tên app (CocCoc.app/Cốc Cốc.app) rồi
    // đọc CFBundleIdentifier thật trong Info.plist của bản đã cài và
    // chỉ chấp nhận khi ID chứa "coccoc". Các ID ứng viên dưới đây chỉ
    // dùng để hỏi Spotlight/LaunchServices, kết quả vẫn phải qua kiểm
    // tra tên app + Info.plist.
    bundleIds: ['com.coccoc.Coccoc', 'com.coccoc.CocCoc', 'com.coccoc.browser'],
    appNames: ['CocCoc.app', 'Cốc Cốc.app', 'Coc Coc.app'],
    bundleIdPattern: /coccoc/i,
    windowsExeNames: ['browser.exe'],
    windowsRelativePaths: [
      'CocCoc\\Browser\\Application\\browser.exe',
      'CocCoc\\browser.exe',
    ],
    windowsRegistryNames: ['browser.exe'],
    windowsStartMenuNames: ['Cốc Cốc', 'CocCoc', 'Coc Coc'],
    // browser.exe là tên quá chung: đường dẫn phải chứa coccoc mới tin.
    windowsPathPattern: /coccoc/i,
  },
  {
    id: 'edge',
    label: 'Microsoft Edge',
    bundleIds: ['com.microsoft.edgemac'],
    appNames: ['Microsoft Edge.app'],
    bundleIdPattern: /^com\.microsoft\.edgemac$/i,
    windowsExeNames: ['msedge.exe'],
    windowsRelativePaths: ['Microsoft\\Edge\\Application\\msedge.exe'],
    windowsRegistryNames: ['msedge.exe'],
    windowsStartMenuNames: ['Microsoft Edge'],
    windowsPathPattern: /microsoft|edge/i,
  },
];

const BROWSER_IDS = BROWSERS.map((browser) => browser.id);
const EXTERNAL_LINK_CHOICES = ['browser', ...BROWSER_IDS, 'app'];

function browserById(id) {
  return BROWSERS.find((browser) => browser.id === id) || null;
}

function defaultAppDirectories(home = os.homedir()) {
  return [
    '/Applications',
    path.join(home, 'Applications'),
    '/System/Applications',
    '/Applications/Utilities',
  ];
}

function execFileText(command, args, execFileImpl = execFile) {
  return new Promise((resolve) => {
    execFileImpl(command, args, { timeout: 5000 }, (error, stdout) => {
      resolve(error ? '' : String(stdout || ''));
    });
  });
}

// Đọc CFBundleIdentifier thật từ Info.plist bằng plutil (tham số
// riêng, không shell). Trả '' nếu không đọc được.
async function readBundleId(appPath, { execFileImpl = execFile } = {}) {
  const plist = path.join(appPath, 'Contents', 'Info.plist');
  const output = await execFileText(
    '/usr/bin/plutil',
    ['-extract', 'CFBundleIdentifier', 'raw', '-o', '-', plist],
    execFileImpl,
  );
  return output.trim();
}

// Hỏi Spotlight theo bundle ID và theo tên file app: tìm được cả app
// nằm ngoài /Applications (Downloads, ổ ngoài đã lập chỉ mục...).
async function spotlightPaths(browser, { execFileImpl = execFile } = {}) {
  const queries = [
    ...browser.bundleIds.map((id) => `kMDItemCFBundleIdentifier == "${id}"`),
    ...browser.appNames.map((name) => `kMDItemFSName == "${name}"`),
  ];
  const found = new Set();
  for (const query of queries) {
    const output = await execFileText('/usr/bin/mdfind', [query], execFileImpl);
    for (const line of output.split('\n')) {
      const candidate = line.trim();
      if (candidate.endsWith('.app')) found.add(candidate);
    }
  }
  return [...found];
}

async function verifyAppPath(browser, appPath, deps = {}) {
  const exists = deps.existsSync || fs.existsSync;
  if (!appPath || !exists(appPath)) return null;
  const bundleId = await readBundleId(appPath, deps);
  // Có Info.plist đọc được thì ID phải khớp mẫu của trình duyệt này;
  // không đọc được ID (plist lạ) thì chỉ tin khi tên app khớp đúng
  // danh sách tên đã biết của trình duyệt.
  const nameMatches = browser.appNames.includes(path.basename(appPath));
  if (bundleId) {
    if (!browser.bundleIdPattern.test(bundleId)) return null;
    return { appPath, bundleId };
  }
  if (!nameMatches) return null;
  return { appPath, bundleId: browser.bundleIds[0] };
}


// --- Windows (0.8.1) ---
// Phát hiện qua thư mục chuẩn Program Files / LocalAppData và registry
// App Paths + StartMenuInternet. Mọi đường dẫn đều xác minh file tồn
// tại, đúng tên exe và đường dẫn chứa dấu hiệu hãng (riêng browser.exe
// của Cốc Cốc bắt buộc chứa coccoc để không nhận nhầm trình duyệt khác).
function windowsInstallRoots(env = process.env) {
  const roots = [
    env.ProgramW6432,
    env.ProgramFiles,
    env['ProgramFiles(x86)'],
    env.LOCALAPPDATA,
    env.ProgramData,
  ].filter(Boolean);
  return [...new Set(roots)];
}

function windowsCandidatePaths(browser, env = process.env) {
  const candidates = [];
  for (const root of windowsInstallRoots(env)) {
    for (const relative of browser.windowsRelativePaths || []) {
      candidates.push(path.win32.join(root, relative));
    }
  }
  return candidates;
}

function normalizeWindowsPath(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function verifyWindowsExecutable(browser, exePath, deps = {}) {
  const exists = deps.existsSync || fs.existsSync;
  if (!exePath || !exists(exePath)) return null;
  const base = path.win32.basename(String(exePath)).toLowerCase();
  if (!(browser.windowsExeNames || []).includes(base)) return null;
  if (!browser.windowsPathPattern.test(normalizeWindowsPath(exePath))) return null;
  return { appPath: String(exePath), bundleId: browser.bundleIds[0] };
}

// Đọc giá trị mặc định của một khóa registry bằng reg.exe (tham số
// riêng, không shell). Output dạng:
//     (Default)    REG_SZ    C:\Program Files\...\chrome.exe
// hoặc lệnh mở kèm "%1" ở StartMenuInternet\shell\open\command.
function parseRegistryExePath(output) {
  const text = String(output || '');
  const match = text.match(/REG_(?:EXPAND_)?SZ\s+(.+)/i);
  if (!match) return '';
  let value = match[1].trim();
  const quoted = value.match(/^"([^"]+\.exe)"/i);
  if (quoted) return quoted[1];
  const exeEnd = value.toLowerCase().indexOf('.exe');
  if (exeEnd >= 0) value = value.slice(0, exeEnd + 4);
  return value.trim().replace(/^"|"$/g, '');
}

async function registryExePaths(browser, deps = {}) {
  const keys = [];
  for (const hive of ['HKCU', 'HKLM']) {
    for (const name of browser.windowsRegistryNames || []) {
      keys.push(`${hive}\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\${name}`);
    }
    for (const name of browser.windowsStartMenuNames || []) {
      keys.push(`${hive}\\SOFTWARE\\Clients\\StartMenuInternet\\${name}\\shell\\open\\command`);
    }
  }
  const found = [];
  for (const key of keys) {
    const output = await execFileText('reg.exe', ['QUERY', key, '/ve'], deps.execFileImpl || execFile);
    const exePath = parseRegistryExePath(output);
    if (exePath) found.push(exePath);
  }
  return found;
}

async function detectWindowsBrowser(browser, deps = {}) {
  const env = deps.env || process.env;
  for (const candidate of windowsCandidatePaths(browser, env)) {
    const verified = verifyWindowsExecutable(browser, candidate, deps);
    if (verified) return { id: browser.id, label: browser.label, installed: true, ...verified };
  }
  for (const candidate of await registryExePaths(browser, deps)) {
    const verified = verifyWindowsExecutable(browser, candidate, deps);
    if (verified) return { id: browser.id, label: browser.label, installed: true, ...verified };
  }
  return {
    id: browser.id,
    label: browser.label,
    installed: false,
    appPath: '',
    bundleId: browser.bundleIds[0],
  };
}

// Phát hiện một trình duyệt: thư mục Applications chuẩn trước (nhanh,
// chắc chắn), sau đó Spotlight theo bundle ID/tên app cho vị trí khác.
async function detectBrowser(browser, deps = {}) {
  if ((deps.platform || process.platform) === 'win32') {
    return detectWindowsBrowser(browser, deps);
  }
  const directories = deps.appDirectories || defaultAppDirectories(deps.home);
  for (const directory of directories) {
    for (const name of browser.appNames) {
      const verified = await verifyAppPath(browser, path.join(directory, name), deps);
      if (verified) return { id: browser.id, label: browser.label, installed: true, ...verified };
    }
  }
  if (deps.platform !== 'linux') {
    for (const candidate of await spotlightPaths(browser, deps)) {
      const verified = await verifyAppPath(browser, candidate, deps);
      if (verified) return { id: browser.id, label: browser.label, installed: true, ...verified };
    }
  }
  return {
    id: browser.id,
    label: browser.label,
    installed: false,
    appPath: '',
    bundleId: browser.bundleIds[0],
  };
}

async function detectBrowsers(deps = {}) {
  const results = [];
  for (const browser of BROWSERS) {
    results.push(await detectBrowser(browser, deps));
  }
  return results;
}

// Tham số mở link bằng trình duyệt cụ thể: ưu tiên bundle ID thật đã
// xác minh (LaunchServices tự tìm app dù nằm ở đâu), URL là tham số
// riêng cuối cùng.
function openArgsForBrowser(detected, url) {
  if (detected?.bundleId) return ['-b', detected.bundleId, String(url)];
  if (detected?.appPath) return ['-a', detected.appPath, String(url)];
  return null;
}

function openWithBrowser(detected, url, { execFileImpl = execFile, spawnImpl = spawn, platform = process.platform } = {}) {
  if (platform === 'win32') {
    // Chạy thẳng exe trình duyệt với URL là tham số riêng, tách tiến
    // trình (detached) để Chat Hub không chờ trình duyệt đóng; lỗi
    // spawn (exe bị gỡ) báo về để main quay về trình duyệt mặc định.
    if (!detected?.appPath) return Promise.reject(new Error('browser-not-installed'));
    return new Promise((resolve, reject) => {
      let settled = false;
      const child = spawnImpl(detected.appPath, [String(url)], {
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      });
      child.once('error', (error) => {
        if (!settled) { settled = true; reject(error); }
      });
      child.once('spawn', () => {
        if (!settled) { settled = true; child.unref?.(); resolve(true); }
      });
    });
  }
  const args = openArgsForBrowser(detected, url);
  if (!args) return Promise.reject(new Error('browser-not-installed'));
  return new Promise((resolve, reject) => {
    execFileImpl('/usr/bin/open', args, { timeout: 10000 }, (error) => {
      if (error) reject(error);
      else resolve(true);
    });
  });
}

module.exports = {
  BROWSERS,
  BROWSER_IDS,
  EXTERNAL_LINK_CHOICES,
  browserById,
  defaultAppDirectories,
  readBundleId,
  spotlightPaths,
  verifyAppPath,
  detectBrowser,
  detectBrowsers,
  openArgsForBrowser,
  openWithBrowser,
  windowsInstallRoots,
  windowsCandidatePaths,
  verifyWindowsExecutable,
  parseRegistryExePath,
  registryExePaths,
  detectWindowsBrowser,
};
