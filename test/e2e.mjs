import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import http from 'node:http';
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-hub-e2e-'));
const userData = path.join(tempRoot, 'user-data');
const home = path.join(tempRoot, 'home');
fs.mkdirSync(path.join(home, 'Downloads'), { recursive: true });
fs.mkdirSync(path.join(home, '.config'), { recursive: true });
fs.writeFileSync(
  path.join(home, '.config', 'user-dirs.dirs'),
  'XDG_DOWNLOAD_DIR="$HOME/Downloads"\n',
);

const results = [];
function check(name, condition, detail = '') {
  results.push({ name, pass: Boolean(condition), detail: String(detail || '') });
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const testImages = {
  png: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR42mP8z8DwHxf/////4z8DAwA2yQ8ZAAAAAElFTkSuQmCC', 'base64'),
  jpeg: Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AvwH/2Q==', 'base64'),
  gif: Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64'),
  webp: Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AA/vuUAAA=', 'base64'),
};
const server = http.createServer((req, res) => {
  const imageMatch = /^\/(protected-)?image\.(png|jpeg|gif|webp)$/.exec(req.url.split('?')[0]);
  if (imageMatch) {
    if (imageMatch[1] && !String(req.headers.cookie || '').includes('chat_hub_test=1')) {
      res.writeHead(403, { 'content-type': 'text/plain' }); res.end('forbidden'); return;
    }
    res.writeHead(200, { 'content-type': `image/${imageMatch[2]}`, 'content-length': testImages[imageMatch[2]].length });
    res.end(testImages[imageMatch[2]]); return;
  }
  if (req.url.startsWith('/broken-image.png')) { res.writeHead(403, {'content-type':'text/plain'}); res.end('forbidden'); return; }
  if (req.url.startsWith('/not-image.png')) { res.writeHead(200, {'content-type':'text/plain'}); res.end('not image'); return; }
  if (req.url.startsWith('/redirect-external')) {
    res.writeHead(302, { location: 'https://example.com/qua-redirect' });
    res.end();
    return;
  }
  if (req.url.startsWith('/download')) {
    res.writeHead(200, {
      'content-type': 'text/plain; charset=utf-8',
      'content-disposition': 'attachment; filename="chat-hub-test.txt"',
    });
    res.end('chat-hub-download');
    return;
  }
  const platform = req.url.includes('telegram') ? 'Telegram' : req.url.includes('instagram') ? 'Instagram' : req.url.includes('whatsapp') ? 'WhatsApp' : req.url.includes('messenger') ? 'Messenger' : req.url.includes('muse') ? 'Muse AI' : req.url.includes('chatgpt') ? 'ChatGPT' : 'Zalo';
  const color = { Zalo: 'rgb(0, 104, 255)', Telegram: 'rgb(0, 200, 120)', Messenger: 'rgb(160, 0, 255)', Instagram: 'rgb(255, 80, 0)', WhatsApp: 'rgb(0, 160, 60)', 'Muse AI': 'rgb(255, 180, 0)', ChatGPT: 'rgb(20, 20, 20)' }[platform];
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(`<!doctype html><html><head><title>${platform}</title><style>html,body{margin:0;min-height:100vh;background:${color};color:white}</style></head><body onclick="document.body.dataset.clicks=String(Number(document.body.dataset.clicks||0)+1)"><h1>${platform} kiểm thử</h1><div id="media-overlay" style="width:320px;height:180px;background:rgb(0,0,0)">media</div><p>Nội dung kiểm thử Chat Hub</p><input placeholder='Tìm kiếm'><p>New chat · How can I help?</p><textarea placeholder='Message'></textarea><div role='listitem' onclick="document.body.dataset.openConversation='Back THP';document.querySelector('#current-conversation').textContent='Đang mở: Back THP'">Back THP<br><small>Tin nhắn mới</small></div><div role='listitem' onclick="document.body.dataset.openConversation='Nhóm khác'">Nhóm khác</div><a href='/t/nguyen-van-a' aria-label='Nguyễn Văn A, chưa đọc' style='display:block;width:320px;height:64px'><strong>Nguyễn Văn A</strong><br><span>Anh ơi, em gửi file rồi</span><span style='display:inline-block;width:12px;height:12px;border-radius:50%;background:rgb(0,132,255)'></span></a><p id='current-conversation'></p><img id=test-image src='/image.png' width=40 height=40><img id=protected-image src='/protected-image.png' width=40 height=40><script>
window.__pasteTypes=[];document.addEventListener('paste',e=>{window.__pasteTypes=[...e.clipboardData.items].map(i=>i.type);});
fetch('/image.png').then(r=>r.blob()).then(b=>{window.__blobImageUrl=URL.createObjectURL(b);const i=document.createElement('img');i.id='blob-image';i.src=window.__blobImageUrl;i.width=40;i.height=40;document.body.append(i);});
window.__dataImageUrl='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR42mP8z8DwHxf/////4z8DAwA2yQ8ZAAAAAElFTkSuQmCC';
</script><a id=download href='/download'>Tải file</a></body></html>`);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const testBase = `http://127.0.0.1:${server.address().port}`;
const testUrls = { zalo: `${testBase}/zalo`, telegram: `${testBase}/telegram`, instagram: `${testBase}/instagram`, whatsapp: `${testBase}/whatsapp`, messenger: `${testBase}/messenger`, muse: `${testBase}/muse`, chatgpt: `${testBase}/chatgpt` };

async function launch() {
  const app = await electron.launch({
    args: [root, '--no-sandbox', '--disable-gpu', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
    env: {
      ...process.env,
      HOME: home,
      CHAT_HUB_USER_DATA: userData,
      ELECTRON_DISABLE_SECURITY_WARNINGS: 'true',
      CHAT_HUB_E2E: '1',
      CHAT_HUB_E2E_PLATFORM: 'win32',
      CHAT_HUB_TEST_URLS: JSON.stringify(testUrls),
      CHAT_HUB_E2E_BROWSERS: JSON.stringify({ chrome: true, coccoc: false, edge: true }),
    },
  });
  const page = await app.firstWindow();
  await page.waitForSelector('.account', { timeout: 15000 });
  await sleep(2500);
  return { app, page };
}

async function allViews(app) {
  return app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((item) => item.webContents.getURL().startsWith('file:')) || BrowserWindow.getAllWindows()[0];
    const container = win.contentView.children.find((view) => !view.webContents) || null;
    const collect = (parent, parentKind, offsetX = 0) => (parent?.children || [])
      .filter((view) => view.webContents)
      .map((view, zIndex) => {
        const localBounds = view.getBounds();
        return {
          id: view.webContents.id,
          url: view.webContents.getURL(),
          title: view.webContents.getTitle(),
          visible: view.getVisible(),
          parent: parentKind,
          localBounds,
          bounds: { ...localBounds, x: localBounds.x + offsetX },
          zIndex,
          loading: view.webContents.isLoading(),
          userAgent: view.webContents.getUserAgent(),
          backgroundThrottling: typeof view.webContents.getBackgroundThrottling === 'function'
            ? view.webContents.getBackgroundThrottling() : null,
        };
      });
    return [
      ...collect(win.contentView, 'content'),
      ...collect(container, 'background-container', container ? container.getBounds().x : 0),
    ];
  });
}
async function nativeTree(app) {
  return app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((item) => item.webContents.getURL().startsWith('file:'));
    const container = win.contentView.children.find((view) => !view.webContents) || null;
    return {
      contentSize: win.getContentSize(),
      contentChildren: win.contentView.children.map((view) => view.webContents ? view.webContents.id : 'background-container'),
      container: container ? { visible: container.getVisible(), bounds: container.getBounds(), zIndex: win.contentView.children.indexOf(container), childCount: container.children.length } : null,
    };
  });
}
async function views(app) {
  return (await allViews(app)).filter((view) => !view.url.endsWith('/src/renderer/inbox.html'));
}
async function inboxInfo(app) {
  const all = await allViews(app);
  const inbox = all.find((view) => view.url.endsWith('/src/renderer/inbox.html')) || null;
  return inbox ? { ...inbox, isTop: inbox.parent === 'content' && inbox.zIndex === Math.max(...all.filter((view) => view.parent === 'content').map((view) => view.zIndex)) } : null;
}
async function evalInbox(app, script) {
  return app.evaluate(async ({ BrowserWindow }, script) => {
    const win = BrowserWindow.getAllWindows().find((item) => item.webContents.getURL().startsWith('file:'));
    const view = win?.contentView.children.find((item) => item.webContents?.getURL().endsWith('/src/renderer/inbox.html'));
    if (!view) throw new Error('Không thấy popover hộp thông báo');
    return view.webContents.executeJavaScript(script, true);
  }, script);
}
const inboxText = (app) => evalInbox(app, 'document.body.innerText');
async function waitInboxText(app, text, timeoutMs = 6000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if ((await inboxText(app)).includes(text)) return true;
    await sleep(200);
  }
  return false;
}

// Thứ tự lớp native thay đổi (view đang xem luôn trên cùng) nên tra view
// theo webContentsId của tài khoản thứ index, không theo vị trí children.
async function viewIdForAccount(app, index) {
  const state = await page.evaluate(() => window.chatHub.getState());
  return state.accounts[index]?.webContentsId ?? null;
}
async function evalView(app, index, script) {
  const id = await viewIdForAccount(app, index);
  return app.evaluate(async ({ BrowserWindow }, { id, script }) => {
    const view = BrowserWindow.getAllWindows().flatMap((win) => [win.contentView, ...win.contentView.children].flatMap((parent) => parent.children || [])).find((v) => v.webContents?.id === id);
    if (!view) throw new Error(`Không thấy view id=${id}`);
    return view.webContents.executeJavaScript(script, true);
  }, { id, script });
}
async function activeView(app) {
  const state = await page.evaluate(() => window.chatHub.getState());
  const account = state.accounts.find((item) => item.id === state.activeAccountId);
  const all = await views(app);
  return all.find((view) => view.id === account?.webContentsId) || null;
}

async function layoutSnapshot(app) {
  const state = await page.evaluate(() => window.chatHub.getState());
  const all = await allViews(app);
  const byId = new Map(state.accounts.map((account) => [account.webContentsId, account]));
  return {
    state,
    views: all.filter((view) => byId.has(view.id)).map((view, zIndex) => ({
      ...view,
      zIndex: view.parent === 'content' ? 1000 + view.zIndex : view.zIndex,
      account: byId.get(view.id),
      intersects: view.bounds.x < 10000 && view.bounds.x + view.bounds.width > 0 && view.bounds.y + view.bounds.height > 0,
    })),
    inbox: all.find((view) => view.url.endsWith('/src/renderer/inbox.html')) || null,
  };
}
function onlyActiveIntersects(snapshot) {
  return snapshot.views.every((view) =>
    view.account.id === snapshot.state.activeAccountId ? view.intersects : !view.intersects);
}
async function sampleWindowPixels(app, points) {
  return app.evaluate(async ({ BrowserWindow }, points) => {
    const win = BrowserWindow.getAllWindows().find((item) => item.webContents.getURL().startsWith('file:'));
    // capturePage của cửa sổ/renderer chính không gồm native child view
    // trên Linux/Xvfb; chụp view active trên cùng và lấy pixel tương đối
    // bounds của nó. Bounds/z-order ở snapshot chứng minh nền không giao.
    const active = win.contentView.children.filter((view) => view.webContents && !view.webContents.getURL().endsWith('/src/renderer/inbox.html')).at(-1);
    const bounds = active.getBounds();
    const image = await active.webContents.capturePage();
    points = points.map(([x, y]) => [x - bounds.x, y - bounds.y]);
    const size = image.getSize();
    const bitmap = image.toBitmap();
    return points.map(([x, y]) => {
      const px = Math.min(size.width - 1, Math.max(0, Math.round(x)));
      const py = Math.min(size.height - 1, Math.max(0, Math.round(y)));
      const offset = (py * size.width + px) * 4;
      // NativeImage bitmap là BGRA trên các nền tảng Electron hỗ trợ.
      return [bitmap[offset + 2], bitmap[offset + 1], bitmap[offset]];
    });
  }, points);
}

