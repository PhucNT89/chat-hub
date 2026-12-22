const test = require('node:test');
const assert = require('node:assert/strict');
const {
  clampRailWidth,
  trafficLightPosition,
  RAIL_MIN_WIDTH,
  RAIL_DEFAULT_WIDTH,
  TRAFFIC_LIGHTS_WIDTH,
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
