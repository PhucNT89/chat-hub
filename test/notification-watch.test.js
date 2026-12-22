const test = require('node:test');
const assert = require('node:assert/strict');
const {
  NOTIFICATION_TIMING,
  isReallyViewing,
  contentMatches,
  createNotificationGate,
  decideDomPoll,
  cleanPreviewText,
  isGenericContent,
  unreadSignature,
} = require('../src/notification-watch');

const viewingBase = {
  accountId: 'messenger-1',
  activeAccountId: 'messenger-1',
  windowVisible: true,
  windowMinimized: false,
  windowFocused: true,
  settingsOpen: false,
  accountDialogOpen: false,
  locked: false,
};

test('regression 0.7.3: Messenger active nhưng cửa sổ mất focus thì không coi là đang xem', () => {
  assert.equal(isReallyViewing(viewingBase), true);
  assert.equal(isReallyViewing({ ...viewingBase, windowFocused: false }), false);
  assert.equal(isReallyViewing({ ...viewingBase, windowVisible: false }), false);
  assert.equal(isReallyViewing({ ...viewingBase, windowMinimized: true }), false);
  assert.equal(isReallyViewing({ ...viewingBase, settingsOpen: true }), false);
  assert.equal(isReallyViewing({ ...viewingBase, accountDialogOpen: true }), false);
  assert.equal(isReallyViewing({ ...viewingBase, locked: true }), false);
  assert.equal(isReallyViewing({ ...viewingBase, accountId: 'zalo-1' }), false);
});

test('regression 0.7.4: độ chờ thông báo rút ngắn, banner không bị avatar chặn lâu', () => {
  assert.ok(NOTIFICATION_TIMING.fallbackDelayMs <= 1000);
  assert.ok(NOTIFICATION_TIMING.domEventDebounceMs <= 1000);
  assert.ok(NOTIFICATION_TIMING.avatarWaitMs <= 500);
  assert.ok(NOTIFICATION_TIMING.extractTimeoutMs <= 1000);
  assert.ok(NOTIFICATION_TIMING.domSafetyPollMs >= 20 * 1000);
});

test('so khớp nội dung giữa các nguồn: cắt ngắn, tiền tố người gửi, đính kèm', () => {
  assert.equal(contentMatches('An: Anh ơi em gửi file rồi nhé', 'Anh ơi em gửi file rồi…', 'Nhóm THP'), true);
  assert.equal(contentMatches('Anh ơi, em gửi file rồi', 'Anh ơi em gửi file rồi nhé anh xem giúp em', 'Nguyễn Văn A'), true);
  assert.equal(contentMatches('Đã gửi một ảnh', 'An sent a photo', 'Nhóm THP'), true);
  assert.equal(contentMatches('ok', 'ok anh nhé em chốt rồi', 'Nguyễn Văn A'), false);
  assert.equal(contentMatches('Tin thứ nhất hoàn toàn khác', 'Tin thứ hai không liên quan', 'Nguyễn Văn A'), false);
});

test('regression 0.7.4: một tin qua cả 3 nguồn chỉ qua cổng một lần', () => {
  const gate = createNotificationGate();
  const base = { accountId: 'messenger-1', now: 100000, unreadCount: 1 };
  // Web đến trước, body có tiền tố người gửi và bị cắt ngắn.
  assert.equal(gate.checkAndRemember({
    ...base, name: 'Nhóm THP', body: 'An: Anh ơi em gửi file rồi…', source: 'web',
  }).duplicate, false);
  // Fallback tiêu đề sau ~1 giây, preview DOM đầy đủ hơn.
  assert.equal(gate.checkAndRemember({
    ...base, now: 101000, name: 'Nhóm THP', body: 'An: Anh ơi em gửi file rồi nhé anh xem giúp em', href: 'https://www.messenger.com/t/123', source: 'unread-fallback',
  }).duplicate, true);
  // DOM poll đến muộn nhất, href đầy đủ, preview không tiền tố.
  assert.equal(gate.checkAndRemember({
    ...base, now: 115000, name: 'Nhóm THP', body: 'Anh ơi em gửi file rồi nhé anh xem giúp em', href: 'https://www.messenger.com/t/123', source: 'dom-poll',
  }).duplicate, true);
});

