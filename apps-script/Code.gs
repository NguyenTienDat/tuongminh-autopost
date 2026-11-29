/**
 * TƯỜNG MINH – HỆ THỐNG ĐĂNG BÀI TỰ ĐỘNG
 * Chạy trong Google Apps Script gắn với Sheet "Tường Minh – Bảng điều khiển đăng bài".
 *
 * Vai trò:  lịch hẹn giờ · bot Telegram duyệt bài · đăng Facebook · gọi Claude viết bài.
 * Bí mật (token) lưu trong Script Properties, KHÔNG lưu trong Sheet:
 *   TELEGRAM_TOKEN, FB_PAGE_ID, FB_PAGE_TOKEN, ROUTINE_ID, ROUTINE_TOKEN
 *   (TELEGRAM_CHAT_ID được tự lưu khi anh nhắn /start cho bot lần đầu)
 *
 * Cài đặt: xem docs/HUONG-DAN.md. Chạy hàm caiDat() một lần.
 */

const GRAPH = 'https://graph.facebook.com/v23.0';
const SH = { CONFIG: 'Config', POSTS: 'Bài viết', IDEAS: 'Ý tưởng', LOG: 'Log', ORDERS: 'Đơn hàng' };
// Cột trong tab "Bài viết" (1-based)
const P = { ID: 1, CREATED: 2, SOURCE: 3, TOPIC: 4, TEXT: 5, TEMPLATE: 6, IMGJSON: 7, IMG: 8, PROMPT: 9,
  STATUS: 10, EDIT: 11, EDITS: 12, TIME: 13, TGMSG: 14, FBID: 15, LINK: 16, NOTE: 17 };
const NCOL = 17;
// Trạng thái
const S = { CAN_VIET: 'CAN_VIET', DANG_VIET: 'DANG_VIET', CHO_GUI: 'CHO_GUI', CHO_DUYET: 'CHO_DUYET',
  CAN_SUA: 'CAN_SUA', CHON_GIO: 'CHON_GIO', DA_DUYET: 'DA_DUYET', DANG_DANG: 'DANG_DANG', DA_DANG: 'DA_DANG', BO: 'BO', LOI: 'LOI', QUA_GIO: 'QUA_GIO' };
const DAYS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const TZ = 'Asia/Ho_Chi_Minh';

/* ============================ CÀI ĐẶT ============================ */

/** Chạy 1 lần sau khi dán token. Tạo trigger chạy mỗi phút + kiểm tra kết nối. */
function caiDat() {
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('tick').timeBased().everyMinutes(1).create();
  const ss = SpreadsheetApp.getActive();
  ss.getSheetByName(SH.POSTS).getRange('M:M').setNumberFormat('@'); // giờ đăng dạng chữ
  const p = props();
  const report = [];
  report.push(p.TELEGRAM_TOKEN ? '✅ Có TELEGRAM_TOKEN' : '❌ Thiếu TELEGRAM_TOKEN');
  report.push(p.FB_PAGE_ID && p.FB_PAGE_TOKEN ? '✅ Có token Facebook' : '⚠️ Chưa có FB_PAGE_ID / FB_PAGE_TOKEN (chưa đăng được)');
  report.push(p.ROUTINE_ID && p.ROUTINE_TOKEN ? '✅ Có ROUTINE_ID / ROUTINE_TOKEN' : '⚠️ Chưa có ROUTINE_ID / ROUTINE_TOKEN (Claude chưa tự chạy được)');
  if (p.FB_PAGE_TOKEN) {
    try {
      const r = JSON.parse(UrlFetchApp.fetch(`${GRAPH}/${p.FB_PAGE_ID}?fields=name&access_token=${p.FB_PAGE_TOKEN}`).getContentText());
      report.push('✅ Kết nối Fanpage: ' + r.name);
    } catch (e) { report.push('❌ Token Facebook lỗi: ' + e.message); }
  }
  if (p.TELEGRAM_TOKEN) {
    tg('deleteWebhook', {});
    // Bỏ toàn bộ tin nhắn/nút bấm cũ còn tồn trên Telegram để không bị xử lý lại
    const pend = tg('getUpdates', { offset: -1, timeout: 0 });
    if (pend.ok && pend.result.length) {
      const next = pend.result[pend.result.length - 1].update_id + 1;
      tg('getUpdates', { offset: next, timeout: 0, limit: 1 });
      setProp('TG_OFFSET', next);
      report.push('🧹 Đã bỏ các tin nhắn cũ còn tồn trên Telegram');
    }
  }
  log('caiDat', 'INFO', report.join(' | '));
  Logger.log(report.join('\n'));
  return report.join('\n');
}

/** Gỡ toàn bộ trigger (tắt hẳn hệ thống). */
function goCaiDat() { ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t)); }