async function sampleRailPixels(app, points) {
  return app.evaluate(async ({ BrowserWindow }, points) => {
    const win = BrowserWindow.getAllWindows().find((item) => item.webContents.getURL().startsWith('file:'));
    const image = await win.webContents.capturePage();
    const size = image.getSize(); const bitmap = image.toBitmap();
    return points.map(([x, y]) => {
      const px = Math.min(size.width - 1, Math.max(0, Math.round(x)));
      const py = Math.min(size.height - 1, Math.max(0, Math.round(y)));
      const offset = (py * size.width + px) * 4;
      return [bitmap[offset + 2], bitmap[offset + 1], bitmap[offset]];
    });
  }, points);
}
let app;
let page;
const accountName = async (index) => page.locator('.account').nth(index).getAttribute('data-account-name');
const activeAccountName = async () => page.locator('.account.active').getAttribute('data-account-name');
try {
  ({ app, page } = await launch());
  await page.screenshot({ path: path.join(root, 'test-results', 'initial.png') });

  check('Khởi động có 5 tài khoản mặc định, không ép Muse AI/ChatGPT', await page.locator('.account').count() === 5 && !(await page.locator('#accounts').evaluate((el) => el.innerHTML)).includes('Muse AI') && !(await page.locator('#accounts').evaluate((el) => el.innerHTML)).includes('ChatGPT'));
  check('Tài khoản đầu tiên được chọn', await activeAccountName() === 'Zalo 1');

  // Chờ các trang chính thức tải; mạng ngoài có thể chậm nên lấy trạng thái thực tế.
  for (let i = 0; i < 12; i += 1) {
    const current = await views(app);
    if (current.length === 5 && current.every((view) => !view.loading)) break;
    await sleep(2000);
  }
  const initialViews = await views(app);
  console.log('VIEWS', JSON.stringify(initialViews, null, 2));
  check('Tạo đủ 5 vùng chat độc lập', initialViews.length === 5);
  // 0.7.3: view nền bật thông báo visible nhưng bị view đang xem che;
  // view đang xem là lớp trên cùng (children cuối).
  const initialState = await page.evaluate(() => window.chatHub.getState());
  const initialActive = initialViews.find((view) => view.id === initialState.accounts[0].webContentsId);
  check('View nền bật thông báo visible trong container bị cắt, chỉ active ở content (0.9.1)', initialViews.every((view) => view.visible) && initialActive.parent === 'content' && initialViews.filter((view) => view.id !== initialActive.id).every((view) => view.parent === 'background-container'), JSON.stringify(initialViews.map((view) => [view.id, view.visible, view.parent])));
  check('View nền 800x600 absolute x=-832 trong container, không lộ/không nhận click (0.9.1)', initialViews.filter((view) => view.id !== initialActive.id).every((view) => view.bounds.width === 800 && view.bounds.height === 600 && view.bounds.x + view.bounds.width === -32));
  check('Tài khoản nền bật thông báo không bị background throttling', initialViews.every((view) => view.backgroundThrottling === false), JSON.stringify(initialViews.map((view) => view.backgroundThrottling)));
  check('Trang Messenger nền ở trạng thái visible (regression 0.7.3)', await evalView(app, 4, 'document.visibilityState') === 'visible');
  check('Rail icon rộng 83px, không còn cột tài khoản', await page.locator('#rail').evaluate((el) => Math.round(el.getBoundingClientRect().width) === 83) && await page.locator('.sidebar').count() === 0);
  check('Rail hiện logo thật của nền tảng', (await page.locator('.account').first().locator('img').getAttribute('src')).includes('notification-icons/zalo-0.9.1.png'));
  check('Tooltip rail ghi tên tài khoản và nền tảng', (await page.locator('.account').first().getAttribute('title')).includes('Zalo 1 — Zalo'));
  check('Vùng chat bắt đầu ngay sau rail', initialActive.bounds.x === 83 && initialActive.bounds.width > 500);

  // 0.7.2: rail 83px, traffic lights dùng lề chuẩn macOS x=16 và nằm trọn trong rail.
  const layoutState = await page.evaluate(() => window.chatHub.getState());
  check('Traffic lights trọn trong rail 83px ở lề chuẩn x=16', layoutState.trafficLightPosition.x === 16 && layoutState.trafficLightPosition.y === 16 && layoutState.trafficLightPosition.x + 52 <= 83 - 2, JSON.stringify(layoutState.trafficLightPosition));
  check('Rail Windows không chừa traffic lights, đệm trên gọn 14px (0.8.2)', await page.locator('#rail').evaluate((el) => parseInt(getComputedStyle(el).paddingTop) === 14));
  check('Giao diện Windows: body platform-win32, phím tắt Ctrl thay ⌘ (0.8.2)',
    await page.locator('body').evaluate((el) => el.classList.contains('platform-win32'))
    && (await page.locator('#open-settings').getAttribute('title')).includes('Ctrl+,')
    && (await page.locator('.account').first().getAttribute('title')).includes('(Ctrl+1)'));

  // Kéo rail rộng ra khoảng 180px, lúc kéo không lưu settings.
  const statsBeforeDrag = (await page.evaluate(() => window.chatHub.getState())).layoutStats;
  const handleBox = await page.locator('#rail-resize').boundingBox();
  await page.mouse.move(handleBox.x + handleBox.width / 2, 400);
  await page.mouse.down();
  await page.mouse.move(handleBox.x + 101, 400, { steps: 12 });
  await sleep(400);
  const statsDuringDrag = (await page.evaluate(() => window.chatHub.getState())).layoutStats;
  check('Kéo rail chỉ preview, không lưu settings liên tục', statsDuringDrag.settingsSaves === statsBeforeDrag.settingsSaves && statsDuringDrag.railPreviews > statsBeforeDrag.railPreviews, JSON.stringify({ statsBeforeDrag, statsDuringDrag }));
  check('Rail kéo rộng tới khoảng 180px', Math.abs(await page.locator('#rail').evaluate((el) => el.getBoundingClientRect().width) - 180) <= 2);
  check('Vùng chat bám theo rail rộng', Math.abs((await activeView(app)).bounds.x - 180) <= 2);
  check('Rail rộng hiện tên tài khoản', await page.locator('.account').first().locator('.account-name').isVisible());
  await page.mouse.up();
  await sleep(400);
  const statsAfterDrag = (await page.evaluate(() => window.chatHub.getState())).layoutStats;
  check('Thả chuột mới lưu độ rộng một lần', statsAfterDrag.settingsSaves === statsBeforeDrag.settingsSaves + 1, JSON.stringify(statsAfterDrag));
  check('Độ rộng rail đã lưu 180px', Math.abs((await page.evaluate(() => window.chatHub.getState())).railWidth - 180) <= 2);
  await page.screenshot({ path: path.join(root, 'test-results', 'rail-wide.png') });

  // Popover hộp thông báo nổi trên vùng chat ở rail rộng, bounds
  // Zalo không đổi khi mở/đóng (0.8.9 settings-view-fix-1).
  const boundsBeforeWideInbox = (await activeView(app)).bounds;
  await page.locator('#open-inbox').click();
  await sleep(600);
  const wideInbox = await inboxInfo(app);
  check('Hộp thông báo popover bám rail rộng và nằm lớp trên cùng', Boolean(wideInbox?.visible && wideInbox.isTop && Math.abs(wideInbox.bounds.x - 192) <= 2 && wideInbox.bounds.width === 430), JSON.stringify(wideInbox));
  check('Mở hộp thông báo không đẩy/thu hẹp Zalo ở rail rộng', JSON.stringify((await activeView(app)).bounds) === JSON.stringify(boundsBeforeWideInbox), JSON.stringify({ before: boundsBeforeWideInbox, after: (await activeView(app)).bounds }));
  await evalInbox(app, 'document.querySelector("#close-inbox").click(); true');
  await sleep(400);
  check('Đóng X popover không đổi bounds Zalo', !(await inboxInfo(app))?.visible && JSON.stringify((await activeView(app)).bounds) === JSON.stringify(boundsBeforeWideInbox));
  await page.locator('.account').first().click({ button: 'right' });
  await page.waitForSelector('#account-menu:not([hidden])');
  check('Menu tài khoản bám rail rộng, không bị che', (await activeView(app)).bounds.x >= 180 + 232 + 16);
  await page.keyboard.press('Escape');
  await page.mouse.click(700, 400);
  await sleep(300);

  // Kéo hẹp hết cỡ vẫn dừng ở 83px (tối thiểu 0.7.2) rồi nhấp đúp reset 83px.
  const narrowBox = await page.locator('#rail-resize').boundingBox();
  await page.mouse.move(narrowBox.x + narrowBox.width / 2, 400);
  await page.mouse.down();
  await page.mouse.move(20, 400, { steps: 10 });
  await page.mouse.up();
  await sleep(400);
  check('Rail kéo hẹp hết cỡ dừng ở 83px', Math.abs(await page.locator('#rail').evaluate((el) => el.getBoundingClientRect().width) - 83) <= 2);
  check('Traffic lights vẫn trọn trong rail 83px', (await page.evaluate(() => window.chatHub.getState())).trafficLightPosition.x + 52 <= 81);
  check('Rail hẹp ẩn tên tài khoản', await page.locator('.account').first().locator('.account-name').isHidden());
  await page.locator('#rail-resize').dblclick();
  await sleep(400);
  check('Nhấp đúp reset rail về 83px', Math.abs(await page.locator('#rail').evaluate((el) => el.getBoundingClientRect().width) - 83) <= 1 && (await activeView(app)).bounds.x === 83);
  check('Zalo tải đúng trang kiểm thử', initialViews.filter((view) => view.url === testUrls.zalo).length === 3, initialViews.map((view) => view.url).join(','));
  check('Telegram tải đúng trang kiểm thử', initialViews.some((view) => view.url === testUrls.telegram));
  check('Messenger tải đúng trang kiểm thử', initialViews.some((view) => view.url === testUrls.messenger));

  const bodyTexts = [];
  for (let i = 0; i < initialViews.length; i += 1) {
    try {
      bodyTexts.push(await evalView(app, i, 'document.body ? document.body.innerText.slice(0, 500) : ""'));
    } catch (error) {
      bodyTexts.push(`ERROR ${error.message}`);
    }
  }
  console.log('BODY_TEXTS', JSON.stringify(bodyTexts, null, 2));
  check('Nội dung trang chat hiển thị', bodyTexts.every((text) => text.includes('Nội dung kiểm thử Chat Hub')), bodyTexts.join(' | '));
  check('User-Agent giống Chrome Windows, không giả Macintosh (0.8.2)', initialViews.every((view) => view.userAgent.includes('Windows NT 10.0; Win64; x64') && !view.userAgent.includes('Macintosh') && view.userAgent.includes('Chrome/') && !view.userAgent.includes('Electron')), initialViews[0].userAgent);

  // Chuyển tài khoản bằng click và phím tắt trong vùng chat.
  await page.locator('.account').nth(3).click();
  await sleep(300);
  check('Click chuyển sang Telegram', await activeAccountName() === 'Telegram');
  const telegramViewId = await viewIdForAccount(app, 3);
  await app.evaluate(({ BrowserWindow }, id) => {
    [BrowserWindow.getAllWindows()[0].contentView, ...BrowserWindow.getAllWindows()[0].contentView.children].flatMap((parent) => parent.children || []).find((v) => v.webContents?.id === id).webContents.focus();
  }, telegramViewId);
  await page.keyboard.press('Control+2');
  await sleep(300);
  check('Phím tắt chuyển tài khoản', await activeAccountName() === 'Zalo 2');

  // Badge từ tiêu đề trang.
  await evalView(app, 1, 'document.title = "(7) Zalo"');
  await page.waitForSelector('.account:nth-child(2) .badge', { timeout: 5000 });
  check('Badge tài khoản hiện 7', await page.locator('.account').nth(1).locator('.badge').innerText() === '7');
  check('Tổng chưa đọc cập nhật', (await page.locator('#summary').innerText()).includes('7 chưa đọc'));
  await evalView(app, 1, 'document.title = "Zalo"');
  await sleep(500);
  check('Badge tự xóa khi hết chưa đọc', await page.locator('.account').nth(1).locator('.badge').count() === 0);

  // Kéo thả đổi thứ tự tài khoản bằng chuột.
  const messengerBox = await page.locator('.account').nth(4).boundingBox();
  const firstBox = await page.locator('.account').nth(0).boundingBox();
  await page.mouse.move(messengerBox.x + messengerBox.width / 2, messengerBox.y + messengerBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(firstBox.x + firstBox.width / 2, firstBox.y + 4, { steps: 12 });
  await page.mouse.up();
  await sleep(500);
  check('Kéo thả đưa Messenger lên đầu', await accountName(0) === 'Messenger');
  const movedBox = await page.locator('.account').nth(0).boundingBox();
  const lastBox = await page.locator('.account').nth(4).boundingBox();
  await page.mouse.move(movedBox.x + movedBox.width / 2, movedBox.y + movedBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(lastBox.x + lastBox.width / 2, lastBox.y + lastBox.height - 4, { steps: 12 });
  await page.mouse.up();
  await sleep(500);
  check('Kéo thả khôi phục thứ tự tài khoản', await accountName(4) === 'Messenger');

  // Thêm tài khoản.
  await page.click('#add-account');
  await page.waitForSelector('#account-dialog[open] .platform-option');
  await page.screenshot({ path: path.join(root, 'test-results', 'add-account.png') });
  check('Hiện danh sách ứng dụng có thể thêm gồm Muse AI và ChatGPT', await page.locator('.platform-option:visible').count() === 7 && await page.locator('[data-platform-option="muse"]').isVisible() && await page.locator('[data-platform-option="chatgpt"]').isVisible());
  check('Hộp thêm tài khoản: mọi view native ngoài cửa sổ, không che dialog', (await views(app)).every((view) => view.bounds.x + view.bounds.width < 0));
  await page.click('[data-platform-option="telegram"]');
  await page.fill('#account-name', 'Telegram công việc');
  await page.click('#dialog-submit');
  await sleep(800);
  check('Thêm tài khoản thành công', await page.locator('.account').count() === 6);
  check('Tài khoản mới được chọn', await activeAccountName() === 'Telegram công việc');
  await page.click('#add-account');
  await page.click('[data-platform-option="instagram"]');
  await page.fill('#account-name', 'Instagram');
  await page.click('#dialog-submit');
  await sleep(800);
  check('Thêm Instagram thành công', await page.locator('.account').count() === 7 && await activeAccountName() === 'Instagram');
  await page.click('#add-account');
  await page.click('[data-platform-option="whatsapp"]');
  await page.fill('#account-name', 'WhatsApp');
  await page.click('#dialog-submit');
  await sleep(800);
  check('Thêm WhatsApp thành công', await page.locator('.account').count() === 8 && await activeAccountName() === 'WhatsApp');

  // Muse AI và ChatGPT chỉ xuất hiện khi anh tự thêm (0.8.9).
  await page.click('#add-account');
  await page.click('[data-platform-option="muse"]');
  await page.fill('#account-name', 'Muse AI');
  await page.click('#dialog-submit');
  await sleep(900);
  check('Thêm Muse AI thành công, logo riêng trên rail', await page.locator('.account').count() === 9 && await activeAccountName() === 'Muse AI' && (await page.locator('.account').nth(8).locator('img').getAttribute('src')).includes('notification-icons/muse-0.9.1.png'));
  await page.click('#add-account');
  await page.click('[data-platform-option="chatgpt"]');
  await page.fill('#account-name', 'ChatGPT');
  await page.click('#dialog-submit');
  await sleep(900);
  check('Thêm ChatGPT thành công, logo riêng trên rail', await page.locator('.account').count() === 10 && await activeAccountName() === 'ChatGPT' && (await page.locator('.account').nth(9).locator('img').getAttribute('src')).includes('notification-icons/chatgpt-0.9.1.png'));
  await page.click('#add-account');
  await page.click('[data-platform-option="muse"]');
  await page.fill('#account-name', 'Muse thứ hai');
  await page.click('#dialog-submit');
  await sleep(900);
  check('Thêm Muse AI thứ hai thành công', await page.locator('.account').count() === 11 && await activeAccountName() === 'Muse thứ hai');
  await evalView(app, 8, 'localStorage.setItem("chat-hub-ai-test", "muse-one"); true');
  await evalView(app, 10, 'localStorage.setItem("chat-hub-ai-test", "muse-two"); true');
  check('Partition Muse AI thứ nhất/thứ hai và ChatGPT tách biệt',
    await evalView(app, 8, 'localStorage.getItem("chat-hub-ai-test")') === 'muse-one'
    && await evalView(app, 10, 'localStorage.getItem("chat-hub-ai-test")') === 'muse-two'
    && await evalView(app, 9, 'localStorage.getItem("chat-hub-ai-test")') === null);
  // Regression 0.8.9 settings-view-fix-1 đúng ca anh báo: đang bật Zalo nhưng
  // Telegram hiện chồng và vẫn thao tác được. Chuyển Telegram -> Zalo,
  // resize liên tục/cửa sổ nhỏ, popover/settings/find/media overlay;
  // chỉ Zalo được giao cửa sổ, ở lớp trên và nhận click; Telegram nền
  // vẫn visibleState=visible để nhận thông báo nhưng bounds ngoài hẳn.
  const telegramIndex = 3;
  await page.locator('.account').nth(telegramIndex).click();
  await sleep(600);
  await evalView(app, telegramIndex, 'document.body.dataset.clicks="0"; true');
  await evalView(app, 0, 'document.body.dataset.clicks="0"; true');
  await page.locator('.account').nth(0).click();
  await sleep(600);
  let layoutSnap = await layoutSnapshot(app);
  check('Telegram -> Zalo: chỉ Zalo giao cửa sổ, Telegram ngoài hẳn và dưới Zalo', onlyActiveIntersects(layoutSnap) && layoutSnap.views.find((v) => v.account.platform === 'telegram').zIndex < layoutSnap.views.find((v) => v.account.id === layoutSnap.state.activeAccountId).zIndex, JSON.stringify(layoutSnap.views.map((v) => [v.account.platform, v.bounds, v.zIndex])));
  check('Telegram nền vẫn visibilityState visible dù ngoài cửa sổ', await evalView(app, telegramIndex, 'document.visibilityState') === 'visible');
  // CDP mouse của Playwright chỉ gửi vào renderer chính nằm dưới native
  // view; gửi input ở tọa độ cửa sổ qua view active trên cùng để mô
  // phỏng click hệ điều hành vào vùng từng là Telegram.
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((item) => item.webContents.getURL().startsWith('file:'));
    const active = win.contentView.children.filter((view) => view.webContents && !view.webContents.getURL().endsWith('/src/renderer/inbox.html')).at(-1);
    const bounds = active.getBounds();
    for (const type of ['mouseDown', 'mouseUp']) {
      active.webContents.sendInputEvent({ type, x: 700 - bounds.x, y: 500 - bounds.y, button: 'left', clickCount: 1 });
    }
  });
  await sleep(400);
  check('Click vùng từng là Telegram chỉ Zalo nhận, Telegram không nhận input', Number(await evalView(app, 0, 'document.body.dataset.clicks || 0')) >= 1 && Number(await evalView(app, telegramIndex, 'document.body.dataset.clicks || 0')) === 0);
  const zaloPixels = await sampleWindowPixels(app, [[500, 400], [900, 700]]);
  check('Pixel vùng chat là màu Zalo, không lộ Telegram/Zalo nền khác', zaloPixels.every(([r, g, b]) => b > 180 && r < 80), JSON.stringify(zaloPixels));
  for (const [width, height] of [[980, 640], [1380, 860], [1050, 700], [1500, 900]]) {
    await app.evaluate(({ BrowserWindow }, size) => {
      const win = BrowserWindow.getAllWindows().find((item) => item.webContents.getURL().startsWith('file:'));
      win.setContentSize(size[0], size[1]);
    }, [width, height]);
    await sleep(250);
    layoutSnap = await layoutSnapshot(app);
    if (!onlyActiveIntersects(layoutSnap)) break;
  }
  check('Resize liên tục/cửa sổ nhỏ không view nền nào lộ vào cửa sổ', onlyActiveIntersects(layoutSnap), JSON.stringify(layoutSnap.views.map((v) => [v.account.platform, v.bounds])));
  await page.locator('#open-inbox').click();
  await sleep(500);
  layoutSnap = await layoutSnapshot(app);
  check('Popover mở: chỉ Zalo + popover giao cửa sổ, nền ngoài hẳn', onlyActiveIntersects(layoutSnap) && Boolean(layoutSnap.inbox?.visible));
  await page.keyboard.press('Escape');
  await sleep(300);
  await page.evaluate(() => window.chatHub.setFindOpen(true));
  await sleep(300);
  layoutSnap = await layoutSnapshot(app);
  check('Find mở không làm view nền lộ', onlyActiveIntersects(layoutSnap));
  await page.evaluate(() => window.chatHub.setFindOpen(false));
  await evalView(app, 0, 'document.querySelector("#media-overlay").requestFullscreen?.().catch?.(() => {}); true');
  await sleep(700);
  layoutSnap = await layoutSnapshot(app);
  check('Media/fullscreen overlay không làm view nền lộ', onlyActiveIntersects(layoutSnap), JSON.stringify(layoutSnap.views.map((v) => [v.account.platform, v.bounds, v.visible])));
  await evalView(app, 0, 'document.exitFullscreen?.().catch?.(() => {}); true');
  await sleep(500);
  // Chuyển qua Messenger/Muse/ChatGPT rồi về Zalo, mỗi lần chỉ active giao cửa sổ.
  let switchLayoutOk = true;
  // Ma trận anh bổ sung: bật Muse không bị, chuyển sang app khác mới bị.
  // Muse tắt thông báo nên khi rời Muse, view Muse bị ẩn; Zalo/Telegram/
  // Messenger bật thông báo nên view nền visible — đây là khác biệt gây lộ.
  for (const index of [8, 0, 8, 3, 8, 4, 8, 9, 3, 4, 0, 3, 9, 4, 0]) {
    await page.locator('.account').nth(index).click();
    await sleep(500);
    layoutSnap = await layoutSnapshot(app);
    switchLayoutOk = switchLayoutOk && onlyActiveIntersects(layoutSnap);
  }
  check('Ma trận Muse->Zalo/Telegram/Messenger/ChatGPT và giữa các app không chồng lớp/input', switchLayoutOk, JSON.stringify(layoutSnap.views.map((v) => [v.account.platform, v.bounds, v.visible, v.zIndex])));
  const uiLogText = fs.readFileSync(path.join(userData, 'diagnostics.log'), 'utf8');
  check('Log UI chẩn đoán có switch/bounds/z-order/build, không URL query', uiLogText.includes('"event":"ui-layout"') && uiLogText.includes('switch-account') && uiLogText.includes('"buildTag":"0.9.1"') && !uiLogText.includes('?token='));

  // Regression 0.8.9 settings-view-fix-1 đúng ca anh báo: Settings >
  // Tài khoản và dịch vụ tắt rồi bật lại thông báo Telegram phủ 1/3
  // trái; Zalo 4895 (mô phỏng bằng Zalo 1) lộ cột trắng hẹp phủ rail/
  // traffic lights mép trái. Mọi account view phải native hidden +
  // offscreen suốt toggle, click trái không view nào nhận, đóng
  // Settings nền bật thông báo visible lại ngoài cửa sổ.
  await page.locator('.account').nth(0).click(); await sleep(400);
  await evalView(app, 0, 'document.body.dataset.clicks="0"; true');
  await evalView(app, telegramIndex, 'document.body.dataset.clicks="0"; true');
  await page.click('#open-settings');
  await page.waitForSelector('#settings:not([hidden])');
  await page.click('[data-settings-section="accounts"]');
  await sleep(500);
  const settingsToggleCases = [
    ['Telegram', 'Nhận thông báo cho Telegram'],
    ['Zalo 4895/Zalo 1', 'Nhận thông báo cho Zalo 1'],
    ['Messenger', 'Nhận thông báo cho Messenger'],
    ['Muse AI', 'Luôn giữ hoạt động cho Muse AI'],
    ['ChatGPT', 'Luôn giữ hoạt động cho ChatGPT'],
  ];
  let settingsToggleOk = true;
  for (const [label, aria] of settingsToggleCases) {
    const input = page.locator(`input[aria-label="${aria}"]`);
    await input.scrollIntoViewIfNeeded();
    if (await input.isChecked()) await input.uncheck(); else await input.check();
    await sleep(450);
    let snap = await layoutSnapshot(app);
    settingsToggleOk = settingsToggleOk && snap.views.every((v) => !v.visible && !v.intersects);
    const input2 = page.locator(`input[aria-label="${aria}"]`);
    await input2.scrollIntoViewIfNeeded();
    if (await input2.isChecked()) await input2.uncheck(); else await input2.check();
    await sleep(650);
    snap = await layoutSnapshot(app);
    const leftDom = await page.evaluate(() => [8, 40, 80, 120].map((x) => document.elementFromPoint(x, 300)?.closest('#rail,#settings')?.id || document.elementFromPoint(x, 300)?.tagName));
    settingsToggleOk = settingsToggleOk && snap.views.every((v) => !v.visible && !v.intersects)
      && leftDom.slice(0, 3).every((id) => id === 'rail') && leftDom[3] === 'settings';
    console.log('SETTINGS_TOGGLE', label, JSON.stringify(snap.views.map((v) => [v.account.platform, v.visible, v.bounds.x])), leftDom.join(','));
  }
  check('Settings toggle Telegram/Zalo4895/Messenger/Muse/ChatGPT: mọi view native hidden/offscreen, rail trái không bị phủ', settingsToggleOk);
  await page.screenshot({ path: path.join(root, 'test-results', 'settings-toggle-left.png') });
  await page.mouse.click(100, 300); await page.mouse.click(200, 300); await sleep(400);
  check('Click cột trái/Settings không Telegram/Zalo nhận input', Number(await evalView(app, telegramIndex, 'document.body.dataset.clicks || 0')) === 0 && Number(await evalView(app, 0, 'document.body.dataset.clicks || 0')) === 0);
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith('file:')).setContentSize(1100, 720); });
  await sleep(500);
  layoutSnap = await layoutSnapshot(app);
  check('Resize khi Settings mở vẫn mọi view native hidden/offscreen', layoutSnap.views.every((v) => !v.visible && !v.intersects), JSON.stringify(layoutSnap.views.map((v) => [v.account.platform, v.visible, v.bounds])));
  await page.click('#close-settings'); await sleep(700);
  layoutSnap = await layoutSnapshot(app);
  check('Đóng Settings: active giao cửa sổ, nền thông báo visible lại ngoài cửa sổ', onlyActiveIntersects(layoutSnap) && layoutSnap.views.filter((v) => ['zalo','telegram','messenger'].includes(v.account.platform)).every((v) => v.visible || v.account.id === layoutSnap.state.activeAccountId), JSON.stringify(layoutSnap.views.map((v) => [v.account.platform, v.visible, v.bounds.x])));
  await page.locator('.account').nth(telegramIndex).click(); await sleep(500);
  layoutSnap = await layoutSnapshot(app);
  check('Switch Telegram sau toggle Settings đúng lớp', onlyActiveIntersects(layoutSnap) && await activeAccountName() === 'Telegram');
  await page.locator('.account').nth(0).click(); await sleep(500);


  // Regression Chat Hub 0.9.1 đúng log/ảnh anh gửi: Telegram
  // active 1380x860, resize 980x1074, chuyển Zalo/Muse/Messenger,
  // inbox, Settings/toggle, resize trong/ngoài Settings, chuyển liên
  // tục. Chỉ active ở content; mọi nền ở container bị cắt x=-832.
  const setContentSize = async (width, height) => {
    await app.evaluate(({ BrowserWindow }, size) => {
      BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith('file:')).setContentSize(size[0], size[1]);
    }, [width, height]);
    await sleep(450);
  };
  const nativeLayerOk = async ({ overlay = false } = {}) => {
    const snap = await layoutSnapshot(app);
    const tree = await nativeTree(app);
    const activeId = snap.state.activeAccountId;
    const ok = tree.container?.bounds.x === -832 && tree.container?.bounds.width === 800
      && tree.container?.zIndex === 0
      && snap.views.every((view) => {
        const isActive = view.account.id === activeId;
        return overlay
          ? view.parent === 'background-container' && !view.visible && !view.intersects && view.bounds.x === -832
          : isActive
            ? view.parent === 'content' && view.visible && view.intersects && view.bounds.x >= 83
            : view.parent === 'background-container' && !view.intersects && view.bounds.x === -832 && view.localBounds.x === 0;
      });
    return { ok, snap, tree };
  };
  await setContentSize(1380, 860);
  await page.locator('.account').nth(telegramIndex).click(); await sleep(600);
  let teleLayer = await nativeLayerOk();
  const telegramActive = teleLayer.snap.views.find((v) => v.account.platform === 'telegram');
  check('0.9.1 Telegram active 1380x860 ở content, nền Zalo/Messenger/Muse/ChatGPT trong container cắt', teleLayer.ok && telegramActive.bounds.x === 83 && telegramActive.bounds.width === 1297 && telegramActive.bounds.height === 860, JSON.stringify({ telegramActive, tree: teleLayer.tree }));
  await setContentSize(980, 1074);
  let teleSequenceOk = true;
  for (const index of [0, 8, 4, 0]) {
    await page.locator('.account').nth(index).click(); await sleep(450);
    teleLayer = await nativeLayerOk();
    teleSequenceOk = teleSequenceOk && teleLayer.ok;
  }
  check('0.9.1 resize 980x1074 rồi Telegram->Zalo/Muse/Messenger/Zalo không lộ cột trái', teleSequenceOk, JSON.stringify(teleLayer.snap.views.map((v) => [v.account.platform, v.parent, v.bounds, v.visible])));
  await evalView(app, telegramIndex, 'document.body.dataset.clicks="0"; true');
  await evalView(app, 0, 'document.body.dataset.clicks="0"; true');
  const railPixels = await sampleRailPixels(app, [[8, 500], [40, 500], [75, 500]]);
  const railDom = await page.evaluate(() => [8, 40, 75].map((x) => document.elementFromPoint(x, 500)?.closest('#rail')?.id || document.elementFromPoint(x, 500)?.tagName));
  await page.mouse.click(40, 500); await sleep(350);
  check('0.9.1 pixel/DOM/click cột trái là rail đen, Telegram/Zalo nền không nhận click', railPixels.every(([r, g, b]) => r < 45 && g < 45 && b < 55) && railDom.every((id) => id === 'rail')
    && Number(await evalView(app, telegramIndex, 'document.body.dataset.clicks || 0')) === 0, JSON.stringify({ railPixels, railDom }));
  await page.locator('#open-inbox').click(); await sleep(500);
  teleLayer = await nativeLayerOk();
  check('0.9.1 inbox mở trên Zalo, Telegram vẫn container cắt không che rail/inbox', teleLayer.ok && Boolean(teleLayer.snap.inbox?.visible && teleLayer.snap.inbox.parent === 'content'));
  await page.keyboard.press('Escape'); await sleep(350);
  await page.click('#open-settings'); await page.waitForSelector('#settings:not([hidden])');
  await page.click('[data-settings-section="accounts"]'); await sleep(500);
  teleLayer = await nativeLayerOk({ overlay: true });
  const settingsLeftDom = await page.evaluate(() => [8, 40, 80, 120].map((x) => document.elementFromPoint(x, 500)?.closest('#rail,#settings')?.id || document.elementFromPoint(x, 500)?.tagName));
  check('0.9.1 Settings mở: mọi view container cắt+hidden, rail/Settings cột trái không bị Telegram phủ', teleLayer.ok && settingsLeftDom.slice(0, 3).every((id) => id === 'rail') && settingsLeftDom[3] === 'settings', JSON.stringify({ tree: teleLayer.tree, settingsLeftDom }));
  // Đúng repro anh bổ sung: Settings > Tài khoản dịch vụ, Telegram
  // tắt/bật Nhận thông báo + Hiện nội dung, kéo xuống Zalo 4895
  // (mô phỏng Zalo 1) tắt/bật cả hai, bấm Quay lại thì Telegram lộ
  // cột trái. Lặp đảo thứ tự/chỉ từng tài khoản/resize/mở lại Settings.
  const toggleBothSettings = async (accountName) => {
    let ok = true;
    for (const label of [`Nhận thông báo cho ${accountName}`, `Hiện nội dung cho ${accountName}`]) {
      for (let round = 0; round < 2; round += 1) {
        const input = page.locator(`input[aria-label="${label}"]`);
        await input.scrollIntoViewIfNeeded();
        if (await input.isChecked()) await input.uncheck(); else await input.check();
        await sleep(420);
        const layer = await nativeLayerOk({ overlay: true });
        ok = ok && layer.ok;
      }
    }
    return ok;
  };
  let exactReproOk = await toggleBothSettings('Telegram');
  exactReproOk = (await toggleBothSettings('Zalo 1')) && exactReproOk;
  await setContentSize(1100, 720);
  teleLayer = await nativeLayerOk({ overlay: true });
  await page.screenshot({ path: path.join(root, 'test-results', 'settings-0.9.1.png') });
  check('0.9.1 đúng repro trong Settings: Telegram rồi Zalo4895 tắt/bật cả hai mục + resize vẫn không lộ', exactReproOk && teleLayer.ok, JSON.stringify(teleLayer.snap.views.map((v) => [v.account.platform, v.parent, v.visible, v.bounds.x])));
  await evalView(app, telegramIndex, 'document.body.dataset.clicks="0"; true');
  await page.click('#close-settings'); await sleep(800);
  teleLayer = await nativeLayerOk();
  const backRailPixels = await sampleRailPixels(app, [[8, 400], [40, 400], [75, 400]]);
  const backRailDom = await page.evaluate(() => [8, 40, 75].map((x) => document.elementFromPoint(x, 400)?.closest('#rail')?.id || document.elementFromPoint(x, 400)?.tagName));
  await page.mouse.click(40, 400); await sleep(350);
  check('0.9.1 bấm Quay lại sau repro: rail pixel/DOM/click sạch, Telegram container cắt không nhận click', teleLayer.ok
    && backRailPixels.every(([r, g, b]) => r < 45 && g < 45 && b < 55)
    && backRailDom.every((id) => id === 'rail')
    && Number(await evalView(app, telegramIndex, 'document.body.dataset.clicks || 0')) === 0,
  JSON.stringify({ backRailPixels, backRailDom, tree: teleLayer.tree }));
  // Mở lại Settings, resize trước, đảo Zalo -> Telegram, Quay lại.
  await setContentSize(980, 1074);
  await page.click('#open-settings'); await page.waitForSelector('#settings:not([hidden])');
  await page.click('[data-settings-section="accounts"]'); await sleep(500);
  let reverseReproOk = await toggleBothSettings('Zalo 1');
  reverseReproOk = (await toggleBothSettings('Telegram')) && reverseReproOk;
  await page.click('#close-settings'); await sleep(800);
  teleLayer = await nativeLayerOk();
  check('0.9.1 mở lại Settings đảo Zalo4895->Telegram + Quay lại không lộ cột trái', reverseReproOk && teleLayer.ok);
  // Chỉ từng tài khoản, mỗi vòng mở/đóng Settings bằng Quay lại.
  let singleReproOk = true;
  for (const accountName of ['Telegram', 'Zalo 1']) {
    await page.click('#open-settings'); await page.waitForSelector('#settings:not([hidden])');
    await page.click('[data-settings-section="accounts"]'); await sleep(450);
    singleReproOk = (await toggleBothSettings(accountName)) && singleReproOk;
    await page.click('#close-settings'); await sleep(700);
    const layer = await nativeLayerOk();
    singleReproOk = singleReproOk && layer.ok;
  }
  check('0.9.1 chỉ Telegram / chỉ Zalo4895 toggle cả hai + Quay lại không lộ', singleReproOk);
  await setContentSize(1380, 860);
  teleLayer = await nativeLayerOk();
  check('0.9.1 đóng Settings + resize ngoài: active content, nền thông báo visible trong container', teleLayer.ok
    && teleLayer.snap.views.filter((v) => ['zalo', 'telegram', 'messenger'].includes(v.account.platform)).every((v) => v.visible)
    && await evalView(app, telegramIndex, 'document.visibilityState') === 'visible'
    && await evalView(app, 4, 'document.visibilityState') === 'visible');
  let rapidOk = true;
  for (const index of [3, 0, 4, 8, 9, 3, 0, 3, 4, 0]) {
    await page.locator('.account').nth(index).click(); await sleep(110);
    const layer = await nativeLayerOk();
    rapidOk = rapidOk && layer.ok;
  }
  await sleep(500);
  teleLayer = await nativeLayerOk();
  check('0.9.1 chuyển liên tục Telegram/Zalo/Messenger/Muse/ChatGPT không chồng/lộ lớp', rapidOk && teleLayer.ok, JSON.stringify(teleLayer.tree));
  const unknownInject = await app.evaluate(() => globalThis.__chatHubInjectUnknownNativeChild());
  await sleep(400);
  teleLayer = await nativeLayerOk();
  check('0.9.1 child native lạ/mặc định bị gỡ khỏi cây, không lộ cột trái', unknownInject.attached === false && unknownInject.unknownRemovedTotal >= 1 && teleLayer.ok, JSON.stringify(unknownInject));
  const teleLogText = fs.readFileSync(path.join(userData, 'diagnostics.log'), 'utf8');
  check('0.9.1 log UI có parent/container/unknown, build Chat Hub 0.9.1', teleLogText.includes('background-container') && teleLogText.includes('unknownRemovedTotal') && teleLogText.includes('"buildTag":"0.9.1"'));


  // Đổi tên và kéo/sắp xếp AI như nền tảng khác.
  await page.locator('.account').nth(8).dblclick();
  await page.fill('#account-name', 'Muse THP');
  await page.click('#dialog-submit');
  await sleep(300);
  check('Đổi tên Muse AI thành công', await accountName(8) === 'Muse THP');
  await page.locator('.account').nth(9).click({ button: 'right' });
  await page.waitForSelector('#account-menu:not([hidden])');
  await page.locator('#account-menu button', { hasText: 'Di chuyển lên' }).click();
  await sleep(400);
  check('Sắp xếp ChatGPT lên trên Muse AI', await accountName(8) === 'ChatGPT' && await accountName(9) === 'Muse THP');
  await page.locator('.account').nth(8).click({ button: 'right' });
  await page.waitForSelector('#account-menu:not([hidden])');
  await page.locator('#account-menu button', { hasText: 'Di chuyển xuống' }).click();
  await sleep(400);
  check('Sắp xếp ChatGPT xuống lại', await accountName(8) === 'Muse THP' && await accountName(9) === 'ChatGPT');
  // Tiêu đề/Notification của AI không tạo badge hoặc mục hộp thông báo.
  const aiInboxFile = path.join(userData, 'notifications.json');
  const aiInboxBefore = fs.existsSync(aiInboxFile) ? JSON.parse(fs.readFileSync(aiInboxFile, 'utf8')).length : 0;
  await evalView(app, 8, 'document.title = "(9) Muse AI"; new Notification("Muse AI", { body: "Không được báo" }); true');
  await evalView(app, 9, 'document.title = "ChatGPT (9)"; new Notification("ChatGPT", { body: "Không được báo" }); true');
  await sleep(1200);
  const aiInboxAfter = fs.existsSync(aiInboxFile) ? JSON.parse(fs.readFileSync(aiInboxFile, 'utf8')).length : 0;
  check('Muse AI/ChatGPT không badge, không thông báo giả',
    await page.locator('.account').nth(8).locator('.badge').count() === 0
    && await page.locator('.account').nth(9).locator('.badge').count() === 0
    && aiInboxAfter === aiInboxBefore,
    `before=${aiInboxBefore} after=${aiInboxAfter}`);
  check('Trang AI không thấy quyền Notification đã cấp', await evalView(app, 8, 'Notification.permission') !== 'granted' && await evalView(app, 9, 'Notification.permission') !== 'granted');
  // Link ngoài/share bấm thật từ AI ra trình duyệt; auth popup ở app.
  await app.evaluate(({ shell }) => {
    globalThis.__externalUrls = [];
    shell.openExternal = async (url) => { globalThis.__externalUrls.push(url); return true; };
  });
  await page.locator('.account').nth(8).click();
  await sleep(500);
  await evalView(app, 8, '(() => { const a=document.createElement("a"); a.href="https://example.com/nguon-muse"; a.target="_blank"; a.textContent="nguồn"; document.body.appendChild(a); a.click(); return true; })()');
  await sleep(900);
  await evalView(app, 8, '(() => { const a=document.createElement("a"); a.href="https://muse.ai/share/abc"; a.target="_blank"; a.textContent="chia sẻ"; document.body.appendChild(a); a.click(); return true; })()');
  await sleep(900);
  const aiExternalUrls = await app.evaluate(() => globalThis.__externalUrls || []);
  check('Link ngoài và link chia sẻ Muse AI mở trình duyệt đúng đích', aiExternalUrls.includes('https://example.com/nguon-muse') && aiExternalUrls.includes('https://muse.ai/share/abc'), aiExternalUrls.join(','));
  await page.locator('.account').nth(9).click();
  await sleep(500);
  await evalView(app, 9, 'Boolean(window.open("https://accounts.google.com/", "_blank"))');
  await sleep(1200);
  const chatgptViewId = await viewIdForAccount(app, 9);
  const chatgptAuthChild = await app.evaluate(({ BrowserWindow }, viewId) => {
    const main = BrowserWindow.getAllWindows().find((win) => win.webContents.getURL().startsWith('file:'));
    const child = BrowserWindow.getAllWindows().find((win) => win !== main);
    const view = [main?.contentView, ...(main?.contentView.children || [])].flatMap((parent) => parent?.children || []).find((item) => item.webContents?.id === viewId);
    return child ? { visible: child.isVisible(), sameSession: Boolean(view) && child.webContents.session === view.webContents.session } : null;
  }, chatgptViewId);
  check('Auth popup ChatGPT hiện trong app đúng partition', Boolean(chatgptAuthChild?.visible) && chatgptAuthChild.sameSession, JSON.stringify(chatgptAuthChild));
  await app.evaluate(({ BrowserWindow }) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.webContents.getURL().startsWith('file:')) win.close();
    }
  });
  await sleep(400);
  // settings-view-fix-1 mô phỏng nhập mã 6 số: popup chuỗi auth Muse và
  // bootstrap auth.meta.com hiện trong app đúng partition, không ra
  // trình duyệt, kể cả loginMode đã tắt. Mạng ngoài trong VM có thể
  // không tải thật nên chỉ xét cửa sổ con/quyết định, không nội dung.
  const aiState = await page.evaluate(() => window.chatHub.getState());
  await app.evaluate((_, ids) => {
    globalThis.__externalUrls = [];
    globalThis.__browserOpens = [];
    for (const id of ids) globalThis.__chatHubSetLoginMode(id, false);
  }, [aiState.accounts[8].id, aiState.accounts[9].id]);
  await page.locator('.account').nth(8).click();
  await sleep(400);
  await evalView(app, 8, `(() => {
    document.body.insertAdjacentHTML('beforeend', '<p>Nhập mã 6 số · Nhớ thiết bị · Đang xác nhận...</p>'
      + '<input inputmode="numeric" maxlength="1"><input inputmode="numeric" maxlength="1">'
      + '<input inputmode="numeric" maxlength="1"><input inputmode="numeric" maxlength="1">'
      + '<input inputmode="numeric" maxlength="1"><input inputmode="numeric" maxlength="1">');
    return Boolean(window.open('https://auth.meta.com/hatch/session/bootstrap/', '_blank'));
  })()`);
  await sleep(1200);
  const museViewId = await viewIdForAccount(app, 8);
  const museAuthChild = await app.evaluate(({ BrowserWindow }, viewId) => {
    const main = BrowserWindow.getAllWindows().find((win) => win.webContents.getURL().startsWith('file:'));
    const child = BrowserWindow.getAllWindows().find((win) => win !== main);
    const view = [main?.contentView, ...(main?.contentView.children || [])].flatMap((parent) => parent?.children || []).find((item) => item.webContents?.id === viewId);
    return child ? { visible: child.isVisible() && child.getOpacity() > 0, sameSession: Boolean(view) && child.webContents.session === view.webContents.session, url: child.webContents.getURL() } : null;
  }, museViewId);
  check('Muse bootstrap auth.meta.com sau loginMode=false ở app đúng partition, không ra trình duyệt (settings-view-fix-1)',
    Boolean(museAuthChild?.visible) && museAuthChild.sameSession
    && (await app.evaluate(() => globalThis.__externalUrls || [])).length === 0
    && (await app.evaluate(() => globalThis.__browserOpens || [])).length === 0,
    JSON.stringify(museAuthChild));
  await app.evaluate(({ BrowserWindow }) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.webContents.getURL().startsWith('file:')) win.close();
    }
  });
  await sleep(400);
  // ChatGPT: popup Microsoft/auth callback cũng ở app đúng partition.
  await page.locator('.account').nth(9).click();
  await sleep(400);
  await evalView(app, 9, 'Boolean(window.open("https://login.microsoftonline.com/common/oauth2/v2.0/authorize?client_id=x", "_blank"))');
  await sleep(1200);
  const chatgptViewId2 = await viewIdForAccount(app, 9);
  const chatgptMsChild = await app.evaluate(({ BrowserWindow }, viewId) => {
    const main = BrowserWindow.getAllWindows().find((win) => win.webContents.getURL().startsWith('file:'));
    const child = BrowserWindow.getAllWindows().find((win) => win !== main);
    const view = [main?.contentView, ...(main?.contentView.children || [])].flatMap((parent) => parent?.children || []).find((item) => item.webContents?.id === viewId);
    return child ? { visible: child.isVisible() && child.getOpacity() > 0, sameSession: Boolean(view) && child.webContents.session === view.webContents.session } : null;
  }, chatgptViewId2);
  check('Auth popup Microsoft của ChatGPT ở app đúng partition, không ra trình duyệt (settings-view-fix-1)',
    Boolean(chatgptMsChild?.visible) && chatgptMsChild.sameSession
    && (await app.evaluate(() => globalThis.__externalUrls || [])).length === 0,
    JSON.stringify(chatgptMsChild));
  await app.evaluate(({ BrowserWindow }) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.webContents.getURL().startsWith('file:')) win.close();
    }
  });
  await sleep(400);
  // Xóa Muse thứ hai; hai AI chính còn lại cho các kiểm tra sau.
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false });
  });
  await page.locator('.account').nth(10).click({ button: 'right' });
  await page.waitForSelector('#account-menu:not([hidden])');
  await page.locator('#account-menu button', { hasText: 'Xóa tài khoản' }).click();
  await sleep(900);
  check('Xóa Muse AI thứ hai thành công', await page.locator('.account').count() === 10);

  // Đổi tên.
  await page.locator('.account').nth(5).dblclick();
  await page.fill('#account-name', 'Telegram THP');
  await page.click('#dialog-submit');
  await sleep(300);
  check('Đổi tên tài khoản thành công', await accountName(5) === 'Telegram THP');

  // Đổi tên qua menu chuột phải trên rail.
  await page.locator('.account').nth(5).click({ button: 'right' });
  await page.waitForSelector('#account-menu:not([hidden])');
  await page.locator('#account-menu button', { hasText: 'Đổi tên' }).click();
  await page.waitForSelector('#account-dialog[open]');
  await page.fill('#account-name', 'Telegram THP');
  await page.click('#dialog-submit');
  await sleep(300);
  check('Đổi tên qua menu chuột phải', await accountName(5) === 'Telegram THP');

  // Hủy thêm/đổi tên không làm thay đổi dữ liệu.
  await page.click('#add-account');
  await page.fill('#account-name', 'Không được tạo');
  await page.locator('#account-form button[value="cancel"]').click();
  await sleep(200);
  check('Hủy thêm tài khoản', await page.locator('.account').count() === 10);
  await page.locator('.account').nth(5).dblclick();
  await page.fill('#account-name', 'Tên bị hủy');
  await page.locator('#account-form button[value="cancel"]').click();
  await sleep(200);
  check('Hủy đổi tên tài khoản', await accountName(5) === 'Telegram THP');

  // Phiên dữ liệu tách biệt giữa hai Zalo.
  await page.locator('.account').nth(0).click();
  await evalView(app, 0, 'localStorage.setItem("chat-hub-test", "zalo-one"); localStorage.getItem("chat-hub-test")');
  const secondValue = await evalView(app, 1, 'localStorage.getItem("chat-hub-test")');
  check('localStorage hai Zalo tách biệt', secondValue === null, JSON.stringify(secondValue));

  // Quyền thông báo trên tên miền chính thức.
  const notificationPermission = await evalView(app, 0, 'Notification.requestPermission()');
  check('Quyền thông báo được cấp', notificationPermission === 'granted', notificationPermission);

  // Liên kết ngoài bị chặn khỏi vùng chat và chuyển ra trình duyệt.
  await app.evaluate(({ shell }) => {
    globalThis.__externalUrls = [];
    shell.openExternal = async (url) => { globalThis.__externalUrls.push(url); return true; };
  });
  const beforeExternal = (await activeView(app)).url;
  await evalView(app, 0, 'location.href = "https://example.com/chat-hub-test"').catch(() => {});
  await sleep(800);
  const externalUrls = await app.evaluate(() => globalThis.__externalUrls || []);
  const afterExternal = (await activeView(app)).url;
  check('Liên kết ngoài mở trình duyệt mặc định', externalUrls.includes('https://example.com/chat-hub-test'), externalUrls.join(','));
  check('Vùng chat không bị điều hướng ra ngoài', afterExternal === beforeExternal, afterExternal);

  // Regression 0.7.6 (anh báo bấm link trong nhóm hiện lỗi quyền
  // popup, không bật trình duyệt mặc định): popup link ngoài phải
  // trả cửa sổ con thật, mở trình duyệt đúng một lần, không sót
  // cửa sổ con. shell.openExternal đã stub ở trên.
  const externalList = () => app.evaluate(() => globalThis.__externalUrls || []);
  const resetExternal = () => app.evaluate(() => { globalThis.__externalUrls = []; });
  const allWindowCount = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
  const closeChildWindows = () => app.evaluate(({ BrowserWindow }) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.webContents.getURL().startsWith('file:')) win.close();
    }
  });

  await resetExternal();
  const popupNonNull = await evalView(app, 0, 'window.open("https://example.com/popup-ngoai", "_blank") !== null');
  await sleep(1000);
  check('window.open link ngoài trả non-null, mở trình duyệt đúng 1 lần, không cửa sổ con còn sót (0.7.6)', popupNonNull === true && (await externalList()).filter((url) => url === 'https://example.com/popup-ngoai').length === 1 && await allWindowCount() === 1, (await externalList()).join(','));

  await resetExternal();
  await evalView(app, 0, '(() => { const a = document.createElement("a"); a.href = "https://example.com/target-blank"; a.target = "_blank"; a.textContent = "link ngoài"; document.body.appendChild(a); a.click(); return true; })()');
  await sleep(1000);
  check('Link target=_blank mở trình duyệt mặc định đúng 1 lần, không cửa sổ con còn sót (0.7.6)', (await externalList()).filter((url) => url === 'https://example.com/target-blank').length === 1 && await allWindowCount() === 1, (await externalList()).join(','));

  await resetExternal();
  const blankNonNull = await evalView(app, 0, '(() => { const w = window.open("about:blank", "_blank"); const ok = w !== null; setTimeout(() => { try { w.location.href = "https://example.com/about-blank-dich"; } catch {} }, 300); return ok; })()');
  await sleep(1500);
  check("window.open('about:blank') rồi gán location link ngoài mở đúng đích 1 lần, không lỗi popup (0.7.6)", blankNonNull === true && (await externalList()).filter((url) => url === 'https://example.com/about-blank-dich').length === 1 && await allWindowCount() === 1, (await externalList()).join(','));

  await resetExternal();
  await evalView(app, 0, 'window.open("https://l.facebook.com/l.php?u=" + encodeURIComponent("https://example.com/dich-wrapper"), "_blank") !== null');
  await sleep(1000);
  check('Link qua wrapper l.facebook.com/l.php?u= mở thẳng đích, không kẹt trang cảnh báo (0.7.6)', (await externalList()).join(',') === 'https://example.com/dich-wrapper' && await allWindowCount() === 1, (await externalList()).join(','));

  await resetExternal();
  await evalView(app, 0, 'window.open("https://chat.zalo.me/redirect?url=" + encodeURIComponent("https://example.com/dich-redirect"), "_blank") !== null');
  await sleep(1000);
  check('Link qua tham số redirect trên host nền tảng mở thẳng đích đúng 1 lần (0.7.6)', (await externalList()).join(',') === 'https://example.com/dich-redirect' && await allWindowCount() === 1, (await externalList()).join(','));

  await resetExternal();
  await evalView(app, 0, 'location.href = "/redirect-external"').catch(() => {});
  await sleep(1000);
  check('Chuyển hướng máy chủ ra link ngoài mở trình duyệt, vùng chat không bị chiếm (0.7.6)', (await externalList()).includes('https://example.com/qua-redirect') && (await activeView(app)).url === beforeExternal, (await externalList()).join(','));

  await resetExternal();
  await evalView(app, 0, 'window.open("/zalo?popup=noi-bo", "_blank") !== null');
  await sleep(1200);
  const zalo1ViewId = await viewIdForAccount(app, 0);
  const internalChild = await app.evaluate(({ BrowserWindow }, viewId) => {
    const main = BrowserWindow.getAllWindows().find((win) => win.webContents.getURL().startsWith('file:'));
    const child = BrowserWindow.getAllWindows().find((win) => win.webContents.getURL().includes('popup=noi-bo'));
    const view = [main?.contentView, ...(main?.contentView.children || [])].flatMap((parent) => parent?.children || []).find((item) => item.webContents?.id === viewId);
    return child ? {
      visible: child.isVisible(),
      sameSession: Boolean(view) && child.webContents.session === view.webContents.session,
      url: child.webContents.getURL(),
    } : null;
  }, zalo1ViewId);
  check('Link nội bộ mở cửa sổ con hiện trong app đúng partition phiên tài khoản (0.7.6)', Boolean(internalChild?.visible) && internalChild.sameSession && (await externalList()).length === 0, JSON.stringify(internalChild));
  await closeChildWindows();
  await sleep(500);

  await resetExternal();
  await evalView(app, 0, '(() => { try { window.open("javascript:void(0)", "_blank"); } catch {} try { window.open("file:///etc/passwd", "_blank"); } catch {} return true; })()').catch(() => {});
  await evalView(app, 0, 'location.href = "file:///etc/passwd"').catch(() => {});
  await sleep(1000);
  const schemeExternalCount = (await externalList()).length;
  const schemeViewUrl = await evalView(app, 0, 'location.href');
  // window.open('javascript:...') theo ngữ nghĩa trình duyệt tạo
  // cửa sổ about:blank ẩn chờ gán location (tự đóng sau 30 giây);
  // đóng chủ động ở đây để kiểm tra tiếp, điểm chính là không mở
  // trình duyệt và vùng chat nguyên vẹn.
  await closeChildWindows();
  await sleep(500);
  check('Scheme javascript:/file: bị chặn, không mở trình duyệt, không cửa sổ con, vùng chat nguyên vẹn (0.7.6)', schemeExternalCount === 0 && await allWindowCount() === 1 && schemeViewUrl === beforeExternal, (await externalList()).join(','));

  await resetExternal();
  await evalView(app, 0, '(() => { window.open("https://example.com/chong-trung", "_blank"); window.open("https://example.com/chong-trung", "_blank"); return true; })()');
  await sleep(1000);
  const dedupeFirstCount = (await externalList()).filter((url) => url === 'https://example.com/chong-trung').length;
  await evalView(app, 0, 'window.open("https://example.com/chong-trung", "_blank") !== null');
  await sleep(1000);
  check('Kích hoạt trùng trong 600ms chỉ mở 1 lần, bấm lại sau cửa sổ dedupe mở tiếp (0.7.6)', dedupeFirstCount === 1 && (await externalList()).filter((url) => url === 'https://example.com/chong-trung').length === 2 && await allWindowCount() === 1, (await externalList()).join(','));

  await resetExternal();
  await page.evaluate(() => window.chatHub.updateSettings({ externalLinks: 'app' }));
  await sleep(400);
  await evalView(app, 0, 'window.open("https://example.com/mo-trong-app", "_blank") !== null');
  await sleep(1200);
  const appChildVisible = await app.evaluate(({ BrowserWindow }) => {
    const child = BrowserWindow.getAllWindows().find((win) => win.webContents.getURL().includes('mo-trong-app'));
    return Boolean(child?.isVisible());
  });
  check("Setting externalLinks='app' hiện link ngoài trong cửa sổ con của app, không mở trình duyệt (0.7.6)", appChildVisible && (await externalList()).length === 0, (await externalList()).join(','));
  await closeChildWindows();
  await page.evaluate(() => window.chatHub.updateSettings({ externalLinks: 'browser' }));
  await sleep(600);

  await app.evaluate(({ shell }) => {
    shell.openExternal = async () => { throw new Error('stub openExternal fail'); };
  });
  await evalView(app, 0, 'window.open("https://example.com/du-phong", "_blank") !== null');
  await sleep(1500);
  const fallbackChildVisible = await app.evaluate(({ BrowserWindow }) => {
    const child = BrowserWindow.getAllWindows().find((win) => win.webContents.getURL().includes('du-phong'));
    return Boolean(child?.isVisible() && child.getOpacity() > 0);
  });
  check('openExternal thất bại không hiện cửa sổ Chat Hub trắng dự phòng (0.7.8)', fallbackChildVisible === false && await allWindowCount() === 1);
  await closeChildWindows();
  await app.evaluate(({ shell }) => {
    globalThis.__externalUrls = [];
    shell.openExternal = async (url) => { globalThis.__externalUrls.push(url); return true; };
  });
  await sleep(500);

  // 0.7.7: chọn trình duyệt cụ thể mở link ngoài (Chrome/Edge đã cài
  // giả lập, Cốc Cốc chưa cài).
  const browserOpens = () => app.evaluate(() => globalThis.__browserOpens || []);
  const resetBrowserOpens = () => app.evaluate(() => { globalThis.__browserOpens = []; });
  await page.evaluate(() => window.chatHub.updateSettings({ externalLinks: 'chrome' }));
  await resetExternal(); await resetBrowserOpens();
  await evalView(app, 0, 'window.open("https://example.com/mo-bang-chrome", "_blank") !== null');
  await sleep(1000);
  check('Chọn Google Chrome: link ngoài mở đúng Chrome một lần, không qua mặc định (0.7.7)',
    JSON.stringify(await browserOpens()) === JSON.stringify([{ browser: 'chrome', url: 'https://example.com/mo-bang-chrome' }])
    && (await externalList()).length === 0 && await allWindowCount() === 1,
    JSON.stringify(await browserOpens()));
  await page.evaluate(() => window.chatHub.updateSettings({ externalLinks: 'edge' }));
  await resetExternal(); await resetBrowserOpens();
  await evalView(app, 0, '(() => { const a = document.createElement("a"); a.href = "https://example.com/mo-bang-edge%20co%20dau%20cach"; a.target = "_blank"; document.body.appendChild(a); a.click(); return true; })()');
  await sleep(1000);
  check('Chọn Microsoft Edge: link target=_blank mã hóa mở đúng Edge một lần (0.7.7)',
    JSON.stringify(await browserOpens()) === JSON.stringify([{ browser: 'edge', url: 'https://example.com/mo-bang-edge%20co%20dau%20cach' }])
    && (await externalList()).length === 0,
    JSON.stringify(await browserOpens()));
  // mailto vẫn ứng dụng mặc định dù đang chọn Edge.
  await resetExternal(); await resetBrowserOpens();
  await evalView(app, 0, 'location.href = "mailto:ai@example.com"').catch(() => {});
  await sleep(800);
  check('mailto vẫn mở ứng dụng thư mặc định khi đang chọn Edge (0.7.7)',
    (await externalList()).includes('mailto:ai@example.com') && (await browserOpens()).length === 0,
    (await externalList()).join(','));
  // Chọn trình duyệt chưa cài bị main chặn rõ ràng.
  const coccocRejected = await page.evaluate(async () => {
    try { await window.chatHub.updateSettings({ externalLinks: 'coccoc' }); return false; }
    catch (error) { return String(error.message || error).includes('chưa được cài'); }
  });
  check('Chọn Cốc Cốc chưa cài bị chặn với thông báo rõ (0.7.7)', coccocRejected === true);
  // Trình duyệt đã chọn bị gỡ: tự quay về mặc định, không mất link.
  await app.evaluate(() => { globalThis.__chatHubBrowsersInstalled = { chrome: true, coccoc: false, edge: false }; });
  await resetExternal(); await resetBrowserOpens();
  await evalView(app, 0, 'window.open("https://example.com/edge-da-go", "_blank") !== null');
  await sleep(1000);
  check('Edge đã chọn bị gỡ: link tự mở trình duyệt mặc định, không mất (0.7.7)',
    (await externalList()).includes('https://example.com/edge-da-go') && (await browserOpens()).length === 0,
    (await externalList()).join(','));
  await app.evaluate(() => { globalThis.__chatHubBrowsersInstalled = null; });
  await page.evaluate(() => window.chatHub.updateSettings({ externalLinks: 'browser' }));
  await sleep(400);

  // 0.7.8 (anh test Mac thật 0.7.7): chọn Chrome mà bấm link
  // facebook từ Messenger vẫn mở trình duyệt Chat Hub; bấm link từ
  // Zalo mở Chrome kèm cửa sổ Chat Hub trắng không load. Nay link
  // trong tin nhắn chỉ mở đúng một tab trình duyệt đã chọn, cửa sổ
  // con ẩn không bao giờ visible/opacity>0 trong suốt vòng đời.
  await app.evaluate(() => { globalThis.__chatHubBrowsersInstalled = { chrome: true, coccoc: true, edge: true }; });
  // Tài khoản thử coi như đã đăng nhập: thoát login-mode để xét link
  // nội dung sau đăng nhập (QR-fix-3 giữ login-mode khi DOM còn QR).
  await app.evaluate(() => { globalThis.__chatHubSetLoginMode('zalo-1', false); globalThis.__chatHubSetLoginMode('messenger-1', false); });
  const resetChildLog = () => app.evaluate(() => { globalThis.__childVisibilityLog = []; });
  const childEverVisible = () => app.evaluate(() => (globalThis.__childVisibilityLog || [])
    .some((item) => item.visible && item.opacity > 0 && !item.approved));
  const clickAnchor = (index, href, extra = '') => evalView(app, index, `(() => {
    const a = document.createElement('a');
    a.href = ${JSON.stringify('__HREF__')};
    a.target = '_blank';
    a.textContent = 'link trong tin nhắn';
    document.body.appendChild(a);
    ${extra || 'a.click();'}
    return true;
  })()`.replace('__HREF__', href));
  for (const browserId of ['chrome', 'coccoc', 'edge']) {
    await page.evaluate((id) => window.chatHub.updateSettings({ externalLinks: id }), browserId);
    await sleep(300);
    await resetExternal(); await resetBrowserOpens(); await resetChildLog();
    const fbUrl = `https://www.facebook.com/groups/123/posts/${browserId}`;
    await clickAnchor(4, fbUrl);
    await sleep(1200);
    check(`Chọn ${browserId}: link facebook trong tin nhắn Messenger chỉ mở một tab ${browserId}, không cửa sổ Chat Hub (0.7.8)`,
      JSON.stringify(await browserOpens()) === JSON.stringify([{ browser: browserId, url: fbUrl }])
      && (await externalList()).length === 0
      && await allWindowCount() === 1
      && !(await childEverVisible()),
      JSON.stringify({ opens: await browserOpens(), windows: await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.webContents.getURL())), childLog: await app.evaluate(() => globalThis.__childVisibilityLog || []) }));
  }
  // Trình duyệt mặc định: link ngoài từ Zalo chỉ một tab mặc định.
  await page.evaluate(() => window.chatHub.updateSettings({ externalLinks: 'browser' }));
  await sleep(300);
  await resetExternal(); await resetBrowserOpens(); await resetChildLog();
  await clickAnchor(0, 'https://example.com/zalo-mac-dinh');
  await sleep(1200);
  check('Trình duyệt mặc định: link từ Zalo chỉ mở một tab mặc định, không cửa sổ trắng (0.7.8)',
    JSON.stringify(await externalList()) === JSON.stringify(['https://example.com/zalo-mac-dinh'])
    && (await browserOpens()).length === 0
    && await allWindowCount() === 1
    && !(await childEverVisible()),
    (await externalList()).join(','));
  // Zalo window.open + trang tự gọi focus() liên tục: vẫn không hiện.
  await page.evaluate(() => window.chatHub.updateSettings({ externalLinks: 'chrome' }));
  await sleep(300);
  await resetExternal(); await resetBrowserOpens(); await resetChildLog();
  await evalView(app, 0, `(() => {
    const w = window.open('https://example.com/zalo-focus', '_blank');
    if (w) { w.focus(); setTimeout(() => { try { w.focus(); } catch {} }, 100); setTimeout(() => { try { w.focus(); } catch {} }, 300); }
    return w !== null;
  })()`);
  await sleep(1500);
  check('Zalo window.open + trang tự focus: chỉ một tab Chrome, cửa sổ con không bao giờ visible (0.7.8)',
    JSON.stringify(await browserOpens()) === JSON.stringify([{ browser: 'chrome', url: 'https://example.com/zalo-focus' }])
    && await allWindowCount() === 1
    && !(await childEverVisible()),
    JSON.stringify(await browserOpens()));
  // Bấm thường (không target=_blank) link facebook từ Messenger:
  // điều hướng khung chính cũng ra Chrome, vùng chat nguyên vẹn.
  await resetExternal(); await resetBrowserOpens(); await resetChildLog();
  const messengerUrlBefore = await evalView(app, 4, 'location.href');
  await evalView(app, 4, `(() => { const a=document.createElement('a'); a.href='https://www.facebook.com/bai-viet-thuong'; a.textContent='bai viet'; document.body.appendChild(a); a.click(); return true; })()`).catch(() => {});
  await sleep(1000);
  check('Bấm thường link facebook từ Messenger mở Chrome, vùng chat không bị chiếm (0.7.8)',
    JSON.stringify(await browserOpens()) === JSON.stringify([{ browser: 'chrome', url: 'https://www.facebook.com/bai-viet-thuong' }])
    && await evalView(app, 4, 'location.href') === messengerUrlBefore,
    JSON.stringify(await browserOpens()));
  // Cmd+bấm link facebook: một tab Chrome.
  await resetExternal(); await resetBrowserOpens(); await resetChildLog();
  await clickAnchor(4, 'https://www.facebook.com/cmd-click',
    "a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, metaKey: true }));");
  await sleep(1200);
  check('Cmd+bấm link facebook chỉ mở một tab Chrome, không cửa sổ Chat Hub (0.7.8)',
    JSON.stringify(await browserOpens()) === JSON.stringify([{ browser: 'chrome', url: 'https://www.facebook.com/cmd-click' }])
    && await allWindowCount() === 1
    && !(await childEverVisible()),
    JSON.stringify(await browserOpens()));
  // Chuột giữa thật qua sendInputEvent (auxclick tổng hợp không kích
  // hoạt điều hướng Chromium): một tab Chrome, không cửa sổ phụ.
  await resetExternal(); await resetBrowserOpens(); await resetChildLog();
  const middleRect = await evalView(app, 4, `(() => {
    const a = document.createElement('a');
    a.href = 'https://www.facebook.com/middle-click';
    a.target = '_blank';
    a.textContent = 'link chuột giữa';
    a.style.cssText = 'position:fixed;left:40px;top:40px;width:200px;height:40px;z-index:99999;background:#fff';
    document.body.appendChild(a);
    const rect = a.getBoundingClientRect();
    return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
  })()`);
  const messengerMiddleViewId = await viewIdForAccount(app, 4);
  await app.evaluate(({ BrowserWindow }, { id, x, y }) => {
    const view = BrowserWindow.getAllWindows().flatMap((win) => [win.contentView, ...win.contentView.children].flatMap((parent) => parent.children || []))
      .find((item) => item.webContents?.id === id);
    view.webContents.focus();
    view.webContents.sendInputEvent({ type: 'mouseMove', x, y });
    view.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'middle', clickCount: 1 });
    view.webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'middle', clickCount: 1 });
  }, { id: messengerMiddleViewId, ...middleRect });
  await sleep(1500);
  check('Chuột giữa link facebook chỉ mở một tab Chrome, không cửa sổ Chat Hub (0.7.8)',
    JSON.stringify(await browserOpens()) === JSON.stringify([{ browser: 'chrome', url: 'https://www.facebook.com/middle-click' }])
    && await allWindowCount() === 1
    && !(await childEverVisible()),
    JSON.stringify(await browserOpens()));
  // Popup đăng nhập/xác thực thật vẫn trong app đúng session.
  await resetExternal(); await resetBrowserOpens(); await resetChildLog();
  await evalView(app, 4, 'window.open("https://www.facebook.com/dialog/oauth?client_id=123&response_type=code", "_blank", "width=520,height=720") !== null');
  await sleep(1200);
  const messengerViewId = await viewIdForAccount(app, 4);
  const fbAuthChild = await app.evaluate(({ BrowserWindow }, viewId) => {
    const main = BrowserWindow.getAllWindows().find((win) => win.webContents.getURL().startsWith('file:'));
    const child = BrowserWindow.getAllWindows().find((win) => win.webContents.getURL().includes('dialog/oauth'));
    const view = [main?.contentView, ...(main?.contentView.children || [])].flatMap((parent) => parent?.children || []).find((item) => item.webContents?.id === viewId);
    return child ? {
      visible: child.isVisible() && child.getOpacity() > 0,
      sameSession: Boolean(view) && child.webContents.session === view.webContents.session,
      url: child.webContents.getURL(),
    } : null;
  }, messengerViewId);
  check('Popup đăng nhập Facebook OAuth ở trong app đúng session, không ra Chrome (0.7.8)',
    Boolean(fbAuthChild?.visible) && fbAuthChild.sameSession && (await browserOpens()).length === 0,
    JSON.stringify(fbAuthChild));
  await closeChildWindows();
  await sleep(500);
  // 0.8.2 (anh báo Windows quét QR Zalo bị bật Edge): popup/điều
  // hướng đăng nhập id.zalo.me/account?continue=chat.zalo.me ở trong
  // app đúng session, không gọi mở trình duyệt ngoài.
  await resetExternal(); await resetBrowserOpens(); await resetChildLog();
  await evalView(app, 0, 'window.open("https://id.zalo.me/account?continue=https%3A%2F%2Fchat.zalo.me%2F", "_blank") !== null');
  await sleep(1200);
  const zaloAuthViewId = await viewIdForAccount(app, 0);
  const zaloAuthChild = await app.evaluate(({ BrowserWindow }, viewId) => {
    const main = BrowserWindow.getAllWindows().find((win) => win.webContents.getURL().startsWith('file:'));
    const child = BrowserWindow.getAllWindows().find((win) => win.webContents.getURL().includes('id.zalo.me/account'));
    const view = [main?.contentView, ...(main?.contentView.children || [])].flatMap((parent) => parent?.children || []).find((item) => item.webContents?.id === viewId);
    return child ? {
      visible: child.isVisible() && child.getOpacity() > 0,
      sameSession: Boolean(view) && child.webContents.session === view.webContents.session,
      url: child.webContents.getURL(),
    } : null;
  }, zaloAuthViewId);
  check('Popup đăng nhập QR Zalo id.zalo.me ở trong app đúng session, không ra trình duyệt (0.8.2)',
    Boolean(zaloAuthChild?.visible) && zaloAuthChild.sameSession
    && (await browserOpens()).length === 0 && (await externalList()).length === 0,
    JSON.stringify(zaloAuthChild));
  await closeChildWindows();
  await sleep(500);
  // QR-fix-3: login-mode theo tài khoản. Đang đăng nhập thì link host
  // nền tảng qua bước trung gian lạ cũng ở trong app, không gọi trình
  // duyệt; thoát login-mode thì link nội dung ra trình duyệt như cũ.
  await page.evaluate(() => window.chatHub.updateSettings({ externalLinks: 'chrome' }));
  await app.evaluate(() => globalThis.__chatHubSetLoginMode('zalo-1', true));
  await resetExternal(); await resetBrowserOpens(); await resetChildLog();
  await evalView(app, 0, 'window.open("https://zalo.me/buoc-trung-gian-la?dich=qr", "_blank") !== null');
  await sleep(1200);
  const loginModeChild = await app.evaluate(({ BrowserWindow }) => {
    const child = BrowserWindow.getAllWindows().find((win) => win.webContents.getURL().includes('buoc-trung-gian-la'));
    return child ? { visible: child.isVisible() && child.getOpacity() > 0 } : null;
  });
  check('Login-mode: bước trung gian Zalo lạ ở trong app, không gọi trình duyệt (QR-fix-3)',
    Boolean(loginModeChild?.visible) && (await browserOpens()).length === 0 && (await externalList()).length === 0,
    JSON.stringify(loginModeChild));
  await closeChildWindows();
  // QR-fix-4 đúng log máy thật: popup tự động tới host đồng bộ phiên
  // lạ jr.zaloapp.com trong login-mode ở trong app, không Chrome.
  await resetExternal(); await resetBrowserOpens(); await resetChildLog();
  await evalView(app, 0, 'window.open("https://jr.zaloapp.com/jr/syncsession", "_blank") !== null');
  await sleep(1200);
  const syncChild = await app.evaluate(({ BrowserWindow }) => {
    const child = BrowserWindow.getAllWindows().find((win) => win.webContents.getURL().includes('jr.zaloapp.com'));
    return child ? { visible: child.isVisible() && child.getOpacity() > 0 } : null;
  });
  check('Login-mode: popup jr.zaloapp.com/jr/syncsession ở trong app, không gọi trình duyệt (QR-fix-4)',
    Boolean(syncChild?.visible) && (await browserOpens()).length === 0 && (await externalList()).length === 0,
    JSON.stringify(syncChild));
  await closeChildWindows();
  // Redirect máy chủ tự động trong login-mode ở lại app, không mở
  // trình duyệt ngoài (mô phỏng checksession -> syncsession).
  await resetExternal(); await resetBrowserOpens();
  await evalView(app, 0, `location.href = ${JSON.stringify(`${testBase}/redirect-external`)}`).catch(() => {});
  await sleep(1500);
  check('Login-mode: redirect máy chủ tự động ở lại app, không mở trình duyệt (QR-fix-4)',
    (await browserOpens()).length === 0 && (await externalList()).length === 0,
    JSON.stringify(await externalList()));
  await evalView(app, 0, `location.href = ${JSON.stringify(testUrls.zalo)}`).catch(() => {});
  await sleep(800);
  await app.evaluate(() => globalThis.__chatHubSetLoginMode('zalo-1', false));
  await resetExternal(); await resetBrowserOpens(); await resetChildLog();
  await clickAnchor(0, 'https://zalo.me/g/nhom-sau-dang-nhap');
  await sleep(1200);
  check('Sau đăng nhập: link Zalo trong tin nhắn chỉ một tab Chrome, không cửa sổ trắng (QR-fix-3)',
    JSON.stringify(await browserOpens()) === JSON.stringify([{ browser: 'chrome', url: 'https://zalo.me/g/nhom-sau-dang-nhap' }])
    && await allWindowCount() === 1 && !(await childEverVisible()),
    JSON.stringify(await browserOpens()));
  // link-fix-1 đúng log máy thật 0.8.3: bấm link Zalo mở
  // about:blank -> redirect.zalo.me/v3/verifyv2/pc (trung gian nền
  // tảng) -> github.com. Cửa sổ con chưa duyệt phải ẩn hoàn toàn
  // suốt chuỗi, chỉ mở đúng một tab Chrome, không trang trắng kèm.
  await resetExternal(); await resetBrowserOpens(); await resetChildLog();
  const chainSampler = app.evaluate(async ({ BrowserWindow }) => {
    const samples = [];
    for (let i = 0; i < 28; i += 1) {
      samples.push(BrowserWindow.getAllWindows().map((win) => ({
        url: win.webContents.getURL(),
        visible: win.isVisible(),
        opacity: win.getOpacity(),
      })));
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return samples;
  });
  await evalView(app, 0, `(() => {
    const w = window.open('about:blank', '_blank');
    setTimeout(() => { try { w.location.href = 'https://redirect.zalo.me/v3/verifyv2/pc'; } catch {} }, 250);
    setTimeout(() => { try { w.focus(); } catch {} }, 600);
    setTimeout(() => { try { w.location.href = 'https://github.com/PhucNT89/chat-hub/releases/tag/v0.8.3'; } catch {} }, 1000);
    return w !== null;
  })()`);
  const chainSamples = await chainSampler;
  await sleep(800);
  const chainWhiteSeen = chainSamples.flat()
    .some((win) => !win.url.startsWith('file:') && win.visible && win.opacity > 0);
  check('Chuỗi about:blank -> redirect.zalo.me -> github chỉ một tab Chrome, không cửa sổ trắng (link-fix-1)',
    JSON.stringify(await browserOpens()) === JSON.stringify([{ browser: 'chrome', url: 'https://github.com/PhucNT89/chat-hub/releases/tag/v0.8.3' }])
    && (await externalList()).length === 0
    && await allWindowCount() === 1
    && !chainWhiteSeen
    && !(await childEverVisible()),
    JSON.stringify({ opens: await browserOpens(), white: chainWhiteSeen, childLog: await app.evaluate(() => globalThis.__childVisibilityLog || []) }));
  // Wrapper Messenger/Facebook bấm thật cũng chỉ một tab, không trắng.
  await resetExternal(); await resetBrowserOpens(); await resetChildLog();
  await clickAnchor(4, `https://l.facebook.com/l.php?u=${encodeURIComponent('https://example.com/dich-messenger-wrapper')}`);
  await sleep(1200);
  check('Wrapper l.facebook.com từ Messenger chỉ một tab Chrome, không cửa sổ trắng (link-fix-1)',
    JSON.stringify(await browserOpens()) === JSON.stringify([{ browser: 'chrome', url: 'https://example.com/dich-messenger-wrapper' }])
    && await allWindowCount() === 1
    && !(await childEverVisible()),
    JSON.stringify(await browserOpens()));
  // settings-view-fix-1 log máy thật 24/12: Messenger bấm Facebook
  // share/r (login-mode chưa thoát) và chuỗi about:blank -> share/r
  // -> reel đều chỉ một tab Chrome, không cửa sổ trắng.
  await app.evaluate(() => globalThis.__chatHubSetLoginMode('messenger-1', true));
  await resetExternal(); await resetBrowserOpens(); await resetChildLog();
  await clickAnchor(4, 'https://www.facebook.com/share/r/1Kb8fupE61/');
  await sleep(1200);
  check('Messenger login-mode: bấm facebook.com/share/r chỉ một tab Chrome, không cửa sổ trắng (muse-link-fix-1)',
    JSON.stringify(await browserOpens()) === JSON.stringify([{ browser: 'chrome', url: 'https://www.facebook.com/share/r/1Kb8fupE61/' }])
    && await allWindowCount() === 1 && !(await childEverVisible()),
    JSON.stringify(await browserOpens()));
  await app.evaluate(() => globalThis.__chatHubSetLoginMode('messenger-1', false));
  await resetExternal(); await resetBrowserOpens(); await resetChildLog();
  await evalView(app, 4, `(() => {
    const a = document.createElement('a');
    a.href = 'https://www.facebook.com/share/r/1E8zMHStzG/';
    a.target = '_blank'; a.textContent = 'reel chia sẻ'; document.body.appendChild(a); a.click();
    return true;
  })()`);
  await sleep(1200);
  check('Messenger sau đăng nhập: bấm facebook.com/share/r chỉ một tab Chrome (muse-link-fix-1)',
    JSON.stringify(await browserOpens()) === JSON.stringify([{ browser: 'chrome', url: 'https://www.facebook.com/share/r/1E8zMHStzG/' }])
    && await allWindowCount() === 1 && !(await childEverVisible()),
    JSON.stringify(await browserOpens()));
  // Điều hướng nội bộ thật Messenger/Zalo không bị đẩy ra Chrome.
  await resetExternal(); await resetBrowserOpens();
  await evalView(app, 4, 'location.href = "/messenger/t/123"');
  await sleep(700);
  await evalView(app, 0, 'location.href = "/zalo?hoi-thoai=1"');
  await sleep(700);
  check('Điều hướng nội bộ thật Messenger/Zalo ở trong app, không ra Chrome (0.7.8)',
    (await evalView(app, 4, 'location.pathname')) === '/messenger/t/123'
    && (await evalView(app, 0, 'location.search')) === '?hoi-thoai=1'
    && (await browserOpens()).length === 0
    && (await externalList()).length === 0,
    JSON.stringify(await browserOpens()));
  await evalView(app, 4, 'location.href = "/messenger"');
  await evalView(app, 0, `location.href = ${JSON.stringify(testUrls.zalo)}`);
  await sleep(700);
  await app.evaluate(() => { globalThis.__chatHubBrowsersInstalled = null; });
  await page.evaluate(() => window.chatHub.updateSettings({ externalLinks: 'browser' }));
  await sleep(400);

  // Tải file và chống ghi đè.
  await evalView(app, 0, 'document.querySelector("#download").click()');
  await sleep(1500);
  const downloadPath = path.join(home, 'Downloads', 'chat-hub-test.txt');
  check('Tải file vào Downloads', fs.existsSync(downloadPath) && fs.readFileSync(downloadPath, 'utf8') === 'chat-hub-download', downloadPath);

  await evalView(app, 0, 'document.querySelector("#download").click()');
  await sleep(1200);
  check('Tải trùng tên không ghi đè file cũ', fs.existsSync(path.join(home, 'Downloads', 'chat-hub-test (1).txt')));

  // Resize cửa sổ.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1100, 720));
  await sleep(500);
  const resized = await views(app);
  const resizedActive = await activeView(app);
  check('Resize cập nhật vùng chat', resizedActive.bounds.width === 1017 && resizedActive.bounds.height > 650, JSON.stringify(resizedActive.bounds));

  await page.screenshot({ path: path.join(root, 'test-results', 'rail.png') });
  check('Rail giữ 83px sau resize cửa sổ', (await activeView(app)).bounds.x === 83);

  // Nút Danh sách chat và Tải lại phải khác nhau rõ ràng.
  check('Nhãn Danh sách chat rõ nghĩa', (await page.locator('#home').getAttribute('aria-label')) === 'Danh sách chat');
  check('Tooltip Tải lại ghi rõ giữ nguyên vị trí', (await page.locator('#reload').getAttribute('title')) === 'Tải lại trang đang mở, giữ nguyên vị trí hiện tại');
  check('Tooltip Danh sách chat ghi rõ đích đến', (await page.locator('#home').getAttribute('title')) === 'Về danh sách chat chính');
  check('Tooltip thanh địa chỉ nhất quán', (await page.locator('#nav-reload').getAttribute('title')) === 'Tải lại trang đang mở, giữ nguyên vị trí hiện tại' && (await page.locator('#nav-home').getAttribute('title')) === 'Về danh sách chat chính');
  await evalView(app, 0, 'location.href = "/zalo?from=test"');
  await sleep(700);
  const subUrl = (await activeView(app)).url;
  await page.click('#reload');
  await sleep(700);
  check('Tải lại giữ nguyên URL hiện tại', (await activeView(app)).url === subUrl, (await activeView(app)).url);
  await page.click('#home');
  await sleep(700);
  check('Danh sách chat về URL gốc', (await activeView(app)).url === testUrls.zalo, (await activeView(app)).url);


  // Cài đặt Lưu trữ: đo theo tài khoản, xóa bộ đệm/dữ liệu và ngưỡng tự dọn.
  const zalo1CacheDir = path.join(userData, 'Partitions', 'chat-hub-zalo-1', 'Cache');
  const zalo1DataDir = path.join(userData, 'Partitions', 'chat-hub-zalo-1', 'Local Storage');
  fs.mkdirSync(zalo1CacheDir, { recursive: true });
  fs.mkdirSync(zalo1DataDir, { recursive: true });
  fs.writeFileSync(path.join(zalo1CacheDir, 'chat-hub-cache-test.bin'), Buffer.alloc(2 * 1024 * 1024));
  fs.writeFileSync(path.join(zalo1DataDir, 'chat-hub-data-test.bin'), Buffer.alloc(1024 * 1024));
  await evalView(app, 1, 'localStorage.setItem("chat-hub-clear-data", "yes")');
  await page.click('#open-settings');
  await page.waitForSelector('#settings:not([hidden])');
  await page.click('[data-settings-section="storage"]');
  await page.waitForFunction(() => document.querySelectorAll('.storage-account-row').length === 11);
  await page.screenshot({ path: path.join(root, 'test-results', 'settings-storage.png') });
  check('Mở Cài đặt Lưu trữ', await page.locator('#settings-storage h2').innerText() === 'Lưu trữ');
  check('Cài đặt: mọi view native ngoài cửa sổ, không che Settings', (await views(app)).every((view) => view.bounds.x + view.bounds.width < 0));
  check('Hiện dung lượng từng tài khoản gồm Muse AI/ChatGPT và Chat Hub', await page.locator('.storage-account-row').count() === 11);
  check('Đo đúng dữ liệu/bộ đệm Zalo 1', (await page.locator('.storage-account-row').nth(0).innerText()).includes('Bộ đệm'));
  check('Hiện đúng nơi lưu dữ liệu', await page.locator('#storage-path').innerText() === userData);
  await page.click('#remeasure');
  await sleep(700);
  check('Đo lại dung lượng', (await page.locator('#storage-status').innerText()).includes('Đã đo lại'));
  await page.locator('.storage-account-row').nth(0).locator('.storage-menu-button').click();
  await page.locator('.storage-menu button', { hasText: 'Xóa bộ đệm' }).click();
  await sleep(1000);
  check('Xóa bộ đệm một tài khoản', !fs.existsSync(path.join(zalo1CacheDir, 'chat-hub-cache-test.bin')));
  await page.selectOption('#cache-threshold', '1073741824');
  await sleep(700);
  const savedSettings = JSON.parse(fs.readFileSync(path.join(userData, 'settings.json'), 'utf8'));
  check('Lưu ngưỡng tự xóa bộ đệm', savedSettings.autoClearCacheThresholdBytes === 1073741824);
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false });
  });
  await page.click('#clear-all-cache');
  await sleep(1000);
  check('Xóa bộ đệm mọi tài khoản', (await page.locator('#storage-status').innerText()).includes('mọi tài khoản'));
  await page.locator('.storage-account-row').nth(1).locator('.storage-menu-button').click();
  await page.locator('.storage-menu button', { hasText: 'Xóa dữ liệu' }).click();
  await sleep(1500);
  check('Xóa dữ liệu một tài khoản', (await page.locator('#storage-status').innerText()).includes('Zalo 2'));
  await page.click('[data-settings-section="shortcuts"]');
  check('Trang Phím tắt trong Cài đặt', await page.locator('#settings-shortcuts').isVisible());
  await page.click('[data-settings-section="about"]');
  check('Trang Giới thiệu trong Cài đặt', await page.locator('#settings-about').isVisible());
  await page.click('#close-settings');
  await sleep(500);
  const viewsAfterSettings = await views(app);
  const stateAfterSettings = await page.evaluate(() => window.chatHub.getState());
  const platformByViewId = new Map(stateAfterSettings.accounts.map((account) => [account.webContentsId, account.platform]));
  check('Đóng Cài đặt khôi phục vùng chat, AI nền không giữ visible vì thông báo', (await activeView(app)).visible === true && viewsAfterSettings.every((view) => ['muse', 'chatgpt'].includes(platformByViewId.get(view.id)) ? !view.visible : view.visible), JSON.stringify(viewsAfterSettings.map((view) => [platformByViewId.get(view.id), view.visible])));
  const clearedMarker = await evalView(app, 1, 'localStorage.getItem("chat-hub-clear-data")');
  check('Xóa dữ liệu làm sạch phiên tài khoản', clearedMarker === null, JSON.stringify(clearedMarker));


  // Chung, Thông báo, Riêng tư, Tập trung, Khóa app và tối ưu bộ nhớ.
  await evalView(app, 0, 'new Notification("Nhóm: Back THP", { body: "Anh xác nhận giúp em? Chốt trước 16h nhé" }); true');
  await sleep(800);
  check('Thông báo web được đưa vào hộp thông báo', await page.locator('#inbox-badge').isVisible());
  const boundsBeforeZaloInbox = (await activeView(app)).bounds;
  await page.click('#open-inbox');
  await sleep(600);
  check('Hộp thông báo popover hiện nội dung trên Zalo', await waitInboxText(app, 'Back THP'));
  check('Nút Đánh dấu đã đọc nổi rõ trong popover', await evalInbox(app, '(() => { const el=document.querySelector("#mark-all-read"); return getComputedStyle(el).backgroundColor === "rgb(37, 99, 235)" && getComputedStyle(el).color === "rgb(255, 255, 255)"; })()'));
  await page.screenshot({ path: path.join(root, 'test-results', 'inbox.png') });
  const zaloInbox = await inboxInfo(app);
  check('Popover nổi lớp trên cùng, Zalo không bị đẩy/thu hẹp', Boolean(zaloInbox?.visible && zaloInbox.isTop && zaloInbox.bounds.x === 95 && zaloInbox.bounds.width === 430) && JSON.stringify((await activeView(app)).bounds) === JSON.stringify(boundsBeforeZaloInbox), JSON.stringify({ inbox: zaloInbox, active: (await activeView(app)).bounds }));
  check('Hộp thông báo hiện logo Zalo 0.9.1', await evalInbox(app, 'document.querySelector(".inbox-logo")?.src.includes("notification-icons/zalo-0.9.1.png")'));
  check('Thông báo hệ thống dùng logo nền tảng', fs.readFileSync(path.join(userData, 'diagnostics.log'), 'utf8').includes('"iconPlatform":"zalo"'));
  check('Trang chat thấy quyền thông báo đã cấp', await evalView(app, 0, 'Notification.permission') === 'granted');
  await evalView(app, 0, 'ServiceWorkerRegistration.prototype.showNotification.call({}, "Tin qua service worker", { body: "Nội dung SW" }); true');
  await sleep(500);
  check('Thông báo service worker được chuyển thành thông báo Mac', fs.readFileSync(path.join(userData, 'notifications.json'), 'utf8').includes('Tin qua service worker'));
  const inboxCountEarly = () => JSON.parse(fs.readFileSync(path.join(userData, 'notifications.json'), 'utf8')).length;
  const countBeforeTitle = inboxCountEarly();
  const titleStartedAt = Date.now();
  await evalView(app, 4, 'document.title = "(1) Chats | Messenger"; true');
  while (inboxCountEarly() === countBeforeTitle && Date.now() - titleStartedAt < 6000) await sleep(150);
  check('Messenger báo theo sự kiện tiêu đề trong vài giây (0.7.4)', inboxCountEarly() === countBeforeTitle + 1 && Date.now() - titleStartedAt < 3500, `elapsed=${Date.now() - titleStartedAt}ms`);
  check('Thông báo Messenger lấy tên người gửi và nội dung xem trước', fs.readFileSync(path.join(userData, 'notifications.json'), 'utf8').includes('Nguyễn Văn A') && fs.readFileSync(path.join(userData, 'notifications.json'), 'utf8').includes('Anh ơi, em gửi file rồi'), fs.readFileSync(path.join(userData, 'diagnostics.log'), 'utf8').split('\n').filter((line) => line.includes('notification-fallback')).join(' | '));
  check('Hộp thông báo đang mở tự hiện thông báo mới', await waitInboxText(app, 'Nguyễn Văn A'));
  await evalInbox(app, 'document.querySelector("#mark-all-read").click(); true');
  await sleep(600);
  check('Đánh dấu đã đọc trong popover xóa badge chưa đọc', await page.locator('#inbox-badge').isHidden() && JSON.parse(fs.readFileSync(path.join(userData, 'notifications.json'), 'utf8')).every((item) => item.read));
  await page.click('#open-inbox');
  await sleep(450);
  check('Bấm chuông lần nữa đóng popover, bounds Zalo nguyên vẹn', !(await inboxInfo(app))?.visible && JSON.stringify((await activeView(app)).bounds) === JSON.stringify(boundsBeforeZaloInbox));
  // Regression 0.7.3a: tổng số chưa đọc không tăng nhưng preview thay đổi
  // trong cùng cuộc trò chuyện vẫn phải báo qua DOM poll, không báo trùng.
  const inboxCount = () => JSON.parse(fs.readFileSync(path.join(userData, 'notifications.json'), 'utf8')).length;
  const countBeforeDomPoll = inboxCount();
  const domPollStartedAt = Date.now();
  await evalView(app, 4, "document.querySelectorAll('a')[0].querySelectorAll('span')[0].textContent = 'Tin Messenger thứ hai'; true");
  while (inboxCount() === countBeforeDomPoll && Date.now() - domPollStartedAt < 6000) await sleep(150);
  check('DOM poll báo khi preview thay đổi dù số chưa đọc không tăng', inboxCount() === countBeforeDomPoll + 1 && fs.readFileSync(path.join(userData, 'notifications.json'), 'utf8').includes('Tin Messenger thứ hai'), `before=${countBeforeDomPoll} after=${inboxCount()}`);
  check('Messenger báo nhanh theo MutationObserver/sự kiện, không chờ chu kỳ (0.7.4)', Date.now() - domPollStartedAt < 3500, `elapsed=${Date.now() - domPollStartedAt}ms`);
  await sleep(4500);
  check('DOM poll không báo trùng cùng chữ ký', inboxCount() === countBeforeDomPoll + 1, `after=${inboxCount()}`);
  // Regression 0.7.4: một tin qua cả 3 nguồn (web Notification body có
  // tiền tố + cắt ngắn, fallback tiêu đề, DOM poll) chỉ tạo 1 thông báo.
  const countBeforeTriple = inboxCount();
  await evalView(app, 4, "document.querySelectorAll('a')[0].querySelectorAll('span')[0].textContent = 'Tin Messenger thứ ba'; new Notification('Nguyễn Văn A', { body: 'Nguyễn Văn A: Tin Messenger thứ ba…' }); document.title = '(2) Chats | Messenger'; true");
  await sleep(6000);
  check('Một tin qua 3 nguồn chỉ tạo một thông báo (0.7.4)', inboxCount() === countBeforeTriple + 1, `before=${countBeforeTriple} after=${inboxCount()}`);
  const messengerDiagEarly = (await page.evaluate(() => window.chatHub.getState())).notificationDiagnostics.find((entry) => entry.platformLabel === 'Messenger');
  check('Quét DOM Messenger giới hạn ứng viên/style, có số đo thật (0.7.4)', messengerDiagEarly && messengerDiagEarly.extractScanned > 0 && messengerDiagEarly.extractScanned <= 140 && messengerDiagEarly.extractStyleChecks <= 200, JSON.stringify(messengerDiagEarly));
  // Regression 0.7.3b: Messenger là tài khoản đang chọn nhưng cửa sổ mất
  // focus vẫn tạo thông báo; focus + đang xem thì không báo.
  await page.locator('.account').nth(4).click();
  await sleep(600);
  check('Chuyển sang Messenger để thử mất focus', await activeAccountName() === 'Messenger');
  const countBeforeBlur = inboxCount();
  const focusedBeforeBlur = await app.evaluate(({ BrowserWindow }) => { const win = BrowserWindow.getAllWindows()[0]; win.blur(); return win.isFocused(); });
  await evalView(app, 4, 'document.title = "(3) Chats | Messenger"; true');
  await sleep(6000);
  check('Messenger active nhưng mất focus vẫn tạo thông báo', inboxCount() > countBeforeBlur, `focusedBeforeBlur=${focusedBeforeBlur} before=${countBeforeBlur} after=${inboxCount()}`);
  await app.evaluate(({ BrowserWindow }) => { const win = BrowserWindow.getAllWindows()[0]; win.show(); win.focus(); });
  await sleep(800);
  const countBeforeFocused = inboxCount();
  await evalView(app, 4, 'document.title = "(4) Chats | Messenger"; true');
  await sleep(6000);
  check('Messenger active và đang focus xem thì không báo', inboxCount() === countBeforeFocused, `before=${countBeforeFocused} after=${inboxCount()}`);
  await evalView(app, 4, 'document.title = "Messenger"; true');
  await page.locator('.account').nth(0).click();
  await sleep(600);
  // Regression 0.7.5 (ảnh chụp của anh): 1 tin Messenger chung chung,
  // sau đó tiêu đề nhấp nháy + web Notification bắn lại + DOM thay đổi
  // lặp nhiều vòng chỉ được tạo đúng 1 thông báo, kể cả sau reload
  // webview khi còn chưa đọc. Đọc xong chưa đọc lại mới báo tiếp 1.
  const countBeforeLoop = inboxCount();
  const loopStartedAt = Date.now();
  await evalView(app, 4, "document.querySelectorAll('a')[0].querySelectorAll('span')[0].textContent = 'Tin nhắn chưa đọc:'; document.title = '(1) Chats | Messenger'; true");
  while (inboxCount() === countBeforeLoop && Date.now() - loopStartedAt < 6000) await sleep(150);
  check('Tin Messenger chung chung đầu tiên tạo đúng một thông báo (0.7.5)', inboxCount() === countBeforeLoop + 1, `before=${countBeforeLoop} after=${inboxCount()}`);
  for (let round = 0; round < 8; round += 1) {
    await evalView(app, 4, "document.title = 'Messenger'; true");
    await sleep(300);
    await evalView(app, 4, "document.title = '(1) Chats | Messenger'; new Notification('Nguyễn Văn A', { body: 'Tin nhắn chưa đọc:' }); document.querySelectorAll('a')[0].querySelectorAll('span')[0].textContent = 'Tin nhắn chưa đọc: '; true");
    await sleep(700);
  }
  check('Vòng lặp trạng thái chưa đọc không sinh thêm thông báo (0.7.5)', inboxCount() === countBeforeLoop + 1, `before=${countBeforeLoop} after=${inboxCount()}`);
  // Kiểm thử Múp: preview thật đến muộn sau thông báo chung chung chỉ
  // bổ sung lặng lẽ vào mục cũ, không sinh thông báo thứ hai.
  await evalView(app, 4, "document.querySelectorAll('a')[0].querySelectorAll('span')[0].textContent = 'Nội dung thật đến muộn'; true");
  await sleep(3000);
  check('Preview thật đến muộn bổ sung lặng lẽ, không báo lần hai (Múp)', inboxCount() === countBeforeLoop + 1 && fs.readFileSync(path.join(userData, 'notifications.json'), 'utf8').includes('Nội dung thật đến muộn'), `before=${countBeforeLoop} after=${inboxCount()}`);
  await evalView(app, 4, 'location.reload(); true');
  await sleep(3000);
  // Trang test reload sẽ reset preview về nội dung ban đầu; đặt lại
  // đúng preview thật như Messenger thật giữ nguyên sau reload.
  await evalView(app, 4, "document.querySelectorAll('a')[0].querySelectorAll('span')[0].textContent = 'Nội dung thật đến muộn'; document.title = '(1) Chats | Messenger'; new Notification('Nguyễn Văn A', { body: 'Tin nhắn chưa đọc:' }); true");
  await sleep(3000);
  check('Reload webview khi còn chưa đọc không báo lại (0.7.5)', inboxCount() === countBeforeLoop + 1, `before=${countBeforeLoop} after=${inboxCount()}`);
  await page.locator('.account').nth(4).click();
  await app.evaluate(({ BrowserWindow }) => { const win = BrowserWindow.getAllWindows()[0]; win.show(); win.focus(); });
  await sleep(600);
  await evalView(app, 4, 'document.title = "Messenger"; true');
  await sleep(800);
  await page.locator('.account').nth(0).click();
  await sleep(600);
  await evalView(app, 4, 'document.title = "(1) Chats | Messenger"; true');
  await sleep(3000);
  check('Đọc xong chưa đọc lại báo tiếp đúng một lần (0.7.5)', inboxCount() === countBeforeLoop + 2, `before=${countBeforeLoop} after=${inboxCount()}`);
  // Mở popover khi đang ở Messenger: bounds Messenger không đổi,
  // Esc đóng, mở lại rồi bấm mục chuyển đúng tài khoản/hội thoại.
  await page.locator('.account').nth(4).click();
  await sleep(600);
  const boundsBeforeMessengerInbox = (await activeView(app)).bounds;
  await page.click('#open-inbox');
  await sleep(600);
  const messengerInbox = await inboxInfo(app);
  check('Popover nổi trên Messenger, không đẩy/thu hẹp Messenger', Boolean(messengerInbox?.visible && messengerInbox.isTop) && JSON.stringify((await activeView(app)).bounds) === JSON.stringify(boundsBeforeMessengerInbox), JSON.stringify({ inbox: messengerInbox, active: (await activeView(app)).bounds }));
  await page.keyboard.press('Escape');
  await sleep(450);
  check('Esc đóng popover, bounds Messenger nguyên vẹn', !(await inboxInfo(app))?.visible && JSON.stringify((await activeView(app)).bounds) === JSON.stringify(boundsBeforeMessengerInbox));
  await page.click('#open-inbox');
  await sleep(600);
  check('Bấm chuông mở lại popover', Boolean((await inboxInfo(app))?.visible) && await waitInboxText(app, 'Back THP'));
  await evalInbox(app, '(() => { const item=[...document.querySelectorAll(".inbox-item")].find((el) => el.innerText.includes("Back THP")); item?.click(); return Boolean(item); })()');
  await sleep(1400);
  check('Bấm thông báo đóng popover, mở đúng tài khoản/hội thoại', !(await inboxInfo(app))?.visible && await activeAccountName() === 'Zalo 1' && await evalView(app, 0, 'document.body.dataset.openConversation || ""') === 'Back THP', fs.readFileSync(path.join(userData, 'diagnostics.log'), 'utf8').split('\n').filter((line) => line.includes('notification-open') || line.includes('renderer-console-error')).join(' | '));
  await page.click('#open-inbox');
  await sleep(500);
  await page.click('#open-settings');
  await page.waitForSelector('#settings:not([hidden])');
  check('Mở Cài đặt tự đóng popover hộp thông báo', !(await inboxInfo(app))?.visible);
  // Từ Cài đặt bấm chuông: popover nổi trên Cài đặt; X đóng và
  // Cài đặt vẫn nguyên, không xô lệch vùng chat phía dưới.
  await page.click('#open-inbox');
  await sleep(600);
  check('Từ Cài đặt bấm chuông mở popover nổi trên Cài đặt', Boolean((await inboxInfo(app))?.visible && (await inboxInfo(app))?.isTop) && await page.locator('#settings').isVisible());
  await evalInbox(app, 'document.querySelector("#close-inbox").click(); true');
  await sleep(450);
  check('X đóng popover từ Cài đặt, Cài đặt vẫn mở', !(await inboxInfo(app))?.visible && await page.locator('#settings').isVisible());
  check('Mở Cài đặt mặc định hiện mục Chung', await page.locator('#settings-general').isVisible() && await page.locator('[data-settings-section="general"]').evaluate((element) => element.classList.contains('active')));
  check('Cài đặt nằm bên phải rail', await page.locator('#settings').evaluate((el) => Math.round(el.getBoundingClientRect().left) === 83));
  await page.screenshot({ path: path.join(root, 'test-results', 'settings-right.png') });
  await page.click('[data-settings-section="general"]');
  await page.screenshot({ path: path.join(root, 'test-results', 'settings-general.png') });
  check('Trang Chung trong Cài đặt', await page.locator('#settings-general').isVisible());
  await page.locator('[data-setting="showAddressBar"]').check();
  await page.click('#close-settings');
  await sleep(400);
  check('Hiện thanh địa chỉ và điều hướng', await page.locator('#address-bar').isVisible());
  await page.click('#open-settings');
  await page.click('[data-settings-section="general"]');
  await page.locator('[data-setting="showAddressBar"]').uncheck();
  check('Cài đặt Chung ghi rõ rail co giãn 83–220px', (await page.locator('#settings-general').innerText()).includes('83–220px'));
  await page.selectOption('[data-setting="appearance"]', 'dark');
  await sleep(300);
  check('Giao diện tối', await page.evaluate(() => document.body.classList.contains('appearance-dark')));
  await page.selectOption('[data-setting="appearance"]', 'system');
  await page.locator('[data-setting="askBeforeQuit"]').check();
  await page.locator('[data-setting="askBeforeQuit"]').uncheck();
  const externalOptions = await page.locator('[data-setting="externalLinks"] option').evaluateAll(
    (options) => options.map((option) => [option.value, option.textContent, option.disabled]),
  );
  check('Cài đặt chung đủ mặc định/Chrome/Cốc Cốc/Edge/Trong Chat Hub, chưa cài ghi rõ và khóa chọn (0.7.7)',
    JSON.stringify(externalOptions) === JSON.stringify([
      ['browser', 'Trình duyệt mặc định', false],
      ['chrome', 'Google Chrome', false],
      ['coccoc', 'Cốc Cốc — Chưa cài', true],
      ['edge', 'Microsoft Edge', false],
      ['app', 'Trong Chat Hub', false],
    ]), JSON.stringify(externalOptions));
  await page.selectOption('[data-setting="externalLinks"]', 'chrome');
  await page.selectOption('[data-setting="externalLinks"]', 'app');
  await page.selectOption('[data-setting="externalLinks"]', 'edge');
  await page.click('#record-shortcut');
  await page.keyboard.press('x');
  check('Phím tắt toàn cục bắt buộc phím bổ trợ', (await page.locator('#record-shortcut').innerText()).includes('Cần thêm'));
  await page.keyboard.press('Escape');
  // Regression 0.7.2: Tiết kiệm bộ nhớ không được cho ngủ tài khoản đang
  // bật thông báo, nếu không Messenger nền mất thông báo.
  await page.selectOption('#performance-mode', 'saver');
  await sleep(800);
  check('Tiết kiệm bộ nhớ giữ 8 tài khoản chat bật thông báo, cho AI nền ngủ', (await views(app)).length === 8, (await views(app)).length);
  check('Cài đặt ghi rõ tài khoản bật thông báo không tự ngủ', (await page.locator('#settings-general').innerText()).includes('Tài khoản bật thông báo không tự ngủ'));
  // Tắt thông báo mọi tài khoản nền thì Tiết kiệm mới cho ngủ.
  await page.evaluate(async () => {
    const state = await window.chatHub.getState();
    for (const account of state.accounts) {
      if (account.id !== state.activeAccountId) {
        await window.chatHub.updateAccountSettings({ id: account.id, patch: { notifications: false } });
      }
    }
  });
  await page.selectOption('#performance-mode', 'balanced');
  await sleep(800);
  await page.selectOption('#performance-mode', 'saver');
  await sleep(800);
  check('Tiết kiệm cho ngủ tài khoản nền đã tắt thông báo', (await views(app)).length === 1, (await views(app)).length);
  // Bật lại thông báo thì tài khoản nền tự thức để nhận tin.
  await page.evaluate(async () => {
    const state = await window.chatHub.getState();
    for (const account of state.accounts) {
      if (account.id !== state.activeAccountId) {
        await window.chatHub.updateAccountSettings({ id: account.id, patch: { notifications: true } });
      }
    }
  });
  await sleep(1000);
  check('Bật lại thông báo trong Settings hoãn reattach nền, không phủ Settings', (await views(app)).length === 1 && await page.locator('#settings').isVisible(), (await views(app)).length);
  await page.click('#close-settings'); await sleep(1000);
  check('Đóng Settings tự thức tài khoản chat nền, AI vẫn không giữ vì thông báo', (await views(app)).length === 8, (await views(app)).length);
  await page.click('#open-settings'); await page.waitForSelector('#settings:not([hidden])');
  await page.selectOption('#performance-mode', 'performance');
  await sleep(800);
  await page.click('#close-settings'); await sleep(1000);
  check('Chế độ hiệu năng tải sẵn tài khoản sau đóng Settings', (await views(app)).length >= 5, (await views(app)).length);
  await page.click('#open-settings'); await page.waitForSelector('#settings:not([hidden])');
  await page.selectOption('#performance-mode', 'balanced');
  check('Giao diện cảnh báo Tối ưu ngay làm tài khoản ngủ không báo tin', (await page.locator('#settings-general').innerText()).includes('tài khoản đang ngủ sẽ không báo tin'));
  await page.click('#optimize-memory');
  await sleep(800);
  check('Tối ưu bộ nhớ cho ngủ tài khoản nền', (await views(app)).length === 1, (await views(app)).length);
  check('Hiện bộ nhớ đang dùng', (await page.locator('#performance-detail').innerText()).includes('tiến trình'));

  await page.click('[data-settings-section="accounts"]');
  await page.screenshot({ path: path.join(root, 'test-results', 'settings-accounts.png') });
  check('Cài đặt riêng theo tài khoản', await page.locator('.account-setting-card').count() >= 5);
  check('Nhóm cài đặt tài khoản rõ ràng', (await page.locator('.account-setting-card').first().innerText()).includes('THÔNG BÁO') && (await page.locator('.account-setting-card').first().innerText()).includes('HIỆU NĂNG'));
  const aiSettingCards = await page.locator('.account-setting-card').evaluateAll((cards) => cards.filter((card) => card.innerText.includes('Muse AI') || card.innerText.includes('ChatGPT')).map((card) => ({ text: card.innerText, disabled: [...card.querySelectorAll('input')].slice(0, 2).every((input) => input.disabled && !input.checked), logo: card.querySelector('img')?.src || '' })));
  check('Cài đặt Muse AI/ChatGPT có logo riêng, khóa thông báo không áp dụng', aiSettingCards.length === 2 && aiSettingCards.every((card) => card.disabled && card.text.includes('không dùng badge/thông báo')) && aiSettingCards.some((card) => card.logo.includes('muse-0.9.1.png')) && aiSettingCards.some((card) => card.logo.includes('chatgpt-0.9.1.png')), JSON.stringify(aiSettingCards));
  await page.click('[data-settings-section="notifications"]');
  await page.screenshot({ path: path.join(root, 'test-results', 'settings-notifications.png') });
  check('Trang Thông báo trong Cài đặt', await page.locator('#settings-notifications').isVisible());
  await sleep(500);
  check('Chẩn đoán thông báo hiện trạng thái từng tài khoản', (await page.locator('#notification-diagnostics').innerText()).includes('Messenger') && (await page.locator('#notification-diagnostics').innerText()).includes('kiểm tra'), await page.locator('#notification-diagnostics').innerText());
  check('Chẩn đoán hiện số bản sao đã chặn trùng (0.7.4)', (await page.locator('#notification-diagnostics').innerText()).includes('đã chặn trùng'), await page.locator('#notification-diagnostics').innerText());
  const messengerDiag = (await page.evaluate(() => window.chatHub.getState())).notificationDiagnostics.find((entry) => entry.platformLabel === 'Messenger');
  check('Quét DOM giới hạn ứng viên và kiểm tra style (0.7.4)', messengerDiag && messengerDiag.extractScanned <= 140 && messengerDiag.extractStyleChecks <= 200, JSON.stringify(messengerDiag));
  await page.click('#test-notification');
  await sleep(700);
  check('Nút gửi thông báo thử báo kết quả thật', (await page.locator('#notification-test-status').innerText()).length > 10);
  check('Đếm hộp thông báo đã lưu', (await page.locator('#notification-storage-summary').innerText()).includes('thông báo'));
  await page.locator('[data-notification-setting="storeContent"]').uncheck();
  await sleep(400);
  const scrubbedInbox = JSON.parse(fs.readFileSync(path.join(userData, 'notifications.json'), 'utf8'));
  check('Tắt lưu nội dung xóa nội dung cũ trong hộp', scrubbedInbox.every((item) => !item.body));
  await page.locator('[data-notification-setting="storeContent"]').check();
  await page.click('[data-settings-section="focus"]');
  await page.locator('#focus-enabled').check();
  await sleep(300);
  check('Tập trung tạm tắt thông báo', (await page.locator('#focus-status').innerText()).includes('tạm tắt'));
  await page.locator('#focus-enabled').uncheck();
  await page.evaluate(() => window.chatHub.updateSettings({ focus: { enabled: true, until: Date.now() - 1000 } }));
  await page.click('#close-settings');
  await page.click('#open-settings');
  await page.click('[data-settings-section="focus"]');
  check('Tập trung hết hạn tự trở về bình thường', !(await page.locator('#focus-enabled').isChecked()) && (await page.locator('#focus-status').innerText()).includes('bình thường'));
  await page.click('[data-settings-section="privacy"]');
  await page.screenshot({ path: path.join(root, 'test-results', 'settings-privacy.png') });
  check('Trang Riêng tư trong Cài đặt', await page.locator('#settings-privacy').isVisible());
  await page.locator('[data-privacy-setting="blockTrackers"]').check();
  await sleep(300);
  const savedPrivacy = JSON.parse(fs.readFileSync(path.join(userData, 'settings.json'), 'utf8'));
  check('Lưu cài đặt chặn theo dõi', savedPrivacy.privacy.blockTrackers === true);
  await page.locator('[data-privacy-setting="blockTrackers"]').uncheck();
  await page.click('[data-settings-section="lock"]');
  await page.fill('#lock-password', '1234');
  await page.click('#set-lock-password');
  await sleep(500);
  check('Đặt mật khẩu khóa app', (await page.locator('#lock-status').innerText()).includes('Đã bật'));
  await page.fill('#lock-password', '5678');
  await page.click('#set-lock-password');
  await sleep(400);
  check('Đổi mật khẩu khóa cần mật khẩu hiện tại', (await page.locator('#lock-message').innerText()).includes('hiện tại không đúng'));
  await page.fill('#current-lock-password', '1234');
  await page.fill('#lock-password', '1234');
  await page.click('#set-lock-password');
  await sleep(400);
  await page.click('#lock-now');
  await sleep(400);
  check('Khóa app ẩn vùng chat', await page.locator('#lock-screen').isVisible());
  await page.fill('#unlock-password', 'sai');
  await page.click('#unlock');
  await sleep(300);
  check('Mật khẩu sai không mở khóa', await page.locator('#lock-screen').isVisible());
  await page.fill('#unlock-password', '1234');
  await page.click('#unlock');
  await sleep(500);
  check('Mật khẩu đúng mở khóa', !(await page.locator('#lock-screen').isVisible()));
  await page.click('[data-settings-section="lock"]');
  await page.fill('#disable-lock-password', '1234');
  await page.click('#disable-lock');
  await sleep(400);
  check('Tắt khóa app', (await page.locator('#lock-status').innerText()).includes('Chưa bật'));
  await page.click('#close-settings');
  await sleep(500);
  await page.locator('.account').nth(1).click();
  await sleep(1000);
  check('Tài khoản ngủ tự thức khi mở', (await activeView(app)).visible === true);
  await page.locator('.account').nth(0).click();
  await sleep(700);

  // Cửa sổ đăng nhập phụ.
  await evalView(app, 0, 'Boolean(window.open("https://accounts.google.com/", "_blank"))');
  await sleep(1200);
  const windowCount = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
  check('Cửa sổ đăng nhập phụ mở riêng', windowCount === 2, windowCount);
  const authViewId = await viewIdForAccount(app, 0);
  const authChild = await app.evaluate(({ BrowserWindow }, viewId) => {
    const main = BrowserWindow.getAllWindows().find((win) => win.webContents.getURL().startsWith('file:'));
    const child = BrowserWindow.getAllWindows().find((win) => win !== main);
    const view = [main?.contentView, ...(main?.contentView.children || [])].flatMap((parent) => parent?.children || []).find((item) => item.webContents?.id === viewId);
    return child ? {
      visible: child.isVisible(),
      sameSession: Boolean(view) && child.webContents.session === view.webContents.session,
    } : null;
  }, authViewId);
  check('Popup auth accounts.google.com hiện trong app đúng partition phiên tài khoản (0.7.6)', Boolean(authChild?.visible) && authChild.sameSession, JSON.stringify(authChild));
  await app.evaluate(() => { globalThis.__externalUrls = []; });
  await app.evaluate(async ({ BrowserWindow }) => {
    const child = BrowserWindow.getAllWindows().find((win) => !win.webContents.getURL().startsWith('file:'));
    await child.webContents.executeJavaScript('setTimeout(() => window.open("https://example.com/tu-popup-auth", "_blank"), 50); true', true);
  }).catch(() => {});
  await sleep(1200);
  const authExternalUrls = await app.evaluate(() => globalThis.__externalUrls || []);
  const authBrowserOpens = await app.evaluate(() => globalThis.__browserOpens || []);
  const authStillOpen = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((win) => !win.webContents.getURL().startsWith('file:')) && BrowserWindow.getAllWindows().length === 2);
  check('Link ngoài từ popup auth mở trình duyệt đã chọn (Edge) đúng 1 lần, không đóng popup auth (0.7.6/0.7.7)', authBrowserOpens.filter((item) => item.browser === 'edge' && item.url === 'https://example.com/tu-popup-auth').length === 1 && authStillOpen, JSON.stringify(authBrowserOpens));
  await app.evaluate(({ BrowserWindow }) => {
    const windows = BrowserWindow.getAllWindows();
    windows.find((win) => !win.webContents.getURL().startsWith('file:'))?.close();
  });

  // Mở app lần hai không tạo tiến trình thứ hai.
  const secondExit = await new Promise((resolve) => {
    const child = spawn(path.join(root, 'node_modules', 'electron', 'dist', 'electron'), [root, '--no-sandbox', '--disable-gpu'], {
      env: { ...process.env, HOME: home, CHAT_HUB_USER_DATA: userData, CHAT_HUB_E2E: '1', CHAT_HUB_TEST_URLS: JSON.stringify(testUrls) },
      stdio: 'ignore',
    });
    const timer = setTimeout(() => { child.kill(); resolve('timeout'); }, 10000);
    child.once('exit', (code) => { clearTimeout(timer); resolve(code); });
  });
  check('Chỉ một tiến trình Chat Hub hoạt động', secondExit === 0, secondExit);

  // Tìm trong trang và zoom.
  await page.keyboard.press('Control+f');
  await page.fill('#find-input', 'Nội dung kiểm thử');
  await sleep(300);
  check('Mở tìm trong trang', await page.locator('#find-panel').isVisible());
  check('Thanh tìm kiếm không bị vùng chat che', (await activeView(app)).bounds.y >= 56, JSON.stringify((await activeView(app)).bounds));
  await page.click('#find-close');
  const zaloViewId = await viewIdForAccount(app, 0);
  await app.evaluate(({ BrowserWindow }, id) => {
    const contents = [BrowserWindow.getAllWindows()[0].contentView, ...BrowserWindow.getAllWindows()[0].contentView.children].flatMap((parent) => parent.children || []).find((v) => v.webContents?.id === id).webContents;
    contents.focus();
    contents.sendInputEvent({ type: 'keyDown', modifiers: ['control'], keyCode: '=' });
    contents.sendInputEvent({ type: 'keyUp', modifiers: ['control'], keyCode: '=' });
  }, zaloViewId);
  await sleep(300);
  const zoomLevel = await app.evaluate(({ BrowserWindow }, id) => [BrowserWindow.getAllWindows()[0].contentView, ...BrowserWindow.getAllWindows()[0].contentView.children].flatMap((parent) => parent.children || []).find((v) => v.webContents?.id === id).webContents.getZoomLevel(), zaloViewId);
  check('Phím tắt phóng to nội dung', zoomLevel > 0, zoomLevel);

  // Quyền micro/camera với thiết bị giả lập.
  const mediaOk = await evalView(app, 0, 'navigator.mediaDevices.getUserMedia({ audio: true, video: true }).then((stream) => { stream.getTracks().forEach((track) => track.stop()); return true; }).catch((error) => error.name)');
  check('Quyền micro/camera được xử lý', mediaOk === true, mediaOk);

  // Trang lỗi và nút thử lại.
  await evalView(app, 0, 'location.href = "http://127.0.0.1:9/khong-ket-noi"').catch(() => {});
  await sleep(1500);
  const errorText = await evalView(app, 0, 'document.body.innerText');
  check('Lỗi mạng hiển thị màn hình thử lại', errorText.includes('Không tải được Zalo 1'), errorText.slice(0, 120));
  await evalView(app, 0, 'document.querySelector("#retry").click()');
  await sleep(1200);
  check('Nút thử lại tải lại trang chat', (await activeView(app)).url === testUrls.zalo, (await activeView(app)).url);

  // 0.9.0 copy-image-1: menu ảnh Zalo/Messenger có copy bitmap thật,
  // giữ riêng copy địa chỉ; session cookie/blob/data/format/lỗi.
  await page.locator('.account').nth(0).click(); await sleep(500);
  await evalView(app, 0, 'document.cookie="chat_hub_test=1; path=/"; true');
  const zaloImageRect = await evalView(app, 0, '(() => { const r=document.querySelector("#protected-image").getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2}; })()');
  const zaloMenu = await app.evaluate((_electron, args) => globalThis.__chatHubContextMenu(args.index, args.params), {
    index: 0,
    params: { mediaType: 'image', srcURL: `${testBase}/protected-image.png`, x: zaloImageRect.x, y: zaloImageRect.y, linkURL: '', misspelledWord: '', dictionarySuggestions: [] },
  });
  check('Menu ảnh Zalo có Sao chép hình ảnh và Sao chép địa chỉ ảnh riêng', zaloMenu.labels.includes('Sao chép hình ảnh') && zaloMenu.labels.includes('Sao chép địa chỉ ảnh'), zaloMenu.labels.join('|'));
  const nonImageMenu = await app.evaluate((_electron, args) => globalThis.__chatHubContextMenu(args.index, args.params), {
    index: 0,
    params: { mediaType: 'none', srcURL: '', x: 20, y: 20, linkURL: '', misspelledWord: '', dictionarySuggestions: [] },
  });
  check('Menu không phải ảnh không hiện mục sao chép ảnh/địa chỉ ảnh', !nonImageMenu.labels.includes('Sao chép hình ảnh') && !nonImageMenu.labels.includes('Sao chép địa chỉ ảnh'), nonImageMenu.labels.join('|'));
  const zaloCopy = await app.evaluate((_electron, args) => globalThis.__chatHubContextMenu(args.index, args.params, 'Sao chép hình ảnh'), {
    index: 0,
    params: { mediaType: 'image', srcURL: `${testBase}/protected-image.png`, x: zaloImageRect.x, y: zaloImageRect.y, linkURL: '', misspelledWord: '', dictionarySuggestions: [] },
  });
  check('Copy ảnh Zalo qua session cookie ghi bitmap thật, không ghi URL', zaloCopy.clickResult?.ok === true && !zaloCopy.clipboardImageEmpty && zaloCopy.clipboardText === '', JSON.stringify(zaloCopy));
  await evalView(app, 0, 'window.__pasteTypes=[]; document.body.focus(); true');
  const zaloViewForPaste = await viewIdForAccount(app, 0);
  await app.evaluate(({ BrowserWindow }, id) => {
    const contents = [BrowserWindow.getAllWindows()[0].contentView, ...BrowserWindow.getAllWindows()[0].contentView.children].flatMap((parent) => parent.children || []).find((v) => v.webContents?.id === id).webContents;
    contents.focus();
    contents.paste();
  }, zaloViewForPaste);
  await sleep(400);
  const pasteTypes = await evalView(app, 0, 'window.__pasteTypes || []');
  check('Dán clipboard sau copy ảnh nhận image/png', pasteTypes.includes('image/png'), JSON.stringify(pasteTypes));
  const copyAddress = await app.evaluate((_electron, args) => globalThis.__chatHubContextMenu(args.index, args.params, 'Sao chép địa chỉ ảnh'), {
    index: 0,
    params: { mediaType: 'image', srcURL: `${testBase}/protected-image.png`, x: zaloImageRect.x, y: zaloImageRect.y, linkURL: '', misspelledWord: '', dictionarySuggestions: [] },
  });
  check('Sao chép địa chỉ ảnh vẫn chỉ ghi URL riêng', copyAddress.clipboardText === `${testBase}/protected-image.png`, JSON.stringify(copyAddress));

  await page.locator('.account').nth(4).click(); await sleep(600);
  await evalView(app, 4, 'new Promise((resolve) => { const wait=()=>window.__blobImageUrl?resolve(true):setTimeout(wait,50); wait(); })');
  const messengerBlobUrl = await evalView(app, 4, 'window.__blobImageUrl');
  const messengerCopy = await app.evaluate((_electron, args) => globalThis.__chatHubContextMenu(args.index, args.params, 'Sao chép hình ảnh'), {
    index: 4,
    params: { mediaType: 'image', srcURL: messengerBlobUrl, x: 30, y: 30, linkURL: '', misspelledWord: '', dictionarySuggestions: [] },
  });
  check('Copy ảnh blob Messenger ghi bitmap thật', messengerCopy.clickResult?.ok === true && !messengerCopy.clipboardImageEmpty && messengerCopy.clipboardText === '', JSON.stringify(messengerCopy));
  const dataCopy = await app.evaluate((_electron, args) => globalThis.__chatHubContextMenu(args.index, args.params, 'Sao chép hình ảnh'), {
    index: 4,
    params: { mediaType: 'image', srcURL: await evalView(app, 4, 'window.__dataImageUrl'), x: 30, y: 30, linkURL: '', misspelledWord: '', dictionarySuggestions: [] },
  });
  check('Copy ảnh data URL ghi bitmap thật', dataCopy.clickResult?.ok === true && !dataCopy.clipboardImageEmpty, JSON.stringify(dataCopy));
  for (const format of ['jpeg', 'webp', 'gif']) {
    const formatCopy = await app.evaluate((_electron, args) => globalThis.__chatHubContextMenu(args.index, args.params, 'Sao chép hình ảnh'), {
      index: 4,
      params: { mediaType: 'image', srcURL: `${testBase}/image.${format}`, x: 30, y: 30, linkURL: '', misspelledWord: '', dictionarySuggestions: [] },
    });
    check(`Copy ảnh ${format.toUpperCase()} thành bitmap clipboard`, formatCopy.clickResult?.ok === true && !formatCopy.clipboardImageEmpty, JSON.stringify(formatCopy));
  }
  await app.evaluate(() => globalThis.__chatHubSetClipboardText('clipboard-cu'));
  const brokenCopy = await app.evaluate((_electron, args) => globalThis.__chatHubContextMenu(args.index, args.params, 'Sao chép hình ảnh'), {
    index: 4,
    params: { mediaType: 'image', srcURL: `${testBase}/broken-image.png`, x: 5, y: 5, linkURL: '', misspelledWord: '', dictionarySuggestions: [] },
  });
  check('Copy ảnh lỗi không âm thầm copy URL, giữ clipboard cũ', brokenCopy.clickResult?.ok === false && brokenCopy.clipboardText === 'clipboard-cu', JSON.stringify(brokenCopy));
  await page.locator('.account').nth(0).click(); await sleep(500);

  // Badge hộp thông báo giới hạn 99+ và Đánh dấu đã đọc với nhiều mục.
  await app.evaluate(() => globalThis.__chatHubSeedInbox(1000, { unread: 273, long: true }));
  await sleep(500);
  check('Badge hộp thông báo hiện 99+ khi 273 chưa đọc', await page.locator('#inbox-badge').innerText() === '99+');
  const boundsBeforeSeedInbox = (await activeView(app)).bounds;
  await page.click('#open-inbox');
  await sleep(900);
  check('Popover hiện 1000 thông báo · 273 chưa đọc, bounds chat không đổi', await waitInboxText(app, '1000 thông báo · 273 chưa đọc') && JSON.stringify((await activeView(app)).bounds) === JSON.stringify(boundsBeforeSeedInbox));
  const longInboxLayout = await evalInbox(app, `(() => {
    const list = document.querySelector('.inbox-list');
    const items = [...document.querySelectorAll('.inbox-item')].slice(0, 3);
    return {
      count: document.querySelectorAll('.inbox-item').length,
      listScrollWidth: list.scrollWidth,
      listClientWidth: list.clientWidth,
      rows: items.map((item) => {
        const row = item.getBoundingClientRect();
        const title = item.querySelector('.inbox-title');
        const body = item.querySelector('.inbox-body');
        const dot = item.querySelector('.unread-dot');
        const label = item.querySelector('.reply-label');
        const dotRect = dot?.getBoundingClientRect();
        const labelRect = label?.getBoundingClientRect();
        return {
          rowLeft: row.left, rowRight: row.right,
          titleClientWidth: title.clientWidth, titleScrollWidth: title.scrollWidth,
          titleOverflow: getComputedStyle(title).textOverflow,
          bodyClientWidth: body.clientWidth, bodyScrollWidth: body.scrollWidth,
          dotInside: Boolean(dotRect && dotRect.left >= row.left && dotRect.right <= row.right),
          labelInside: !labelRect || (labelRect.left >= row.left && labelRect.right <= row.right),
        };
      }),
    };
  })()`);
  check('Việc24: tiêu đề dài/unbroken ellipsis trong ô, không tràn ngang, dot/badge trong row', longInboxLayout.count === 1000 && longInboxLayout.listScrollWidth <= longInboxLayout.listClientWidth + 1 && longInboxLayout.rows.every((row) => row.titleOverflow === 'ellipsis' && row.bodyScrollWidth <= row.bodyClientWidth + 1 && row.dotInside && row.labelInside), JSON.stringify(longInboxLayout));
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith('file:'));
    const inbox = win.contentView.children.find((v) => v.webContents?.getURL().endsWith('/src/renderer/inbox.html'));
    const bounds = inbox.getBounds();
    inbox.setBounds({ ...bounds, width: 300 });
  });
  await sleep(400);
  const narrowInboxLayout = await evalInbox(app, `(() => {
    const list = document.querySelector('.inbox-list');
    const item = document.querySelector('.inbox-item');
    const row = item.getBoundingClientRect();
    const dot = item.querySelector('.unread-dot').getBoundingClientRect();
    const label = item.querySelector('.reply-label').getBoundingClientRect();
    return { innerWidth, listScrollWidth: list.scrollWidth, listClientWidth: list.clientWidth, rowRight: row.right, dotRight: dot.right, labelRight: label.right };
  })()`);
  check('Việc24: popover hẹp 300px vẫn không tràn ngang, dot/badge trong row', narrowInboxLayout.listScrollWidth <= narrowInboxLayout.listClientWidth + 1 && narrowInboxLayout.dotRight <= narrowInboxLayout.rowRight + 1 && narrowInboxLayout.labelRight <= narrowInboxLayout.rowRight + 1, JSON.stringify(narrowInboxLayout));
  await page.screenshot({ path: path.join(root, 'test-results', 'inbox-long-title.png') });
  await evalInbox(app, 'document.querySelector(".inbox-item").click(); true');
  await sleep(900);
  check('Việc24: click row tiêu đề dài đóng popover, mở đúng hội thoại Back THP', !(await inboxInfo(app))?.visible && await activeAccountName() === 'Zalo 1' && await evalView(app, 0, 'document.body.dataset.openConversation || ""') === 'Back THP');
  await page.click('#open-inbox');
  await sleep(700);
  await evalInbox(app, 'document.querySelector("#mark-all-read").click(); true');
  await sleep(600);
  check('Đánh dấu đã đọc 1000 mục xóa badge 99+', await page.locator('#inbox-badge').isHidden());
  await page.click('#open-inbox');
  await sleep(450);
  check('Đóng popover sau mark-all không đổi bounds chat', !(await inboxInfo(app))?.visible && JSON.stringify((await activeView(app)).bounds) === JSON.stringify(boundsBeforeSeedInbox));

  // Xóa tài khoản mới, xác nhận tự động trong test.
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false });
  });
  await page.locator('.account').nth(5).click({ button: 'right' });
  await page.waitForSelector('#account-menu:not([hidden])');
  check('Chuột phải mở menu tùy chọn tài khoản', (await page.locator('#account-menu').innerText()).includes('Đổi tên'));
  check('Menu tài khoản không bị vùng chat che', (await activeView(app)).bounds.x >= 83 + 232 + 20, JSON.stringify((await activeView(app)).bounds));
  await page.locator('#account-menu button', { hasText: 'Xóa tài khoản' }).click();
  await sleep(500);
  check('Hủy xóa tài khoản qua menu', await page.locator('.account').count() === 10);
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false });
  });
  await page.locator('.account').nth(5).click({ button: 'right' });
  await page.waitForSelector('#account-menu:not([hidden])');
  await page.locator('#account-menu button', { hasText: 'Xóa tài khoản' }).click();
  await sleep(1000);
  check('Xóa tài khoản qua menu thành công', await page.locator('.account').count() === 9);

  // Đặt rail 150px trước restart để kiểm tra giữ độ rộng.
  await page.evaluate(() => window.chatHub.setRailWidth(150));
  await sleep(300);
  // Chọn Zalo 2 trước khi restart để kiểm tra persistence.
  await page.locator('.account').nth(1).click();
  await sleep(300);
  // Windows 0.8.2: bấm X thu xuống khay hệ thống (cửa sổ ẩn, app
  // vẫn sống nhận thông báo), thoát thật qua app.quit vẫn đóng hẳn.
  const hiddenAfterClose = await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((item) => item.webContents.getURL().startsWith('file:'));
    win.close();
    return !win.isDestroyed() && !win.isVisible();
  });
  check('Windows: bấm X thu xuống khay hệ thống, app vẫn sống (0.8.2)', hiddenAfterClose === true);
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows().find((item) => item.webContents.getURL().startsWith('file:'))?.show();
  });
  await sleep(300);
  await app.evaluate(({ app: electronApp }) => electronApp.quit()).catch(() => {});
  await app.close().catch(() => {});
  fs.writeFileSync(path.join(userData, 'accounts.json'), '{broken-json', 'utf8');

  ({ app, page } = await launch());
  check('File trạng thái hỏng được khôi phục từ bản sao lưu, giữ Muse AI/ChatGPT', await page.locator('.account').count() === 9 && (await page.locator('#accounts').evaluate((el) => el.innerHTML)).includes('Muse THP') && (await page.locator('#accounts').evaluate((el) => el.innerHTML)).includes('ChatGPT'));
  check('Restart giữ tài khoản đang chọn', await activeAccountName() === 'Zalo 2');
  check('Restart giữ lựa chọn mở link bằng Microsoft Edge (0.7.7)', (await page.evaluate(() => window.chatHub.getState())).settings.externalLinks === 'edge');
  check('Restart giữ độ rộng rail 150px', Math.abs(await page.locator('#rail').evaluate((el) => el.getBoundingClientRect().width) - 150) <= 1);
  await page.evaluate(() => window.chatHub.setRailWidth(64));
  await sleep(300);
  check('Đặt rail 64px kiểu cũ tự nâng lên 83px', Math.abs(await page.locator('#rail').evaluate((el) => el.getBoundingClientRect().width) - 83) <= 1);
  for (let i = 0; i < 10; i += 1) {
    const current = await views(app);
    if (current.length >= 7 && current.every((view) => !view.loading)) break;
    await sleep(1500);
  }
  const persistedValues = [];
  for (let i = 0; i < (await views(app)).length; i += 1) {
    persistedValues.push(await evalView(app, i, 'localStorage.getItem("chat-hub-test")'));
  }
  const persisted = persistedValues.find((value) => value === 'zalo-one');
  check('Restart giữ phiên dữ liệu Zalo 1', persisted === 'zalo-one', JSON.stringify(persisted));
  await page.screenshot({ path: path.join(root, 'test-results', 'restart.png') });

  // Xóa dần tới tài khoản cuối cùng; app phải giữ lại một tài khoản.
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false });
  });
  while (await page.locator('.account').count() > 1) {
    await page.locator('.account').first().click({ button: 'right' });
    await page.waitForSelector('#account-menu:not([hidden])');
    await page.locator('#account-menu button', { hasText: 'Xóa tài khoản' }).click();
    await sleep(700);
  }
  await page.locator('.account').first().click({ button: 'right' });
  await page.waitForSelector('#account-menu:not([hidden])');
  await page.locator('#account-menu button', { hasText: 'Xóa tài khoản' }).click();
  await sleep(500);
  check('Không xóa được tài khoản cuối cùng', await page.locator('.account').count() === 1);
  await app.evaluate(({ app: electronApp }) => electronApp.quit()).catch(() => {});
  await app.close().catch(() => {});
} catch (error) {
  console.error('E2E ERROR', error);
  check('Kịch bản E2E chạy hết', false, error.stack || error.message);
  if (app) await app.close().catch(() => {});
}

server.close();
const failed = results.filter((result) => !result.pass);
fs.writeFileSync(
  path.join(root, 'test-results', 'e2e-results.json'),
  JSON.stringify({ tempRoot, results }, null, 2),
);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) process.exitCode = 1;