test('chốt đợt chưa đọc: lặp cùng nội dung chỉ báo tiếp khi số chưa đọc tăng', () => {
  const gate = createNotificationGate();
  const base = { accountId: 'messenger-1', name: 'Nguyễn Văn A' };
  assert.equal(gate.checkAndRemember({ ...base, body: 'ok', source: 'web', now: 0, unreadCount: 1 }).duplicate, false);
  assert.equal(gate.checkAndRemember({ ...base, body: 'ok', source: 'dom-poll', now: 1000, unreadCount: 1 }).duplicate, true);
  // Cùng nguồn, cách nhau 10 phút, số chưa đọc không tăng: vẫn chặn
  // (đây là vòng lặp 0.7.4, không còn cho qua vì cách nhau đủ lâu).
  assert.equal(gate.checkAndRemember({ ...base, body: 'ok', source: 'web', now: 10 * 60 * 1000, unreadCount: 1 }).duplicate, true);
  // Gửi "ok" lần hai và số chưa đọc tăng 1 -> 2: tin thật, báo tiếp.
  assert.equal(gate.checkAndRemember({ ...base, body: 'ok', source: 'web', now: 10 * 60 * 1000 + 1000, unreadCount: 2 }).duplicate, false);
  assert.equal(gate.checkAndRemember({ ...base, body: 'ok', source: 'dom-poll', now: 10 * 60 * 1000 + 2000, unreadCount: 2 }).duplicate, true);
  // Preview thật đổi trong cùng đợt chưa đọc: báo tiếp đúng một lần.
  assert.equal(gate.checkAndRemember({ ...base, body: 'Anh chốt lịch họp chiều nay nhé', source: 'web', now: 10 * 60 * 1000 + 3000, unreadCount: 2 }).duplicate, false);
  assert.equal(gate.checkAndRemember({ ...base, body: 'Anh chốt lịch họp chiều nay nhé', source: 'unread-fallback', now: 10 * 60 * 1000 + 9000, unreadCount: 2 }).duplicate, true);
  // Tài khoản khác không bị chặn oan.
  assert.equal(gate.checkAndRemember({ accountId: 'zalo-1', name: 'Nguyễn Văn A', body: 'ok', source: 'web', now: 12000, unreadCount: 1 }).duplicate, false);
});

test('cổng chống trùng: double-fire cùng nguồn và thông báo chung chung', () => {
  const gate = createNotificationGate();
  assert.equal(gate.checkAndRemember({
    accountId: 'messenger-1', name: 'Nguyễn Văn A', body: 'Tin mới đây anh', source: 'web', now: 0,
  }).duplicate, false);
  assert.equal(gate.checkAndRemember({
    accountId: 'messenger-1', name: 'Nguyễn Văn A', body: 'Tin mới đây anh', source: 'web', now: 800,
  }).duplicate, true);
  // Fallback chung chung đến sau tin thật đã báo thì bị chặn.
  assert.equal(gate.checkAndRemember({
    accountId: 'messenger-1', name: 'Messenger', body: 'Có tin nhắn mới', source: 'unread-fallback', now: 1500,
  }).duplicate, true);
});

const item = (name, preview, href = '/t/1', top = 100) => ({ name, preview, href, top });

test('DOM poll lần đầu chỉ seed baseline, không báo tin cũ', () => {
  const result = decideDomPoll({
    seeded: false,
    baseline: new Map(),
    items: [item('Nguyễn Văn A', 'Tin cũ')],
    viewing: false,
    now: 1000,
  });
  assert.deepEqual(result.notify, []);
  assert.equal(result.seeded, true);
  assert.ok(result.nextBaseline.has(unreadSignature(item('Nguyễn Văn A', 'Tin cũ'))));
});

test('regression 0.7.3: số chưa đọc không tăng nhưng preview thay đổi vẫn báo', () => {
  const baseline = new Map([[unreadSignature(item('Nguyễn Văn A', 'Tin thứ nhất')), 0]]);
  const result = decideDomPoll({
    seeded: true,
    baseline,
    items: [item('Nguyễn Văn A', 'Tin thứ hai')],
    viewing: false,
    now: 15000,
  });
  assert.equal(result.notify.length, 1);
  assert.equal(result.notify[0].preview, 'Tin thứ hai');
});

test('regression 0.7.4: hàng biến mất khỏi DOM rồi xuất hiện lại không báo lại', () => {
  const first = decideDomPoll({
    seeded: true,
    baseline: new Map(),
    items: [item('Nguyễn Văn A', 'Tin mới')],
    viewing: false,
    now: 0,
  });
  assert.equal(first.notify.length, 1);
  // Ảo hóa DOM: hàng biến mất một vòng poll.
  const gone = decideDomPoll({
    seeded: true,
    baseline: first.nextBaseline,
    items: [],
    viewing: false,
    now: 15000,
  });
  assert.deepEqual(gone.notify, []);
  assert.ok(gone.nextBaseline.has(unreadSignature(item('Nguyễn Văn A', 'Tin mới'))));
  // Xuất hiện lại nguyên trạng: không báo lại.
  const back = decideDomPoll({
    seeded: true,
    baseline: gone.nextBaseline,
    items: [item('Nguyễn Văn A', 'Tin mới')],
    viewing: false,
    now: 30000,
  });
  assert.deepEqual(back.notify, []);
  // Baseline giữ cả phiên: sau 11 phút hàng xuất hiện lại vẫn không
  // báo lại (Múp: biến mất khỏi DOM không xóa chốt).
  const expired = decideDomPoll({
    seeded: true,
    baseline: back.nextBaseline,
    items: [],
    viewing: false,
    now: 30000 + 11 * 60 * 1000,
  });
  const again = decideDomPoll({
    seeded: true,
    baseline: expired.nextBaseline,
    items: [item('Nguyễn Văn A', 'Tin mới')],
    viewing: false,
    now: 30000 + 11 * 60 * 1000 + 1000,
  });
  assert.deepEqual(again.notify, []);
});

