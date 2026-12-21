const { contextBridge, ipcRenderer, webFrame } = require('electron');

contextBridge.exposeInMainWorld('__chatHubNotify', (payload) => {
  ipcRenderer.send('notification:received', payload);
});

ipcRenderer.invoke('remote:settings').then((settings) => {
  const hideSponsored = Boolean(settings?.hideSponsored);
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
            });
          } catch {}
          queueMicrotask(() => {
            const event = new Event('show');
            target.dispatchEvent(event);
            if (typeof instance.onshow === 'function') instance.onshow(event);
          });
          return instance;
        }
        ChatHubNotification.requestPermission = OriginalNotification.requestPermission.bind(OriginalNotification);
        Object.defineProperty(ChatHubNotification, 'permission', {
          get: () => OriginalNotification.permission,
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
        const start = () => {
          hide();
          if (document.body) observer.observe(document.body, { childList: true, subtree: true });
        };
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
        else start();
      }
    })();
  `;
  return webFrame.executeJavaScript(script, true);
}).catch(() => {});
