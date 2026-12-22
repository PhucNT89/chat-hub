// Logic kích hoạt + chống trùng thông báo (0.7.5).
//
// Anh xác nhận 0.7.3 đã có thông báo Messenger nhưng chậm/lag và nhảy
// nhiều hơn số tin thật. Nguyên nhân: một tin đến qua tới 3 nguồn —
// web Notification, fallback theo tiêu đề (chờ 3 giây) và DOM poll
// (chu kỳ 15 giây) — trong khi chống trùng cũ so khớp tuyệt đối
// tên + preview. Body của web notification thường khác preview DOM
// (cắt ngắn, tiền tố tên người gửi trong nhóm, chữ đính kèm/reaction)
// nên cùng một tin bị báo 2–3 lần, bản sao đến muộn tạo cảm giác lag.
// Baseline DOM poll cũ cũng bị xóa ngay khi hàng chưa đọc biến mất
// khỏi DOM ảo hóa, hàng xuất hiện lại bị coi là tin mới.
//
// 0.7.4: một cổng chống trùng duy nhất tại handleWebNotification cho
// mọi nguồn, baseline giữ kèm thời gian, poll kích hoạt theo sự kiện
// (tiêu đề/badge đổi, MutationObserver Messenger) thay vì chờ chu kỳ.
//
// 0.7.5: anh chụp Hộp thông báo cho thấy 1 tin test Messenger lặp cùng
// mục chung chung mỗi ~6 giây không điểm dừng, chỉ dừng khi mở
// Messenger đọc. Nhịp đều đó là kích hoạt theo trạng thái chưa đọc còn
// tồn tại (tiêu đề nhấp nháy / DOM poll / MutationObserver / web
// Notification bắn lại), không phải tin mới. Cổng 0.7.4 lọt vì cùng
// nguồn cách nhau hơn 2,5 giây được coi là tin thật tiếp theo và cửa
// sổ chống trùng 30 giây hết hạn trong khi đợt chưa đọc còn nguyên.
// 0.7.5 chốt theo đợt chưa đọc theo tài khoản + hội thoại, không hết
// hạn theo thời gian: chỉ báo tiếp khi số chưa đọc vượt mốc đã báo,
// preview thật/message ID đổi, hoặc đã đọc rồi chưa đọc lại.

const NOTIFICATION_TIMING = {
  // Fallback tiêu đề: chờ web notification đến trước một nhịp ngắn.
  fallbackDelayMs: 900,
  // DOM poll theo sự kiện: debounce sau khi tiêu đề/DOM thay đổi.
  domEventDebounceMs: 400,
  // Chu kỳ an toàn khi không có sự kiện nào (preview đổi mà tiêu đề
  // không đổi và MutationObserver không bắt được).
  domSafetyPollMs: 30 * 1000,
  // Banner không bị chặn bởi avatar chậm.
  avatarWaitMs: 400,
  // Lấy tên người gửi cho thông báo chung chung: quá hạn thì hiện
  // banner chung thay vì treo.
  extractTimeoutMs: 900,
  domExtractTimeoutMs: 2000,
};

// "Đang xem thật" = tài khoản đang chọn, cửa sổ hiện, không thu nhỏ,
// đang được focus, và không bị Cài đặt/hộp thoại/khóa app che vùng chat.
function isReallyViewing({
  accountId,
  activeAccountId,
  windowVisible,
  windowMinimized,
  windowFocused,
  settingsOpen,
  accountDialogOpen,
  locked,
} = {}) {
  return Boolean(
    accountId &&
      accountId === activeAccountId &&
      windowVisible &&
      !windowMinimized &&
      windowFocused &&
      !settingsOpen &&
      !accountDialogOpen &&
      !locked,
  );
}