test('DOM poll không báo khi đang xem thật và bỏ qua tin tự gửi', () => {
  const viewing = decideDomPoll({
    seeded: true,
    baseline: new Map(),
    items: [item('Nguyễn Văn A', 'Tin mới lúc đang xem')],
    viewing: true,
    now: 0,
  });
  assert.deepEqual(viewing.notify, []);
  const own = decideDomPoll({
    seeded: true,
    baseline: new Map(),
    items: [item('Nhóm B', 'Bạn: em gửi rồi', '/t/2')],
    viewing: false,
    now: 0,
  });
  assert.deepEqual(own.notify, []);
});

test('DOM poll giới hạn đợt bùng nổ, ưu tiên hàng trên cùng', () => {
  const items = Array.from({ length: 8 }, (_, index) => item(`Người ${index}`, `Tin ${index}`, `/t/${index}`, 100 + index * 70));
  const result = decideDomPoll({
    seeded: true,
    baseline: new Map(),
    items: items.slice().reverse(),
    viewing: false,
    now: 0,
  });
  assert.equal(result.notify.length, 5);
  assert.equal(result.notify[0].name, 'Người 0');
  // Hàng vượt giới hạn vẫn vào baseline để không báo dồn vòng sau.
  const next = decideDomPoll({
    seeded: true,
    baseline: result.nextBaseline,
    items,
    viewing: false,
    now: 15000,
  });
  assert.deepEqual(next.notify, []);
});

test('fallback cùng preview chỉ báo tiếp khi số chưa đọc vượt mốc đã báo', () => {
  const gate = createNotificationGate();
  const base = { accountId: 'messenger-1', name: 'Nguyễn Văn A', body: 'Tin Messenger thứ ba' };
  assert.equal(gate.checkAndRemember({ ...base, source: 'dom-poll', now: 0, unreadCount: 1 }).duplicate, false);
  assert.equal(gate.checkAndRemember({ ...base, source: 'web', now: 500, unreadCount: 1 }).duplicate, true);
  // Tiêu đề nhấp nháy kích hoạt fallback lại nhưng số chưa đọc không
  // vượt mốc: chặn, dù cách nhau bao lâu.
  assert.equal(gate.checkAndRemember({ ...base, source: 'unread-fallback', now: 8900, unreadCount: 1, unreadBefore: 0 }).duplicate, true);
  assert.equal(gate.checkAndRemember({ ...base, source: 'unread-fallback', now: 120000, unreadCount: 1, unreadBefore: 0 }).duplicate, true);
  // Số chưa đọc tăng thật 1 -> 2: báo tiếp đúng một lần.
  assert.equal(gate.checkAndRemember({ ...base, source: 'unread-fallback', now: 121000, unreadCount: 2, unreadBefore: 1 }).duplicate, false);
  assert.equal(gate.checkAndRemember({ ...base, source: 'unread-fallback', now: 127000, unreadCount: 2, unreadBefore: 1 }).duplicate, true);
});

test('regression 0.7.5: 1 tin chung chung lặp mỗi 6 giây trong 10 phút chỉ báo 1 lần', () => {
  const gate = createNotificationGate();
  const sources = ['unread-fallback', 'dom-poll', 'web'];
  let accepted = 0;
  let blocked = 0;
  // Mô phỏng đúng ảnh chụp: cùng hội thoại, body trạng thái
  // "Tin nhắn chưa đọc:", tiêu đề nhấp nháy 1 -> 0 -> 1, DOM poll và
  // MutationObserver kích hoạt lặp. Để yên 10 phút không lặp thêm.
  for (let tick = 0; tick <= 100; tick += 1) {
    const now = tick * 6000;
    if (tick > 0 && tick % 3 === 0) {
      // Tiêu đề nhấp nháy về 0 một mình không mở chốt.
      gate.observeState({ accountId: 'messenger-1', unreadCount: 0, viewing: false, domUnreadCount: null });
    }
    const result = gate.checkAndRemember({
      accountId: 'messenger-1',
      name: 'Người gửi kiểm thử',
      body: 'Tin nhắn chưa đọc:',
      href: 'https://www.messenger.com/t/999',
      source: sources[tick % sources.length],
      now,
      unreadCount: 1,
      unreadBefore: tick % 3 === 0 ? 0 : 1,
    });
    if (result.duplicate) blocked += 1;
    else accepted += 1;
  }
  assert.equal(accepted, 1);
  assert.equal(blocked, 100);
  // Thông báo chung chung không gắn hội thoại cũng chốt theo tài khoản.
  assert.equal(gate.checkAndRemember({
    accountId: 'messenger-1', name: 'Messenger', body: 'Có tin nhắn mới', source: 'web', now: 700000, unreadCount: 1,
  }).duplicate, true);
});

