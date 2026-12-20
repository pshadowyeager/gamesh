// bank.js — NGÂN HÀNG KB: nạp tiền thật (Zalo Pay, CHỦ WEB duyệt tay) → KB → đổi xu / mua role.  Thuần dữ liệu + logic, chạy được cả trong Node để kiểm thử.
//
// QUY ƯỚC:  1.000 đồng = 1 KB   ·   1 KB = 15.000 xu   (sửa ở BK bên dưới)
// LUỒNG NẠP:  người chơi bấm "Tạo đơn" → nhận MÃ NẠP (vd SG7K2M9X) → chuyển Zalo Pay đúng số tiền, ghi MÃ NẠP vào nội dung →
//             gửi MÃ GIAO DỊCH (trong biên lai Zalo Pay) + ẢNH biên lai → CHỦ WEB đối chiếu với lịch sử Zalo Pay rồi bấm DUYỆT → KB vào tài khoản ngay.
//   Vì ví Zalo Pay cá nhân KHÔNG có API báo "đã nhận tiền", bước duyệt phải do người thật làm. Mọi thứ khác (chống nạp trùng, cộng KB đúng 1 lần, hoàn tác khi lỗi) do máy chủ lo.
//
// Dùng:  const extra = await bankAct(x, m)   (worker.js gọi từ acct k:'bank'; m.a = hành động)
//   x = { st, acc, uid, own, adm, now, E, lim(key,max,ms), getAcc(id), saveAcc(acc), lock(key)→bool, unlock(key), coMax,
//         sync(acc, note), notifyOwner(note), role(acc, id, def) (áp role lên acc, KHÔNG lưu), roleDone(acc, id) (lưu chỉ mục + báo client) }
export const BK = {
  VND_PER_KB: 1000, XU_PER_KB: 15000,
  MIN_VND: 5000, MAX_VND: 5000000, STEP: 1000, PRESETS: [10000, 20000, 50000, 100000, 200000, 500000],
  MAX_OPEN: 3,                       // tối đa số đơn đang chờ của một tài khoản
  WAIT_MS: 48 * 36e5,                // đơn chưa gửi bằng chứng sau 48 giờ coi như hết hạn (không tính vào số đơn đang chờ nữa)
  KEEP_DONE: 400,                    // số đơn đã đóng giữ trong chỉ mục
  IMG_MAX: 400000, QR_MAX: 250000,   // byte ảnh biên lai / mã QR (sau khi giải mã base64)
  KB_MAX: 1e9, KL_MAX: 20,
};
// Role bán bằng KB. days = 0 → vĩnh viễn.  (Admin tạm thời dùng cơ chế acc.ta có sẵn; Quản lí dùng acc.mg có sẵn.)
export const KB_ROLES = {
  mg: { n: 'Quản lí', ic: '🛠️', kb: 5, days: 0, d: 'Xem phòng đang chơi (khán giả vô hình), xem danh sách tài khoản (chỉ xem), dùng nền động. Vĩnh viễn.' },
  adm: { n: 'Admin', ic: '🛡️', kb: 10, days: 30, d: 'Quyền admin tạm thời: chỉnh chỉ số game, xem + tác động phòng (trừ phòng xếp hạng), soạn thông báo. Không chỉnh được tài khoản người khác. Hiệu lực 30 ngày, mua tiếp để gia hạn.' },
};

const AL = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const newCode = rb => { let s = 'SG'; for (let i = 0; i < 6; i++) s += AL[rb[i] % AL.length]; return s; };
export const vndOk = v => Number.isInteger(v) && v >= BK.MIN_VND && v <= BK.MAX_VND && v % BK.STEP === 0;
export const kbOfVnd = v => Math.floor(v / BK.VND_PER_KB);
export const normTx = s => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');            // mã giao dịch: chỉ chữ + số, in hoa
export const kbOf = (a, own) => (own ? BK.KB_MAX : Math.max(0, Math.min(BK.KB_MAX, Math.trunc(+(a && a.kb) || 0))));
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);