// Chuẩn hóa để so khớp giữa các nguồn: bỏ dấu, thường hóa, gọn khoảng
// trắng, bỏ dấu ba chấm cắt ngắn và ký tự trang trí ở hai đầu.
function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/…/g, ' ')
    .replace(/\.{3,}/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Bỏ tiền tố loại cuộc trò chuyện khỏi tiêu đề: "Nhóm: X", "Group: X".
function stripConversationPrefix(title) {
  return String(title || '').replace(/^(nhóm|group|cộng đồng|community|kênh|channel)\s*:\s*/i, '').trim();
}

// Bỏ tiền tố người gửi trong preview nhóm: "An: nội dung" -> "nội dung".
// Chỉ bỏ khi tiền tố ngắn (tối đa 5 từ) hoặc trùng tên cuộc trò chuyện,
// tránh cắt nhầm nội dung thật có dấu hai chấm.
function stripSenderPrefix(body, conversationName = '') {
  const text = String(body || '').trim();
  const match = text.match(/^([^:\n]{1,60}):\s+(.+)$/s);
  if (!match) return text;
  const prefix = match[1].trim();
  const prefixNorm = normalizeText(prefix);
  const nameNorm = normalizeText(stripConversationPrefix(conversationName));
  if (prefixNorm && nameNorm && (prefixNorm === nameNorm || nameNorm.includes(prefixNorm) || prefixNorm.includes(nameNorm))) {
    return match[2].trim();
  }
  if (prefix.split(/\s+/).length <= 5 && !/[.!?]$/.test(prefix)) {
    return match[2].trim();
  }
  return text;
}

// Làm sạch preview trước khi so khớp/làm chữ ký: bỏ dòng trạng thái
// "Tin nhắn chưa đọc:" của Messenger (không phải nội dung tin), chỉ
// báo đang gõ và thời gian tương đối ở cuối — các thành phần biến
// động này không được tạo chữ ký mới hay thông báo mới.
function cleanPreviewText(value) {
  let text = String(value || '').replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 3; i += 1) {
    const stripped = text.replace(/^(tin nhắn chưa đọc|unread messages?|chưa đọc|unread)\s*:\s*/i, '').trim();
    if (stripped === text) break;
    text = stripped;
  }
  if (/^(tin nhắn chưa đọc|unread messages?|chưa đọc|unread)\s*:?$/i.test(text)) return '';
  if (/^(đang nhập|đang gõ|typing)(\s*\.\.\.|…)?$/i.test(text)) return '';
  text = text.replace(/\s*[·•|\-–—]\s*(\d+\s*(phút|giờ|ngày|tuần|tháng|năm|m|h|d|w)|vừa xong|now|hôm qua|yesterday)$/i, '').trim();
  return text;
}

function isGenericContent(body) {
  const norm = normalizeText(cleanPreviewText(body));
  if (!norm) return true;
  return /^(co tin nhan moi|tin nhan moi|new message|you have a new message|ban co tin nhan moi|tin nhan chua doc|unread message|unread messages|chua doc|unread|dang nhap|dang go|typing)$/.test(norm)
    || /^(da bay to cam xuc|reacted|da thich|liked)(\s|$)/.test(norm);
}

// Nội dung đính kèm/reaction: các nguồn diễn đạt rất khác nhau
// ("Đã gửi một ảnh" / "sent a photo" / "❤️") nên coi là cùng loại.
function isAttachmentLike(body) {
  const norm = normalizeText(body);
  if (!norm) return false;
  return /(da gui|sent|gui mot|photo|anh|video|sticker|nhan dan|tep|file|ghi am|voice|audio|reaction|bay to cam xuc|reacted|da thich|liked|cuoc goi|missed call|goi nho)/.test(norm)
    && norm.split(' ').length <= 12;
}

function contentMatches(a, b, conversationName = '') {
  const left = normalizeText(stripSenderPrefix(cleanPreviewText(a), conversationName));
  const right = normalizeText(stripSenderPrefix(cleanPreviewText(b), conversationName));
  if (!left || !right) return isGenericContent(a) || isGenericContent(b);
  if (left === right) return true;
  if (isAttachmentLike(a) && isAttachmentLike(b)) return true;
  const [shorter, longer] = left.length <= right.length ? [left, right] : [right, left];
  // Cắt ngắn: một bên là tiền tố của bên kia (đủ dài để không khớp nhầm
  // các tin ngắn phổ biến như "ok", "vâng").
  if (shorter.length >= 12 && longer.startsWith(shorter)) return true;
  if (shorter.length >= 20 && longer.includes(shorter)) return true;
  return false;
}

