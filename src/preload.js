const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('chatHub', {
  pingActivity: () => ipcRenderer.send('activity:ping'),
  getState: () => ipcRenderer.invoke('state:get'),
  activateAccount: (id) => ipcRenderer.invoke('account:activate', id),
  addAccount: (input) => ipcRenderer.invoke('account:add', input),
  renameAccount: (input) => ipcRenderer.invoke('account:rename', input),
  reorderAccounts: (ids) => ipcRenderer.invoke('account:reorder', ids),
  removeAccount: (id) => ipcRenderer.invoke('account:remove', id),
  reloadAccount: () => ipcRenderer.invoke('account:reload'),
  goHome: () => ipcRenderer.invoke('account:home'),
  findInPage: (input) => ipcRenderer.invoke('find:search', input),
  closeFind: () => ipcRenderer.invoke('find:close'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  updateAccountSettings: (input) => ipcRenderer.invoke('settings:update-account', input),
  getNotifications: () => ipcRenderer.invoke('notifications:get'),
  testNotification: () => ipcRenderer.invoke('notifications:test'),
  openNotificationSettings: () => ipcRenderer.invoke('notifications:open-system-settings'),
  clearNotifications: () => ipcRenderer.invoke('notifications:clear'),
  openNotification: (id) => ipcRenderer.invoke('notifications:open', id),
  markAllNotificationsRead: () => ipcRenderer.invoke('notifications:mark-all-read'),
  getPerformance: () => ipcRenderer.invoke('performance:get'),
  optimizeMemory: () => ipcRenderer.invoke('performance:optimize'),
  getDiagnostics: () => ipcRenderer.invoke('diagnostics:get'),
  showDiagnostics: () => ipcRenderer.invoke('diagnostics:show'),
  exportDiagnostics: () => ipcRenderer.invoke('diagnostics:export'),
  copyLinkLog: () => ipcRenderer.invoke('diagnostics:copy-link-log'),
  copyUiLog: () => ipcRenderer.invoke('diagnostics:copy-ui-log'),
  navigate: (input) => ipcRenderer.invoke('navigation:go', input),
  setLockPassword: (input) => ipcRenderer.invoke('lock:set-password', input),
  disableLock: (input) => ipcRenderer.invoke('lock:disable', input),
  lockNow: () => ipcRenderer.invoke('lock:now'),
  unlock: (input) => ipcRenderer.invoke('lock:unlock', input),
  unlockTouchId: () => ipcRenderer.invoke('lock:touch-id'),
  setAccountDialogOpen: (open) => ipcRenderer.invoke('account-dialog:set-open', open),
  setSettingsOpen: (open) => ipcRenderer.invoke('settings:set-open', open),
  setInboxOpen: (open) => ipcRenderer.invoke('inbox:set-open', open),
  setAccountMenuOpen: (open) => ipcRenderer.invoke('account-menu:set-open', open),
  setFindOpen: (open) => ipcRenderer.invoke('find:set-open', open),
  previewRailWidth: (width) => ipcRenderer.send('layout:preview-rail', width),
  setRailWidth: (width) => ipcRenderer.invoke('layout:set-rail', width),
  getStorage: () => ipcRenderer.invoke('storage:get'),
  openStorageFolder: () => ipcRenderer.invoke('storage:open-folder'),
  setStorageThreshold: (bytes) => ipcRenderer.invoke('storage:set-threshold', bytes),
  clearCache: (id) => ipcRenderer.invoke('storage:clear-cache', id),
  clearAccountData: (id) => ipcRenderer.invoke('storage:clear-data', id),
  onOpenSettings: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('settings:open', listener);
    return () => ipcRenderer.removeListener('settings:open', listener);
  },
  onOpenFind: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('find:open', listener);
    return () => ipcRenderer.removeListener('find:open', listener);
  },
  onStateChanged: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('state:changed', listener);
    return () => ipcRenderer.removeListener('state:changed', listener);
  },
  onInboxShown: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('inbox:shown', listener);
    return () => ipcRenderer.removeListener('inbox:shown', listener);
  },
});