export function sniffImage(u) {
  if (!u || u.length < 12) return '';
  if (u[0] === 0x89 && u[1] === 0x50 && u[2] === 0x4e && u[3] === 0x47) return 'image/png';
  if (u[0] === 0xff && u[1] === 0xd8 && u[2] === 0xff) return 'image/jpeg';
  if (u[0] === 0x52 && u[1] === 0x49 && u[2] === 0x46 && u[3] === 0x46 && u[8] === 0x57 && u[9] === 0x45 && u[10] === 0x42 && u[11] === 0x50) return 'image/webp';
  return '';
}
const unb64 = s => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
const hex = u => [...u].map(x => x.toString(16).padStart(2, '0')).join('');
const sha256 = async u => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', u)));
// ảnh gửi lên: chuỗi base64 (có thể kèm tiền tố data:image/...;base64,) → { u8, mime } hoặc ném lỗi
function readImg(E, v, max, what) {
  let s = String(v || ''); const i = s.indexOf('base64,'); if (i >= 0) s = s.slice(i + 7);
  if (!s || s.length > Math.ceil(max * 1.4) + 64) throw new E('img', what + ' quá lớn hoặc trống (tối đa ~' + Math.round(max / 1000) + ' KB).');
  let u8; try { u8 = unb64(s.replace(/\s+/g, '')); } catch (e) { throw new E('img', what + ' bị hỏng.'); }
  if (u8.length > max) throw new E('img', what + ' quá lớn (tối đa ~' + Math.round(max / 1000) + ' KB).');
  const mime = sniffImage(u8); if (!mime) throw new E('img', what + ' phải là ảnh PNG, JPG hoặc WebP.');
  return { u8, mime, b64: s.replace(/\s+/g, '') };
}

const K = { o: id => 'bk:o:' + id, i: id => 'bk:i:' + id, idx: 'bk:idx', cfg: 'bk:cfg', qr: 'bk:qr', tx: t => 'bk:tx:' + t, ih: h => 'bk:ih:' + h };
const ST_OPEN = ['wait', 'proof'];
// trạng thái hiệu lực: đơn 'wait' quá hạn → 'exp' (suy ra khi đọc, không cần ghi)
export const effSt = (o, now) => (o.st === 'wait' && now - o.at > BK.WAIT_MS ? 'exp' : o.st);
const pub = (o, now) => ({ id: o.id, code: o.code, vnd: o.vnd, kb: o.kb, st: effSt(o, now), at: o.at, pt: o.pt || 0, dt: o.dt || 0, tx: o.tx || '', nt: o.nt || '', im: o.ih ? 1 : 0 });

async function idxGet(x) { const v = await x.st.get(K.idx); return Array.isArray(v) ? v : []; }
async function idxPut(x, l) {
  const open = l.filter(e => ST_OPEN.includes(e.st)), done = l.filter(e => !ST_OPEN.includes(e.st)).sort((a, b) => b.at - a.at).slice(0, BK.KEEP_DONE);
  await x.st.put(K.idx, [...open, ...done].sort((a, b) => b.at - a.at));
}
const idxSet = (l, o) => { const e = { id: o.id, uid: o.uid, n: o.n, vnd: o.vnd, st: o.st, at: o.at, code: o.code }; const i = l.findIndex(q => q.id === o.id); if (i >= 0) l[i] = e; else l.unshift(e); };
async function cfgGet(x) { const c = await x.st.get(K.cfg); return c && typeof c === 'object' ? c : { on: 0, phone: '', name: '', note: '' }; }
const klog = (a, k, d, n, now) => { const l = Array.isArray(a.kl) ? a.kl : []; l.unshift({ t: now, k, d, n: String(n || '').slice(0, 60) }); a.kl = l.slice(0, BK.KL_MAX); };
const intIn = (E, v, lo, hi, nm) => { v = +v; if (!Number.isInteger(v) || v < lo || v > hi) throw new E('bad', nm + ' phải là số nguyên từ ' + lo + ' đến ' + hi); return v; };
const needOwn = (x) => { if (!x.own) throw new x.E('perm', 'Chỉ chủ web mới dùng được chức năng này'); };