// Khóa cuộc trò chuyện: ưu tiên id trong href (/t/<id>, /direct/t/<id>),
// không có thì tên đã chuẩn hóa.
function conversationKey({ name = '', title = '', href = '', url = '' } = {}) {
  const rawUrl = String(href || url || '');
  const idMatch = rawUrl.match(/\/(?:t|direct\/t|chats?|conversation)\/([^/?#]+)/i);
  if (idMatch) return `id:${decodeURIComponent(idMatch[1]).toLowerCase()}`;
  const nameNorm = normalizeText(stripConversationPrefix(name || title));
  return nameNorm ? `name:${nameNorm}` : '';
}

function unreadSignature(item = {}) {
  return [
    conversationKey(item),
    normalizeText(stripSenderPrefix(cleanPreviewText(item.preview || ''), item.name || '')),
  ].join('\n');
}

// Khóa cũ giữ cho tương thích test/đọc code; cổng chống trùng mới không
// còn so khớp tuyệt đối bằng khóa này nữa.
function notifiedKey(name, preview) {
  return [normalizeText(stripConversationPrefix(name)), normalizeText(stripSenderPrefix(cleanPreviewText(preview), name))].join('\n');
}

// Preview của tin anh tự gửi ("Bạn: ...", "You: ...") không phải tin đến.
function isOwnMessagePreview(preview) {
  return /^(bạn|you)\s*:/i.test(String(preview || '').trim());
}

// Preview đổi không phải lúc nào cũng là tin mới: tự trả lời từ thiết
// bị khác, reaction, sửa/thu hồi tin, link preview tải xong, nội dung
// cắt ngắn rồi hiện đầy đủ, nhãn đính kèm đổi cách diễn đạt. Các dạng
// nhận diện được ở đây cập nhật trạng thái lặng lẽ, không báo mới.
// Giới hạn: preview đổi thành nội dung hoàn toàn khác do sửa tin mà
// không kèm nhãn sửa/thu hồi thì không phân biệt được với tin mới.
function isNonNewPreviewChange(previousBody, nextBody, conversationName = '') {
  const next = cleanPreviewText(nextBody);
  if (!next) return true;
  if (isOwnMessagePreview(next)) return true;
  if (isGenericContent(next)) return true;
  const norm = normalizeText(next);
  if (/(da thu hoi|tin nhan da bi thu hoi|message was unsent|unsent a message|da chinh sua|message was edited|edited a message|da xoa tin nhan)/.test(norm)) return true;
  if (!previousBody) return false;
  if (contentMatches(previousBody, next, conversationName)) return true;
  if (isAttachmentLike(previousBody) && isAttachmentLike(next)) return true;
  // Link preview tải xong: preview mới là URL/tên miền hoặc nội dung cũ
  // cộng thêm URL ở cuối.
  const prevNorm = normalizeText(stripSenderPrefix(cleanPreviewText(previousBody), conversationName));
  const nextNorm = normalizeText(stripSenderPrefix(next, conversationName));
  if (/^(https?|www)\b/.test(String(next).trim().toLowerCase())) return true;
  if (prevNorm && nextNorm.startsWith(prevNorm) && /(https?|www|\.(com|vn|net|org)\b)/.test(String(next).toLowerCase())) return true;
  return false;
}

function threadIdFromUrl(rawUrl) {
  const match = String(rawUrl || '').match(/\/(?:t|direct\/t|chats?|conversation)\/([^/?#]+)/i);
  return match ? decodeURIComponent(match[1]).toLowerCase() : '';
}

// Cổng chống trùng theo đợt chưa đọc (0.7.5, sửa theo kiểm thử độc
// lập của Múp) cho mọi nguồn (web / unread-fallback / dom-poll).
//
// Thuật ngữ số chưa đọc — phân biệt rõ hai loại:
// - conversationUnreadCount: số chưa đọc của CHÍNH hội thoại (badge
//   trên hàng DOM nếu lấy được). Watermark chốt theo số này.
// - accountUnreadCount: tổng số chưa đọc của cả tài khoản (tiêu đề
//   trang). Chỉ dùng cho thông báo chung chung không gắn hội thoại và
//   làm bằng chứng phụ; không dùng làm watermark của từng hội thoại
//   (hai hội thoại cùng chưa đọc, đọc một nơi không được chặn oan nơi
//   còn lại). Tham số unreadCount cũ là alias của
//   conversationUnreadCount để tương thích test cũ.
//
// Định danh hội thoại: thread ID trong href là khóa chính; tên hiển
// thị chỉ là alias tạm khi chưa biết ID. Name-only trước rồi ID sau
// (và ngược lại) hợp nhất một trạng thái, giữ watermark cao hơn và cờ
// đã báo. Hai hội thoại trùng tên nhưng khác thread ID không hợp nhất;
// tên người gửi trong nhóm (tiền tố preview) không phải định danh.
//
// Chốt không hết hạn theo thời gian. Chỉ báo tiếp khi có bằng chứng
// tin mới: message ID khác ID đã biết, conversationUnreadCount tăng
// so với lần quan sát gần nhất của chính hội thoại (kể cả đọc một
// phần rồi tăng lại dưới watermark cũ), hoặc preview thật đổi thành
// nội dung mới không thuộc nhóm isNonNewPreviewChange. Preview thật
// đầu tiên sau thông báo chung chung là bổ sung thông tin cho cùng
// tin — cập nhật lặng lẽ, không hết hạn; message ID học được lúc đó
// lưu làm ID của tin đã báo. Lặp trạng thái chưa đọc (tiêu đề nhấp
// nháy, poll/MutationObserver, web Notification bắn lại, hàng biến
// mất/xuất hiện lại) luôn bị chặn.
//
// Xóa chốt chỉ khi có bằng chứng đã đọc ổn định: observeState với
// readStable + tổng chưa đọc 0, unread của chính hội thoại về 0, hoặc
// confirmRead đúng hội thoại. Hàng biến mất khỏi DOM (ảo hóa, cuộn,
// tìm kiếm, tải lại, DOM tạm trống) không bao giờ xóa chốt.
//
// Cầu dao: tối đa 8 thông báo/tài khoản trong 30 giây. Phần vượt
// không bị mất: cổng trả retryAfterMs + retryKey (định danh hội thoại
// + nội dung chuẩn hóa, alias cùng hội thoại cùng một khóa) để main
// xếp hàng thử lại sau cửa sổ; chốt không cập nhật khi bị cầu dao
// chặn nên lần thử lại vẫn báo được.
function createNotificationGate({
  breakerMax = 8,
  breakerWindowMs = 30 * 1000,
  maxEpisodesPerAccount = 200,
} = {}) {
  const byAccount = new Map();

  function stateFor(accountId) {
    let state = byAccount.get(accountId);
    if (!state) {
      state = { episodes: [], acceptedAt: [], circuitBlocked: 0, lastWatermark: 0, genericWatermark: 0 };
      byAccount.set(accountId, state);
    }
    return state;
  }

  function mergeEpisodes(state, target, source) {
    target.convWatermark = Math.max(target.convWatermark || 0, source.convWatermark || 0);
    target.lastObservedConvCount = Math.max(target.lastObservedConvCount ?? -1, source.lastObservedConvCount ?? -1);
    if ((source.lastRealAt || 0) > (target.lastRealAt || 0) && source.lastRealBody) {
      target.lastRealBody = source.lastRealBody;
      target.lastRealAt = source.lastRealAt;
    }
    target.genericAt = [target.genericAt, source.genericAt].filter(Boolean).sort((a, b) => a - b)[0] || 0;
    target.messageId = target.messageId || source.messageId || '';
    target.notifiedCount = (target.notifiedCount || 0) + (source.notifiedCount || 0);
    target.accountWatermark = Math.max(target.accountWatermark || 0, source.accountWatermark || 0);
    target.seeded = Boolean(target.seeded && source.seeded);
    for (const src of source.sources || []) target.sources.add(src);
    state.episodes = state.episodes.filter((episode) => episode !== source);
    return target;
  }

  // Tìm + hợp nhất alias. Có thread ID thì chỉ khớp theo ID, trừ một
  // episode name-only duy nhất cùng tên (chưa có ID) được nâng cấp
  // thành episode có ID. Không có ID thì khớp theo tên chỉ khi duy
  // nhất; trùng tên nhiều hội thoại thì không đoán.
  function resolveEpisode(state, threadId, nameNorm) {
    const byId = threadId ? state.episodes.find((e) => e.threadId === threadId) : null;
    const nameMatches = nameNorm ? state.episodes.filter((e) => e.nameNorm === nameNorm) : [];
    if (threadId) {
      const nameOnly = nameMatches.filter((e) => !e.threadId);
      if (byId && nameOnly.length === 1 && nameOnly[0] !== byId) {
        return mergeEpisodes(state, byId, nameOnly[0]);
      }
      if (byId) return byId;
      if (nameOnly.length === 1) return nameOnly[0];
      return null;
    }
    if (nameMatches.length === 1) return nameMatches[0];
    const nameOnly = nameMatches.filter((e) => !e.threadId);
    if (nameOnly.length === 1 && nameMatches.length > 1) return nameOnly[0];
    return null;
  }

  function newEpisode({ threadId, nameNorm, generic, cleanBody, convCount, messageId, source, now, seeded }) {
    return {
      threadId: threadId || '',
      convKey: threadId ? `id:${threadId}` : (nameNorm ? `name:${nameNorm}` : ''),
      nameNorm: nameNorm || '',
      convWatermark: Math.max(convCount || 0, seeded ? 0 : 1),
      accountWatermark: 0,
      lastObservedConvCount: convCount === null ? -1 : convCount,
      lastRealBody: generic ? '' : cleanBody,
      lastRealAt: generic ? 0 : now,
      lastPreviewChangeAt: 0,
      genericAt: generic ? now : 0,
      messageId: messageId ? String(messageId) : '',
      sources: new Set(source ? [source] : []),
      lastAt: now,
      notifiedCount: seeded ? 0 : 1,
      seeded: Boolean(seeded),
    };
  }

  function learnIdentity(episode, threadId, nameNorm, genericName) {
    if (threadId && !episode.threadId) {
      episode.threadId = threadId;
      episode.convKey = `id:${threadId}`;
    }
    if (nameNorm && !genericName && !episode.nameNorm) episode.nameNorm = nameNorm;
  }

  // Ghi baseline lúc khởi động: hội thoại đã chưa đọc từ trước không
  // báo lại tin cũ; tin đến sau (preview/count/ID đổi) báo đúng 1 lần.
  function seed({ accountId, name = '', title = '', body = '', href = '', url = '', conversationUnreadCount = null, unreadCount = null, messageId = '', now = Date.now() } = {}) {
    if (!accountId) return { seeded: false };
    const state = stateFor(accountId);
    const threadId = threadIdFromUrl(href || url);
    const nameNorm = normalizeText(stripConversationPrefix(name || title));
    if (!threadId && !nameNorm) return { seeded: false };
    const convCount = conversationUnreadCount ?? unreadCount;
    const count = convCount === null || convCount === undefined ? null : Math.max(0, Number(convCount) || 0);
    const generic = isGenericContent(body);
    const cleanBody = cleanPreviewText(body);
    let episode = resolveEpisode(state, threadId, nameNorm);
    if (!episode) {
      episode = newEpisode({ threadId, nameNorm, generic, cleanBody, convCount: count, messageId, source: 'seed', now, seeded: true });
      state.episodes.push(episode);
    } else {
      learnIdentity(episode, threadId, nameNorm, false);
      if (count !== null) {
        episode.convWatermark = Math.max(episode.convWatermark || 0, count);
        episode.lastObservedConvCount = count;
      }
      if (!generic && cleanBody && !episode.lastRealBody) {
        episode.lastRealBody = cleanBody;
        episode.lastRealAt = now;
      }
      if (messageId && !episode.messageId) episode.messageId = String(messageId);
    }
    return { seeded: true };
  }

  function checkAndRemember({
    accountId,
    name = '',
    title = '',
    body = '',
    href = '',
    url = '',
    source = 'web',
    now = Date.now(),
    unreadCount = null,
    conversationUnreadCount = null,
    accountUnreadCount = null,
    unreadBefore = null,
    messageId = '',
  } = {}) {
    if (!accountId) return { duplicate: false, reason: 'no-account' };
    const state = stateFor(accountId);
    const threadId = threadIdFromUrl(href || url);
    const nameNorm = normalizeText(stripConversationPrefix(name || title));
    const genericName = !nameNorm || /^(messenger|facebook|zalo|telegram|instagram|whatsapp)$/.test(nameNorm);
    const generic = isGenericContent(body);
    const cleanBody = cleanPreviewText(body);
    const convRaw = conversationUnreadCount ?? unreadCount;
    const convCount = convRaw === null || convRaw === undefined ? null : Math.max(0, Number(convRaw) || 0);
    const accountCount = accountUnreadCount === null || accountUnreadCount === undefined
      ? null : Math.max(0, Number(accountUnreadCount) || 0);
    const episode = (genericName && generic && !threadId)
      ? null
      : resolveEpisode(state, threadId, genericName ? '' : nameNorm);
    const watermarkBefore = episode ? (episode.convWatermark || 0) : state.genericWatermark;
    const base = {
      convKey: episode?.convKey || (threadId ? `id:${threadId}` : (nameNorm ? `name:${nameNorm}` : '')),
      unreadBefore: unreadBefore === null ? watermarkBefore : unreadBefore,
      unreadAfter: convCount === null ? (accountCount === null ? watermarkBefore : accountCount) : convCount,
      watermarkBefore,
    };
    const silent = (reason, extra = {}) => {
      if (episode) {
        learnIdentity(episode, threadId, nameNorm, genericName);
        if (messageId && !episode.messageId) episode.messageId = String(messageId);
        if (convCount !== null) episode.lastObservedConvCount = convCount;
        episode.lastAt = now;
      }
      return { duplicate: true, reason, ...base, ...extra };
    };

    let allowReason = '';
    if (!episode && genericName && generic && !threadId) {
      // Chung chung không gắn hội thoại: chốt theo tổng chưa đọc tài
      // khoản. Preview/tên thật đến sau xử lý ở nhánh episode/seed.
      const total = accountCount ?? convCount;
      const knownWatermark = Math.max(
        state.genericWatermark,
        state.lastWatermark,
        state.episodes.reduce((sum, e) => sum + (e.notifiedCount > 0 ? (e.convWatermark || 0) : 0), 0),
      );
      if ((state.genericWatermark > 0 || state.episodes.some((e) => e.notifiedCount > 0))
        && (total === null || total <= knownWatermark)) {
        return { duplicate: true, reason: 'generic-account-episode', ...base };
      }
      allowReason = 'generic-account-new-episode';
    } else if (!episode) {
      // Tên thật đến sau thông báo chung chung toàn tài khoản mà tổng
      // chưa đọc không tăng và chưa có episode nào: đây là bổ sung
      // thông tin cho tin đã báo, ghi episode lặng lẽ, không báo lại.
      const total = accountCount ?? convCount;
      if (state.genericWatermark > 0 && state.episodes.length === 0
        && (total === null || total <= state.genericWatermark)) {
        const created = newEpisode({
          threadId, nameNorm: genericName ? '' : nameNorm, generic, cleanBody,
          convCount, messageId, source, now, seeded: false,
        });
        created.notifiedCount = 1;
        state.episodes.push(created);
        return {
          duplicate: true, reason: 'preview-upgrade-silent', ...base,
          silentUpdate: { name: name || title, body: cleanBody, href: href || url },
        };
      }
      allowReason = 'new-episode';
    } else {
      const convIncreased = convCount !== null
        && episode.lastObservedConvCount >= 0
        && convCount > episode.lastObservedConvCount;
      const idChanged = Boolean(messageId && episode.messageId && String(messageId) !== episode.messageId);
      const previewIsNew = !generic && episode.lastRealBody
        && !isNonNewPreviewChange(episode.lastRealBody, cleanBody, name || title);
      if (idChanged && !generic && !isOwnMessagePreview(cleanBody)
        && !/(da thu hoi|tin nhan da bi thu hoi|message was unsent|da chinh sua|message was edited)/.test(normalizeText(cleanBody))) {
        allowReason = 'message-id-change';
      } else if (convIncreased && !generic && episode.lastRealBody
        && contentMatches(cleanBody, episode.lastRealBody, name || title)
        && episode.lastPreviewChangeAt && now - episode.lastPreviewChangeAt < 4000) {
        // Preview đổi đã báo tin này trước khi số chưa đọc kịp tăng;
        // bản sao mang số mới là cùng một tin. Cập nhật watermark +
        // preview cuối để poll sau không báo lại, không giữ preview cũ.
        episode.convWatermark = Math.max(episode.convWatermark || 0, convCount);
        episode.lastRealBody = cleanBody;
        episode.lastRealAt = now;
        return silent('count-copy-after-preview');
      } else if (convIncreased) {
        allowReason = 'unread-count-increase';
      } else if (accountCount !== null && unreadBefore !== null && unreadBefore < accountCount
        && accountCount > (episode.accountWatermark || 0)
        && !generic && episode.lastRealBody
        && contentMatches(cleanBody, episode.lastRealBody, name || title)
        && episode.lastPreviewChangeAt && now - episode.lastPreviewChangeAt < 4000) {
        episode.accountWatermark = accountCount;
        episode.lastRealBody = cleanBody;
        episode.lastRealAt = now;
        return silent('count-copy-after-preview');
      } else if (accountCount !== null && unreadBefore !== null && unreadBefore < accountCount
        && accountCount > (episode.accountWatermark || 0)) {
        // Tổng tài khoản tăng thật (tiêu đề) và hội thoại này là hàng
        // chưa đọc được extract xác định: bằng chứng tin mới khi số
        // chưa đọc từng hội thoại không lấy được. Nhấp nháy 0->1
        // không vượt accountWatermark đã báo nên vẫn bị chặn.
        allowReason = 'account-unread-increase';
      } else if (!generic && !episode.lastRealBody) {
        // Preview thật đầu tiên sau thông báo chung chung/seed trống:
        // bổ sung lặng lẽ, KHÔNG hết hạn theo thời gian. Chỉ báo thêm
        // khi count vượt watermark hoặc message ID khác ID đã biết
        // (hai nhánh trên đã xét trước).
        episode.lastRealBody = cleanBody;
        episode.lastRealAt = now;
        return silent('preview-upgrade-silent', {
          silentUpdate: { name: name || title, body: cleanBody, href: href || url },
        });
      } else if (previewIsNew) {
        allowReason = 'preview-change';
      } else if (!generic && episode.lastRealBody
        && isNonNewPreviewChange(episode.lastRealBody, cleanBody, name || title)) {
        // Reaction/sửa/thu hồi/link preview/cắt ngắn/tự trả lời: cập
        // nhật preview cuối lặng lẽ (trừ reaction giữ nội dung thật).
        if (!isGenericContent(cleanBody)) {
          episode.lastRealBody = cleanBody;
          episode.lastRealAt = now;
        }
        return silent('preview-non-new-change', {
          silentUpdate: { name: name || title, body: cleanBody, href: href || url },
        });
      } else {
        return silent(generic ? 'generic-episode' : 'same-content-episode');
      }
    }

    // Cầu dao: phần vượt xếp hàng thử lại, không cập nhật chốt.
    state.acceptedAt = state.acceptedAt.filter((at) => now - at < breakerWindowMs);
    if (state.acceptedAt.length >= breakerMax) {
      state.circuitBlocked += 1;
      const oldest = Math.min(...state.acceptedAt);
      return {
        duplicate: true,
        reason: 'circuit-breaker',
        circuitBlocked: state.circuitBlocked,
        retryAfterMs: Math.max(250, breakerWindowMs - (now - oldest) + 100),
        retryKey: [threadId ? `id:${threadId}` : `name:${nameNorm}`, normalizeText(stripSenderPrefix(cleanBody, name || title))].join('\n'),
        ...base,
      };
    }
    state.acceptedAt.push(now);

    if (genericName && generic && !threadId && !episode) {
      const total = accountCount ?? convCount;
      state.genericWatermark = Math.max(state.genericWatermark, total || 0, 1);
      state.lastWatermark = Math.max(state.lastWatermark, state.genericWatermark);
      return { duplicate: false, reason: allowReason, watermarkAfter: state.genericWatermark, ...base };
    }
    if (episode) {
      learnIdentity(episode, threadId, nameNorm, genericName);
      if (convCount !== null) {
        episode.convWatermark = Math.max(episode.convWatermark || 0, convCount);
        episode.lastObservedConvCount = convCount;
      } else if (!episode.convWatermark) {
        episode.convWatermark = 1;
      }
      if (!generic) {
        episode.lastRealBody = cleanBody;
        episode.lastRealAt = now;
        if (['preview-change', 'message-id-change'].includes(allowReason)) {
          episode.lastPreviewChangeAt = now;
        }
      } else if (!episode.genericAt) {
        episode.genericAt = now;
      }
      if (messageId) episode.messageId = String(messageId);
      episode.sources.add(source);
      episode.lastAt = now;
      episode.notifiedCount += 1;
      episode.seeded = false;
      if (accountCount !== null) {
        state.lastWatermark = Math.max(state.lastWatermark, accountCount);
        episode.accountWatermark = Math.max(episode.accountWatermark || 0, accountCount);
      }
      return { duplicate: false, reason: allowReason, watermarkAfter: episode.convWatermark, ...base };
    }
    const created = newEpisode({
      threadId, nameNorm: genericName ? '' : nameNorm, generic, cleanBody,
      convCount, messageId, source, now, seeded: false,
    });
    state.episodes.push(created);
    if (accountCount !== null) {
      state.lastWatermark = Math.max(state.lastWatermark, accountCount);
      created.accountWatermark = accountCount;
    }
    if (state.episodes.length > maxEpisodesPerAccount) {
      state.episodes = state.episodes.slice(-maxEpisodesPerAccount);
    }
    return { duplicate: false, reason: allowReason, watermarkAfter: created.convWatermark, ...base };
  }

  // Quan sát trạng thái đọc. Chỉ xóa chốt khi đã đọc ổn định:
  // readStable + tổng 0 (+ DOM 0 hoặc đang xem), unread chính hội
  // thoại về 0 qua conversationCounts, hoặc readConversationKeys
  // tường minh. domConversationKeys (hàng đang thấy) vắng mặt không
  // xóa gì — ảo hóa/cuộn/tìm kiếm/tải lại/DOM trống đều an toàn.
  function observeState({
    accountId,
    unreadCount = null,
    accountUnreadCount = null,
    viewing = false,
    domUnreadCount = null,
    domConversationKeys = null,
    conversationCounts = null,
    readConversationKeys = null,
    readStable = false,
  } = {}) {
    if (!accountId) return { reset: false };
    const state = stateFor(accountId);
    let changed = false;
    if (Array.isArray(conversationCounts)) {
      for (const entry of conversationCounts) {
        const threadId = threadIdFromUrl(entry?.href || entry?.url || '');
        const nameNorm = normalizeText(stripConversationPrefix(entry?.name || entry?.title || ''));
        const episode = resolveEpisode(state, threadId, nameNorm);
        if (!episode) continue;
        const count = Math.max(0, Number(entry?.count ?? entry?.conversationUnreadCount) || 0);
        episode.lastObservedConvCount = count;
        if (count === 0) {
          state.episodes = state.episodes.filter((e) => e !== episode);
          changed = true;
        }
      }
    }
    if (Array.isArray(readConversationKeys)) {
      for (const key of readConversationKeys.filter(Boolean)) {
        const before = state.episodes.length;
        if (String(key).startsWith('id:')) {
          state.episodes = state.episodes.filter((e) => e.threadId !== String(key).slice(3));
        } else if (String(key).startsWith('name:')) {
          const matches = state.episodes.filter((e) => e.nameNorm === String(key).slice(5));
          if (matches.length === 1) state.episodes = state.episodes.filter((e) => e !== matches[0]);
        }
        if (state.episodes.length !== before) changed = true;
      }
    }
    const totalRaw = accountUnreadCount ?? unreadCount;
    const total = totalRaw === null || totalRaw === undefined ? null : Math.max(0, Number(totalRaw) || 0);
    if (readStable && total === 0 && (domUnreadCount === 0 || viewing)) {
      const had = state.episodes.length > 0 || state.genericWatermark > 0;
      state.episodes = [];
      state.genericWatermark = 0;
      state.lastWatermark = 0;
      return { reset: had || changed };
    }
    return { reset: changed };
  }

  function confirmRead(accountId, { name = '', title = '', href = '', url = '' } = {}) {
    if (!accountId) return { reset: false };
    const state = stateFor(accountId);
    const threadId = threadIdFromUrl(href || url);
    const nameNorm = normalizeText(stripConversationPrefix(name || title));
    if (!threadId && !nameNorm) {
      const had = state.episodes.length > 0 || state.genericWatermark > 0;
      state.episodes = [];
      state.genericWatermark = 0;
      state.lastWatermark = 0;
      return { reset: had };
    }
    const episode = resolveEpisode(state, threadId, nameNorm);
    if (!episode) return { reset: false };
    state.episodes = state.episodes.filter((e) => e !== episode);
    return { reset: true };
  }

  function stats(accountId) {
    const state = byAccount.get(accountId);
    return {
      episodes: state?.episodes.length || 0,
      circuitBlocked: state?.circuitBlocked || 0,
      lastWatermark: state?.lastWatermark || 0,
    };
  }

  return { checkAndRemember, observeState, confirmRead, seed, stats };
}

// Quyết định một vòng DOM poll.
// - seeded=false: lần đầu thấy danh sách, chỉ ghi baseline, không báo
//   tin cũ.
// - viewing=true: anh đang xem thật, cập nhật baseline im lặng.
// - Baseline là Map chữ ký -> lần thấy gần nhất, giữ cả phiên kể cả
//   khi hàng biến mất khỏi DOM ảo hóa/score dao động, nên hàng xuất
//   hiện lại không bị báo lại. Hàng đang hiện được làm mới thời gian.
// - Hàng mới (chữ ký chưa từng thấy trong thời gian giữ) là tin mới,
//   kể cả khi tổng số chưa đọc không tăng. Cổng chống trùng ở
//   handleWebNotification quyết định cuối cùng việc tạo thông báo.
// - Giới hạn số banner mỗi vòng, ưu tiên hàng trên cùng (mới nhất);
//   hàng vượt giới hạn vẫn vào baseline để không báo dồn ở vòng sau.
function decideDomPoll({
  seeded,
  baseline,
  items,
  viewing,
  now = Date.now(),
  retentionMs = Infinity,
  maxNotify = 5,
} = {}) {
  const current = (Array.isArray(items) ? items : [])
    .filter((item) => item?.name)
    .slice()
    .sort((a, b) => (Number(a.top ?? 0) - Number(b.top ?? 0)));
  const previous = baseline instanceof Map
    ? baseline
    : new Map([...(baseline || [])].map((signature) => [signature, now]));
  const nextBaseline = new Map();
  for (const [signature, seenAt] of previous) {
    if (now - seenAt <= retentionMs) nextBaseline.set(signature, seenAt);
  }
  // Baseline giữ cả phiên (chỉ chặn trần bộ nhớ): hàng biến mất khỏi
  // DOM ảo hóa/cuộn/tìm kiếm rồi xuất hiện lại không báo lại.
  while (nextBaseline.size > 1000) {
    nextBaseline.delete(nextBaseline.keys().next().value);
  }
  const currentSignatures = new Map();
  for (const item of current) {
    const signature = unreadSignature(item);
    if (!currentSignatures.has(signature)) currentSignatures.set(signature, item);
    nextBaseline.set(signature, now);
  }
  if (!seeded || viewing) {
    return { notify: [], nextBaseline, seeded: true };
  }
  const notify = [];
  for (const [signature, item] of currentSignatures) {
    if (notify.length >= maxNotify) break;
    if (previous.has(signature) && now - previous.get(signature) <= retentionMs) continue;
    if (isOwnMessagePreview(item.preview)) continue;
    notify.push(item);
  }
  return { notify, nextBaseline, seeded: true };
}

module.exports = {
  NOTIFICATION_TIMING,
  isReallyViewing,
  normalizeText,
  cleanPreviewText,
  isGenericContent,
  stripConversationPrefix,
  stripSenderPrefix,
  isGenericContent,
  contentMatches,
  conversationKey,
  unreadSignature,
  notifiedKey,
  isOwnMessagePreview,
  createNotificationGate,
  isNonNewPreviewChange,
  threadIdFromUrl,
  decideDomPoll,
};