/* ============================ VÒNG LẶP CHÍNH ============================ */

function tick() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    pollTelegram();
    const m = new Date().getMinutes();
    const rows = readPosts();
    sendPending(rows);
    publishDue(rows);
    if (m % 5 === 0) {           // việc nặng hơn: 5 phút một lần
      scheduleSlots(rows);
      remindAndExpire(rows);
      watchIdeasSheet();
    }
    retryClaudeIfStuck(rows);
  } catch (e) {
    log('tick', 'ERROR', e.stack || e.message);
    notifyErrorOnce('tick', e.message);
  } finally {
    lock.releaseLock();
  }
}

/* ============================ CẤU HÌNH ============================ */

function props() {
  const raw = PropertiesService.getScriptProperties().getProperties();
  const out = {};
  Object.keys(raw).forEach((k) => { out[k.trim()] = String(raw[k]).trim(); }); // bỏ dấu cách/xuống dòng khi dán token
  return out;
}
function setProp(k, v) { PropertiesService.getScriptProperties().setProperty(k, String(v)); }

function cfg() {
  const v = SpreadsheetApp.getActive().getSheetByName(SH.CONFIG).getDataRange().getValues();
  const c = {};
  v.slice(1).forEach((r) => { if (r[0]) c[String(r[0]).trim()] = String(r[1]).trim(); });
  return c;
}

/* ============================ TAB "BÀI VIẾT" ============================ */

function postsSheet() { return SpreadsheetApp.getActive().getSheetByName(SH.POSTS); }

function readPosts() {
  const sh = postsSheet();
  const n = sh.getLastRow() - 1;
  if (n < 1) return [];
  return sh.getRange(2, 1, n, NCOL).getValues().map((r, i) => ({ row: i + 2, v: r }));
}

function setCells(row, obj) { // obj: {colIndex: value}
  const sh = postsSheet();
  Object.keys(obj).forEach((c) => sh.getRange(row, Number(c)).setValue(obj[c]));
}

function findPost(id) { return readPosts().find((p) => String(p.v[P.ID - 1]) === String(id)); }

function newId() { return 'B' + Utilities.formatDate(new Date(), TZ, 'yyMMdd-HHmmss') + Math.floor(Math.random() * 90 + 10); }

function appendPost(source, topic, time, note) {
  const id = newId();
  const r = new Array(NCOL).fill('');
  r[P.ID - 1] = id; r[P.CREATED - 1] = fmt(new Date()); r[P.SOURCE - 1] = source; r[P.TOPIC - 1] = topic || '';
  r[P.STATUS - 1] = S.CAN_VIET; r[P.EDITS - 1] = 0; r[P.TIME - 1] = time || ''; r[P.NOTE - 1] = note || '';
  postsSheet().appendRow(r);
  return id;
}

/* ============================ LỊCH ĐĂNG TỰ ĐỘNG ============================ */

/** Giờ đăng dạng chữ 'yyyy-MM-dd HH:mm' dù ô đang là Date hay chữ. */
function tstr(v) { return v instanceof Date ? fmt(v) : String(v || '').slice(0, 16); }
function fmt(d) { return Utilities.formatDate(d, TZ, 'yyyy-MM-dd HH:mm'); }
function parseTime(s) {
  if (!s) return null;
  if (s instanceof Date) return s;
  const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{1,2}):(\d{2})/);
  if (!m) return null;
  // Giờ Việt Nam (UTC+7)
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 7, +m[5]));
}

/** Các khung giờ sắp tới trong [now, now + hours] theo Config. */
function upcomingSlots(c, hours) {
  const times = (c.GIO_DANG || '19:00').split(',').map((x) => x.trim()).filter(Boolean);
  const days = (c.NGAY_DANG || DAYS.join(',')).split(',').map((x) => x.trim().toUpperCase());
  const now = new Date();
  const out = [];
  for (let d = 0; d <= 2; d++) {
    const day = new Date(now.getTime() + d * 86400000);
    const ymd = Utilities.formatDate(day, TZ, 'yyyy-MM-dd');
    const dow = DAYS[Number(Utilities.formatDate(day, TZ, 'u')) % 7];
    if (!days.includes(dow)) continue;
    times.forEach((t) => {
      const s = `${ymd} ${t.length === 4 ? '0' + t : t}`;
      const at = parseTime(s);
      if (at && at > now && at - now <= hours * 3600000) out.push(s);
    });
  }
  return out;
}

function scheduleSlots(rows) {
  const c = cfg();
  if ((c.TU_DONG || 'BAT') !== 'BAT') return;
  const lead = Number(c.TAO_BAI_TRUOC || 4);
  const taken = new Set(rows.filter((p) => p.v[P.STATUS - 1] !== S.BO).map((p) => tstr(p.v[P.TIME - 1])));
  let created = 0;
  upcomingSlots(c, lead).forEach((slot) => {
    if (taken.has(slot)) return;
    appendPost('AUTO', '', slot, 'Tạo tự động cho khung giờ ' + slot);
    created++;
  });
  if (created) fireClaude(`Có ${created} khung giờ mới cần viết bài.`);
}

