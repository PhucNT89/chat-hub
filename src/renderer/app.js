const accountsElement = document.querySelector('#accounts');
const summaryElement = document.querySelector('#summary');
const dialog = document.querySelector('#account-dialog');
const form = document.querySelector('#account-form');
const dialogTitle = document.querySelector('#dialog-title');
const platformField = document.querySelector('#platform-field');
const platformOptions = [...document.querySelectorAll('[data-platform-option]')];
let selectedPlatform = 'zalo';
const nameInput = document.querySelector('#account-name');
const submitButton = document.querySelector('#dialog-submit');

let state = { accounts: [], activeAccountId: null, totalUnread: 0, platform: 'darwin', modifierLabel: '⌘' };
let platformLabelsApplied = '';

// Nhãn theo hệ điều hành (0.8.3): Windows dùng Ctrl/Alt, khay hệ
// thống/thanh tác vụ, dữ liệu %APPDATA%; macOS giữ ⌘/Option, thanh
// menu/Dock. Chỉ đổi chữ hiển thị, không đổi khóa cài đặt đã lưu.
function applyPlatformLabels(platform) {
  if (!platform || platformLabelsApplied === platform) return;
  platformLabelsApplied = platform;
  document.body.classList.toggle('platform-win32', platform === 'win32');
  document.body.classList.toggle('platform-darwin', platform === 'darwin');
  if (platform === 'darwin') return;
  const replacements = [
    ['Phát triển cho MacBook bởi rYo - NTP', 'Phát triển cho Windows bởi rYo - NTP'],
    ['Dữ liệu tài khoản lưu cục bộ trên MacBook.', 'Dữ liệu tài khoản lưu cục bộ trong %APPDATA%\\Chat Hub.'],
    ['~/Library/Application Support/Chat Hub', '%APPDATA%\\Chat Hub'],
    ['dùng trên Macintosh HD', 'dùng trên ổ đĩa hệ thống'],
    ['Macintosh HD', 'Ổ đĩa hệ thống'],
    ['Hiện biểu tượng trên thanh menu', 'Hiện biểu tượng trên khay hệ thống'],
    ['Hiện số tin chưa đọc trên thanh menu', 'Hiện số tin chưa đọc trên khay hệ thống'],
    ['mở lại bằng biểu tượng thanh menu', 'mở lại bằng biểu tượng khay hệ thống'],
    ['Hiện biểu tượng trên Dock', 'Hiện biểu tượng trên thanh tác vụ'],
    ['Hiện số tin chưa đọc trên Dock', 'Hiện số tin chưa đọc trên thanh tác vụ'],
    ['kiểm tra banner trên Mac', 'kiểm tra thông báo toast trên Windows'],
    ['Cài đặt macOS', 'Cài đặt Windows'],
    ['Hiện thông báo trên Mac', 'Hiện thông báo trên Windows'],
    ['⌘', 'Ctrl+'],
    ['Option', 'Alt'],
    ['macOS', 'Windows'],
    ['MacBook', 'máy Windows'],
  ];
  const replaceText = (value) => replacements.reduce(
    (text, [from, to]) => text.split(from).join(to), value,
  );
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) node.nodeValue = replaceText(node.nodeValue);
  document.querySelectorAll('[title], [aria-label], [placeholder]').forEach((element) => {
    for (const attr of ['title', 'aria-label', 'placeholder']) {
      if (element.hasAttribute(attr)) element.setAttribute(attr, replaceText(element.getAttribute(attr)));
    }
  });
}
function modifierPrefix() {
  return state.modifierLabel || (state.platform === 'darwin' ? '⌘' : 'Ctrl+');
}
let editingAccountId = null;
let suppressAccountClickUntil = 0;
let accountListSignature = "";
let inboxVersion = "";

function selectPlatform(platform) {
  selectedPlatform = platform;
  for (const option of platformOptions) {
    const selected = option.dataset.platformOption === platform;
    option.classList.toggle('selected', selected);
    option.setAttribute('aria-checked', String(selected));
  }
}
for (const option of platformOptions) {
  option.addEventListener('click', () => selectPlatform(option.dataset.platformOption));
}
async function openAccountDialog() {
  await window.chatHub.setAccountDialogOpen(true);
  dialog.showModal();
}
dialog.addEventListener('close', () => window.chatHub.setAccountDialogOpen(false));


function openRenameDialog(account) {
  editingAccountId = account.id;
  dialogTitle.textContent = 'Đổi tên tài khoản';
  platformField.hidden = true;
  nameInput.value = account.name;
  submitButton.textContent = 'Lưu';
  openAccountDialog().then(() => nameInput.select());
}

const accountMenu = document.querySelector('#account-menu');
let accountMenuAccountId = null;
async function closeAccountMenu() {
  if (accountMenu.hidden) return;
  accountMenu.hidden = true;
  accountMenuAccountId = null;
  await window.chatHub.setAccountMenuOpen(false);
}
async function openAccountMenu(account, anchor) {
  closeInboxPanel(true);
  const index = state.accounts.findIndex((item) => item.id === account.id);
  accountMenuAccountId = account.id;
  accountMenu.replaceChildren();
  const head = document.createElement('div');
  head.className = 'account-menu-head';
  const headLogo = document.createElement('img');
  headLogo.src = `../../build/notification-icons/${account.platform}-0.8.3.png`;
  headLogo.alt = '';
  const headCopy = document.createElement('span');
  const headName = document.createElement('strong');
  headName.textContent = account.name;
  const headPlatform = document.createElement('small');
  headPlatform.textContent = account.sleeping ? `${account.platformLabel} · Đang ngủ` : account.platformLabel;
  headCopy.append(headName, headPlatform);
  head.append(headLogo, headCopy);
  accountMenu.append(head);

  const actions = [
    ['Mở tài khoản', async () => { render(await window.chatHub.activateAccount(account.id)); }],
    ['Đổi tên…', async () => { openRenameDialog(account); }],
    ['Tải lại', async () => {
      if (account.id !== state.activeAccountId) render(await window.chatHub.activateAccount(account.id));
      await window.chatHub.reloadAccount();
    }],
    ['Danh sách chat', async () => {
      if (account.id !== state.activeAccountId) render(await window.chatHub.activateAccount(account.id));
      await window.chatHub.goHome();
    }],
    ['Di chuyển lên', async () => {
      const ids = state.accounts.map((item) => item.id);
      [ids[index - 1], ids[index]] = [ids[index], ids[index - 1]];
      render(await window.chatHub.reorderAccounts(ids));
    }, index === 0],
    ['Di chuyển xuống', async () => {
      const ids = state.accounts.map((item) => item.id);
      [ids[index + 1], ids[index]] = [ids[index], ids[index + 1]];
      render(await window.chatHub.reorderAccounts(ids));
    }, index === state.accounts.length - 1],
    ['Xóa tài khoản…', async () => { render(await window.chatHub.removeAccount(account.id)); }, false, 'danger'],
  ];
  for (const [label, handler, disabled, className] of actions) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    if (className) button.className = className;
    button.disabled = Boolean(disabled);
    button.addEventListener('click', async () => {
      await closeAccountMenu();
      await handler();
    });
    accountMenu.append(button);
  }
  const rect = anchor.getBoundingClientRect();
  accountMenu.hidden = false;
  const menuHeight = accountMenu.offsetHeight;
  accountMenu.style.top = `${Math.max(12, Math.min(rect.top, window.innerHeight - menuHeight - 12))}px`;
  await window.chatHub.setAccountMenuOpen(true);
}
document.addEventListener('pointerdown', (event) => {
  if (!accountMenu.hidden && !event.target.closest('#account-menu') && !event.target.closest('.account')) {
    closeAccountMenu();
  }
});