test('regression 0.7.5: đọc xong xóa chốt, chưa đọc lại báo tiếp đúng 1 lần', () => {
  const gate = createNotificationGate();
  const base = { accountId: 'messenger-1', name: 'Người gửi kiểm thử', body: 'Tin nhắn chưa đọc:', unreadCount: 1 };
  assert.equal(gate.checkAndRemember({ ...base, source: 'dom-poll', now: 0 }).duplicate, false);
  assert.equal(gate.checkAndRemember({ ...base, source: 'web', now: 6000 }).duplicate, true);
  // Mở Messenger đọc: đang xem + số chưa đọc về 0 -> xóa chốt.
  assert.equal(gate.observeState({ accountId: 'messenger-1', accountUnreadCount: 0, viewing: true, readStable: true }).reset, true);
  assert.equal(gate.checkAndRemember({ ...base, source: 'dom-poll', now: 12000 }).duplicate, false);
  assert.equal(gate.checkAndRemember({ ...base, source: 'web', now: 18000 }).duplicate, true);
  // Đọc trên điện thoại: số chưa đọc 0 và DOM hết hàng chưa đọc.
  assert.equal(gate.observeState({ accountId: 'messenger-1', accountUnreadCount: 0, viewing: false, domUnreadCount: 0, readStable: true }).reset, true);
  assert.equal(gate.checkAndRemember({ ...base, source: 'unread-fallback', now: 24000 }).duplicate, false);
});

test('regression 0.7.5: hai hội thoại khác nhau mỗi nơi đúng một thông báo', () => {
  const gate = createNotificationGate();
  for (const [name, href] of [['Người A', '/t/1'], ['Người B', '/t/2']]) {
    assert.equal(gate.checkAndRemember({
      accountId: 'messenger-1', name, href, body: 'Tin nhắn chưa đọc:', source: 'dom-poll', now: 0, unreadCount: 2,
    }).duplicate, false);
    assert.equal(gate.checkAndRemember({
      accountId: 'messenger-1', name, href, body: 'Tin nhắn chưa đọc:', source: 'web', now: 6000, unreadCount: 2,
    }).duplicate, true);
  }
});

test('regression 0.7.5: extract timeout rồi preview thật đến sau không sinh thông báo thứ hai', () => {
  const gate = createNotificationGate();
  const base = { accountId: 'messenger-1', name: 'Người gửi kiểm thử', href: '/t/9', unreadCount: 1 };
  assert.equal(gate.checkAndRemember({ ...base, body: 'Có tin nhắn mới', source: 'unread-fallback', now: 0 }).duplicate, false);
  assert.equal(gate.checkAndRemember({ ...base, body: 'Nội dung tin thật', source: 'dom-poll', now: 5000 }).duplicate, true);
  assert.equal(gate.checkAndRemember({ ...base, body: 'Nội dung tin thật', source: 'web', now: 11000 }).duplicate, true);
});

test('regression 0.7.5: đang gõ, reaction, đổi thời gian tương đối không báo mới', () => {
  const gate = createNotificationGate();
  const base = { accountId: 'messenger-1', name: 'Người gửi kiểm thử', href: '/t/9', unreadCount: 1 };
  assert.equal(gate.checkAndRemember({ ...base, body: 'Anh ơi em gửi file rồi · 1 phút', source: 'dom-poll', now: 0 }).duplicate, false);
  assert.equal(gate.checkAndRemember({ ...base, body: 'Anh ơi em gửi file rồi · 2 phút', source: 'dom-poll', now: 60000 }).duplicate, true);
  assert.equal(gate.checkAndRemember({ ...base, body: 'Đang nhập...', source: 'dom-poll', now: 66000 }).duplicate, true);
  assert.equal(gate.checkAndRemember({ ...base, body: 'Đã bày tỏ cảm xúc về tin nhắn của bạn', source: 'web', now: 72000 }).duplicate, true);
  assert.equal(cleanPreviewText('Tin nhắn chưa đọc:'), '');
  assert.equal(cleanPreviewText('Tin nhắn chưa đọc: Anh ơi · 1 phút'), 'Anh ơi');
  assert.equal(isGenericContent('Tin nhắn chưa đọc:'), true);
  // Chữ ký không chứa thứ tự hàng, avatar hay thời gian tương đối.
  assert.equal(
    unreadSignature({ name: 'Người A', preview: 'Anh ơi · 1 phút', href: '/t/1', top: 100, icon: 'https://x/a.png?token=1' }),
    unreadSignature({ name: 'Người A', preview: 'Anh ơi · 5 phút', href: '/t/1', top: 300, icon: 'https://x/a.png?token=2' }),
  );
});