/* ============================ GỌI CLAUDE ============================ */

function fireClaude(reason) {
  const p = props();
  if (!p.ROUTINE_ID || !p.ROUTINE_TOKEN) { log('claude', 'WARN', 'Chưa cấu hình ROUTINE_ID/ROUTINE_TOKEN'); return false; }
  if (Date.now() - Number(p.LAST_FIRE || 0) < 2 * 60000) { // Claude vừa được gọi: lần chạy đó sẽ xử lý luôn việc mới
    log('claude', 'INFO', 'Bỏ qua gọi trùng (vừa gọi < 2 phút): ' + reason);
    return true;
  }
  const res = UrlFetchApp.fetch(`https://api.anthropic.com/v1/claude_code/routines/${p.ROUTINE_ID}/fire`, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + p.ROUTINE_TOKEN, 'anthropic-version': '2023-06-01',
      'anthropic-beta': 'experimental-cc-routine-2026-04-01' },
    payload: JSON.stringify({ text: `Lý do kích hoạt: ${reason}\nThời điểm: ${fmt(new Date())}` }),
  });
  const code = res.getResponseCode();
  setProp('LAST_FIRE', Date.now());
  if (code === 200) { log('claude', 'INFO', 'Đã gọi Claude: ' + reason); return true; }
  log('claude', 'ERROR', `Gọi Claude lỗi ${code}: ${res.getContentText().slice(0, 300)}`);
  notifyErrorOnce('claude' + code, `Không gọi được Claude (mã ${code}). Kiểm tra ROUTINE_TOKEN.`);
  return false;
}

/** Nếu có việc cho Claude mà >20 phút chưa xong thì gọi lại (tối đa mỗi 20 phút). */
function retryClaudeIfStuck(rows) {
  const pending = rows.filter((p) => [S.CAN_VIET, S.CAN_SUA, S.DANG_VIET].includes(p.v[P.STATUS - 1]));
  const ideaSh = SpreadsheetApp.getActive().getSheetByName(SH.IDEAS);
  const ideasWaiting = ideaSh.getLastRow() > 1 && ideaSh.getRange(2, 4, ideaSh.getLastRow() - 1, 1).getValues().some((r) => r[0] === 'MOI');
  if (!pending.length && !ideasWaiting) return;
  const last = Number(props().LAST_FIRE || 0);
  if (Date.now() - last < 20 * 60000) return;
  // Bài DANG_VIET quá 20 phút -> trả về hàng chờ
  pending.filter((p) => p.v[P.STATUS - 1] === S.DANG_VIET).forEach((p) => {
    setCells(p.row, { [P.STATUS]: p.v[P.EDIT - 1] ? S.CAN_SUA : S.CAN_VIET });
  });
  fireClaude('Còn bài chưa xử lý xong, chạy lại.');
}

/** Anh tự gõ ý tưởng vào tab "Ý tưởng" -> gọi Claude. */
function watchIdeasSheet() {
  const sh = SpreadsheetApp.getActive().getSheetByName(SH.IDEAS);
  const n = sh.getLastRow() - 1;
  if (n < 1) return;
  const v = sh.getRange(2, 1, n, 6).getValues();
  let fresh = 0;
  v.forEach((r, i) => {
    if (r[0] && !r[3]) { sh.getRange(i + 2, 3, 1, 3).setValues([[r[2] || 'sheet', 'MOI', fmt(new Date())]]); fresh++; }
  });
  if (fresh) fireClaude(`Có ${fresh} ý tưởng mới trong tab Ý tưởng.`);
}

/* ============================ TELEGRAM ============================ */

function tg(method, payload) {
  const res = UrlFetchApp.fetch(`https://api.telegram.org/bot${props().TELEGRAM_TOKEN}/${method}`, {
    method: 'post', payload: payload, muteHttpExceptions: true });
  const j = JSON.parse(res.getContentText());
  if (!j.ok) log('telegram', 'WARN', method + ': ' + j.description);
  return j;
}
function tgJson(method, obj) {
  const res = UrlFetchApp.fetch(`https://api.telegram.org/bot${props().TELEGRAM_TOKEN}/${method}`, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify(obj), muteHttpExceptions: true });
  const j = JSON.parse(res.getContentText());
  if (!j.ok) log('telegram', 'WARN', method + ': ' + j.description);
  return j;
}
function say(text, extra) {
  const chat = props().TELEGRAM_CHAT_ID;
  if (!chat) return null;
  return tgJson('sendMessage', Object.assign({ chat_id: chat, text: text, disable_web_page_preview: true }, extra || {}));
}

