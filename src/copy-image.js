// Sao chép hình ảnh thật từ menu chuột phải (0.9.0 copy-image-1).
// Ảnh http/https được tải qua session của đúng partition tài khoản để
// giữ cookie đăng nhập Zalo/Messenger; blob: được đọc trong page
// context vì blob chỉ sống trong origin/phiên đó. Không bao giờ âm
// thầm thay bằng sao chép địa chỉ ảnh khi copy ảnh thất bại.
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const IMAGE_FETCH_TIMEOUT_MS = 15000;

class CopyImageError extends Error {
  constructor(message, code = 'copy-image-failed') {
    super(message);
    this.name = 'CopyImageError';
    this.code = code;
  }
}

function sniffImageType(buffer) {
  if (!buffer || buffer.length < 12) return '';
  const b = buffer;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.toString('ascii', 0, 6) === 'GIF87a' || b.toString('ascii', 0, 6) === 'GIF89a') return 'gif';
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  if (b[0] === 0x42 && b[1] === 0x4d) return 'bmp';
  if ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 0x2a && b[3] === 0x00)
    || (b[0] === 0x4d && b[1] === 0x4d && b[2] === 0x00 && b[3] === 0x2a)) return 'tiff';
  const head = b.toString('utf8', 0, Math.min(b.length, 512)).trimStart().toLowerCase();
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) return 'svg';
  return '';
}

function assertImageBuffer(buffer, declaredType = '') {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new CopyImageError('Ảnh trống hoặc không tải được.', 'empty-image');
  }
  if (buffer.length > MAX_IMAGE_BYTES) {
    throw new CopyImageError(`Ảnh lớn hơn ${Math.round(MAX_IMAGE_BYTES / 1024 / 1024)} MB nên Chat Hub không sao chép để tránh treo ứng dụng.`, 'image-too-large');
  }
  const type = sniffImageType(buffer);
  if (!type) {
    throw new CopyImageError('Địa chỉ này không trả về dữ liệu ảnh hợp lệ.', 'not-an-image');
  }
  return { buffer, type, declaredType: String(declaredType || '').toLowerCase() };
}

function parseDataUrl(srcURL) {
  const match = /^data:([^;,]*)(;base64)?,([\s\S]*)$/i.exec(String(srcURL || ''));
  if (!match) throw new CopyImageError('Dữ liệu ảnh nhúng không hợp lệ.', 'invalid-data-url');
  const mime = (match[1] || '').toLowerCase();
  if (mime && !mime.startsWith('image/')) {
    throw new CopyImageError('Dữ liệu nhúng không phải hình ảnh.', 'not-an-image');
  }
  let buffer;
  try {
    buffer = match[2]
      ? Buffer.from(match[3].replace(/\s/g, ''), 'base64')
      : Buffer.from(decodeURIComponent(match[3]), 'utf8');
  } catch {
    throw new CopyImageError('Không giải mã được dữ liệu ảnh nhúng.', 'invalid-data-url');
  }
  return assertImageBuffer(buffer, mime.replace('image/', ''));
}

async function readResponseBuffer(response) {
  const declaredLength = Number(response.headers?.get?.('content-length') || 0);
  if (declaredLength > MAX_IMAGE_BYTES) {
    throw new CopyImageError(`Ảnh lớn hơn ${Math.round(MAX_IMAGE_BYTES / 1024 / 1024)} MB nên Chat Hub không sao chép để tránh treo ứng dụng.`, 'image-too-large');
  }
  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_IMAGE_BYTES) {
        try { await reader.cancel(); } catch {}
        throw new CopyImageError(`Ảnh lớn hơn ${Math.round(MAX_IMAGE_BYTES / 1024 / 1024)} MB nên Chat Hub không sao chép để tránh treo ứng dụng.`, 'image-too-large');
      }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks, total);
  }
  return Buffer.from(await response.arrayBuffer());
}