// ===== Rail co giãn (0.7.2) =====
// Khi kéo: chỉ đổi CSS var + preview layout native (không lưu, không
// rerender danh sách). Thả chuột mới lưu một lần qua setRailWidth.
let railDragging = false;
let currentRailWidth = 83;
function applyRailWidth(width) {
  const next = Math.min(220, Math.max(83, Math.round(Number(width) || 83)));
  currentRailWidth = next;
  document.documentElement.style.setProperty('--rail-width', `${next}px`);
  document.body.classList.toggle('rail-wide', next >= 140);
  const value = document.querySelector('#rail-width-value');
  if (value) value.textContent = `Rail ${next}px`;
  const handle = document.querySelector('#rail-resize');
  if (handle) handle.setAttribute('aria-valuenow', String(next));
  return next;
}
{
  const handle = document.querySelector('#rail-resize');
  let previewFrame = 0;
  let pendingWidth = null;
  const queuePreview = (width) => {
    pendingWidth = width;
    if (previewFrame) return;
    previewFrame = requestAnimationFrame(() => {
      previewFrame = 0;
      if (pendingWidth !== null) window.chatHub.previewRailWidth(pendingWidth);
      pendingWidth = null;
    });
  };
  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    railDragging = true;
    document.body.classList.add('resizing-rail');
    handle.setPointerCapture(event.pointerId);
    const startX = event.clientX;
    const startWidth = currentRailWidth;
    let lastWidth = startWidth;
    const onMove = (moveEvent) => {
      const next = applyRailWidth(startWidth + moveEvent.clientX - startX);
      if (next !== lastWidth) { lastWidth = next; queuePreview(next); }
    };
    const onUp = async () => {
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onUp);
      if (previewFrame) cancelAnimationFrame(previewFrame);
      previewFrame = 0; pendingWidth = null;
      document.body.classList.remove('resizing-rail');
      railDragging = false;
      render(await window.chatHub.setRailWidth(lastWidth));
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onUp);
  });
  handle.addEventListener('dblclick', async (event) => {
    event.preventDefault();
    applyRailWidth(83);
    render(await window.chatHub.setRailWidth(83));
  });
  handle.addEventListener('keydown', async (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const next = applyRailWidth(currentRailWidth + (event.key === 'ArrowRight' ? 8 : -8));
    render(await window.chatHub.setRailWidth(next));
  });
}