const HELP = [
  '🤖 Bot đăng bài Tường Minh',
  '',
  '/bai <ý tưởng> – Claude viết bài mới (gửi kèm ảnh: dùng ảnh đó)',
  '/donhang <thông tin đơn> – viết bài đơn hàng',
  '/lich – xem các bài sắp đăng',
  '/huyduyet – huỷ duyệt bài chưa đăng',
  '/tamdung – tạm dừng đăng tự động',
  '/tieptuc – bật lại đăng tự động',
  '/huy – huỷ thao tác sửa đang chờ',
  '',
  'Gửi 1 ảnh và TRẢ LỜI (reply) vào tin nhắn bài viết → thay ảnh cho bài đó.',
].join('\n');

function pollTelegram() {
  const p = props();
  if (!p.TELEGRAM_TOKEN) return;
  const offset = Number(p.TG_OFFSET || 0);
  const r = tg('getUpdates', { offset: offset, timeout: 0, allowed_updates: JSON.stringify(['message', 'callback_query']) });
  if (!r.ok || !r.result.length) return;
  // 1) Báo Telegram "đã nhận" NGAY, trước khi xử lý -> Telegram không gửi lại các tin này nữa
  const last = Math.max.apply(null, r.result.map((u) => u.update_id));
  setProp('TG_OFFSET', last + 1);
  tg('getUpdates', { offset: last + 1, timeout: 0, limit: 1 });
  // 2) Chống trùng lần nữa bằng bộ nhớ đệm 6 giờ
  const cache = CacheService.getScriptCache();
  r.result.forEach((u) => {
    const key = 'upd_' + u.update_id;
    if (cache.get(key)) return;
    cache.put(key, '1', 21600);
    try {
      if (u.callback_query) onButton(u.callback_query);
      else if (u.message) onMessage(u.message);
    } catch (e) { log('telegram', 'ERROR', e.stack || e.message); say('⚠️ Lỗi: ' + e.message); }
  });
}

function onMessage(msg) {
  const p = props();
  const chat = String(msg.chat.id);
  const text = (msg.text || msg.caption || '').trim();
  if (!p.TELEGRAM_CHAT_ID) {
    if (text.startsWith('/start')) {
      setProp('TELEGRAM_CHAT_ID', chat);
      tg('sendMessage', { chat_id: chat, text: '✅ Đã kết nối! Từ giờ bot chỉ làm việc với cuộc trò chuyện này.\n\n' + HELP });
    }
    return;
  }
  if (chat !== String(p.TELEGRAM_CHAT_ID)) return; // chỉ nhận lệnh từ anh

  // Ảnh gửi kèm (lấy bản lớn nhất)
  let photoId = '';
  if (msg.photo && msg.photo.length) photoId = savePhotoToDrive(msg.photo[msg.photo.length - 1].file_id);

  // Reply ảnh vào tin nhắn bài -> thay ảnh
  if (photoId && msg.reply_to_message && !text.startsWith('/')) {
    const post = readPosts().find((x) => String(x.v[P.TGMSG - 1]).split(',').includes(String(msg.reply_to_message.message_id)));
    if (post) {
      setCells(post.row, { [P.IMG]: photoId, [P.TEMPLATE]: 'anh-cua-anh', [P.STATUS]: S.CHO_GUI });
      say('🖼 Đã thay ảnh của anh cho bài ' + post.v[P.ID - 1] + '. Em gửi lại để anh duyệt.');
      return;
    }
  }

  const cmd = (text.match(/^\/(\w+)/) || [])[1];
  const arg = text.replace(/^\/\w+(@\w+)?\s*/, '');

  if (cmd === 'start' || cmd === 'trogiup' || cmd === 'help') return say(HELP);
  if (cmd === 'huy') { setProp('AWAIT_EDIT', ''); return say('Đã huỷ.'); }
  if (cmd === 'tamdung' || cmd === 'tieptuc') {
    setConfig('TU_DONG', cmd === 'tamdung' ? 'TAT' : 'BAT');
    return say(cmd === 'tamdung' ? '⏸ Đã tạm dừng đăng tự động. Lệnh /bai vẫn dùng được.' : '▶️ Đã bật lại đăng tự động.');
  }
  if (cmd === 'lich') return say(scheduleText());
  if (cmd === 'huyduyet') {
    const ok = readPosts().filter((x) => x.v[P.STATUS - 1] === S.DA_DUYET);
    if (!ok.length) return say('Không có bài nào đang chờ đăng.');
    return tgJson('sendMessage', { chat_id: p.TELEGRAM_CHAT_ID, text: 'Chọn bài muốn huỷ duyệt:',
      reply_markup: { inline_keyboard: ok.map((x) => [{ text: `↩️ ${tstr(x.v[P.TIME - 1])} – ${String(x.v[P.TOPIC - 1] || x.v[P.ID - 1]).slice(0, 40)}`, callback_data: 'unok:' + x.v[P.ID - 1] }]) } });
  }
  if (cmd === 'bai' || cmd === 'donhang') {
    if (!arg && !photoId) return say('Anh gõ kèm ý tưởng nhé, ví dụ:\n/bai Mẹo phỏng vấn đơn nhà máy');
    const idea = (cmd === 'donhang' ? '[ĐƠN HÀNG] ' : '') + (arg || 'Viết bài dựa trên ảnh đính kèm');
    const ideaSh = SpreadsheetApp.getActive().getSheetByName(SH.IDEAS);
    const recent = ideaSh.getLastRow() > 1 ? ideaSh.getRange(Math.max(2, ideaSh.getLastRow() - 9), 1, Math.min(10, ideaSh.getLastRow() - 1), 5).getValues() : [];
    if (!photoId && recent.some((x) => x[0] === idea && Date.now() - (parseTime(x[4]) || 0) < 10 * 60000)) return say('Ý tưởng này vừa được gửi, Claude đang viết rồi ạ.');
    ideaSh.appendRow([idea, photoId, 'telegram', 'MOI', fmt(new Date()), '']);
    const ok = fireClaude('Ý tưởng mới từ Telegram: ' + idea.slice(0, 200));
    return say(ok ? '✍️ Claude đang viết, khoảng 2 - 5 phút nữa em gửi bài để anh duyệt.' : '⚠️ Chưa gọi được Claude – ý tưởng đã lưu vào Sheet, lần chạy sau sẽ viết.');
  }

  // Đang chờ anh gõ yêu cầu sửa
  if (p.AWAIT_EDIT && text && !cmd) {
    const post = findPost(p.AWAIT_EDIT);
    setProp('AWAIT_EDIT', '');
    if (!post) return say('Không tìm thấy bài cần sửa.');
    requestEdit(post, text);
    return;
  }
  if (text && !cmd) say('Anh muốn viết bài mới thì gõ /bai <ý tưởng> nhé. Gõ /trogiup để xem lệnh.');
}