async function fetchImageWithSession(contents, srcURL, { timeoutMs = IMAGE_FETCH_TIMEOUT_MS } = {}) {
  const accountSession = contents?.session;
  if (!accountSession || typeof accountSession.fetch !== 'function') {
    throw new CopyImageError('Không truy cập được phiên đăng nhập của tài khoản để tải ảnh.', 'session-unavailable');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const pageURL = typeof contents.getURL === 'function' ? contents.getURL() : '';
    const response = await accountSession.fetch(srcURL, {
      method: 'GET',
      credentials: 'include',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        Accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif,image/*,*/*;q=0.8',
        ...(pageURL && /^https?:\/\//i.test(pageURL) ? { Referer: pageURL } : {}),
      },
    });
    if (!response.ok) {
      throw new CopyImageError(`Máy chủ ảnh trả lỗi ${response.status}.`, 'image-http-error');
    }
    const contentType = response.headers?.get?.('content-type') || '';
    if (contentType && !contentType.toLowerCase().startsWith('image/') && !contentType.toLowerCase().includes('octet-stream')) {
      throw new CopyImageError('Địa chỉ này không trả về hình ảnh.', 'not-an-image');
    }
    const buffer = await readResponseBuffer(response);
    return assertImageBuffer(buffer, contentType.toLowerCase().replace(/^image\//, '').split(';')[0]);
  } catch (error) {
    if (error instanceof CopyImageError) throw error;
    if (error?.name === 'AbortError') {
      throw new CopyImageError('Tải ảnh quá lâu nên Chat Hub đã dừng sao chép.', 'image-timeout');
    }
    throw new CopyImageError('Không tải được ảnh bằng phiên đăng nhập của tài khoản.', 'image-fetch-failed');
  } finally {
    clearTimeout(timer);
  }
}

async function readBlobInPage(contents, srcURL, { timeoutMs = IMAGE_FETCH_TIMEOUT_MS } = {}) {
  if (!contents || typeof contents.executeJavaScript !== 'function') {
    throw new CopyImageError('Không đọc được ảnh blob trong trang.', 'blob-unavailable');
  }
  const script = `(async () => {
    const response = await fetch(${JSON.stringify(srcURL)});
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const blob = await response.blob();
    if (blob.size > ${MAX_IMAGE_BYTES}) throw new Error('IMAGE_TOO_LARGE');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    const chunk = 32768;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return { base64: btoa(binary), type: blob.type || '' };
  })()`;
  let timer;
  try {
    const result = await Promise.race([
      contents.executeJavaScript(script, true),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new CopyImageError('Đọc ảnh trong trang quá lâu nên Chat Hub đã dừng sao chép.', 'image-timeout')), timeoutMs);
      }),
    ]);
    if (!result?.base64) throw new CopyImageError('Ảnh blob trống hoặc không đọc được.', 'empty-image');
    return assertImageBuffer(Buffer.from(result.base64, 'base64'), String(result.type || '').replace(/^image\//, ''));
  } catch (error) {
    if (error instanceof CopyImageError) throw error;
    if (String(error?.message || error).includes('IMAGE_TOO_LARGE')) {
      throw new CopyImageError(`Ảnh lớn hơn ${Math.round(MAX_IMAGE_BYTES / 1024 / 1024)} MB nên Chat Hub không sao chép để tránh treo ứng dụng.`, 'image-too-large');
    }
    throw new CopyImageError('Không đọc được ảnh blob trong trang.', 'blob-read-failed');
  } finally {
    clearTimeout(timer);
  }
}