function render(nextState) {
  state = nextState;
  applyPlatformLabels(state.platform);
  if (!railDragging && state.railWidth) applyRailWidth(state.railWidth);
  const settings = document.querySelector('#settings');
  if (settings && state.settingsOpen === false) settings.hidden = true;
  const appSettings = state.settings || {};
  document.body.classList.toggle('appearance-light', appSettings.appearance === 'light');
  document.body.classList.toggle('appearance-dark', appSettings.appearance === 'dark');
  const addressBar = document.querySelector('#address-bar');
  if (addressBar) {
    addressBar.hidden = !appSettings.showAddressBar || state.settingsOpen || state.locked;
    const addressInput = document.querySelector('#address-input');
    if (document.activeElement !== addressInput) addressInput.value = state.activeUrl || '';
document.querySelector('#nav-back').disabled = !state.canGoBack;
    document.querySelector('#nav-forward').disabled = !state.canGoForward;
  }
  const inboxBadge = document.querySelector('#inbox-badge');
  if (inboxBadge) {
    inboxBadge.hidden = !state.inboxUnread;
    inboxBadge.textContent = state.inboxUnread > 99 ? '99+' : String(state.inboxUnread || 0);
  }
  const inbox = document.querySelector('#inbox');
  if (inbox && !inbox.hidden && state.inboxVersion && state.inboxVersion !== inboxVersion) {
    inboxVersion = state.inboxVersion;
    renderInbox().catch(() => {});
  } else if (state.inboxVersion) {
    inboxVersion = state.inboxVersion;
  }
  const lockScreen = document.querySelector('#lock-screen');
  if (lockScreen) lockScreen.hidden = !state.locked;
  summaryElement.textContent = state.totalUnread
    ? `${state.accounts.length} tài khoản · ${state.totalUnread} chưa đọc`
    : `${state.accounts.length} tài khoản`;
  const nextAccountSignature = JSON.stringify([
    state.activeAccountId,
    state.accounts.map((account) => [account.id, account.name, account.platform, account.unread, account.sleeping]),
  ]);
  if (nextAccountSignature === accountListSignature) return;
  accountListSignature = nextAccountSignature;
  accountsElement.replaceChildren();

  state.accounts.forEach((account, index) => {
    const row = document.createElement('div');
    row.className = `account${account.id === state.activeAccountId ? ' active' : ''}${account.sleeping ? ' sleeping' : ''}`;
    row.title = `${account.name} — ${account.platformLabel}${account.sleeping ? ' · Đang ngủ' : ''} (${modifierPrefix()}${index + 1}) · Chuột phải để tùy chọn`;
    row.setAttribute('role', 'button');
    row.tabIndex = 0;
    row.dataset.accountId = account.id;
    row.dataset.accountName = account.name;
    row.setAttribute('aria-label', `${account.name}, ${account.platformLabel}${account.sleeping ? ', đang ngủ' : ''}. Kéo bằng chuột để đổi thứ tự, chuột phải để tùy chọn.`);

    const avatar = document.createElement('span');
    avatar.className = `avatar ${account.platform}`;
    const logo = document.createElement('img');
    logo.src = `../../build/notification-icons/${account.platform}-0.8.3.png`;
    logo.alt = '';
    avatar.append(logo);

    const srName = document.createElement('span');
    srName.className = 'account-name';
    srName.textContent = account.name;
    row.append(avatar, srName);

    if (account.sleeping) {
      const sleepDot = document.createElement('span');
      sleepDot.className = 'sleep-dot';
      sleepDot.title = 'Đang ngủ để tiết kiệm bộ nhớ';
      row.append(sleepDot);
    }
    if (account.unread > 0) {
      const badge = document.createElement('span');
      badge.className = 'badge';
      badge.textContent = account.unread > 99 ? '99+' : String(account.unread);
      row.append(badge);
    }

    row.addEventListener('click', async () => {
      if (Date.now() < suppressAccountClickUntil) return;
      render(await window.chatHub.activateAccount(account.id));
    });
    row.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      const startY = event.clientY;
      const originalOrder = [...accountsElement.querySelectorAll('.account')].map((item) => item.dataset.accountId);
      let dragging = false;

      const onMove = (moveEvent) => {
        if (!dragging && Math.abs(moveEvent.clientY - startY) < 6) return;
        if (!dragging) {
          dragging = true;
          row.classList.add('dragging');
          document.body.classList.add('reordering-accounts');
        }
        const rows = [...accountsElement.querySelectorAll('.account:not(.dragging)')];
        const nextRow = rows.find((item) => {
          const rect = item.getBoundingClientRect();
          return moveEvent.clientY < rect.top + rect.height / 2;
        });
        if (nextRow) accountsElement.insertBefore(row, nextRow);
        else accountsElement.append(row);
      };

      const onUp = async () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        if (!dragging) return;
        row.classList.remove('dragging');
        document.body.classList.remove('reordering-accounts');
        suppressAccountClickUntil = Date.now() + 250;
        const nextOrder = [...accountsElement.querySelectorAll('.account')].map((item) => item.dataset.accountId);
        if (nextOrder.join('|') !== originalOrder.join('|')) {
          render(await window.chatHub.reorderAccounts(nextOrder));
        }
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    });
    row.addEventListener('dblclick', (event) => {
      event.preventDefault();
      openRenameDialog(account);
    });
    row.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      openAccountMenu(account, row);
    });
    row.addEventListener('keydown', async (event) => {
      if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
        event.preventDefault();
        const ids = state.accounts.map((item) => item.id);
        const from = ids.indexOf(account.id);
        const to = event.key === 'ArrowUp' ? from - 1 : from + 1;
        if (to < 0 || to >= ids.length) return;
        [ids[from], ids[to]] = [ids[to], ids[from]];
        render(await window.chatHub.reorderAccounts(ids));
        document.querySelector(`.account[data-account-id="${account.id}"]`)?.focus();
      } else if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        render(await window.chatHub.activateAccount(account.id));
      }
    });

    accountsElement.append(row);
  });
}

document.querySelector('#add-account').addEventListener('click', () => {
  editingAccountId = null;
  dialogTitle.textContent = 'Thêm tài khoản';
  platformField.hidden = false;
  selectPlatform('zalo');
  nameInput.value = '';
  submitButton.textContent = 'Thêm';
  openAccountDialog().then(() => nameInput.focus());
});

form.addEventListener('submit', async (event) => {
  const submitter = event.submitter;
  if (submitter?.value === 'cancel') return;
  event.preventDefault();
  try {
    if (editingAccountId) {
      render(await window.chatHub.renameAccount({ id: editingAccountId, name: nameInput.value }));
    } else {
      render(await window.chatHub.addAccount({ platform: selectedPlatform, name: nameInput.value }));
    }
    dialog.close();
  } catch (error) {
    window.alert(error.message || 'Không thực hiện được thao tác này.');
  }
});

document.querySelector('#reload').addEventListener('click', () => window.chatHub.reloadAccount());
document.querySelector('#home').addEventListener('click', () => window.chatHub.goHome());

const findPanel = document.querySelector('#find-panel');
const findInput = document.querySelector('#find-input');
function openFind() {
  findPanel.hidden = false;
  window.chatHub.setFindOpen(true);
  findInput.focus();
  findInput.select();
}
async function closeFind() {
  findPanel.hidden = true;
  await window.chatHub.setFindOpen(false);
  await window.chatHub.closeFind();
}
window.chatHub.onOpenFind(openFind);
findInput.addEventListener('input', () => {
  window.chatHub.findInPage({ text: findInput.value, forward: true, findNext: false });
});
findInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    window.chatHub.findInPage({ text: findInput.value, forward: !event.shiftKey, findNext: true });
  } else if (event.key === 'Escape') {
    event.preventDefault();
    closeFind();
  }
});
document.querySelector('#find-next').addEventListener('click', () => {
  window.chatHub.findInPage({ text: findInput.value, forward: true, findNext: true });
});
document.querySelector('#find-prev').addEventListener('click', () => {
  window.chatHub.findInPage({ text: findInput.value, forward: false, findNext: true });
});
document.querySelector('#find-close').addEventListener('click', closeFind);

document.addEventListener('keydown', async (event) => {
  const command = navigator.platform.toLowerCase().includes('mac') ? event.metaKey : event.ctrlKey;
  if (!command) return;
  if (/^[1-9]$/.test(event.key)) {
    const account = state.accounts[Number(event.key) - 1];
    if (account) {
      event.preventDefault();
      render(await window.chatHub.activateAccount(account.id));
    }
  } else if (event.key.toLowerCase() === 'f') {
    event.preventDefault();
    openFind();
  }
});

window.chatHub.onStateChanged(render);
window.chatHub.getState().then(render);

const settingsElement = document.querySelector('#settings');
const storageAccountsElement = document.querySelector('#storage-accounts');
const storageStatusElement = document.querySelector('#storage-status');
let storageState = null;
let openStorageMenuId = null;

function setStorageStatus(message = '') {
  storageStatusElement.textContent = message;
}

