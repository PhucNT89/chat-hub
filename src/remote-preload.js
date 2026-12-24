const { contextBridge, ipcRenderer, webFrame } = require('electron');

contextBridge.exposeInMainWorld('__chatHubNotify', (payload) => {
  ipcRenderer.send('notification:received', payload);
});

// Tín hiệu danh sách cuộc trò chuyện Messenger thay đổi: không gửi nội
// dung tin, main tự quyết định có poll DOM hay không.
contextBridge.exposeInMainWorld('__chatHubDomChanged', () => {
  ipcRenderer.send('notification:dom-changed');
});

// Ý định bấm link (0.7.8): báo main khi người dùng bấm thẻ <a> để
// phân biệt link trong tin nhắn (kể cả facebook.com) với điều hướng
// nội bộ/popup chức năng của dịch vụ. Chỉ gửi URL đích + cách bấm,
// không gửi nội dung tin/chữ của link; không chặn cú bấm, trang vẫn
// xử lý như thường và main quyết định ở popup/will-navigate.
function installUserLinkIntent() {
  const report = (event) => {
    try {
      if (event.defaultPrevented) return;
      const anchor = event.target?.closest?.('a[href]');
      if (!anchor || anchor.hasAttribute('download')) return;
      const url = anchor.href || '';
      if (!/^(https?:|mailto:|tel:)/i.test(url)) return;
      ipcRenderer.send('link:user-click', {
        url,
        target: anchor.target || '',
        button: event.button || 0,
        modifier: Boolean(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey),
      });
    } catch {}
  };
  document.addEventListener('click', report, true);
  document.addEventListener('auxclick', report, true);
}
installUserLinkIntent();

const chatHubPlatform = (process.argv.find((arg) => arg.startsWith('--chat-hub-platform=')) || '').split('=')[1] || '';
const notificationsSupported = !['muse', 'chatgpt'].includes(chatHubPlatform);

function installNotificationBridge(hideSponsored) {
  const script = `
    (() => {
      if (window.__chatHubNotificationInstalled) return;
      window.__chatHubNotificationInstalled = true;
      const OriginalNotification = window.Notification;
      if (${notificationsSupported ? 'true' : 'false'} && OriginalNotification) {
        function ChatHubNotification(title, options = {}) {
          const target = new EventTarget();
          const instance = Object.assign(target, {
            title: String(title || ''),
            body: String(options.body || ''),
            icon: String(options.icon || ''),
            tag: String(options.tag || ''),
            data: options.data,
            onclick: null,
            onclose: null,
            onerror: null,
            onshow: null,
            close() {
              const event = new Event('close');
              target.dispatchEvent(event);
              if (typeof instance.onclose === 'function') instance.onclose(event);
            },
            addEventListener: target.addEventListener.bind(target),
            removeEventListener: target.removeEventListener.bind(target),
            dispatchEvent: target.dispatchEvent.bind(target),
          });
          try {
            window.__chatHubNotify({
              title: instance.title,
              body: instance.body,
              icon: instance.icon,
              tag: instance.tag,
              data: options.data,
              url: String(options.url || ''),
              pageUrl: location.href,
            });
          } catch {}
          queueMicrotask(() => {
            const event = new Event('show');
            target.dispatchEvent(event);
            if (typeof instance.onshow === 'function') instance.onshow(event);
          });
          return instance;
        }
        ChatHubNotification.requestPermission = async () => 'granted';
        Object.defineProperty(ChatHubNotification, 'permission', {
          get: () => 'granted',
        });
        ChatHubNotification.maxActions = OriginalNotification.maxActions || 0;
        try {
          Object.defineProperty(window, 'Notification', {
            configurable: true,
            writable: true,
            value: ChatHubNotification,
          });
        } catch {
          window.Notification = ChatHubNotification;
        }
      }

      if (${notificationsSupported ? 'true' : 'false'} && window.ServiceWorkerRegistration?.prototype && !window.__chatHubServiceWorkerNotificationInstalled) {
        window.__chatHubServiceWorkerNotificationInstalled = true;
        ServiceWorkerRegistration.prototype.showNotification = function (title, options = {}) {
          try {
            window.__chatHubNotify({
              title: String(title || ''),
              body: String(options.body || ''),
              icon: String(options.icon || ''),
              tag: String(options.tag || ''),
              data: options.data,
              url: String(options.url || ''),
              pageUrl: location.href,
            });
          } catch {}
          return Promise.resolve();
        };
      }

      if (${hideSponsored ? 'true' : 'false'}) {
        const hide = () => {
          document.querySelectorAll('[aria-label*="Được tài trợ"], [aria-label*="Sponsored"], [data-sponsored="true"]').forEach((element) => {
            const article = element.closest('[role="article"]') || element;
            article.style.display = 'none';
          });
        };
        let scheduled = false;
        const observer = new MutationObserver(() => {
          if (scheduled) return;
          scheduled = true;
          requestAnimationFrame(() => { scheduled = false; hide(); });
        });
        if (window.__chatHubHideSponsoredInstalled) return;
        window.__chatHubHideSponsoredInstalled = true;
        const start = () => {
          hide();
          if (document.body) observer.observe(document.body, { childList: true, subtree: true });
        };
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
        else start();
      }
    })();
  `;
  return webFrame.executeJavaScript(script, true).catch(() => {});
}