test('regression 0.7.5: message ID đổi là bằng chứng tin mới, ID cũ lặp lại bị chặn', () => {
  const gate = createNotificationGate();
  const base = { accountId: 'messenger-1', name: 'Người gửi kiểm thử', href: '/t/9', body: 'ok', unreadCount: 1 };
  assert.equal(gate.checkAndRemember({ ...base, source: 'dom-poll', now: 0, messageId: 'm1' }).duplicate, false);
  assert.equal(gate.checkAndRemember({ ...base, source: 'web', now: 6000, messageId: 'm1' }).duplicate, true);
  assert.equal(gate.checkAndRemember({ ...base, source: 'dom-poll', now: 12000, messageId: 'm2' }).duplicate, false);
  assert.equal(gate.checkAndRemember({ ...base, source: 'web', now: 18000, messageId: 'm2' }).duplicate, true);
});

test('regression 0.7.5: cầu dao chặn đợt bùng nổ bất thường theo tài khoản', () => {
  const gate = createNotificationGate();
  let accepted = 0;
  let circuitBlocked = 0;
  for (let index = 0; index < 12; index += 1) {
    const result = gate.checkAndRemember({
      accountId: 'messenger-1',
      name: `Người ${index}`,
      href: `/t/${index}`,
      body: `Tin riêng ${index}`,
      source: 'web',
      now: index * 100,
      unreadCount: index + 1,
    });
    if (!result.duplicate) accepted += 1;
    if (result.reason === 'circuit-breaker') circuitBlocked += 1;
  }
  assert.equal(accepted, 8);
  assert.equal(circuitBlocked, 4);
  assert.equal(gate.stats('messenger-1').circuitBlocked, 4);
  // Sau cửa sổ cầu dao, tin thật báo tiếp được.
  assert.equal(gate.checkAndRemember({
    accountId: 'messenger-1', name: 'Người mới', href: '/t/99', body: 'Tin sau cầu dao', source: 'web', now: 31000, unreadCount: 13,
  }).duplicate, false);
});

test('regression 0.7.5: preview đổi trước khi tiêu đề tăng số không báo hai lần', () => {
  const gate = createNotificationGate();
  const base = { accountId: 'messenger-1', name: 'Người gửi kiểm thử', href: '/t/9' };
  assert.equal(gate.checkAndRemember({ ...base, body: 'Tin thứ nhất', source: 'dom-poll', now: 0, unreadCount: 1 }).duplicate, false);
  // Tin thứ hai: web báo theo preview mới khi tiêu đề còn ghi 1.
  assert.equal(gate.checkAndRemember({ ...base, body: 'Tin thứ hai', source: 'web', now: 6000, unreadCount: 1 }).duplicate, false);
  // Fallback/DOM poll của chính tin thứ hai mang số chưa đọc 2.
  assert.equal(gate.checkAndRemember({ ...base, body: 'Tin thứ hai', source: 'unread-fallback', now: 7000, unreadCount: 2, unreadBefore: 1 }).duplicate, true);
  assert.equal(gate.checkAndRemember({ ...base, body: 'Tin thứ hai', source: 'dom-poll', now: 12000, unreadCount: 2 }).duplicate, true);
  // Tăng số thật tiếp theo sau cửa sổ bản sao vẫn báo.
  assert.equal(gate.checkAndRemember({ ...base, body: 'Tin thứ hai', source: 'unread-fallback', now: 20000, unreadCount: 3, unreadBefore: 2 }).duplicate, false);
});

// --- Kiểm thử độc lập của Múp (0.7.5 đóng gói lại) ---

test('Múp chặn: preview thật đến sau 31 giây chỉ bổ sung lặng lẽ, ID học được không báo lại', () => {
  const gate = createNotificationGate();
  const base = { accountId: 'messenger-1', name: 'Chi Mai', href: '/t/9', conversationUnreadCount: 1, accountUnreadCount: 1 };
  assert.equal(gate.checkAndRemember({ ...base, body: 'Có tin nhắn mới', source: 'unread-fallback', now: 0 }).duplicate, false);
  const late = gate.checkAndRemember({ ...base, body: 'Nội dung tin thật', source: 'dom-poll', now: 31000, messageId: 'm1' });
  assert.equal(late.duplicate, true);
  assert.equal(late.reason, 'preview-upgrade-silent');
  assert.equal(late.silentUpdate.body, 'Nội dung tin thật');
  // ID vừa học được lặp lại, kể cả sau 10 phút: vẫn chặn.
  assert.equal(gate.checkAndRemember({ ...base, body: 'Nội dung tin thật', source: 'web', now: 600000, messageId: 'm1' }).duplicate, true);
  // Chỉ báo thêm khi ID khác hoặc số chưa đọc của hội thoại tăng.
  assert.equal(gate.checkAndRemember({ ...base, body: 'Tin tiếp theo', source: 'web', now: 601000, messageId: 'm2' }).duplicate, false);
});