function storageBar(dataBytes, cacheBytes, maxBytes) {
  const bar = document.createElement('div');
  bar.className = 'storage-bar storage-account-bar';
  const data = document.createElement('span');
  data.className = 'data-bar';
  data.style.width = `${maxBytes ? (dataBytes / maxBytes) * 100 : 0}%`;
  const cache = document.createElement('span');
  cache.className = 'cache-bar';
  cache.style.width = `${maxBytes ? (cacheBytes / maxBytes) * 100 : 0}%`;
  bar.append(data, cache);
  return bar;
}

function renderStorage(nextStorage) {
  storageState = nextStorage;
  const total = storageState.total;
  document.querySelector('#storage-total').textContent = total.totalLabel;
  document.querySelector('#storage-data-label').textContent = `Dữ liệu ${total.dataLabel}`;
  document.querySelector('#storage-cache-label').textContent = `Bộ đệm ${total.cacheLabel}`;
  document.querySelector('#storage-data-bar').style.width = total.totalBytes
    ? `${(total.dataBytes / total.totalBytes) * 100}%`
    : '0%';
  document.querySelector('#storage-cache-bar').style.width = total.totalBytes
    ? `${(total.cacheBytes / total.totalBytes) * 100}%`
    : '0%';
  const measured = new Date(storageState.measuredAt);
  document.querySelector('#storage-measured-at').textContent =
    `Đo lúc ${measured.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`;
  document.querySelector('#storage-path').textContent = storageState.userDataPath;
  document.querySelector('#cache-threshold').value = String(storageState.thresholdBytes);

  const maxBytes = Math.max(
    1,
    ...storageState.accounts.map((account) => account.totalBytes),
    storageState.app.totalBytes,
  );
  storageAccountsElement.replaceChildren();

  for (const account of storageState.accounts) {
    const row = document.createElement('div');
    row.className = 'storage-account-row';
    row.dataset.accountId = account.id;

    const avatar = document.createElement('span');
    avatar.className = `avatar ${account.platform}`;
    avatar.textContent = account.shortLabel;

    const copy = document.createElement('div');
    copy.className = 'storage-account-copy';
    const name = document.createElement('strong');
    name.textContent = account.name;
    const detail = document.createElement('span');
    detail.textContent = `${account.platformLabel} · Dữ liệu ${account.dataLabel} · Bộ đệm ${account.cacheLabel}`;
    copy.append(name, detail);

    const totalLabel = document.createElement('span');
    totalLabel.className = 'storage-account-total';
    totalLabel.textContent = account.totalLabel;

    const menuButton = document.createElement('button');
    menuButton.className = 'storage-menu-button';
    menuButton.type = 'button';
    menuButton.textContent = '…';
    menuButton.title = `Tùy chọn ${account.name}`;
    menuButton.addEventListener('click', (event) => {
      event.stopPropagation();
      openStorageMenuId = openStorageMenuId === account.id ? null : account.id;
      renderStorage(storageState);
    });

    row.append(avatar, copy, storageBar(account.dataBytes, account.cacheBytes, maxBytes), totalLabel, menuButton);

    if (openStorageMenuId === account.id) {
      const menu = document.createElement('div');
      menu.className = 'storage-menu';
      const actions = [
        ['Mở tài khoản', async () => {
          openStorageMenuId = null;
          settingsElement.hidden = true;
          render(await window.chatHub.activateAccount(account.id));
        }],
        ['Xóa bộ đệm', async () => {
          openStorageMenuId = null;
          setStorageStatus(`Đang xóa bộ đệm ${account.name}…`);
          const result = await window.chatHub.clearCache(account.id);
          renderStorage(result.storage);
          setStorageStatus(`Đã xóa bộ đệm của ${account.name}.`);
        }],
        ['Xóa dữ liệu…', async () => {
          openStorageMenuId = null;
          const result = await window.chatHub.clearAccountData(account.id);
          renderStorage(result.storage);
          if (result.cleared.length) setStorageStatus(`Đã xóa dữ liệu của ${account.name}.`);
        }, 'danger'],
        ['Xóa tài khoản…', async () => {
          openStorageMenuId = null;
          render(await window.chatHub.removeAccount(account.id));
          renderStorage(await window.chatHub.getStorage());
        }, 'danger'],
      ];
      for (const [label, handler, className] of actions) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        if (className) button.className = className;
        button.addEventListener('click', handler);
        menu.append(button);
      }
      row.append(menu);
    }

    storageAccountsElement.append(row);
  }

  const appRow = document.createElement('div');
  appRow.className = 'storage-account-row';
  const appAvatar = document.createElement('span');
  appAvatar.className = 'avatar';
  appAvatar.style.background = '#ffffff';
  const appLogo = document.createElement('img');
  appLogo.src = '../../build/app-logo-0.8.3.png';
  appLogo.alt = 'Logo Chat Hub';
  appLogo.className = 'storage-app-logo';
  appAvatar.append(appLogo);
  const appCopy = document.createElement('div');
  appCopy.className = 'storage-account-copy';
  const appName = document.createElement('strong');
  appName.textContent = 'Chat Hub';
  const appDetail = document.createElement('span');
  appDetail.textContent = 'Cài đặt, danh sách tài khoản và dữ liệu ứng dụng · luôn ở ổ máy';
  appCopy.append(appName, appDetail);
  const appTotal = document.createElement('span');
  appTotal.className = 'storage-account-total';
  appTotal.textContent = storageState.app.totalLabel;
  const spacer = document.createElement('span');
  spacer.className = 'storage-menu-button';
  appRow.append(
    appAvatar,
    appCopy,
    storageBar(storageState.app.dataBytes, storageState.app.cacheBytes, maxBytes),
    appTotal,
    spacer,
  );
  storageAccountsElement.append(appRow);
}

async function refreshStorage(message = '') {
  setStorageStatus('Đang đo dung lượng…');
  renderStorage(await window.chatHub.getStorage());
  setStorageStatus(message);
}

function selectSettingsSection(sectionName) {
  document.querySelectorAll('[data-settings-section]').forEach((item) => {
    item.classList.toggle('active', item.dataset.settingsSection === sectionName);
  });
  for (const section of ['general', 'accounts', 'storage', 'notifications', 'focus', 'shortcuts', 'privacy', 'lock', 'license', 'about']) {
    document.querySelector(`#settings-${section}`).hidden = section !== sectionName;
  }
}

async function openSettings() {
  closeInboxPanel(true);
  await closeAccountMenu();
  selectSettingsSection('general');
  settingsElement.hidden = false;
  await window.chatHub.setInboxOpen(false);
  await window.chatHub.setSettingsOpen(true);
  await refreshAllSettings();
}