function undoKb(id) { return { reply_markup: { inline_keyboard: [[{ text: '↩️ Huỷ duyệt', callback_data: 'unok:' + id }]] } }; }

function requestEdit(post, note) {
  setCells(post.row, { [P.STATUS]: S.CAN_SUA, [P.EDIT]: note, [P.EDITS]: Number(post.v[P.EDITS - 1] || 0) + 1 });
  const ok = fireClaude(`Sửa bài ${post.v[P.ID - 1]}: ${note.slice(0, 200)}`);
  say(ok ? '🛠 Claude đang sửa, vài phút nữa em gửi lại.' : '⚠️ Chưa gọi được Claude, sẽ thử lại sau.');
}

function onButton(q) {
  const p = props();
  if (String(q.message.chat.id) !== String(p.TELEGRAM_CHAT_ID)) return;
  const [act, id] = q.data.split(':');
  const post = findPost(id);
  const answer = (t) => tg('answerCallbackQuery', { callback_query_id: q.id, text: t || '' });
  if (!post) return answer('Không tìm thấy bài');
  const st = post.v[P.STATUS - 1];
  if (act === 'unok') {
    if (st !== S.DA_DUYET) return answer(st === S.DA_DANG || st === S.DANG_DANG ? 'Bài đã đăng rồi, không huỷ được' : 'Bài chưa ở trạng thái đã duyệt');
    tgJson('editMessageReplyMarkup', { chat_id: p.TELEGRAM_CHAT_ID, message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } });
    // Bài tự đăng do anh chọn "Đăng ngay"/"Xếp lịch": bỏ giờ để duyệt lại chọn giờ mới
    const patch = { [P.STATUS]: S.CHO_GUI };
    if (post.v[P.SOURCE - 1] !== 'AUTO') patch[P.TIME] = '';
    setCells(post.row, patch);
    answer('Đã huỷ duyệt');
    return say(`↩️ Đã huỷ duyệt bài ${id}. Bài KHÔNG đăng nữa, em gửi lại để anh duyệt / sửa / bỏ.`);
  }
  if ([S.DA_DANG, S.BO, S.DANG_DANG].includes(st)) return answer('Bài này đã xử lý rồi');
  const clearButtons = () => tgJson('editMessageReplyMarkup', { chat_id: p.TELEGRAM_CHAT_ID, message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } });

  switch (act) {
    case 'ok': {
      if (post.v[P.TEMPLATE - 1] === 'can-media' && !post.v[P.IMG - 1]) {
        answer('Bài cần ảnh/clip thật');
        say(`🎬 Bài ${id} cần ảnh/clip thật. Anh trả lời (reply) ảnh vào tin nhắn bài, hoặc bấm 🚫 Không ảnh nếu muốn đăng chỉ chữ.`);
        break;
      }
      clearButtons();
      if (post.v[P.TIME - 1]) {
        setCells(post.row, { [P.STATUS]: S.DA_DUYET });
        answer('Đã duyệt');
        const at = parseTime(post.v[P.TIME - 1]);
        if (at && at <= new Date()) say('✅ Đã duyệt – giờ đăng đã qua nên em đăng ngay.', undoKb(id));
        else say(`✅ Đã duyệt bài ${id}. Sẽ đăng lúc ${tstr(post.v[P.TIME - 1])}.`, undoKb(id));
      } else {
        answer('Chọn thời điểm đăng');
        tgJson('sendMessage', { chat_id: p.TELEGRAM_CHAT_ID, text: `✅ Đã duyệt bài ${id}. Đăng khi nào anh?`,
          reply_markup: { inline_keyboard: [[{ text: '🚀 Đăng ngay', callback_data: 'now:' + id }, { text: '🕐 Xếp vào lịch', callback_data: 'slot:' + id }]] } });
        setCells(post.row, { [P.STATUS]: S.CHON_GIO });
      }
      break;
    }
    case 'now':
      clearButtons(); setCells(post.row, { [P.STATUS]: S.DA_DUYET, [P.TIME]: fmt(new Date()) });
      answer('Đang đăng…'); say('🚀 Bài ' + id + ' sẽ lên Fanpage trong khoảng 1 phút.', undoKb(id));
      break;
    case 'slot': {
      clearButtons();
      const slot = nextFreeSlot();
      setCells(post.row, { [P.STATUS]: S.DA_DUYET, [P.TIME]: slot });
      answer('Đã xếp lịch'); say(`🕐 Bài ${id} sẽ đăng lúc ${slot}.`, undoKb(id));
      break;
    }
    case 'edit':
      setProp('AWAIT_EDIT', id); answer('');
      say(`✏️ Anh gõ yêu cầu sửa cho bài ${id} (ví dụ: "ngắn lại, thêm câu hỏi cuối bài").\nGõ /huy để thôi.`);
      break;
    case 'img':
      clearButtons(); answer('Đổi ảnh');
      requestEdit(post, 'Chỉ đổi ảnh: chọn mẫu hoặc ảnh thư viện khác, giữ nguyên nội dung chữ.');
      break;
    case 'noimg':
      clearButtons(); setCells(post.row, { [P.IMG]: '', [P.TEMPLATE]: 'khong-anh', [P.STATUS]: S.CHO_GUI });
      answer('Đã bỏ ảnh');
      break;
    case 'skip':
      clearButtons(); setCells(post.row, { [P.STATUS]: S.BO }); answer('Đã bỏ');
      say('🗑 Đã bỏ bài ' + id + '.' + (post.v[P.SOURCE - 1] === 'AUTO' ? ' Khung giờ này sẽ trống.' : ''));
      break;
    default: answer('');
  }
}

