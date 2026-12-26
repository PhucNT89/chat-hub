// Bố cục rail trái (0.7.2): rail co giãn 83–220px, mặc định 83px
// (anh chốt rail phải từ 83px mới vừa).
// Cụm 3 nút macOS (traffic lights) rộng khoảng 52px (3 nút 12px +
// 2 khoảng 8px). Ở rail hẹp, căn giữa cụm nút trong rail để nút xanh
// không tràn qua mép phải như bản 0.7.0 (x=16 trên rail 64px);
// rail rộng dần thì x tiến về lề chuẩn 16px của macOS rồi giữ nguyên.
const RAIL_MIN_WIDTH = 83;
const RAIL_MAX_WIDTH = 220;
const RAIL_DEFAULT_WIDTH = 83;
const RAIL_WIDE_WIDTH = 140;
const TRAFFIC_LIGHTS_WIDTH = 52;
const TRAFFIC_LIGHTS_Y = 16;

function clampRailWidth(value) {
  const width = Math.round(Number(value));
  if (!Number.isFinite(width)) return RAIL_DEFAULT_WIDTH;
  return Math.min(RAIL_MAX_WIDTH, Math.max(RAIL_MIN_WIDTH, width));
}

function trafficLightPosition(railWidth) {
  const width = clampRailWidth(railWidth);
  const centered = (width - TRAFFIC_LIGHTS_WIDTH) / 2;
  const x = Math.round(Math.min(16, Math.max(2, centered)));
  return { x, y: TRAFFIC_LIGHTS_Y };
}

// Layout native views (Chat Hub 0.9.1): chỉ view đang xem được
// gắn trực tiếp vào contentView trong vùng chat. Mọi view nền nằm trong
// một View container riêng bị đặt hoàn toàn bên trái cửa sổ; container
// là lớp cắt (clip) của Chromium Views nên frame cũ/clamp tọa độ âm của
// một view nền không thể vẽ vào rail/Settings. View nền vẫn attached và
// setVisible(true) khi bật thông báo để visibilityState='visible'.
// Viewport nền giữ 800x600 như trước.
const BACKGROUND_VIEW_WIDTH = 800;
const BACKGROUND_VIEW_HEIGHT = 600;
const BACKGROUND_OFFSCREEN_GAP = 32;

function computeViewLayout({
  contentWidth,
  contentHeight,
  railWidth,
  top = 0,
  panelOffset = 0,
  findOffset = 0,
} = {}) {
  const width = Math.max(0, Math.round(Number(contentWidth) || 0));
  const height = Math.max(0, Math.round(Number(contentHeight) || 0));
  const left = clampRailWidth(railWidth);
  const safeTop = Math.max(0, Math.round(Number(top) || 0));
  const safePanel = Math.max(0, Math.round(Number(panelOffset) || 0));
  const safeFind = Math.max(0, Math.round(Number(findOffset) || 0));
  const chatWidth = Math.max(320, width - left - safePanel);
  const chatHeight = Math.max(240, height - safeTop - safeFind);
  return {
    activeBounds: {
      x: left + safePanel,
      y: safeTop + safeFind,
      width: chatWidth,
      height: chatHeight,
    },
    backgroundBounds: {
      x: -(BACKGROUND_VIEW_WIDTH + BACKGROUND_OFFSCREEN_GAP),
      y: 0,
      width: BACKGROUND_VIEW_WIDTH,
      height: BACKGROUND_VIEW_HEIGHT,
    },
    backgroundLocalBounds: {
      x: 0,
      y: 0,
      width: BACKGROUND_VIEW_WIDTH,
      height: BACKGROUND_VIEW_HEIGHT,
    },
  };
}

function boundsIntersectWindow(bounds, contentWidth, contentHeight) {
  if (!bounds) return false;
  return bounds.x < contentWidth && bounds.y < contentHeight &&
    bounds.x + bounds.width > 0 && bounds.y + bounds.height > 0;
}

module.exports = {
  RAIL_MIN_WIDTH,
  RAIL_MAX_WIDTH,
  RAIL_DEFAULT_WIDTH,
  RAIL_WIDE_WIDTH,
  TRAFFIC_LIGHTS_WIDTH,
  BACKGROUND_VIEW_WIDTH,
  BACKGROUND_VIEW_HEIGHT,
  BACKGROUND_OFFSCREEN_GAP,
  clampRailWidth,
  trafficLightPosition,
  computeViewLayout,
  boundsIntersectWindow,
  accountViewVisibility,
  shouldDeferBackgroundWake,
  desiredAccountLayer,
  absoluteViewBounds,
  nativeTransitionNeedsHide,
};

// Settings/dialog/khóa mở: mọi account view phải native hidden, không
// chỉ bounds ngoài cửa sổ. Log máy thật 0.9.0 cho thấy bounds x=-832
// nhưng compositor vẫn giữ frame cũ phủ Settings sau reattach; ẩn cứng
// + hoãn wake/reattach nền tới khi đóng overlay mới cắt được frame đó.
function accountViewVisibility({ overlayOpen = false, windowVisible = true, keepVisible = false } = {}) {
  return Boolean(windowVisible && !overlayOpen && keepVisible);
}
function shouldDeferBackgroundWake({ overlayOpen = false, isActive = false } = {}) {
  return Boolean(overlayOpen && !isActive);
}

// Chỉ active ngoài overlay mới ở lớp content; nền và mọi view khi
// Settings/dialog/khóa mở đều ở container bị cắt ngoài cửa sổ.
function desiredAccountLayer({ isActive = false, overlayOpen = false } = {}) {
  return isActive && !overlayOpen ? 'content' : 'background-container';
}
function absoluteViewBounds(parentBounds, bounds) {
  if (!bounds) return null;
  const parent = parentBounds || { x: 0, y: 0 };
  return { x: parent.x + bounds.x, y: parent.y + bounds.y, width: bounds.width, height: bounds.height };
}
// Đổi parent hoặc đổi trạng thái giao/không giao cửa sổ phải ẩn trước
// khi di chuyển: di chuyển/reattach một WebContentsView đang visible là
// đường tạo frame compositor cũ ở vị trí trước (Telegram cột trái 0.9.0).
// Resize active vẫn giao cửa sổ thì cập nhật tại chỗ, không nháy.
function nativeTransitionNeedsHide({ parentChanged = false, wasIntersecting = false, willIntersect = false, force = false } = {}) {
  return Boolean(force || parentChanged || wasIntersecting !== willIntersect);
}