async function closeSettings() {
  openStorageMenuId = null;
  settingsElement.hidden = true;
  render(await window.chatHub.setSettingsOpen(false));
}

document.querySelector('#open-settings').addEventListener('click', openSettings);
document.querySelector('#close-settings').addEventListener('click', closeSettings);
window.chatHub.onOpenSettings(openSettings);
document.querySelector('#remeasure').addEventListener('click', () => refreshStorage('Đã đo lại dung lượng.'));
document.querySelector('#open-storage-folder').addEventListener('click', async () => {
  const result = await window.chatHub.openStorageFolder();
  if (!result.ok) setStorageStatus(`Không mở được thư mục: ${result.error}`);
});
document.querySelector('#cache-threshold').addEventListener('change', async (event) => {
  setStorageStatus('Đang áp dụng ngưỡng tự xóa bộ đệm…');
  const result = await window.chatHub.setStorageThreshold(Number(event.target.value));
  renderStorage(result.storage);
  setStorageStatus(result.cleared.length
    ? `Đã tự xóa bộ đệm của: ${result.cleared.join(', ')}.`
    : 'Đã lưu ngưỡng tự xóa bộ đệm.');
});
document.querySelector('#clear-all-cache').addEventListener('click', async () => {
  const result = await window.chatHub.clearCache('all');
  renderStorage(result.storage);
  if (result.cleared.length) setStorageStatus('Đã xóa bộ đệm của mọi tài khoản.');
});
document.querySelectorAll('[data-settings-section]').forEach((button) => {
  button.addEventListener('click', () => {
    selectSettingsSection(button.dataset.settingsSection);
    refreshSettingsSection(button.dataset.settingsSection).catch(() => {});
  });
});
settingsElement.addEventListener('click', (event) => {
  if (openStorageMenuId && !event.target.closest('.storage-menu')) {
    openStorageMenuId = null;
    if (storageState) renderStorage(storageState);
  }
});
document.addEventListener('keydown', (event) => {
  const command = navigator.platform.toLowerCase().includes('mac') ? event.metaKey : event.ctrlKey;
  if (event.key === 'Escape' && !accountMenu.hidden) {
    event.preventDefault();
    closeAccountMenu();
  } else if (event.key === 'Escape' && !document.querySelector('#inbox').hidden && settingsElement.hidden) {
    event.preventDefault();
    closeInboxPanel();
  } else if (command && event.key === ',') {
    event.preventDefault();
    openSettings();
  } else if (event.key === 'Escape' && !settingsElement.hidden && !recordingShortcut) {
    event.preventDefault();
    closeSettings();
  }
});

let settingsMeta = { notificationSupported: false, touchIdAvailable: false, version: '', platform: 'darwin', osLabel: 'macOS' };

function currentSettings() {
  return state.settings || {};
}

async function updateSettings(patch) {
  render(await window.chatHub.updateSettings(patch));
  syncSettingsControls();
}