/** Khung giờ trống gần nhất (sau 30 phút nữa) chưa có bài duyệt. */
function nextFreeSlot() {
  const c = cfg();
  const busy = new Set(readPosts().filter((p) => [S.DA_DUYET, S.CHO_DUYET, S.CHO_GUI, S.CAN_VIET, S.DANG_VIET, S.CAN_SUA].includes(p.v[P.STATUS - 1]))
    .map((p) => tstr(p.v[P.TIME - 1])));
  const slots = upcomingSlots(c, 24 * 3).filter((s) => parseTime(s) - new Date() > 30 * 60000);
  return slots.find((s) => !busy.has(s)) || slots[0] || fmt(new Date(Date.now() + 3600000));
}

function savePhotoToDrive(fileId) {
  const f = tg('getFile', { file_id: fileId });
  const blob = UrlFetchApp.fetch(`https://api.telegram.org/file/bot${props().TELEGRAM_TOKEN}/${f.result.file_path}`).getBlob();
  blob.setName('telegram-' + Utilities.formatDate(new Date(), TZ, 'yyMMdd-HHmmss') + '.jpg');
  return DriveApp.getFolderById(cfg().FOLDER_ANH_TAO).createFile(blob).getId();
}

/* ============================ GỬI DUYỆT ============================ */

