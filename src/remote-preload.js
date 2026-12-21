const { contextBridge, ipcRenderer, webFrame } = require('electron');

contextBridge.exposeInMainWorld('__chatHubNotify', (payload) => {
  ipcRenderer.send('notification:received', payload);
});

function installNotificationBridge(hideSponsored) {
  const script = `
    (() => {
      if (window.__chatHubNotificationInstalled) return;
      window.__chatHubNotificationInstalled = true;
      const OriginalNotification = window.Notification;
      if (OriginalNotification) {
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

      if (window.ServiceWorkerRegistration?.prototype && !window.__chatHubServiceWorkerNotificationInstalled) {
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
}).catch(() => {});