test('Múp 1: alias name-only trước, thread ID sau hợp nhất một trạng thái', () => {
  const gate = createNotificationGate();
  assert.equal(gate.checkAndRemember({
    accountId: 'messenger-1', name: 'Chi Mai', body: 'Tin một', source: 'web', now: 0, conversationUnreadCount: 2,
  }).duplicate, false);
  // ID xuất hiện sau, cùng tên, cùng nội dung, count không tăng: chặn.
  assert.equal(gate.checkAndRemember({
    accountId: 'messenger-1', name: 'Chi Mai', href: '/t/9', body: 'Tin một', source: 'dom-poll', now: 6000, conversationUnreadCount: 2,
  }).duplicate, true);
  assert.equal(gate.stats('messenger-1').episodes, 1);
  // Ngược lại: ID trước, name-only sau cũng chặn.
  const gate2 = createNotificationGate();
  assert.equal(gate2.checkAndRemember({
    accountId: 'messenger-1', name: 'Chi Mai', href: '/t/9', body: 'Tin một', source: 'dom-poll', now: 0, conversationUnreadCount: 1,
  }).duplicate, false);
  assert.equal(gate2.checkAndRemember({
    accountId: 'messenger-1', name: 'Chi Mai', body: 'Tin một', source: 'web', now: 6000, conversationUnreadCount: 1,
  }).duplicate, true);
  assert.equal(gate2.stats('messenger-1').episodes, 1);
});

test('Múp 1: hai hội thoại trùng tên khác thread ID không hợp nhất, cùng người gửi hai nhóm không chặn nhầm', () => {
  const gate = createNotificationGate();
  for (const href of ['/t/1', '/t/2']) {
    assert.equal(gate.checkAndRemember({
      accountId: 'messenger-1', name: 'Chi Mai', href, body: 'Tin nhắn chưa đọc:', source: 'dom-poll', now: 0, conversationUnreadCount: 1,
    }).duplicate, false);
  }
  assert.equal(gate.stats('messenger-1').episodes, 2);
  // Cùng người gửi "An" trong hai nhóm khác nhau: mỗi nhóm một báo.
  const gate2 = createNotificationGate();
  for (const [name, href] of [['Nhóm THP', '/t/10'], ['Nhóm Góc Nhà', '/t/11']]) {
    assert.equal(gate2.checkAndRemember({
      accountId: 'messenger-1', name, href, body: 'An: em gửi file rồi', source: 'web', now: 0, conversationUnreadCount: 1,
    }).duplicate, false);
  }
});

test('Múp 2: watermark theo từng hội thoại, đọc một nơi nơi còn lại vẫn báo, đọc một phần không chặn oan', () => {
  const gate = createNotificationGate();
  const a = { accountId: 'messenger-1', name: 'Người A', href: '/t/1' };
  const b = { accountId: 'messenger-1', name: 'Người B', href: '/t/2' };
  assert.equal(gate.checkAndRemember({ ...a, body: 'Tin A1', source: 'web', now: 0, conversationUnreadCount: 1, accountUnreadCount: 2 }).duplicate, false);
  assert.equal(gate.checkAndRemember({ ...b, body: 'Tin B1', source: 'web', now: 1000, conversationUnreadCount: 1, accountUnreadCount: 2 }).duplicate, false);
  // Đọc A (unread chính A về 0), tổng tài khoản còn 1; B có tin mới
  // dù tổng số hội thoại chưa đọc không tăng: vẫn báo.
  gate.observeState({ accountId: 'messenger-1', conversationCounts: [{ href: '/t/1', count: 0 }] });
  assert.equal(gate.checkAndRemember({ ...b, body: 'Tin B2', source: 'web', now: 2000, conversationUnreadCount: 2, accountUnreadCount: 1 }).duplicate, false);
  // Đọc một phần B: 2 -> 1 quan sát được, tin mới 1 -> 2 (dưới/equal
  // watermark cũ) vẫn báo nhờ lastObserved.
  gate.observeState({ accountId: 'messenger-1', conversationCounts: [{ href: '/t/2', count: 1 }] });
  assert.equal(gate.checkAndRemember({ ...b, body: 'Tin B2', source: 'dom-poll', now: 3000, conversationUnreadCount: 2, accountUnreadCount: 1 }).duplicate, false);
  assert.equal(gate.checkAndRemember({ ...b, body: 'Tin B2', source: 'web', now: 4000, conversationUnreadCount: 2, accountUnreadCount: 1 }).duplicate, true);
});