function sendPending(rows) {
  if (!props().TELEGRAM_CHAT_ID) return; // chưa /start thì chưa gửi
  rows.filter((p) => p.v[P.STATUS - 1] === S.CHO_GUI).forEach((p) => {
    const v = p.v;
    const id = v[P.ID - 1];
    const ids = [];
    try {
      if (v[P.IMG - 1]) {
        const blob = DriveApp.getFileById(v[P.IMG - 1]).getBlob();
        const r = tg('sendPhoto', { chat_id: props().TELEGRAM_CHAT_ID, photo: blob, caption: `🖼 Ảnh bài ${id}` });
        if (r.ok) ids.push(r.result.message_id);
      }
      const head = [
        v[P.EDITS - 1] > 0 ? `🛠 BÀI ĐÃ SỬA (lần ${v[P.EDITS - 1]}) – ${id}` : `📝 BÀI MỚI – ${id}`,
        `Chủ đề: ${v[P.TOPIC - 1] || '-'} · ${v[P.SOURCE - 1] === 'AUTO' ? 'Tự động' : 'Theo yêu cầu'}`,
        v[P.TIME - 1] ? `🕐 Giờ đăng: ${tstr(v[P.TIME - 1])}` : '🕐 Giờ đăng: anh chọn sau khi duyệt',
        v[P.NOTE - 1] ? `📌 ${String(v[P.NOTE - 1]).slice(0, 1200)}` : '',
        v[P.TEMPLATE - 1] === 'can-media' && !v[P.IMG - 1] ? '🎬 Bài này CẦN ẢNH/CLIP THẬT: anh trả lời (reply) ảnh vào tin này, hoặc bấm 🚫 Không ảnh để đăng chỉ chữ.' : '',
        '━━━━━━━━━━━━',
      ].filter(Boolean).join('\n');
      const tail = v[P.PROMPT - 1] ? `\n━━━━━━━━━━━━\n🎨 Prompt ảnh (nếu anh muốn tự tạo ảnh khác):\n${v[P.PROMPT - 1]}` : '';
      let body = `${head}\n${v[P.TEXT - 1]}${tail}`;
      if (body.length > 4000) body = body.slice(0, 3990) + '…';
      const r2 = tgJson('sendMessage', { chat_id: props().TELEGRAM_CHAT_ID, text: body, disable_web_page_preview: true,
        reply_markup: { inline_keyboard: [
          [{ text: '✅ Duyệt', callback_data: 'ok:' + id }, { text: '✏️ Sửa', callback_data: 'edit:' + id }],
          [{ text: '🔄 Đổi ảnh', callback_data: 'img:' + id }, { text: '🚫 Không ảnh', callback_data: 'noimg:' + id }, { text: '❌ Bỏ', callback_data: 'skip:' + id }],
        ] } });
      if (!r2.ok) throw new Error(r2.description || 'Telegram không nhận tin');
      ids.push(r2.result.message_id);
      setCells(p.row, { [P.STATUS]: S.CHO_DUYET, [P.TGMSG]: ids.join(',') });
    } catch (e) {
      log('telegram', 'ERROR', id + ': ' + e.message + ' (sẽ thử lại)');
    }
  });
}

function remindAndExpire(rows) {
  const c = cfg();
  const before = Number(c.NHAC_DUYET_TRUOC || 60) * 60000;
  const now = new Date();
  const reminded = JSON.parse(props().REMINDED || '{}');
  rows.forEach((p) => {
    const st = p.v[P.STATUS - 1];
    const at = parseTime(p.v[P.TIME - 1]);
    const id = p.v[P.ID - 1];
    if (!at || st !== S.CHO_DUYET) return;
    if (at - now <= before && at > now && !reminded[id]) {
      say(`⏰ Bài ${id} sẽ đến giờ đăng lúc ${tstr(p.v[P.TIME - 1])} nhưng anh chưa duyệt.`); reminded[id] = 1;
    }
    if (at <= now) {
      if ((c.KHONG_DUYET_THI || 'BO_QUA') === 'DANG_LUON') {
        setCells(p.row, { [P.STATUS]: S.DA_DUYET, [P.NOTE]: 'Tự đăng vì quá giờ (Config: DANG_LUON)' });
      } else {
        setCells(p.row, { [P.STATUS]: S.QUA_GIO, [P.TIME]: '' });
        say(`⌛ Bài ${id} đã qua giờ đăng mà chưa duyệt nên chưa đăng. Anh vẫn có thể bấm Duyệt ở tin nhắn cũ để chọn giờ khác.`);
      }
    }
  });
  setProp('REMINDED', JSON.stringify(reminded).slice(0, 8000));
}

