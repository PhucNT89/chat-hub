const popover = document.querySelector('#inbox-popover');
const list = document.querySelector('#inbox-list');
const summary = document.querySelector('#inbox-summary');
const knownPlatforms = new Set(['zalo', 'telegram', 'messenger', 'instagram', 'whatsapp', 'muse', 'chatgpt']);
let inboxVersion = '';
let rendering = false;
let renderQueued = false;

function formatTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
  });
}

async function renderInbox() {
  if (rendering) {
    renderQueued = true;
    return;
  }
  rendering = true;
  try {
    const data = await window.chatHub.getNotifications();
    const unread = data.items.filter((item) => !item.read).length;
    summary.textContent = data.count
      ? `${data.count} thông báo · ${unread} chưa đọc`
      : 'Thông báo trên máy này';
    list.replaceChildren();
    if (!data.items.length) {
      const empty = document.createElement('div');
      empty.className = 'inbox-empty';
      empty.textContent = 'Chưa có thông báo nào. Tin mới từ các tài khoản sẽ xuất hiện tại đây.';
      list.append(empty);
      return;
    }
    for (const item of data.items) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `inbox-item${item.read ? '' : ' unread'}`;
      button.dataset.notificationId = item.id;
      button.dataset.accountId = item.accountId || '';

      const logo = document.createElement('img');
      logo.className = 'inbox-logo';
      logo.alt = '';
      logo.src = knownPlatforms.has(item.platform)
        ? `../../build/notification-icons/${item.platform}-0.9.0.png`
        : '../../build/app-logo-0.9.0.png';

      const copy = document.createElement('span');
      copy.className = 'inbox-copy';
      const title = document.createElement('span');
      title.className = 'inbox-title';
      title.textContent = item.title || 'Thông báo mới';
      const body = document.createElement('span');
      body.className = 'inbox-body';
      body.textContent = item.body || 'Có tin nhắn mới';
      const meta = document.createElement('span');
      meta.className = 'inbox-meta';
      meta.textContent = [item.accountName, formatTime(item.createdAt)].filter(Boolean).join(' · ');
      copy.append(title, body, meta);
      button.append(logo, copy);
      const side = document.createElement('span');
      side.className = 'inbox-side';
      if (!item.read) {
        const dot = document.createElement('span');
        dot.className = 'unread-dot';
        dot.setAttribute('aria-label', 'Chưa đọc');
        side.append(dot);
      }
      if (item.needsReply) {
        const label = document.createElement('span');
        label.className = 'reply-label';
        label.textContent = 'Cần trả lời';
        side.append(label);
      }
      button.append(side);
      button.addEventListener('click', async () => {
        await window.chatHub.setInboxOpen(false);
        await window.chatHub.openNotification(item.id);
      });
      list.append(button);
    }
  } finally {
    rendering = false;
    if (renderQueued) {
      renderQueued = false;
      renderInbox();
    }
  }
}

function applyState(state) {
  if (!state) return;
  document.body.classList.toggle('appearance-dark', state.settings?.appearance === 'dark');
  if (state.inboxVersion && state.inboxVersion !== inboxVersion) {
    inboxVersion = state.inboxVersion;
    renderInbox();
  }
}

document.querySelector('#close-inbox').addEventListener('click', () => {
  window.chatHub.setInboxOpen(false);
});
document.querySelector('#mark-all-read').addEventListener('click', async () => {
  await window.chatHub.markAllNotificationsRead();
  await renderInbox();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    window.chatHub.setInboxOpen(false);
  }
});
window.chatHub.onStateChanged(applyState);
window.chatHub.onInboxShown(() => {
  popover.classList.remove('shown');
  void popover.offsetWidth;
  popover.classList.add('shown');
  renderInbox();
});
window.chatHub.getState().then(applyState).catch(() => {});
renderInbox();