// thông tin dùng chung cho client
const rateInfo = () => ({ vnd: BK.VND_PER_KB, xu: BK.XU_PER_KB, min: BK.MIN_VND, max: BK.MAX_VND, step: BK.STEP, presets: BK.PRESETS, open: BK.MAX_OPEN });
const roleInfo = (acc, now) => Object.entries(KB_ROLES).map(([id, r]) => {
  const have = id === 'mg' ? !!(acc && acc.mg) : !!(acc && acc.ta && (!acc.ta.e || acc.ta.e > now));
  return { id, n: r.n, ic: r.ic, kb: r.kb, days: r.days, d: r.d, have: have ? 1 : 0, e: id === 'adm' && have ? (acc.ta.e || 0) : 0 };
});

export async function bankAct(x, m) {
  const { E, st, acc, own, now } = x, a = String(m.a || 'info');

  /* ------------------------------------------------------------ ngưỡng chung ------------------------------------------------------------ */
  if (!x.lim('bk:' + x.uid, 40, 60000)) throw new E('rate', 'Thao tác quá nhanh — đợi một chút.');

  /* ------------------------------------------------------------ thông tin ví ------------------------------------------------------------ */
  if (a === 'info') {
    const cfg = await cfgGet(x), idx = await idxGet(x), mine = idx.filter(e => e.uid === acc.id).slice(0, 12), orders = [];
    for (const e of mine) { const o = await st.get(K.o(e.id)); if (o) orders.push(pub(o, now)); }
    const r = {
      kb: kbOf(acc, own), own: own ? 1 : 0, rate: rateInfo(), roles: roleInfo(acc, now), kl: Array.isArray(acc.kl) ? acc.kl : [], orders,
      pay: { on: cfg.on && cfg.phone ? 1 : 0, phone: cfg.phone || '', name: cfg.name || '', note: cfg.note || '', qr: cfg.qr ? 1 : 0 },
    };
    if (own) { r.pend = idx.filter(e => e.st === 'proof').length; r.wait = idx.filter(e => e.st === 'wait' && now - e.at <= BK.WAIT_MS).length; r.cfg = { on: cfg.on ? 1 : 0, phone: cfg.phone || '', name: cfg.name || '', note: cfg.note || '', qr: cfg.qr ? 1 : 0 }; }
    return r;
  }
  if (a === 'qr') { const q = await st.get(K.qr); return { qr: q ? 'data:' + q.m + ';base64,' + q.b : '' }; }

  /* ------------------------------------------------------------ tạo đơn nạp ------------------------------------------------------------ */
  if (a === 'new') {
    const cfg = await cfgGet(x); if (!cfg.on || !cfg.phone) throw new E('off', 'Nạp tiền chưa mở — chủ web chưa cài thông tin Zalo Pay.');
    const vnd = +m.vnd; if (!vndOk(vnd)) throw new E('bad', 'Số tiền từ ' + BK.MIN_VND.toLocaleString('vi-VN') + ' đến ' + BK.MAX_VND.toLocaleString('vi-VN') + ' đồng, là bội số của ' + BK.STEP.toLocaleString('vi-VN') + '.');
    if (!x.lim('bk:n:' + acc.id, 8, 3600000)) throw new E('rate', 'Bạn tạo đơn quá nhiều — thử lại sau.');
    if (!x.lock('bk:new:' + acc.id)) throw new E('busy', 'Đang xử lý, thử lại sau giây lát.');
    try {
      const idx = await idxGet(x);
      if (idx.filter(e => e.uid === acc.id && (e.st === 'proof' || (e.st === 'wait' && now - e.at <= BK.WAIT_MS))).length >= BK.MAX_OPEN) throw new E('open', 'Bạn đang có ' + BK.MAX_OPEN + ' đơn chờ — hãy hoàn tất hoặc hủy bớt rồi tạo đơn mới.');
      let code; for (let i = 0; i < 8; i++) { code = newCode(crypto.getRandomValues(new Uint8Array(6))); if (!idx.some(e => e.code === code)) break; code = ''; }
      if (!code) throw new E('busy', 'Không tạo được mã — thử lại.');
      const o = { id: [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join(''), code, uid: acc.id, n: acc.n, vnd, kb: kbOfVnd(vnd), st: 'wait', at: now };
      await st.put(K.o(o.id), o); idxSet(idx, o); await idxPut(x, idx);
      return { order: pub(o, now) };
    } finally { x.unlock('bk:new:' + acc.id); }
  }

  /* ------------------------------------------------------------ gửi bằng chứng (mã giao dịch + ảnh biên lai) ------------------------------------------------------------ */
  if (a === 'proof') {
    const id = String(m.id || ''); if (!/^[0-9a-f]{16}$/.test(id)) throw new E('bad', 'Đơn không hợp lệ');
    if (!x.lim('bk:p:' + acc.id, 12, 3600000)) throw new E('rate', 'Gửi bằng chứng quá nhiều lần — thử lại sau.');
    const tx = normTx(m.tx); if (tx.length < 6 || tx.length > 40) throw new E('tx', 'Hãy nhập MÃ GIAO DỊCH trong biên lai Zalo Pay (6–40 ký tự chữ / số).');
    const im = readImg(E, m.img, BK.IMG_MAX, 'Ảnh biên lai');
    if (!x.lock('bk:o:' + id)) throw new E('busy', 'Đang xử lý, thử lại sau giây lát.');
    try {
      const o = await st.get(K.o(id)); if (!o || o.uid !== acc.id) throw new E('none', 'Không tìm thấy đơn này.');
      if (!ST_OPEN.includes(o.st)) throw new E('state', 'Đơn này đã đóng — hãy tạo đơn mới.');
      if (effSt(o, now) === 'exp') throw new E('exp', 'Đơn đã hết hạn — tạo đơn mới. (Nếu bạn đã chuyển tiền, nhắn chủ web kèm biên lai.)');
      const ih = await sha256(im.u8), kt = await st.get(K.tx(tx)), ki = await st.get(K.ih(ih));
      if (kt && kt !== o.id) throw new E('dup', 'Mã giao dịch này đã được dùng cho một đơn khác.');
      if (ki && ki !== o.id) throw new E('dup', 'Ảnh biên lai này đã được dùng cho một đơn khác.');
      if (o.tx && o.tx !== tx) await st.del(K.tx(o.tx)).catch(() => { }); if (o.ih && o.ih !== ih) await st.del(K.ih(o.ih)).catch(() => { });      // gửi lại bản sửa → nhả khóa cũ
      await st.put(K.i(o.id), { m: im.mime, b: im.b64 }); await st.put(K.tx(tx), o.id); await st.put(K.ih(ih), o.id);
      o.st = 'proof'; o.pt = now; o.tx = tx; o.ih = ih; o.nt = clean(m.nt, 120); await st.put(K.o(o.id), o);
      const idx = await idxGet(x); idxSet(idx, o); await idxPut(x, idx);
      try { x.notifyOwner('💳 Đơn nạp mới từ ' + o.n + ': ' + o.vnd.toLocaleString('vi-VN') + 'đ (' + o.code + ') — vào Ngân hàng KB để duyệt'); } catch (e) { }
      return { order: pub(o, now) };
    } finally { x.unlock('bk:o:' + id); }
  }

  /* ------------------------------------------------------------ hủy đơn ------------------------------------------------------------ */
  if (a === 'cancel') {
    const id = String(m.id || ''); if (!/^[0-9a-f]{16}$/.test(id)) throw new E('bad', 'Đơn không hợp lệ');
    if (!x.lock('bk:o:' + id)) throw new E('busy', 'Đang xử lý, thử lại sau giây lát.');
    try {
      const o = await st.get(K.o(id)); if (!o || o.uid !== acc.id) throw new E('none', 'Không tìm thấy đơn này.');
      if (!ST_OPEN.includes(o.st)) throw new E('state', 'Đơn này đã đóng rồi.');
      if (o.st === 'proof') throw new E('state', 'Đơn đã gửi bằng chứng — đang chờ chủ web duyệt, không hủy được.');
      o.st = 'can'; o.dt = now; await st.put(K.o(o.id), o);
      const idx = await idxGet(x); idxSet(idx, o); await idxPut(x, idx);
      return { order: pub(o, now) };
    } finally { x.unlock('bk:o:' + id); }
  }

  /* ------------------------------------------------------------ đổi KB → xu ------------------------------------------------------------ */
  if (a === 'xchg') {
    if (own) throw new E('own', 'Chủ web có sẵn vô hạn KB và xu — không cần đổi.');
    const kb = intIn(E, m.kb, 1, 100000, 'Số KB');
    if (!x.lock('bk:a:' + acc.id)) throw new E('busy', 'Đang xử lý, thử lại sau giây lát.');
    try {
      const cur = kbOf(acc, false); if (cur < kb) throw new E('kb', 'Không đủ KB — bạn có ' + cur + ' KB.');
      const xu = kb * BK.XU_PER_KB, co = Math.max(0, Math.trunc(+acc.co || 0));
      if (co + xu > x.coMax) throw new E('cap', 'Đổi thế này sẽ vượt trần ' + x.coMax.toLocaleString('vi-VN') + ' xu — hãy đổi ít hơn.');
      acc.kb = cur - kb; acc.co = co + xu; klog(acc, 'xu', -kb, 'Đổi ' + kb + ' KB → ' + xu.toLocaleString('vi-VN') + ' xu', now);
      await x.saveAcc(acc);
      return { kb, xu, bal: acc.kb };
    } finally { x.unlock('bk:a:' + acc.id); }
  }

  /* ------------------------------------------------------------ mua role bằng KB ------------------------------------------------------------ */
  if (a === 'role') {
    const id = String(m.id || ''), def = Object.prototype.hasOwnProperty.call(KB_ROLES, id) ? KB_ROLES[id] : null; if (!def) throw new E('bad', 'Role này không có trong cửa hàng');
    if (!x.lock('bk:a:' + acc.id)) throw new E('busy', 'Đang xử lý, thử lại sau giây lát.');
    try {
      const cur = kbOf(acc, own); if (!own && cur < def.kb) throw new E('kb', 'Không đủ KB — cần ' + def.kb + ' KB, bạn có ' + cur + ' KB.');
      const note = await x.role(acc, id, def);                         // áp role lên acc (có thể ném lỗi: đã là admin vĩnh viễn…) — chưa lưu
      if (!own) { acc.kb = cur - def.kb; klog(acc, 'rl', -def.kb, 'Mua role ' + def.n, now); }
      await x.saveAcc(acc); await x.roleDone(acc, id);
      return { id, n: def.n, kb: def.kb, bal: kbOf(acc, own), note: note || '' };
    } finally { x.unlock('bk:a:' + acc.id); }
  }

  /* ============================================================ CHỦ WEB ============================================================ */
  needOwn(x);

  if (a === 'olist') {
    const idx = await idxGet(x), want = m.f === 'all' ? null : ST_OPEN, out = [];
    for (const e of idx) { if (want && !want.includes(e.st)) continue; if (out.length >= 60) break; const o = await st.get(K.o(e.id)); if (o) out.push({ ...pub(o, now), uid: o.uid, n: o.n, by: o.by || '' }); }
    return { list: out.sort((p, q) => (p.st === 'proof' ? 0 : 1) - (q.st === 'proof' ? 0 : 1) || q.at - p.at), pend: idx.filter(e => e.st === 'proof').length };
  }
  if (a === 'oimg') {
    const id = String(m.id || ''); if (!/^[0-9a-f]{16}$/.test(id)) throw new E('bad', 'Đơn không hợp lệ');
    const i = await st.get(K.i(id)); if (!i) throw new E('none', 'Đơn này chưa có ảnh biên lai.');
    return { id, img: 'data:' + i.m + ';base64,' + i.b };
  }
  if (a === 'ook' || a === 'ono') {
    const id = String(m.id || ''); if (!/^[0-9a-f]{16}$/.test(id)) throw new E('bad', 'Đơn không hợp lệ');
    if (!x.lock('bk:o:' + id)) throw new E('busy', 'Đang xử lý, thử lại sau giây lát.');
    try {
      const o = await st.get(K.o(id)); if (!o) throw new E('none', 'Không tìm thấy đơn này.');
      if (!ST_OPEN.includes(o.st)) throw new E('state', o.st === 'done' ? 'Đơn này ĐÃ ĐƯỢC DUYỆT trước đó — không cộng KB lần nữa.' : 'Đơn này đã đóng (' + o.st + ').');
      const idx = await idxGet(x);
      if (a === 'ono') {
        o.st = 'rej'; o.dt = now; o.by = acc.n; o.nt = clean(m.r, 120) || 'Không khớp giao dịch'; await st.put(K.o(o.id), o);
        idxSet(idx, o); await idxPut(x, idx);
        const ta = await x.getAcc(o.uid); if (ta) x.sync(ta, '❌ Đơn nạp ' + o.code + ' bị từ chối: ' + o.nt);
        return { order: pub(o, now) };
      }
      // DUYỆT: đánh dấu 'done' TRƯỚC khi cộng KB (duyệt hai lần cũng chỉ cộng một lần); cộng lỗi thì hoàn lại trạng thái cũ
      let vnd = o.vnd; if (m.vnd != null && m.vnd !== '') { vnd = +m.vnd; if (!Number.isInteger(vnd) || vnd < BK.STEP || vnd > BK.MAX_VND || vnd % BK.STEP) throw new E('bad', 'Số tiền thực nhận phải là bội số của ' + BK.STEP + ' đồng (tối đa ' + BK.MAX_VND.toLocaleString('vi-VN') + ').'); }
      const kb = kbOfVnd(vnd), prev = { ...o };
      o.st = 'done'; o.dt = now; o.by = acc.n; o.vnd = vnd; o.kb = kb; await st.put(K.o(o.id), o);
      try {
        const ta = o.uid === acc.id ? acc : await x.getAcc(o.uid); if (!ta) throw new E('none', 'Tài khoản của đơn này không còn tồn tại.');
        if (kbOf(ta, false) + kb > BK.KB_MAX) throw new E('cap', 'Cộng thêm sẽ vượt trần KB của tài khoản này.');
        ta.kb = kbOf(ta, false) + kb; klog(ta, 'top', kb, 'Nạp ' + vnd.toLocaleString('vi-VN') + 'đ (' + o.code + ')', now);
        await x.saveAcc(ta); x.sync(ta, '💎 Nạp thành công +' + kb + ' KB (đơn ' + o.code + ')');
      } catch (e) { await st.put(K.o(o.id), prev).catch(() => { }); throw e; }
      idxSet(idx, o); await idxPut(x, idx);
      return { order: pub(o, now), kb };
    } finally { x.unlock('bk:o:' + id); }
  }
  if (a === 'ogive') {                                                                          // cộng KB tay cho một tài khoản (chuyển khoản không qua đơn, quà tặng…)
    const id = String(m.id || ''), kb = intIn(E, m.kb, 1, 1e6, 'Số KB'); if (!/^[0-9a-f]{18}$/.test(id)) throw new E('bad', 'Tài khoản không hợp lệ');
    if (!x.lock('bk:a:' + id)) throw new E('busy', 'Đang xử lý, thử lại sau giây lát.');
    try {
      const ta = id === acc.id ? acc : await x.getAcc(id); if (!ta) throw new E('none', 'Tài khoản này không còn tồn tại.');
      if (kbOf(ta, false) + kb > BK.KB_MAX) throw new E('cap', 'Cộng thêm sẽ vượt trần KB.');
      ta.kb = kbOf(ta, false) + kb; klog(ta, 'adm', kb, clean(m.nt, 40) || 'Chủ web tặng', now); await x.saveAcc(ta); x.sync(ta, '💎 Chủ web tặng bạn +' + kb + ' KB');
      return { id, n: ta.n, kb: ta.kb };
    } finally { x.unlock('bk:a:' + id); }
  }
  if (a === 'ocfg') {
    const cfg = await cfgGet(x), phone = String(m.phone ?? '').replace(/[^\d+]/g, '').slice(0, 14), name = clean(m.name, 40), note = clean(m.note, 240);
    if (m.on && !/^\+?\d{9,13}$/.test(phone)) throw new E('bad', 'Hãy nhập số điện thoại Zalo Pay nhận tiền (9–13 chữ số) trước khi bật nạp tiền.');
    cfg.on = m.on ? 1 : 0; cfg.phone = phone; cfg.name = name; cfg.note = note;
    if (m.qrdel) { delete cfg.qr; await st.del(K.qr).catch(() => { }); }
    else if (m.qr) { const im = readImg(E, m.qr, BK.QR_MAX, 'Ảnh mã QR'); await st.put(K.qr, { m: im.mime, b: im.b64 }); cfg.qr = 1; }
    await st.put(K.cfg, cfg);
    return { cfg: { on: cfg.on, phone: cfg.phone, name: cfg.name, note: cfg.note, qr: cfg.qr ? 1 : 0 } };
  }
  throw new E('bad', 'Yêu cầu không hợp lệ');
}