function scheduleText() {
  const rows = readPosts().filter((p) => [S.CAN_VIET, S.DANG_VIET, S.CHO_GUI, S.CHO_DUYET, S.CAN_SUA, S.DA_DUYET].includes(p.v[P.STATUS - 1]));
  if (!rows.length) return '📅 Chưa có bài nào sắp đăng.';
  const label = { CAN_VIET: '⏳ chờ viết', DANG_VIET: '✍️ đang viết', CHO_GUI: '📤 sắp gửi', CHO_DUYET: '👀 chờ anh duyệt', CAN_SUA: '🛠 đang sửa', DA_DUYET: '✅ đã duyệt' };
  return '📅 Bài sắp tới:\n' + rows.map((p) => `• ${tstr(p.v[P.TIME - 1]) || '(chưa có giờ)'} – ${label[p.v[P.STATUS - 1]]} – ${p.v[P.TOPIC - 1] || p.v[P.ID - 1]}`).join('\n')
    + `\n\nĐăng tự động: ${cfg().TU_DONG === 'TAT' ? 'TẠM DỪNG' : 'ĐANG BẬT'}`;
}

/* ============================ ĐĂNG FACEBOOK ============================ */

function publishDue(rows) {
  const now = new Date();
  rows.filter((p) => p.v[P.STATUS - 1] === S.DA_DUYET && parseTime(p.v[P.TIME - 1]) && parseTime(p.v[P.TIME - 1]) <= now)
    .forEach((p) => {
      setCells(p.row, { [P.STATUS]: S.DANG_DANG });
      try {
        const r = postToFacebook(p.v[P.TEXT - 1], p.v[P.IMG - 1]);
        const link = r.post_id ? `https://www.facebook.com/${r.post_id}` : `https://www.facebook.com/${r.id}`;
        setCells(p.row, { [P.STATUS]: S.DA_DANG, [P.FBID]: r.post_id || r.id, [P.LINK]: link });
        say(`🎉 Đã đăng bài ${p.v[P.ID - 1]}!\n${link}`);
        log('facebook', 'INFO', 'Đã đăng ' + p.v[P.ID - 1]);
      } catch (e) {
        setCells(p.row, { [P.STATUS]: S.LOI, [P.NOTE]: 'Đăng Facebook lỗi: ' + e.message });
        log('facebook', 'ERROR', e.message);
        say(`❌ Đăng bài ${p.v[P.ID - 1]} lỗi: ${e.message}\nSửa xong anh đổi trạng thái trong Sheet về DA_DUYET để đăng lại.`);
      }
    });
}

function postToFacebook(message, imageFileId) {
  const p = props();
  if (!p.FB_PAGE_ID || !p.FB_PAGE_TOKEN) throw new Error('Chưa cấu hình FB_PAGE_ID / FB_PAGE_TOKEN');
  let res;
  if (imageFileId) {
    res = UrlFetchApp.fetch(`${GRAPH}/${p.FB_PAGE_ID}/photos`, { method: 'post', muteHttpExceptions: true,
      payload: { source: DriveApp.getFileById(imageFileId).getBlob(), message: message, published: 'true', access_token: p.FB_PAGE_TOKEN } });
  } else {
    res = UrlFetchApp.fetch(`${GRAPH}/${p.FB_PAGE_ID}/feed`, { method: 'post', muteHttpExceptions: true,
      payload: { message: message, access_token: p.FB_PAGE_TOKEN } });
  }
  const j = JSON.parse(res.getContentText());
  if (j.error) throw new Error(`${j.error.message} (code ${j.error.code})`);
  return j;
}

/** Chạy tay để thử đăng 1 bài test (không ảnh) rồi tự xoá sau 1 phút. */
function thuDangFacebook() {
  const r = postToFacebook('Bài thử kết nối hệ thống – sẽ tự xoá.', '');
  Logger.log('Đăng thử OK: ' + JSON.stringify(r));
  Utilities.sleep(60000);
  UrlFetchApp.fetch(`${GRAPH}/${r.id}?access_token=${props().FB_PAGE_TOKEN}`, { method: 'delete' });
  Logger.log('Đã xoá bài thử.');
}

/* ============================ TIỆN ÍCH ============================ */

function setConfig(key, value) {
  const sh = SpreadsheetApp.getActive().getSheetByName(SH.CONFIG);
  const v = sh.getRange(1, 1, sh.getLastRow(), 1).getValues();
  const i = v.findIndex((r) => r[0] === key);
  if (i >= 0) sh.getRange(i + 1, 2).setValue(value);
}

function log(part, level, msg) {
  try {
    const sh = SpreadsheetApp.getActive().getSheetByName(SH.LOG);
    sh.appendRow([fmt(new Date()), part, level, String(msg).slice(0, 2000)]);
    if (sh.getLastRow() > 1800) sh.deleteRows(2, 300);
  } catch (e) { Logger.log(msg); }
}

function notifyErrorOnce(key, msg) {
  const k = 'ERR_' + key;
  const last = Number(props()[k] || 0);
  if (Date.now() - last < 3 * 3600000) return; // tối đa 3 tiếng báo 1 lần
  setProp(k, Date.now());
  say('⚠️ ' + msg);
}