function renderNotificationDiagnostics(diagnostics) {
  const diagnosticsElement = document.querySelector('#notification-diagnostics');
  if (diagnosticsElement) {
    const rows = (diagnostics || []).map((entry) => {
      const poll = entry.lastPollAt
        ? `kiểm tra lúc ${new Date(entry.lastPollAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
        : 'chưa kiểm tra';
      const unread = entry.unreadDomCount == null ? 'chưa rõ số chưa đọc' : `${entry.unreadDomCount} chưa đọc trong danh sách`;
      const viewState = entry.sleeping ? 'đang ngủ' : entry.loaded ? `trang ${entry.visibilityState || (entry.viewVisible ? 'visible' : 'hidden')}` : 'chưa tải';
      const last = entry.lastNotificationAt
        ? `báo gần nhất ${new Date(entry.lastNotificationAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} (${entry.lastNotificationSource})`
        : 'chưa báo lần nào';
      const duplicates = entry.duplicateSuppressed ? `, đã chặn trùng ${entry.duplicateSuppressed}` : '';
      const circuit = entry.circuitBlocked ? `, cầu dao chặn ${entry.circuitBlocked}` : '';
      return `${entry.accountName} (${entry.platformLabel}): ${entry.notificationsEnabled ? 'bật thông báo' : 'tắt thông báo'}, ${viewState}, ${poll}, ${unread}, ${last}${duplicates}${circuit}`;
    });
    diagnosticsElement.textContent = rows.length ? rows.join(' · ') : 'Chưa có dữ liệu chẩn đoán.';
  }
}

function syncExternalLinkOptions() {
  const select = document.querySelector('[data-setting="externalLinks"]');
  if (!select) return;
  const browsers = state.browsers || [];
  const installed = new Map(browsers.map((browser) => [browser.id, browser]));
  const choices = [
    ['browser', 'Trình duyệt mặc định', true],
    ['chrome', 'Google Chrome', installed.get('chrome')?.installed],
    ['coccoc', 'Cốc Cốc', installed.get('coccoc')?.installed],
    ['edge', 'Microsoft Edge', installed.get('edge')?.installed],
    ['app', 'Trong Chat Hub', true],
  ];
  const signature = choices.map(([value, , ok]) => `${value}:${ok ? 1 : 0}`).join('|');
  if (select.dataset.signature !== signature) {
    select.dataset.signature = signature;
    select.replaceChildren(...choices.map(([value, label, ok]) => {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = ok ? label : `${label} — Chưa cài`;
      option.disabled = !ok;
      return option;
    }));
  }
}

function syncSettingsControls() {
  const settings = currentSettings();
  syncExternalLinkOptions();
  document.querySelectorAll('[data-setting]').forEach((control) => {
    const key = control.dataset.setting;
    if (control.type === 'checkbox') control.checked = Boolean(settings[key]);
    else control.value = settings[key] ?? '';
  });
  document.querySelectorAll('[data-notification-setting]').forEach((control) => {
    control.checked = Boolean(settings.notifications?.[control.dataset.notificationSetting]);
  });
  document.querySelectorAll('[data-privacy-setting]').forEach((control) => {
    control.checked = Boolean(settings.privacy?.[control.dataset.privacySetting]);
  });
  document.querySelector('#performance-mode').value = settings.performance?.mode || 'balanced';
  document.querySelector('#sleep-after').value = String(settings.performance?.sleepAfterMinutes ?? 30);
  document.querySelector('#notification-retention').value = String(settings.notifications?.retentionDays || 30);
  const focusExpired = settings.focus?.enabled && settings.focus?.until && settings.focus.until <= Date.now();
  document.querySelector('#focus-enabled').checked = Boolean(settings.focus?.enabled && !focusExpired);
  const focusUntil = settings.focus?.until || 0;
  document.querySelector('#focus-status').textContent = settings.focus?.enabled && !focusExpired
    ? (focusUntil > Date.now()
      ? `Đang tạm tắt thông báo đến ${new Date(focusUntil).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}.`
      : 'Đang tạm tắt thông báo đến khi anh bật lại.')
    : 'Đang nhận thông báo bình thường.';
  renderNotificationDiagnostics(state.notificationDiagnostics);
  document.querySelector('#notification-supported').textContent = settingsMeta.notificationSupported
    ? 'Đã cho phép'
    : 'Không khả dụng';
  document.querySelector('#app-version').textContent = settingsMeta.version || '—';
  document.querySelector('#about-version').textContent = settingsMeta.version || '—';
  document.querySelector('#record-shortcut').textContent = settings.globalShortcut
    ? settings.globalShortcut.replace('CommandOrControl', state.platform === 'darwin' ? '⌘' : 'Ctrl')
    : 'Ghi phím tắt';
  document.querySelector('#lock-status').textContent = settings.lock?.enabled
    ? 'Đã bật khóa app.'
    : 'Chưa bật khóa app.';
  document.querySelector('#auto-lock').value = String(settings.lock?.autoLockMinutes || 0);
  document.querySelector('#auto-lock').disabled = !settings.lock?.enabled;
  document.querySelector('#lock-now').disabled = !settings.lock?.enabled;
  document.querySelector('#current-lock-password').hidden = !settings.lock?.enabled;
  document.querySelector('#disable-lock-password').disabled = !settings.lock?.enabled;
  document.querySelector('#disable-lock').disabled = !settings.lock?.enabled;
  document.querySelector('#unlock-touch-id').hidden = !settingsMeta.touchIdAvailable;
  renderAccountSettings();
}

function renderAccountSettings() {
  const list = document.querySelector('#account-settings-list');
  if (!list) return;
  list.replaceChildren();

  const groups = [
    {
      title: 'Thông báo',
      description: 'Cách tài khoản này báo tin mới.',
      fields: [
        ['notifications', 'Nhận thông báo', `Hiện thông báo trên ${settingsMeta.osLabel || 'máy'} khi có tin mới và giữ tài khoản hoạt động nền để nhận tin.`],
        ['showContent', 'Hiện nội dung', 'Tắt thì chỉ hiện “Tin nhắn mới”.'],
      ],
    },
    {
      title: 'Riêng tư',
      description: 'Giảm theo dõi và nội dung quảng cáo.',
      fields: [
        ['blockTrackers', 'Chặn theo dõi', 'Chặn các tên miền theo dõi đã biết.'],
        ['hideSponsored', 'Ẩn quảng cáo', 'Ẩn bài tài trợ khi trang hỗ trợ.'],
      ],
    },
    {
      title: 'Hiệu năng',
      description: 'Cân bằng giữa nhận tin ngay và tiết kiệm RAM.',
      wide: true,
      fields: [
        ['sleepExempt', 'Luôn giữ hoạt động', 'Giữ hoạt động ngay cả khi tắt thông báo hoặc bấm Tối ưu ngay; tốn RAM hơn.'],
      ],
    },
  ];

  for (const account of state.accounts) {
    const card = document.createElement('section');
    card.className = 'account-setting-card';

    const head = document.createElement('div');
    head.className = 'account-setting-head';

    const avatar = document.createElement('span');
    avatar.className = `account-platform-logo ${account.platform}`;
    const logo = document.createElement('img');
    logo.src = `../../build/notification-icons/${account.platform}-0.8.3.png`;
    logo.alt = `Logo ${account.platformLabel}`;
    avatar.append(logo);

    const copy = document.createElement('div');
    copy.className = 'account-setting-copy';
    const name = document.createElement('strong');
    name.textContent = account.name;
    const detail = document.createElement('span');
    detail.textContent = account.platformLabel;
    copy.append(name, detail);

    const status = document.createElement('span');
    status.className = `account-status${account.sleeping ? ' sleeping' : ''}`;
    status.textContent = account.id === state.activeAccountId
      ? 'Đang mở'
      : account.sleeping ? 'Đang ngủ' : 'Sẵn sàng';

    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'setting-button account-open-button';
    open.textContent = account.id === state.activeAccountId ? 'Đang xem' : 'Mở tài khoản';
    open.disabled = account.id === state.activeAccountId;
    open.addEventListener('click', async () => {
      settingsElement.hidden = true;
      render(await window.chatHub.activateAccount(account.id));
    });
    head.append(avatar, copy, status, open);

    const groupGrid = document.createElement('div');
    groupGrid.className = 'account-setting-groups';

    for (const group of groups) {
      const groupElement = document.createElement('div');
      groupElement.className = `account-setting-group${group.wide ? ' wide' : ''}`;
      const groupHead = document.createElement('div');
      groupHead.className = 'account-setting-group-head';
      const groupTitle = document.createElement('h3');
      groupTitle.textContent = group.title;
      const groupDescription = document.createElement('p');
      groupDescription.textContent = group.description;
      groupHead.append(groupTitle, groupDescription);
      groupElement.append(groupHead);

      for (const [key, label, description] of group.fields) {
        const wrapper = document.createElement('label');
        wrapper.className = 'account-setting-option';
        const text = document.createElement('span');
        text.className = 'account-setting-option-copy';
        const optionTitle = document.createElement('strong');
        optionTitle.textContent = label;
        const optionDescription = document.createElement('small');
        optionDescription.textContent = description;
        text.append(optionTitle, optionDescription);

        const input = document.createElement('input');
        input.type = 'checkbox';
        input.className = 'switch';
        const globalValue = key === 'blockTrackers'
          ? currentSettings().privacy?.blockTrackers
          : key === 'hideSponsored'
            ? currentSettings().privacy?.hideSponsored
            : false;
        input.checked = Boolean(account.settings?.[key] ?? globalValue);
        input.dataset.accountSetting = key;
        input.setAttribute('aria-label', `${label} cho ${account.name}`);
        input.addEventListener('change', async () => {
          render(await window.chatHub.updateAccountSettings({
            id: account.id,
            patch: { [key]: input.checked },
          }));
          syncSettingsControls();
        });
        wrapper.append(text, input);
        groupElement.append(wrapper);
      }
      groupGrid.append(groupElement);
    }

    card.append(head, groupGrid);
    list.append(card);
  }
}

async function refreshPerformance() {
  const performance = await window.chatHub.getPerformance();
  document.querySelector('#performance-detail').textContent =
    `${performance.memoryLabel} · ${performance.processCount} tiến trình · ${performance.loadedAccounts} tài khoản đang tải · ${performance.sleepingAccounts} đang ngủ`;
}

async function refreshNotificationSummary() {
  const freshState = await window.chatHub.getState();
  renderNotificationDiagnostics(freshState.notificationDiagnostics);
  const summary = await window.chatHub.getNotifications();
  document.querySelector('#notification-storage-summary').textContent =
    `Đang lưu ${summary.count} thông báo và ${summary.avatarCount} ảnh đại diện`;
  document.querySelector('#notification-storage-detail').textContent = `${summary.totalLabel} trên máy này`;
}

async function refreshDiagnostics() {
  const diagnostics = await window.chatHub.getDiagnostics();
  document.querySelector('#diagnostics-size').textContent = diagnostics.logLabel;
}

async function refreshSettingsSection(section) {
  if (section === 'storage') await refreshStorage();
  else if (section === 'general') await refreshPerformance();
  else if (section === 'notifications') await refreshNotificationSummary();
  else if (section === 'privacy') await refreshDiagnostics();
}
async function refreshAllSettings() {
  settingsMeta = await window.chatHub.getSettings();
  syncSettingsControls();
  const activeSection = document.querySelector('[data-settings-section].active')?.dataset.settingsSection || 'general';
  await refreshSettingsSection(activeSection);
}

document.querySelectorAll('[data-setting]').forEach((control) => {
  control.addEventListener('change', () => {
    const value = control.type === 'checkbox' ? control.checked : control.value;
    updateSettings({ [control.dataset.setting]: value });
  });
});
document.querySelectorAll('[data-notification-setting]').forEach((control) => {
  control.addEventListener('change', () => {
    updateSettings({
      notifications: {
        ...currentSettings().notifications,
        [control.dataset.notificationSetting]: control.checked,
      },
    }).then(refreshNotificationSummary);
  });
});
document.querySelectorAll('[data-privacy-setting]').forEach((control) => {
  control.addEventListener('change', () => {
    updateSettings({
      privacy: {
        ...currentSettings().privacy,
        [control.dataset.privacySetting]: control.checked,
      },
    });
  });
});
document.querySelector('#performance-mode').addEventListener('change', (event) => {
  updateSettings({
    performance: { ...currentSettings().performance, mode: event.target.value },
  }).then(refreshPerformance);
});
document.querySelector('#sleep-after').addEventListener('change', (event) => {
  updateSettings({
    performance: { ...currentSettings().performance, sleepAfterMinutes: Number(event.target.value) },
  });
});
document.querySelector('#notification-retention').addEventListener('change', (event) => {
  updateSettings({
    notifications: { ...currentSettings().notifications, retentionDays: Number(event.target.value) },
  }).then(refreshNotificationSummary);
});
document.querySelector('#optimize-memory').addEventListener('click', async () => {
  const result = await window.chatHub.optimizeMemory();
  await refreshPerformance();
  document.querySelector('#performance-detail').textContent += ` · Đã cho ngủ ${result.slept} tài khoản nền; tài khoản đang ngủ sẽ không báo tin cho tới khi mở lại`;
});
    document.querySelector('#test-notification').addEventListener('click', async () => {
  const result = await window.chatHub.testNotification();
  const osName = settingsMeta.osLabel || (state.platform === 'win32' ? 'Windows' : 'macOS');
  document.querySelector('#notification-test-status').textContent = result.ok
    ? `${osName} đã nhận thông báo thử${result.historyCount === null || result.historyCount === undefined ? '' : `; Trung tâm thông báo đang có ${result.historyCount} mục của Chat Hub`}.`
    : `${osName} từ chối thông báo (${result.error || 'không rõ lỗi'}). Kiểm tra Cài đặt ${osName} → Thông báo → Chat Hub, bật Cho phép thông báo và tắt Không làm phiền/Tập trung.`;
});
document.querySelector('#open-notification-settings').addEventListener('click', () => window.chatHub.openNotificationSettings());
document.querySelector('#clear-notifications').addEventListener('click', async () => {
  await window.chatHub.clearNotifications();
  await refreshNotificationSummary();
});
document.querySelector('#focus-enabled').addEventListener('change', async (event) => {
  const minutes = Number(document.querySelector('#focus-duration').value);
  await updateSettings({
    focus: {
      enabled: event.target.checked,
      until: event.target.checked && minutes ? Date.now() + minutes * 60 * 1000 : 0,
    },
  });
});
document.querySelector('#focus-duration').addEventListener('change', async (event) => {
  if (!currentSettings().focus?.enabled) return;
  const minutes = Number(event.target.value);
  await updateSettings({
    focus: { enabled: true, until: minutes ? Date.now() + minutes * 60 * 1000 : 0 },
  });
});
document.querySelector('#copy-link-log')?.addEventListener('click', async () => {
  const result = await window.chatHub.copyLinkLog();
  document.querySelector('#copy-link-log-result').textContent = `Đã sao chép ${result.copied} quyết định gần nhất.`;
});
document.querySelector('#show-diagnostics').addEventListener('click', () => window.chatHub.showDiagnostics());
document.querySelector('#export-diagnostics').addEventListener('click', async () => {
  await window.chatHub.exportDiagnostics();
  await refreshDiagnostics();
});

let recordingShortcut = false;
document.querySelector('#record-shortcut').addEventListener('click', (event) => {
  recordingShortcut = true;
  event.currentTarget.textContent = 'Bấm tổ hợp phím…';
});
document.addEventListener('keydown', async (event) => {
  if (!recordingShortcut) return;
  event.preventDefault();
  if (event.key === 'Escape') {
    recordingShortcut = false;
    syncSettingsControls();
    return;
  }
  if (['Meta', 'Control', 'Alt', 'Shift'].includes(event.key)) return;
  if (!event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) {
    document.querySelector('#record-shortcut').textContent = `Cần thêm ${modifierPrefix()} / ${state.platform === 'darwin' ? 'Option' : 'Alt'} / Shift…`;
    return;
  }
  const parts = [];
  if (event.metaKey || event.ctrlKey) parts.push('CommandOrControl');
  if (event.altKey) parts.push('Alt');
  if (event.shiftKey) parts.push('Shift');
  parts.push(event.key.length === 1 ? event.key.toUpperCase() : event.key);
  recordingShortcut = false;
  try {
    await updateSettings({ globalShortcut: parts.join('+') });
  } catch (error) {
    document.querySelector('#record-shortcut').textContent = error.message;
    setTimeout(syncSettingsControls, 2200);
  }
});

async function renderInbox() {
  const summary = await window.chatHub.getNotifications();
  const list = document.querySelector('#inbox-list');
  list.replaceChildren();
  if (!summary.items.length) {
    const empty = document.createElement('div');
    empty.className = 'inbox-empty';
    empty.textContent = 'Chưa có thông báo nào.';
    list.append(empty);
    return;
  }
  for (const item of summary.items) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `inbox-item${item.read ? '' : ' unread'}`;
    const heading = document.createElement('span');
    heading.className = 'inbox-heading';
    const logo = document.createElement('img');
    logo.className = 'inbox-platform-logo';
    logo.src = `../../build/notification-icons/${item.platform}-0.8.3.png`;
    logo.alt = item.platform;
    const title = document.createElement('strong');
    title.textContent = `${item.accountName} · ${item.title}`;
    heading.append(logo, title);
    const body = document.createElement('span');
    body.textContent = item.body || 'Tin nhắn mới';
    const time = document.createElement('small');
    time.textContent = new Date(item.createdAt).toLocaleString('vi-VN');
    button.append(heading, body, time);
    if (item.needsReply) {
      const label = document.createElement('span');
      label.className = 'reply-label';
      label.textContent = 'Cần trả lời';
      button.append(label);
    }
    button.addEventListener('click', async () => {
      closeInboxPanel(true);
      render(await window.chatHub.openNotification(item.id));
    });
    list.append(button);
  }
}
let inboxCloseTimer = 0;
async function openInboxPanel() {
  const inbox = document.querySelector('#inbox');
  clearTimeout(inboxCloseTimer);
  await closeAccountMenu();
  inbox.hidden = false;
  requestAnimationFrame(() => inbox.classList.add('open'));
  document.querySelector('#open-inbox').setAttribute('aria-expanded', 'true');
  await window.chatHub.setInboxOpen(true);
  await renderInbox();
}
function closeInboxPanel(immediate = false) {
  const inbox = document.querySelector('#inbox');
  if (inbox.hidden) return;
  document.querySelector('#open-inbox').setAttribute('aria-expanded', 'false');
  if (immediate) {
    clearTimeout(inboxCloseTimer);
    inbox.classList.remove('open');
    inbox.hidden = true;
    window.chatHub.setInboxOpen(false);
    return;
  }
  inbox.classList.remove('open');
  clearTimeout(inboxCloseTimer);
  inboxCloseTimer = setTimeout(async () => {
    inbox.hidden = true;
    await window.chatHub.setInboxOpen(false);
  }, 190);
}
document.querySelector('#open-inbox').addEventListener('click', async () => {
  const inbox = document.querySelector('#inbox');
  if (inbox.hidden || !inbox.classList.contains('open')) await openInboxPanel();
  else closeInboxPanel();
});
document.querySelector('#close-inbox').addEventListener('click', () => closeInboxPanel());
document.querySelector('#mark-all-read').addEventListener('click', async () => {
  render(await window.chatHub.markAllNotificationsRead());
  await renderInbox();
});

document.querySelector('#nav-back').addEventListener('click', () => window.chatHub.navigate({ action: 'back' }));
document.querySelector('#nav-forward').addEventListener('click', () => window.chatHub.navigate({ action: 'forward' }));
document.querySelector('#nav-reload').addEventListener('click', () => window.chatHub.navigate({ action: 'reload' }));
document.querySelector('#nav-home').addEventListener('click', () => window.chatHub.navigate({ action: 'home' }));
document.querySelector('#address-input').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    window.chatHub.navigate({ action: 'url', url: event.currentTarget.value });
    event.currentTarget.blur();
  }
});

document.querySelector('#set-lock-password').addEventListener('click', async () => {
  const input = document.querySelector('#lock-password');
  try {
    render(await window.chatHub.setLockPassword({ password: input.value, currentPassword: document.querySelector('#current-lock-password').value }));
    input.value = '';
    document.querySelector('#current-lock-password').value = '';
    document.querySelector('#lock-message').textContent = 'Đã bật khóa app.';
    syncSettingsControls();
  } catch (error) {
    document.querySelector('#lock-message').textContent = error.message;
  }
});
document.querySelector('#disable-lock').addEventListener('click', async () => {
  const input = document.querySelector('#disable-lock-password');
  try {
    render(await window.chatHub.disableLock({ password: input.value }));
    input.value = '';
    document.querySelector('#lock-message').textContent = 'Đã tắt khóa app.';
    syncSettingsControls();
  } catch (error) {
    document.querySelector('#lock-message').textContent = error.message;
  }
});
document.querySelector('#auto-lock').addEventListener('change', (event) => {
  updateSettings({
    lock: { ...currentSettings().lock, autoLockMinutes: Number(event.target.value) },
  });
});
document.querySelector('#lock-now').addEventListener('click', async () => {
  render(await window.chatHub.lockNow());
});
async function unlock() {
  const input = document.querySelector('#unlock-password');
  try {
    render(await window.chatHub.unlock({ password: input.value }));
    input.value = '';
    document.querySelector('#unlock-message').textContent = '';
  } catch (error) {
    document.querySelector('#unlock-message').textContent = error.message;
  }
}
document.querySelector('#unlock').addEventListener('click', unlock);
document.querySelector('#unlock-password').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') unlock();
});
document.querySelector('#unlock-touch-id').addEventListener('click', async () => {
  try {
    render(await window.chatHub.unlockTouchId());
  } catch (error) {
    document.querySelector('#unlock-message').textContent = error.message;
  }
});


let lastActivityPing = 0;
for (const eventName of ['pointerdown', 'keydown', 'wheel']) {
  document.addEventListener(eventName, () => {
    const now = Date.now();
    if (now - lastActivityPing < 30000) return;
    lastActivityPing = now;
    window.chatHub.pingActivity();
  }, { passive: true });
}