test('Múp 3: hàng biến mất/DOM trống/tải lại không xóa chốt, chỉ đã đọc ổn định mới xóa', () => {
  const gate = createNotificationGate();
  const base = { accountId: 'messenger-1', name: 'Chi Mai', href: '/t/9', body: 'Tin nhắn chưa đọc:', conversationUnreadCount: 1 };
  assert.equal(gate.checkAndRemember({ ...base, source: 'dom-poll', now: 0 }).duplicate, false);
  // Ảo hóa/cuộn/tìm kiếm: đang xem nhưng hàng không còn trong DOM.
  assert.equal(gate.observeState({
    accountId: 'messenger-1', viewing: true, accountUnreadCount: 1, domUnreadCount: 0, domConversationKeys: [],
  }).reset, false);
  // DOM tạm trống lúc tải + tiêu đề nhấp nháy 0, chưa ổn định.
  assert.equal(gate.observeState({
    accountId: 'messenger-1', viewing: false, accountUnreadCount: 0, domUnreadCount: 0, readStable: false,
  }).reset, false);
  assert.equal(gate.checkAndRemember({ ...base, source: 'web', now: 60000 }).duplicate, true);
  // Đã đọc ổn định mới xóa.
  assert.equal(gate.observeState({
    accountId: 'messenger-1', viewing: false, accountUnreadCount: 0, domUnreadCount: 0, readStable: true,
  }).reset, true);
  assert.equal(gate.checkAndRemember({ ...base, source: 'web', now: 66000 }).duplicate, false);
});

test('Múp 4: cầu dao trả retryAfter/retryKey, thử lại sau cửa sổ không mất tin, alias cùng khóa', () => {
  const gate = createNotificationGate();
  const blocked = [];
  for (let index = 0; index < 12; index += 1) {
    const result = gate.checkAndRemember({
      accountId: 'messenger-1', name: `Người ${index}`, href: `/t/${index}`,
      body: `Tin riêng ${index}`, source: 'web', now: index * 100, conversationUnreadCount: 1,
    });
    if (result.reason === 'circuit-breaker') blocked.push({ index, result });
  }
  assert.equal(blocked.length, 4);
  for (const { result } of blocked) {
    assert.ok(result.retryAfterMs > 0 && result.retryAfterMs <= 30100);
    assert.ok(result.retryKey.includes('id:'));
  }
  // Alias name-only của cùng hội thoại + nội dung cho cùng retryKey
  // dạng tên; alias có ID cho khóa ID ổn định giữa các nguồn.
  const alias = gate.checkAndRemember({
    accountId: 'messenger-1', name: 'Người 8', href: '/t/8', body: 'Tin riêng 8', source: 'dom-poll', now: 2000, conversationUnreadCount: 1,
  });
  assert.equal(alias.reason, 'circuit-breaker');
  assert.equal(alias.retryKey, blocked[0].result.retryKey);
  // Thử lại sau cửa sổ: cả 4 tin hợp lệ đều báo, không mất.
  let retried = 0;
  for (const { index } of blocked) {
    const result = gate.checkAndRemember({
      accountId: 'messenger-1', name: `Người ${index}`, href: `/t/${index}`,
      body: `Tin riêng ${index}`, source: 'web', now: 31000 + index, conversationUnreadCount: 1,
    });
    if (!result.duplicate) retried += 1;
  }
  assert.equal(retried, 4);
});

test('Múp 5: cửa sổ gộp 4 giây cập nhật watermark + preview cuối, tin thứ hai thật đến nhanh vẫn báo', () => {
  const gate = createNotificationGate();
  const base = { accountId: 'messenger-1', name: 'Chi Mai', href: '/t/9' };
  assert.equal(gate.checkAndRemember({ ...base, body: 'Tin một', source: 'dom-poll', now: 0, conversationUnreadCount: 1 }).duplicate, false);
  // Tin hai báo theo preview khi count còn 1.
  assert.equal(gate.checkAndRemember({ ...base, body: 'Tin hai nội dung đầy đủ hơn', source: 'web', now: 6000, conversationUnreadCount: 1 }).duplicate, false);
  // Bản sao mang count 2 trong 4 giây: chặn, cập nhật watermark.
  assert.equal(gate.checkAndRemember({ ...base, body: 'Tin hai nội dung đầy đủ hơn', source: 'unread-fallback', now: 7000, conversationUnreadCount: 2 }).duplicate, true);
  // Poll muộn không báo lại, preview cuối không cũ.
  assert.equal(gate.checkAndRemember({ ...base, body: 'Tin hai nội dung đầy đủ hơn', source: 'dom-poll', now: 30000, conversationUnreadCount: 2 }).duplicate, true);
  // Tin ba thật đến nhanh sau tin hai, nội dung khác + count tăng: báo.
  const gate2 = createNotificationGate();
  assert.equal(gate2.checkAndRemember({ ...base, body: 'Tin một', source: 'web', now: 0, conversationUnreadCount: 1 }).duplicate, false);
  assert.equal(gate2.checkAndRemember({ ...base, body: 'Tin hai', source: 'web', now: 1000, conversationUnreadCount: 1 }).duplicate, false);
  assert.equal(gate2.checkAndRemember({ ...base, body: 'Tin ba khác hẳn', source: 'web', now: 2000, conversationUnreadCount: 3 }).duplicate, false);
});

