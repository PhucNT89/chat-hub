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

module.exports = {
  RAIL_MIN_WIDTH,
  RAIL_MAX_WIDTH,
  RAIL_DEFAULT_WIDTH,
  RAIL_WIDE_WIDTH,
  TRAFFIC_LIGHTS_WIDTH,
  clampRailWidth,
  trafficLightPosition,
};