// Cài cầu nối ngay khi preload chạy, trước script của trang chat.
// Nếu chờ IPC lấy cài đặt, Zalo/Messenger có thể đã giữ Notification gốc.
installNotificationBridge(false);
ipcRenderer.invoke('remote:settings').then((settings) => {
  if (settings?.hideSponsored) installNotificationBridge(true);
  if (settings?.watchDomChanges) installMessengerDomWatch();
}).catch(() => {});


// MutationObserver nhẹ chỉ cho Messenger (0.7.4): Messenger web không
// tự bắn Notification như Zalo nên thông báo phải đến từ DOM poll;
// observer báo main ngay khi hàng cuộc trò chuyện thay đổi để poll
// theo sự kiện thay vì chờ chu kỳ. Callback lọc mutation ngoài danh
// sách cuộc trò chuyện và throttle tín hiệu tối đa mỗi 1,5 giây,
// không đọc/gửi nội dung tin.
function installMessengerDomWatch() {
  const script = `
    (() => {
      if (window.__chatHubDomWatchInstalled) return;
      window.__chatHubDomWatchInstalled = true;
      let lastSentAt = 0;
      let trailingTimer = null;
      const send = () => {
        lastSentAt = Date.now();
        try { window.__chatHubDomChanged(); } catch {}
      };
      const relevant = (node) => {
        if (!node || node.nodeType !== 1) return false;
        if (node.closest && node.closest('a[href*="/t/"], [role="navigation"], [role="grid"], [role="listbox"]')) return true;
        return Boolean(node.querySelector && node.querySelector('a[href*="/t/"]'));
      };
      const observer = new MutationObserver((records) => {
        let hit = false;
        for (const record of records.slice(0, 60)) {
          if (relevant(record.target)) { hit = true; break; }
          for (const node of record.addedNodes || []) {
            if (relevant(node)) { hit = true; break; }
          }
          if (hit) break;
        }
        if (!hit) return;
        const wait = 1500 - (Date.now() - lastSentAt);
        if (wait <= 0) send();
        else if (!trailingTimer) {
          trailingTimer = setTimeout(() => { trailingTimer = null; send(); }, wait);
        }
      });
      const start = () => {
        if (document.body) {
          observer.observe(document.body, { childList: true, characterData: true, subtree: true });
        }
      };
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
      else start();
    })();
  `;
  return webFrame.executeJavaScript(script, true).catch(() => {});
}
