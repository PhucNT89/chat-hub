const test = require('node:test');
const assert = require('node:assert/strict');
const {
  clampRailWidth,
  trafficLightPosition,
  TRAFFIC_LIGHTS_WIDTH,
} = require('../src/layout');
const { mergeSettings } = require('../src/settings');

test('độ rộng rail bị giới hạn 56–220px, mặc định 64px', () => {
  assert.equal(clampRailWidth(10), 56);
  assert.equal(clampRailWidth(64), 64);
  assert.equal(clampRailWidth(999), 220);
  assert.equal(clampRailWidth('không phải số'), 64);
  assert.equal(mergeSettings({}).railWidth, 64);
  assert.equal(mergeSettings({ railWidth: 180 }).railWidth, 180);
  assert.equal(mergeSettings({ railWidth: 999 }).railWidth, 220);
});

test('traffic lights nằm trọn và cân trong rail ở mọi độ rộng', () => {
  for (const width of [56, 64, 72, 84, 120, 220]) {
    const { x, y } = trafficLightPosition(width);
    assert.ok(x >= 2, `x=${x} ở rail ${width}`);
    assert.ok(x + TRAFFIC_LIGHTS_WIDTH <= width - 2, `nút xanh tràn mép ở rail ${width}`);
    assert.equal(y, 16);
  }
  // Rail mặc định 64px: lề trái/phải bằng nhau (6px), không còn tràn như x=16 cũ.
  const at64 = trafficLightPosition(64);
  assert.equal(at64.x, 6);
  assert.equal(64 - (at64.x + TRAFFIC_LIGHTS_WIDTH), at64.x);
  // Rail rộng: giữ lề chuẩn 16px của macOS.
  assert.equal(trafficLightPosition(220).x, 16);
});
