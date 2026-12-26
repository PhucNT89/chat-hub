const fs = require('node:fs');
const path = require('node:path');

function renameMacBundleIcon(appPath, iconFile) {
  if (!iconFile || path.basename(iconFile) !== iconFile || !iconFile.endsWith('.icns')) {
    throw new Error(`Tên icon macOS không hợp lệ: ${iconFile}`);
  }
  const resources = path.join(appPath, 'Contents', 'Resources');
  const normalized = path.join(resources, 'icon.icns');
  const versioned = path.join(resources, iconFile);
  if (normalized === versioned) {
    if (!fs.existsSync(versioned)) throw new Error(`Thiếu icon macOS: ${versioned}`);
    return versioned;
  }
  if (fs.existsSync(normalized)) {
    fs.rmSync(versioned, { force: true });
    fs.renameSync(normalized, versioned);
  }
  if (!fs.existsSync(versioned)) {
    throw new Error(`Thiếu icon macOS sau đóng gói: ${versioned}`);
  }
  if (fs.existsSync(normalized)) {
    throw new Error(`Icon macOS chưa đổi tên hết: ${normalized}`);
  }
  return versioned;
}

module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return;
  const pkg = require('../package.json');
  const iconFile = pkg.build?.mac?.extendInfo?.CFBundleIconFile;
  const productFilename = context.packager?.appInfo?.productFilename || pkg.build?.productName || 'Chat Hub';
  renameMacBundleIcon(path.join(context.appOutDir, `${productFilename}.app`), iconFile);
};

module.exports.renameMacBundleIcon = renameMacBundleIcon;