async function loadImageBytes(contents, srcURL, options = {}) {
  const src = String(srcURL || '');
  if (!src) throw new CopyImageError('Ảnh không có địa chỉ để sao chép.', 'missing-image-url');
  if (/^data:/i.test(src)) return parseDataUrl(src);
  if (/^blob:/i.test(src)) return readBlobInPage(contents, src, options);
  if (/^https?:\/\//i.test(src)) return fetchImageWithSession(contents, src, options);
  throw new CopyImageError('Chat Hub chỉ sao chép ảnh http/https, blob hoặc dữ liệu ảnh nhúng.', 'unsupported-image-url');
}

// Electron nativeImage đọc tốt PNG/JPEG/BMP; WebP/GIF/SVG/TIFF được
// vẽ qua canvas trong page context thành PNG. GIF/WebP động chỉ còn
// khung đầu vì clipboard hệ điều hành nhận bitmap tĩnh.
async function convertImageToPngInPage(contents, image, { timeoutMs = IMAGE_FETCH_TIMEOUT_MS } = {}) {
  if (!contents || typeof contents.executeJavaScript !== 'function') {
    throw new CopyImageError('Không chuyển đổi được định dạng ảnh này.', 'image-convert-failed');
  }
  const mime = image.type === 'jpeg' ? 'image/jpeg' : `image/${image.type}`;
  const dataURL = `data:${mime};base64,${image.buffer.toString('base64')}`;
  const script = `(async () => {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('IMAGE_DECODE_FAILED'));
      img.src = ${JSON.stringify(dataURL)};
    });
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height || width * height > 100000000) throw new Error('IMAGE_DIMENSIONS_INVALID');
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    context.drawImage(img, 0, 0);
    return canvas.toDataURL('image/png');
  })()`;
  let timer;
  try {
    const pngDataURL = await Promise.race([
      contents.executeJavaScript(script, true),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new CopyImageError('Chuyển đổi ảnh quá lâu nên Chat Hub đã dừng sao chép.', 'image-timeout')), timeoutMs);
      }),
    ]);
    return parseDataUrl(pngDataURL);
  } catch (error) {
    if (error instanceof CopyImageError) throw error;
    throw new CopyImageError('Không chuyển đổi được định dạng ảnh này sang ảnh clipboard.', 'image-convert-failed');
  } finally {
    clearTimeout(timer);
  }
}

async function snapshotClipboard(clipboard) {
  const snapshot = { items: [], text: '', image: null };
  try {
    if (typeof clipboard.read === 'function') {
      const items = await clipboard.read();
      for (const item of items || []) {
        const values = {};
        for (const type of item.types || []) {
          try { values[type] = await item.getType(type); } catch {}
        }
        if (Object.keys(values).length) snapshot.items.push(values);
      }
      return snapshot;
    }
  } catch {}
  try { snapshot.text = await clipboard.readText(); } catch {}
  try {
    const image = clipboard.readImage?.();
    if (image && !image.isEmpty()) snapshot.image = image;
  } catch {}
  return snapshot;
}

async function restoreClipboard(clipboard, snapshot, ClipboardItemClass) {
  try {
    clipboard.clear();
    if (snapshot.items?.length && ClipboardItemClass && typeof clipboard.write === 'function') {
      await clipboard.write(snapshot.items.map((values) => new ClipboardItemClass(values)));
      return;
    }
    if (snapshot.image && typeof clipboard.writeImage === 'function') {
      clipboard.writeImage(snapshot.image);
      return;
    }
    if (snapshot.text) await clipboard.writeText(snapshot.text);
  } catch {}
}

async function clipboardImageInfo(clipboard, nativeImage) {
  try {
    if (typeof clipboard.read === 'function') {
      const items = await clipboard.read();
      for (const item of items || []) {
        const type = (item.types || []).find((entry) => entry.startsWith('image/'));
        if (!type) continue;
        const blob = await item.getType(type);
        const buffer = Buffer.from(await blob.arrayBuffer());
        const image = nativeImage?.createFromBuffer?.(buffer);
        const size = image && !image.isEmpty() ? image.getSize() : { width: 0, height: 0 };
        return { hasImage: buffer.length > 0, type, bytes: buffer.length, ...size };
      }
      return { hasImage: false, type: '', bytes: 0, width: 0, height: 0 };
    }
    const image = clipboard.readImage?.();
    if (!image || image.isEmpty()) return { hasImage: false, type: '', bytes: 0, width: 0, height: 0 };
    return { hasImage: true, type: 'image/png', bytes: 0, ...image.getSize() };
  } catch {
    return { hasImage: false, type: '', bytes: 0, width: 0, height: 0 };
  }
}

async function writeClipboardPng(clipboard, ClipboardItemClass, pngBuffer) {
  clipboard.clear();
  if (ClipboardItemClass && typeof clipboard.write === 'function') {
    await clipboard.write([
      new ClipboardItemClass({ 'image/png': new Blob([pngBuffer], { type: 'image/png' }) }),
    ]);
    return;
  }
  throw new CopyImageError('Phiên bản Electron này không hỗ trợ ghi ảnh vào clipboard.', 'clipboard-write-failed');
}

