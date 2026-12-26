const test = require('node:test');
const assert = require('node:assert/strict');
const {
  clampRailWidth,
  trafficLightPosition,
  RAIL_MIN_WIDTH,
  RAIL_DEFAULT_WIDTH,
  TRAFFIC_LIGHTS_WIDTH,
  BACKGROUND_VIEW_WIDTH,
  BACKGROUND_VIEW_HEIGHT,
  BACKGROUND_OFFSCREEN_GAP,
  computeViewLayout,
  boundsIntersectWindow,
  accountViewVisibility,
  shouldDeferBackgroundWake,
  desiredAccountLayer,
  absoluteViewBounds,
  nativeTransitionNeedsHide,
} = require('../src/layout');
const { mergeSettings } = require('../src/settings');

test('độ rộng rail bị giới hạn 83–220px, mặc định 83px (0.7.2)', () => {
  assert.equal(RAIL_MIN_WIDTH, 83);
  assert.equal(RAIL_DEFAULT_WIDTH, 83);
  assert.equal(clampRailWidth(10), 83);
  assert.equal(clampRailWidth(64), 83);
  assert.equal(clampRailWidth(83), 83);
  assert.equal(clampRailWidth(999), 220);
  assert.equal(clampRailWidth('không phải số'), 83);
  assert.equal(mergeSettings({}).railWidth, 83);
  // Cài đặt cũ 64px của 0.7.1 tự nâng lên 83px.
  assert.equal(mergeSettings({ railWidth: 64 }).railWidth, 83);
  assert.equal(mergeSettings({ railWidth: 56 }).railWidth, 83);
  assert.equal(mergeSettings({ railWidth: 180 }).railWidth, 180);
  assert.equal(mergeSettings({ railWidth: 999 }).railWidth, 220);
});

test('traffic lights nằm trọn trong rail ở mọi độ rộng, rail 83px dùng lề chuẩn x=16', () => {
  for (const width of [83, 100, 120, 140, 220]) {
    const { x, y } = trafficLightPosition(width);
    assert.ok(x >= 2, `x=${x} ở rail ${width}`);
    assert.ok(x + TRAFFIC_LIGHTS_WIDTH <= width - 2, `nút xanh tràn mép ở rail ${width}`);
    assert.equal(y, 16);
  }
  assert.equal(trafficLightPosition(83).x, 16);
  assert.equal(trafficLightPosition(220).x, 16);
});


test('layout Chat Hub 0.9.1: chỉ active trong cửa sổ, nền visible ngoài cửa sổ không lộ pixel', () => {
  for (const [contentWidth, contentHeight, railWidth, panelOffset, findOffset] of [
    [1380, 860, 83, 0, 0],
    [980, 640, 220, 252, 56],
    [700, 500, 83, 0, 56],
    [1920, 1080, 140, 252, 0],
  ]) {
    const { activeBounds, backgroundBounds, backgroundLocalBounds } = computeViewLayout({
      contentWidth, contentHeight, railWidth, panelOffset, findOffset,
    });
    assert.equal(backgroundBounds.width, BACKGROUND_VIEW_WIDTH);
    assert.equal(backgroundBounds.height, BACKGROUND_VIEW_HEIGHT);
    assert.equal(backgroundBounds.x + backgroundBounds.width, -BACKGROUND_OFFSCREEN_GAP);
    assert.equal(boundsIntersectWindow(backgroundBounds, contentWidth, contentHeight), false);
    assert.equal(boundsIntersectWindow(activeBounds, contentWidth, contentHeight), true);
    assert.ok(activeBounds.x >= railWidth);
    assert.deepEqual(backgroundLocalBounds, { x: 0, y: 0, width: 800, height: 600 });
    assert.deepEqual(absoluteViewBounds(backgroundBounds, backgroundLocalBounds), backgroundBounds);
  }
});

test('0.9.0 Settings overlay: mọi account view native hidden, wake nền hoãn tới đóng', () => {
  assert.equal(accountViewVisibility({ overlayOpen: true, windowVisible: true, keepVisible: true }), false);
  assert.equal(accountViewVisibility({ overlayOpen: false, windowVisible: true, keepVisible: true }), true);
  assert.equal(accountViewVisibility({ overlayOpen: false, windowVisible: true, keepVisible: false }), false);
  assert.equal(shouldDeferBackgroundWake({ overlayOpen: true, isActive: false }), true);
  assert.equal(shouldDeferBackgroundWake({ overlayOpen: true, isActive: true }), false);
  assert.equal(shouldDeferBackgroundWake({ overlayOpen: false, isActive: false }), false);
});

test('0.9.1 lớp native: chỉ active ngoài overlay ở content, nền/overlay ở container bị cắt', () => {
  assert.equal(desiredAccountLayer({ isActive: true, overlayOpen: false }), 'content');
  assert.equal(desiredAccountLayer({ isActive: true, overlayOpen: true }), 'background-container');
  assert.equal(desiredAccountLayer({ isActive: false, overlayOpen: false }), 'background-container');
  assert.equal(desiredAccountLayer({ isActive: false, overlayOpen: true }), 'background-container');
});
test('0.9.1 đổi parent/giao cửa sổ phải ẩn trước, resize active tại chỗ không ẩn', () => {
  assert.equal(nativeTransitionNeedsHide({ parentChanged: true, wasIntersecting: true, willIntersect: false }), true);
  assert.equal(nativeTransitionNeedsHide({ parentChanged: false, wasIntersecting: true, willIntersect: false }), true);
  assert.equal(nativeTransitionNeedsHide({ parentChanged: false, wasIntersecting: false, willIntersect: true }), true);
  assert.equal(nativeTransitionNeedsHide({ parentChanged: false, wasIntersecting: true, willIntersect: true }), false);
  assert.equal(nativeTransitionNeedsHide({ parentChanged: false, wasIntersecting: false, willIntersect: false, force: true }), true);
});