test('Múp 6: preview đổi không phải tin mới bị loại trừ lặng lẽ', () => {
  const gate = createNotificationGate();
  const base = { accountId: 'messenger-1', name: 'Chi Mai', href: '/t/9', conversationUnreadCount: 1 };
  assert.equal(gate.checkAndRemember({ ...base, body: 'Anh xem link này giúp em', source: 'web', now: 0 }).duplicate, false);
  // Link preview tải xong, cắt ngắn hiện đầy đủ, reaction, thu hồi,
  // tự trả lời từ thiết bị khác: không báo mới.
  assert.equal(gate.checkAndRemember({ ...base, body: 'Anh xem link này giúp em https://example.com/bai-viet', source: 'dom-poll', now: 6000 }).duplicate, true);
  assert.equal(gate.checkAndRemember({ ...base, body: 'Đã bày tỏ cảm xúc về tin nhắn của bạn', source: 'web', now: 12000 }).duplicate, true);
  assert.equal(gate.checkAndRemember({ ...base, body: 'Tin nhắn đã bị thu hồi', source: 'dom-poll', now: 18000 }).duplicate, true);
  assert.equal(gate.checkAndRemember({ ...base, body: 'Bạn: anh xem rồi nhé', source: 'dom-poll', now: 24000 }).duplicate, true);
  // Nhãn đính kèm đổi cách diễn đạt.
  const gate2 = createNotificationGate();
  assert.equal(gate2.checkAndRemember({ ...base, body: 'Đã gửi một ảnh', source: 'web', now: 0 }).duplicate, false);
  assert.equal(gate2.checkAndRemember({ ...base, body: 'Chi Mai sent a photo', source: 'dom-poll', now: 6000 }).duplicate, true);
});

test('Múp 7: unread có sẵn lúc khởi động seed lặng lẽ, tin sau khởi động báo đúng một lần', () => {
  const gate = createNotificationGate();
  gate.seed({
    accountId: 'messenger-1', name: 'Chi Mai', href: '/t/9', body: 'Tin cũ chưa đọc',
    conversationUnreadCount: 1, messageId: 'm-old', now: 0,
  });
  // Lặp trạng thái tin cũ qua mọi nguồn: không báo.
  assert.equal(gate.checkAndRemember({
    accountId: 'messenger-1', name: 'Chi Mai', href: '/t/9', body: 'Tin cũ chưa đọc',
    source: 'web', now: 6000, conversationUnreadCount: 1, messageId: 'm-old',
  }).duplicate, true);
  // Tin đến sau khởi động: báo đúng một lần.
  assert.equal(gate.checkAndRemember({
    accountId: 'messenger-1', name: 'Chi Mai', href: '/t/9', body: 'Tin mới sau khởi động',
    source: 'dom-poll', now: 12000, conversationUnreadCount: 2, messageId: 'm-new',
  }).duplicate, false);
  assert.equal(gate.checkAndRemember({
    accountId: 'messenger-1', name: 'Chi Mai', href: '/t/9', body: 'Tin mới sau khởi động',
    source: 'web', now: 18000, conversationUnreadCount: 2, messageId: 'm-new',
  }).duplicate, true);
});

test('tổng tài khoản tăng thật là bằng chứng tin mới khi thiếu số từng hội thoại, nhấp nháy thì không', () => {
  const gate = createNotificationGate();
  const base = { accountId: 'messenger-1', name: 'Chi Mai', href: '/t/9', body: 'Tin Messenger thứ ba' };
  assert.equal(gate.checkAndRemember({ ...base, source: 'web', now: 0, accountUnreadCount: 2, unreadBefore: 1 }).duplicate, false);
  // Mất focus, tiêu đề 2 -> 3, preview chưa kịp đổi: vẫn báo.
  assert.equal(gate.checkAndRemember({ ...base, source: 'unread-fallback', now: 6000, accountUnreadCount: 3, unreadBefore: 2 }).duplicate, false);
  // Nhấp nháy 0 -> 3 không vượt mốc đã báo: chặn.
  assert.equal(gate.checkAndRemember({ ...base, source: 'unread-fallback', now: 12000, accountUnreadCount: 3, unreadBefore: 0 }).duplicate, true);
});
