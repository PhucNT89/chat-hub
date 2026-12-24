const { accountSetting } = require('./settings');
const { platformSupportsNotifications } = require('./accounts');

// Nguyên tắc 0.7.2 (fix mất thông báo Messenger): tài khoản đang bật
// thông báo (toàn cục + riêng tài khoản) phải luôn giữ view nền sống để
// trang web còn nhận tin realtime. Tự ngủ chỉ áp dụng cho tài khoản đã
// tắt thông báo; "Tối ưu ngay" là ngoại lệ chủ động của người dùng.
function notificationsEnabledForAccount(settings, accountId, platform = '') {
  if (platform && !platformSupportsNotifications(platform)) return false;
  return Boolean(
    settings?.notifications?.enabled &&
      accountSetting(settings, accountId).notifications,
  );
}

function shouldKeepBackgroundAccountAwake(settings, account) {
  if (!account) return false;
  return Boolean(
    notificationsEnabledForAccount(settings, account.id, account.platform) ||
      accountSetting(settings, account.id).sleepExempt,
  );
}

function shouldAutoSleepAccount({ settings, account, activeAccountId, now = Date.now() }) {
  if (!account || account.id === activeAccountId) return false;
  if (settings?.performance?.mode === 'performance') return false;
  const minutes = Number(settings?.performance?.sleepAfterMinutes);
  if (!minutes) return false;
  if (shouldKeepBackgroundAccountAwake(settings, account)) return false;
  const cutoff = now - minutes * 60 * 1000;
  return (account.lastActiveAt || 0) <= cutoff;
}

// Chế độ Tiết kiệm bộ nhớ: tài khoản nền tắt thông báo không tải cho tới
// khi mở; tài khoản bật thông báo (hoặc Luôn giữ hoạt động) vẫn tải nền,
// nếu không sẽ không bao giờ nhận được tin để báo.
function shouldLoadBackgroundAccount(settings, account) {
  if (settings?.performance?.mode === 'saver') {
    return shouldKeepBackgroundAccountAwake(settings, account);
  }
  return true;
}

// backgroundThrottling=true làm Chromium giảm nhịp timer/heartbeat của
// trang nền, có thể làm Messenger chậm hoặc ngừng realtime. Tài khoản
// cần nhận tin thì tắt throttling; đánh đổi là tốn CPU/RAM nền hơn một
// chút, vẫn giữ viewport nền tối đa 800x600 để bù lại.
function backgroundThrottlingForAccount(settings, account, visible) {
  if (visible) return false;
  return !shouldKeepBackgroundAccountAwake(settings, account);
}

// Chờ một promise nhưng không quá ms: quá hạn thì trả fallback để banner
// thông báo vẫn hiện thay vì treo vô hạn khi trang nền bận/bị throttle.
function withTimeout(promise, ms, fallback = null) {
  return Promise.race([
    Promise.resolve(promise).catch(() => fallback),
    new Promise((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
}

module.exports = {
  notificationsEnabledForAccount,
  shouldKeepBackgroundAccountAwake,
  shouldAutoSleepAccount,
  shouldLoadBackgroundAccount,
  backgroundThrottlingForAccount,
  withTimeout,
};
