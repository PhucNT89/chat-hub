const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Script quét DOM nằm trong template literal ở main.js: escape sai một
// dấu gạch chéo là script lỗi cú pháp trên trang thật và mất thông báo
// dự phòng (đã xảy ra trong lúc làm 0.7.4). Kiểm tra cú pháp trực tiếp.
test('script quét DOM chưa đọc có cú pháp hợp lệ và chỉ một định nghĩa', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  assert.equal(main.match(/async function extractUnreadConversations/g).length, 1);
  const start = main.indexOf('const script = `(() => {', main.indexOf('async function extractUnreadConversations'));
  const end = main.indexOf('})()`;', start) + 5;
  assert.ok(start > 0 && end > start);
  const script = eval(main.slice(start, end).replace('const script =', ''));
  assert.doesNotThrow(() => new Function(`return ${script}`));
  assert.ok(script.includes('scanned >= 140'));
});