async function copyImageFromContext({
  account,
  contents,
  params = {},
  clipboard,
  ClipboardItem: ClipboardItemClass,
  nativeImage,
  notify = () => {},
  log = () => {},
} = {}) {
  const srcURL = String(params.srcURL || '');
  const snapshot = await snapshotClipboard(clipboard);
  let loaded = null;
  let primaryError = null;
  try {
    loaded = await loadImageBytes(contents, srcURL);
    let image = nativeImage.createFromBuffer(loaded.buffer);
    if (!image || image.isEmpty()) {
      const png = await convertImageToPngInPage(contents, loaded);
      image = nativeImage.createFromBuffer(png.buffer);
      loaded = { ...loaded, convertedToPng: true };
    }
    if (!image || image.isEmpty()) {
      throw new CopyImageError('Không giải mã được dữ liệu ảnh.', 'image-decode-failed');
    }
    const pngBuffer = typeof image.toPNG === 'function' ? image.toPNG() : loaded.buffer;
    if (!pngBuffer?.length) {
      throw new CopyImageError('Không chuyển được ảnh sang PNG để đưa vào clipboard.', 'image-convert-failed');
    }
    await writeClipboardPng(clipboard, ClipboardItemClass, pngBuffer);
    const clipboardInfo = await clipboardImageInfo(clipboard, nativeImage);
    if (!clipboardInfo.hasImage) {
      throw new CopyImageError('Hệ điều hành không nhận dữ liệu ảnh vào clipboard.', 'clipboard-write-failed');
    }
    const size = image.getSize();
    log('copy-image-ok', {
      accountId: account?.id || '',
      platform: account?.platform || '',
      type: loaded.type,
      bytes: loaded.buffer.length,
      width: size.width,
      height: size.height,
      convertedToPng: Boolean(loaded.convertedToPng),
    });
    if (loaded.type === 'gif') {
      notify({
        title: 'Đã sao chép hình ảnh',
        body: 'Clipboard nhận ảnh tĩnh nên GIF được sao chép ở khung đầu tiên.',
      });
    }
    return { ok: true, type: loaded.type, width: size.width, height: size.height, bytes: loaded.buffer.length };
  } catch (error) {
    primaryError = error instanceof CopyImageError
      ? error
      : new CopyImageError('Không sao chép được hình ảnh.', 'copy-image-failed');
  }

  // Lưới cuối: Chromium tự copy bitmap đang hiển thị tại điểm chuột
  // phải. Cách này cứu ảnh cần cookie/header đặc biệt, WebP/SVG hoặc
  // blob đã hết hạn nhưng pixel vẫn còn trên trang. Xóa clipboard
  // trước để kiểm chứng không bị ảnh cũ đánh lừa; lỗi thì khôi phục.
  try {
    if (contents && typeof contents.copyImageAt === 'function'
      && Number.isFinite(params.x) && Number.isFinite(params.y)) {
      clipboard.clear();
      contents.copyImageAt(Math.round(params.x), Math.round(params.y));
      const clipboardInfo = await clipboardImageInfo(clipboard, nativeImage);
      if (clipboardInfo.hasImage) {
        const size = clipboardInfo;
        log('copy-image-rendered-fallback-ok', {
          accountId: account?.id || '',
          platform: account?.platform || '',
          primaryError: primaryError.code,
          width: size.width,
          height: size.height,
        });
        return { ok: true, type: loaded?.type || 'rendered', width: size.width, height: size.height, fallback: 'rendered' };
      }
    }
  } catch {}

  await restoreClipboard(clipboard, snapshot, ClipboardItemClass);
  log('copy-image-failed', {
    accountId: account?.id || '',
    platform: account?.platform || '',
    code: primaryError.code,
  });
  notify({
    title: 'Không sao chép được hình ảnh',
    body: `${primaryError.message} Chat Hub không thay bằng địa chỉ ảnh.`,
  });
  return { ok: false, code: primaryError.code, error: primaryError.message };
}

module.exports = {
  MAX_IMAGE_BYTES,
  IMAGE_FETCH_TIMEOUT_MS,
  CopyImageError,
  sniffImageType,
  parseDataUrl,
  loadImageBytes,
  copyImageFromContext,
};
