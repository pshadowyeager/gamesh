// Shadow Game — Cloudflare Worker + Durable Object  (v2: TÀI KHOẢN + KV)
// ★ BẢN GỘP: tính năng mới (xu + cửa hàng + kiếm pháp, chủ web đăng nhập tên/mật khẩu) + Discord bot (liên kết tài khoản, /find, cầu nối chat, báo kết quả). Cần cùng thư mục: discord.js · dcadmin.js · bridge.js · ai.js
// • Sảnh (presence), ghép trận, phòng, khán giả admin — như trước.
// • Tài khoản: đăng ký / đăng nhập / Google. Lưu trong KV (binding "KV"); chưa gắn KV thì chạy tạm trong RAM (mất khi máy chủ khởi động lại).
// • ROLE do MÁY CHỦ gán, client không giả được:  admin  = chủ (đăng nhập bằng Google đúng email OWNER_EMAIL, hoặc bằng tên + mật khẩu của tài khoản chủ) · member · guest.
// • Chat sảnh được lưu vào KV (gộp ghi, tối đa ~1 lần / 45 giây). Voice chat: máy chủ chỉ chuyển tín hiệu WebRTC (vc).
const KEYS = ['st', 'q', 'qt', 'rq', 'rm', 'inv', 'pt'];       // khóa presence do client tự đặt ('n','ro','rk' do máy chủ gán; 'sk','vr' có kiểm tra riêng; 'rq' = đang tìm trận XẾP HẠNG — chỉ tài khoản)
// Sự kiện nhanh/tạm thời: KHÔNG ghi vào log phát lại cho khán giả vào muộn
const NOLOG = new Set(['st', 'pj', 'ht', 'ex', 'pk', 'ch', 'fs', 'dm', 'kl', 'fk', 'fx', 'bs', 'bf', 'bk', 'bh', 'ox', 'sk', 'sw', 'vf', 'ys', 'es', 'ea', 'eh', 'ek', 'ew', 'ec', 'eb', 'ls', 'pp']);
const AX_TYPES = ['blk', 'rst', 'hp', 'swd', 'fhp', 'fad'];    // lệnh admin được phép gửi khi đang xem phòng
const VC_KINDS = new Set(['o', 'a', 'i', 'h', 'b']);           // voice: offer, answer, ice, hello, bye
const PBKDF2_IT = 100000;                                      // số vòng băm mật khẩu (Cloudflare cho tối đa 100000)
const TOKEN_TTL = 30 * 864e5;                                  // phiên đăng nhập 30 ngày (tự gia hạn mỗi lần mở lại)
const HIST_KEEP = 200, HIST_SEND = 60, FLUSH_MS = 45000;      // chat sảnh: giữ 200 tin, gửi 60 tin cuối cho người mới
const JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const UN_RE = /^[A-Za-z0-9_.-]{3,20}$/;
// ---- TÀI KHOẢN CHỦ WEB đăng nhập bằng TÊN + MẬT KHẨU (không cần Google): vào thẳng tài khoản của email OWNER_EMAIL và có quyền chủ ----
// Mật khẩu KHÔNG nằm dạng chữ trong mã (chỉ lưu bản băm PBKDF2). Mật khẩu này chỉ dùng cho LẦN ĐĂNG NHẬP ĐẦU TIÊN: máy chủ tạo (hoặc nhận lại) tài khoản của chủ rồi lưu mật khẩu vào CHÍNH tài khoản đó;
// từ đó đổi mật khẩu trong ⚙ Tài khoản & cài đặt là mật khẩu mặc định hết tác dụng. Muốn đổi mật khẩu mặc định cho bản cài mới: tạo lại cặp salt + hash bằng lệnh
//   node -e "const c=require('crypto'),s=c.randomBytes(16);console.log(s.toString('base64url'),c.pbkdf2Sync('MAT_KHAU_MOI',s,100000,32,'sha256').toString('base64url'))"
const OWNER_USER = 'pshadowyeager', OWNER_SALT = 'HS3gwzGAmsqhL2zstpVF4w', OWNER_HASH = 'FbJfRVqZ0tXtILe0DhISK2cZBf3if2el3b6KGHHwNhQ';
const OWNER_UL = OWNER_USER.toLowerCase();                       // tên đăng nhập này được DÀNH RIÊNG: người khác không đăng ký / đổi sang được

// ---- Đấu trường 2D: level / điểm kỹ năng / Cốt truyện / Raid (công thức PHẢI khớp public/ar_data.js) ----
let AR_LVMAX = 50;                                                // cấp tối đa: Discord /shadow lvmax có thể đổi (xem gcApply)
const AR_PTS = 3, AR_STATS = ['hp', 'sw', 'mp', 'el'], AR_NST = 36, AR_RAID = ['f', 'w', 'a', 'e', 'l', 'h'];
const AR_CAP = 300, AR_ADMAX = 1e9;                                                            // điểm tối đa mỗi chỉ số: người thường 300 (thực tế không bao giờ đạt) · admin 1 TỈ (không giới hạn tổng điểm) — PHẢI khớp ADMAX trong public/ar_menu.js
// ---- admin TẠM THỜI: chủ web cấp cho tài khoản bất kỳ trong một khoảng thời gian (acc.ta = { e: hết hạn (ms; 0 = vô hạn), at, by, d }) ----
const TA_DUR = { '15m': 9e5, '30m': 18e5, '1h': 36e5, '6h': 216e5, '1d': 864e5, '1w': 6048e5, inf: 0 };
const TA_LAB = { '15m': '15 phút', '30m': '30 phút', '1h': '1 giờ', '6h': '6 giờ', '1d': '1 ngày', '1w': '1 tuần', inf: 'vô hạn' };
const tms = v => (Number.isFinite(+v) && +v > 0 ? Math.floor(+v) : 0);                       // mốc thời gian (ms) — KHÔNG dùng | 0 vì vượt 32 bit
const taOn = (a, now) => !!(a && a.ta && (!a.ta.e || a.ta.e > now));
const arNeed = l => Math.round(80 + 45 * l + 7 * l * l);                                       // XP cần để lên cấp từ cấp l
const arTotal = l => { let s = 0; for (let i = 1; i < l; i++) s += arNeed(i); return s; };      // XP tối thiểu để đạt cấp l
const arLv = xp => { let l = 1; xp = Math.max(0, +xp || 0); while (l < AR_LVMAX && xp >= arTotal(l + 1)) l++; return l; };
const arStXp = i => Math.round(arNeed(i + 1) * (i % 4 === 3 ? 1.6 : 1.05));                    // XP lần đầu thắng màn i (màn thứ 4 mỗi chương = Boss)
const arStMin = i => 20 + (i % 4 === 3 ? 25 : 0) + Math.round(1.2 * i);                        // số giây tối thiểu để thắng màn i (chống nhận XP giả)
const AR_RAID_XP = 6000, AR_RAID_MIN = 300;                                                    // Raid: XP lần đầu + số giây tối thiểu (5 màn rất khó — không thể xong dưới 5 phút)
const arPg = (a, adm) => {                                                                     // chuẩn hóa tiến trình lưu trong tài khoản (adm = đang là admin → KHÔNG giới hạn điểm kỹ năng)
  const p = (a && a.pg) || {}, al = {}, cap = adm ? AR_ADMAX : AR_CAP, xp = Math.max(0, Math.min(1e8, +p.xp | 0));
  for (const k of AR_STATS) al[k] = Math.max(0, Math.min(cap, (p.al && p.al[k]) | 0));
  if (!adm && AR_STATS.reduce((t, k) => t + al[k], 0) > AR_PTS * (arLv(xp) - 1)) for (const k of AR_STATS) al[k] = 0;      // hết làm admin mà còn dư điểm đã phân → về 0 để phân lại đúng số điểm có
  return { xp, al, sg: Math.max(0, Math.min(AR_NST, p.sg | 0)), rf: Array.isArray(p.rf) ? AR_RAID.filter(e => p.rf.includes(e)) : [], ct: +p.ct || 0 };
};
const arPub = (a, adm) => { const p = arPg(a, adm); return { xp: p.xp, al: p.al, sg: p.sg, rf: p.rf }; };

// ---- XẾP HẠNG (Rank): bậc + sao (công thức PHẢI khớp public/rank.js). Mỗi game một thang riêng: 'a' = Đấu trường 2D, 'f' = FF Nhái ----
// 10 bậc: Tập Sự · Đồng · Bạc · Vàng · Bạch Kim · Kim Cương · Tinh Anh · Cao Thủ · Huyền Thoại · Bóng Đêm Chí Tôn (bậc cuối không giới hạn sao).
// Thắng +1 sao (đang thắng liên tiếp ≥ 3 trận: +2) · thua −1 sao · bậc Tập Sự / Đồng / Bạc: thua không tụt bậc.
const RK_N = [3, 4, 4, 5, 5, 5, 6, 6, 7];                                                      // số sao để hoàn thành mỗi bậc 0..8 (bậc 9 vô hạn)
const RK_SAFE = 3, RK_MIN = { a: 8, f: 40 }, RK_PAIR = 6;                                      // bậc < RK_SAFE thua không tụt bậc · giây tối thiểu của một trận có tính sao · số trận / giờ tối đa của cùng một đội hình
const RK_KL = 1500, RK_CD = 2000;                                                       // FF Nhái: ms giữa hai lần "bị hạ" của cùng một người (giống client) · ms đầu trận (đếm ngược) chưa tính điểm
const rkStart = t => { let s = 0; for (let i = 0; i < t && i < RK_N.length; i++) s += RK_N[i]; return s; };
const rkTier = s => { let t = 0, a = 0; while (t < RK_N.length && s >= a + RK_N[t]) { a += RK_N[t]; t++; } return t; };
const RK_MAX = 9999;                                                                            // số sao lớn nhất hệ thống lưu được = "CAO NHẤT": admin (chủ web / admin tạm thời) mặc định đứng ở đây (bậc cuối, sao tối đa)
const rkRec = (a, g, adm) => {                                                                  // chuẩn hóa bản ghi xếp hạng trong tài khoản (adm = đang là admin → số sao HIỂN THỊ luôn là cao nhất; sao thật lưu trong tài khoản KHÔNG bị đổi)
  const r = (a && a.rk && a.rk[g]) || {}, s = adm ? RK_MAX : Math.max(0, Math.min(RK_MAX, r.s | 0));
  return { s, w: Math.max(0, Math.min(1e6, r.w | 0)), l: Math.max(0, Math.min(1e6, r.l | 0)), st: Math.max(0, Math.min(999, r.st | 0)), b: adm ? RK_MAX : Math.max(s, Math.min(RK_MAX, r.b | 0)) };
};
const rkStep = (r, win) => {                                                                    // áp một trận thắng / thua → bản ghi mới + chi tiết để báo người chơi
  const s0 = r.s, t0 = rkTier(s0); let s = s0, st = r.st;
  if (win) { st++; s += st >= 3 ? 2 : 1; } else { st = 0; s = Math.max(t0 < RK_SAFE ? rkStart(t0) : 0, s0 - 1); }
  return { rec: { s, w: r.w + (win ? 1 : 0), l: r.l + (win ? 0 : 1), st, b: Math.max(r.b, s) }, s0, s1: s, t0, t1: rkTier(s), d: s - s0, st, prot: !win && s === s0 ? 1 : 0 };
};
const rkPub = (a, adm) => ({ a: rkRec(a, 'a', adm), f: rkRec(a, 'f', adm) });
// ---- XU (tiền tệ) + CỬA HÀNG ----
// Thắng một trận xếp hạng +10 xu · thua +1 xu (trận không tính thì không có xu). CHỦ WEB luôn có 1 TỈ xu, mua gì cũng KHÔNG bị trừ; admin tạm thời kiếm xu và trả xu như người thường (phải cày).
// THÊM MÓN MỚI: thêm 1 dòng vào SHOP bên dưới (id → { n: tên, p: giá xu, k: loại ('st' = kiếm pháp / võ), adm: 1 = chỉ admin mua / dùng — hiện chưa món nào cần }) rồi khai báo cùng id trong public/shop.js (SHOPDEF) để có hình + mô tả.
let CO_WIN = 10, CO_LOSE = 1; const CO_MAX = 1e9;                // xu thưởng thắng / thua: Discord /shadow coinrate có thể đổi
const gcApply = cfg => { const o = (cfg && cfg.o) || {}, n = (k, d) => (Number.isFinite(+o[k]) ? Math.round(+o[k]) : d); AR_LVMAX = Math.max(50, Math.min(200, n('game.lvmax', 50))); CO_WIN = Math.max(0, n('coin.win', 10)); CO_LOSE = Math.max(0, n('coin.lose', 1)); };
const SHOP = {
  song: { n: 'Song kiếm', p: 100, k: 'st' },
  co: { n: 'Cơ bản kiếm', p: 36, k: 'st' },
  the: { n: 'Thể thuật', p: 45, k: 'st' },
  loi: { n: 'Lôi Kiếm', p: 220, k: 'st' },                   // kiếm pháp mới (ar_style2.js)
  long: { n: 'Long Trảo Thủ', p: 180, k: 'st' },             // môn võ mới (ar_style2.js)
  nic: { n: 'Nichirin', p: 1e9, k: 'st' },
  // ---- SHOP UPDATE: skin 3D (k:'sk') · kỹ năng / quyền (k:'ab') · pet game 3D (k:'pt', trang bị 1 con) ----
  skd: { n: 'Skin 3D Ác Quỷ', p: 100000, k: 'sk' },
  ska: { n: 'Skin 3D Gái Anime', p: 150000, k: 'sk' },
  dash: { n: 'Skill lướt (phím V)', p: 50000, k: 'ab' },
  djump: { n: 'Double jump', p: 75000, k: 'ab' },
  spy: { n: 'Xem + phá phòng chơi', p: 200000, k: 'ab' },
  ffmap: { n: 'Đảo Chiến Trường (FF Nhái)', p: 367000, k: 'ab' },
  candy: { n: 'Bom kẹo', p: 67000, k: 'ab' },
  eagle: { n: 'Đại bàng', p: 36000, k: 'pt' },
  mfox: { n: 'Moon Fox', p: 367000, k: 'pt' },                    // giá 1 TỈ xu: chủ web có sẵn 1 tỉ nên mua được; người khác (kể cả admin tạm) phải cày đủ xu
};
const shopIt = id => (typeof id === 'string' && Object.prototype.hasOwnProperty.call(SHOP, id) ? SHOP[id] : null);
const coOf = (a, own) => (own ? CO_MAX : Math.max(0, Math.min(CO_MAX, Math.trunc(+(a && a.co) || 0))));       // số xu hiện có (own = CHỦ WEB: luôn 1 tỉ; admin tạm thời dùng số xu thật)
const shOf = a => (Array.isArray(a && a.sh) ? a.sh.filter((id, i, ar) => shopIt(id) && ar.indexOf(id) === i) : []);   // các món đã mua
const XP_ID = { 1: 'skd', 2: 'ska' };                                                       // skin cửa hàng: skin.f.xp = số → id món (khớp public/fp3d_skin.js + skins.js)
const epOf = a => { const id = a && a.ep, it = shopIt(id); return it && it.k === 'pt' && shOf(a).includes(id) ? id : null; };       // pet game 3D đang mang
const eqOf = (a, adm) => { const id = a && a.eq, it = shopIt(id); return it && it.k === 'st' && shOf(a).includes(id) && (!it.adm || adm) ? id : null; };     // kiếm pháp / võ đang trang bị (món chỉ-admin: hết admin thì tạm không dùng được)
// ---- PET (gacha 5 xu / lượt) · ĐIỂM DANH 7 NGÀY · NHIỆM VỤ NGÀY — lưu trong tài khoản (acc.pe / acc.dl / acc.qs). Máy chủ tự rút thăm + trừ xu; bảng thông số PHẢI khớp public/pets.js ----
// Pet: 6 con, 4 độ hiếm (Thường 50% · Hiếm 30% · Sử thi 15% · Huyền thoại 5%, chia đều cho các pet cùng độ hiếm; đủ PET_PITY lượt chưa ra Huyền thoại thì lượt kế chắc chắn ra).
// Quay trúng pet ĐÃ CÓ → +1 sao ★ (tối đa 5); đã đủ 5 sao → hoàn PET_DUPE xu. Cấp pet (1–10) nâng bằng xu: lên cấp L→L+1 tốn PET_BASE[độ hiếm] × L xu. CHỦ WEB không bị trừ xu (như cửa hàng).
// Pet chết trong trận → ghi vào acc.pe.d; phải ra sảnh bấm "Hồi sinh" (miễn phí) mới dùng lại được.
const PET_ROLL = 5, PET_LVMAX = 10, PET_STMAX = 5, PET_PITY = 50, PET_DUPE = 3, PET_W = [50, 30, 15, 5], PET_BASE = [10, 15, 25, 40];
const PETS = { mc: { r: 0, n: 'Mèo Lửa', ic: '🐱' }, rt: { r: 0, n: 'Rùa Đá', ic: '🐢' }, cg: { r: 1, n: 'Cáo Gió', ic: '🦊' }, cu: { r: 1, n: 'Cú Trăng', ic: '🦉' }, rc: { r: 2, n: 'Rồng Con', ic: '🐲' }, ph: { r: 3, n: 'Phượng Hoàng', ic: '🦅' }, cl: { r: 3, n: 'Cáo Lửa', ic: '🦊', sp: 1 } };      // cl = pet CỰC HIẾM (sp): không nằm trong nhóm Huyền thoại 5% — mỗi lượt quay có 0,01% (PET_SP); chủ web chắc chắn nhận được ở lượt quay đầu tiên
const PET_SP = 0.0001;                                                                         // 0,01% mỗi lượt quay ra Cáo Lửa
const PET_RN = ['Thường', 'Hiếm', 'Sử thi', 'Huyền thoại'];
const petIt = id => (typeof id === 'string' && Object.prototype.hasOwnProperty.call(PETS, id) ? PETS[id] : null);
const petRec = a => {                                                                           // chuẩn hóa dữ liệu pet trong tài khoản: o = pet đang có {l: cấp, s: sao} · d = pet đã chết · q = pet đang mang · n = tổng lượt quay · y = lượt từ lần Huyền thoại gần nhất · f = lượt quay miễn phí
  const p = (a && a.pe && typeof a.pe === 'object') ? a.pe : {}, o = {}, d = {};
  for (const id in PETS) { const x = p.o && p.o[id]; if (x && typeof x === 'object') { o[id] = { l: Math.max(1, Math.min(PET_LVMAX, (x.l | 0) || 1)), s: Math.max(0, Math.min(PET_STMAX, x.s | 0)) }; if (p.d && p.d[id]) d[id] = 1; } }
  return { o, d, q: typeof p.q === 'string' && o[p.q] ? p.q : null, n: Math.max(0, Math.min(1e9, p.n | 0)), y: Math.max(0, Math.min(PET_PITY, p.y | 0)), f: Math.max(0, Math.min(99, p.f | 0)) };
};
const petPub = a => { const p = petRec(a); return { o: p.o, q: p.q, d: Object.keys(p.d), n: p.n, y: p.y, f: p.f }; };
const prand = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
const petDraw = pity => {                                                                       // rút 1 pet (pity = số lượt chưa ra Huyền thoại)
  let r = 3;
  if (pity < PET_PITY - 1) { let x = prand() * 100; r = 0; while (r < 3 && x >= PET_W[r]) { x -= PET_W[r]; r++; } }
  const ids = Object.keys(PETS).filter(id => PETS[id].r === r && !PETS[id].sp);
  return ids[Math.min(ids.length - 1, Math.floor(prand() * ids.length))];
};
// ĐIỂM DANH: ngày tính theo giờ Việt Nam (UTC+7). 7 ngày liên tiếp, quà tăng dần; bỏ lỡ 1 ngày thì làm lại từ ngày 1. Ngày 7 tặng thêm DL_TICKET lượt quay pet miễn phí.
const VN_OFF = 7 * 36e5, DL_REW = [5, 6, 8, 10, 12, 15, 25], DL_TICKET = 2, LIVE_MS = 150000;
const dayNo = t => Math.floor((t + VN_OFF) / 864e5);
const dlOf = (a, now) => {                                                                      // s = số ngày đã điểm danh trong vòng 7 ngày · t = hôm nay đã điểm danh chưa · nx = ô quà sẽ nhận (0..6)
  const r = a && a.dl && typeof a.dl === 'object' ? a.dl : {}, no = dayNo(now), last = r.n | 0, s = Math.max(0, Math.min(7, r.s | 0));
  if (last === no) return { s, t: 1, nx: s % 7 };
  if (last === no - 1 && s > 0) return { s, t: 0, nx: s % 7 };
  return { s: 0, t: 0, nx: 0 };
};
// NHIỆM VỤ NGÀY: mỗi ngày 3 nhiệm vụ (chọn từ 5, cố định theo ngày). g = mục tiêu · r = xu thưởng. Tiến độ do MÁY CHỦ đếm (trận xếp hạng · màn Cốt truyện · quay / nâng cấp pet).
const QT = { rk: { g: 2, r: 8 }, rw: { g: 1, r: 12 }, st: { g: 2, r: 10 }, pg: { g: 3, r: 6 }, pu: { g: 1, r: 8 } };
const QT_IDS = Object.keys(QT);
const qtToday = no => { const ids = [...QT_IDS], out = []; let s = (Math.imul(no | 0, 2654435761) ^ 0x9e3779b9) >>> 0; while (out.length < 3) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; out.push(ids.splice((s >>> 8) % ids.length, 1)[0]); } return out; };
const qsOf = (a, now) => {
  const no = dayNo(now), q = a && a.qs && typeof a.qs === 'object' ? a.qs : {};
  if ((q.n | 0) !== no) return { n: no, p: {}, c: {} };
  const p = {}, c = {}; for (const id of QT_IDS) { if (q.p && q.p[id]) p[id] = Math.max(0, Math.min(1e4, q.p[id] | 0)); if (q.c && q.c[id]) c[id] = 1; }
  return { n: no, p, c };
};
const qAdd = (a, id, n) => { if (!QT[id]) return; const q = qsOf(a, Date.now()); q.p[id] = Math.min(1e4, (q.p[id] | 0) + (n || 1)); a.qs = q; };
const dqPub = (a, now) => { const d = dlOf(a, now), q = qsOf(a, now); return { s: d.s, t: d.t, nx: d.nx, rw: DL_REW, tk: DL_TICKET, l: qtToday(q.n).map(id => [id, Math.min(QT[id].g, q.p[id] | 0), q.c[id] ? 1 : 0, QT[id].g, QT[id].r]) }; };
const ANN_T = 80, ANN_X = 2000;                                                                 // thông báo khi vào web: độ dài tối đa tiêu đề / nội dung

import { gcPublic, discordVerify, discordRun, discordGuildOk, dcIds, dcPost, dcFollow, GC_FF, GC_BOSS } from './discord.js';
import { panelMsg, modalFor, modalVals, confirmDel, pickMsg, textMsg, matchMsg, bossMsg, coopMsg, topMsg, FD } from './dcadmin.js';
import { Bridge } from './bridge.js';
import { aiAsk, aiTyping } from './ai.js';
import { gzCall, zipRead, bundleGame, gzReview, pickImages, sniffImage, toB64, fromB64, agBadHit, GZ_WHY, GZ_MAX_MIN } from './gamezip.js';          // tải game bằng zip + Gemini phân tích / sửa / chặn 18+ (xem HUONG-DAN-GAME-ZIP.txt)
import { decodeEnvelope, extractQuestions, toText as azToText, prepareSaveResultPayload, getExamClassroomsAndStudents, joinExamStudent, fetchInitData } from './azota.js';
import { casinoAct, CAS_INFO } from './casino.js';
import { bankAct, kbOf, KB_ROLES } from './bank.js';                                                    // NGÂN HÀNG KB: nạp tiền Zalo Pay (chủ web duyệt tay) → KB → xu / role (xem bank.js + HUONG-DAN-NAP-TIEN.txt)
import { resolveRole, cleanGrants, sweepGrants, grantLive, atLeast, rankOf, denyText, CMD_MIN, ROLE_LABEL, GRANTABLE, DURATIONS, durLabel, expText, srcText, maskKey, looksLikeGeminiKey, keyId, splitIds, OWNER_ID_FALLBACK } from './roles.js';                                                    // trợ lý AI Gemini (/ask + tag bot)
const vnum = n => String(Math.trunc(+n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');            // 1234567 → 1.234.567
const mdq = s => String(s).replace(/([\\*_~`|>\[\]])/g, '\\$1');                                // tên người chơi không được làm đậm / gạch / spoiler trên Discord
const AI_MSG = {                                                                               // lý do AI không trả lời được → câu báo cho người hỏi
  off: '🤖 AI chưa được bật — chủ web chưa đặt khóa `GEMINI_API_KEY`.', key: '🔑 Khóa Gemini không dùng được (sai khóa hoặc chưa cấp quyền) — chủ web kiểm tra lại `GEMINI_API_KEY`.',
  quota: '⏳ AI đang quá tải hoặc hết lượt miễn phí — thử lại sau ít phút nhé.', blocked: '🙈 Mình không trả lời được câu này.', empty: '🤔 Mình chưa nghĩ ra câu trả lời — hỏi lại rõ hơn nhé.'
};
const enc = new TextEncoder(), dec = new TextDecoder();
const b64u = u => btoa(String.fromCharCode(...u)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => { s = String(s).replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
const rand = n => crypto.getRandomValues(new Uint8Array(n));
const hex = u => [...u].map(x => x.toString(16).padStart(2, '0')).join('');
const same = (a, b) => { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; };
async function pbk(pw, salt, it) {
  const k = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  return b64u(new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: it }, k, 256)));
}
class E extends Error { constructor(code, msg) { super(msg); this.code = code; } }

// ---- chuẩn hóa tên / email / skin ----
const cc = (...r) => r.map(([a, b]) => String.fromCharCode(a) + '-' + String.fromCharCode(b)).join('');      // dựng lớp ký tự từ mã số (tránh chép ký tự vô hình vào mã nguồn)
const INVIS = cc([0, 31], [127, 159], [173, 173], [0x200b, 0x200f], [0x2028, 0x202e], [0x2060, 0x206f], [0xfeff, 0xfeff]);    // ký tự điều khiển + chữ vô hình / đảo chiều
const BADCH = new RegExp('[' + INVIS + '\\[\\]<>]', 'g');      // + dấu [ ] (chống giả thẻ role) và < >
const fold = s => String(s).normalize('NFD').replace(new RegExp('[' + cc([0x300, 0x36f]) + ']', 'g'), '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]/g, '');
function cleanName(s) { s = String(s ?? '').normalize('NFC').replace(BADCH, '').replace(/\s+/g, ' ').trim(); const a = [...s]; return a.length > 16 ? a.slice(0, 16).join('').trim() : s; }
function nameErr(s) {
  if ([...s].length < 2) return 'Tên hiển thị cần từ 2 đến 16 ký tự';
  const f = fold(s);
  if (/^playergay/.test(f) || /^(hethong|system|admin|administrator|owner|moderator|quantri|quantrivien|server|bot)$/.test(f)) return 'Tên này được dành riêng — hãy chọn tên khác';
  return '';
}
function normEmail(e) {
  e = String(e || '').trim().toLowerCase(); const i = e.lastIndexOf('@'); if (i < 1) return '';
  let l = e.slice(0, i), d = e.slice(i + 1); if (d === 'googlemail.com') d = 'gmail.com';
  if (d === 'gmail.com') l = l.split('+')[0].replace(/\./g, '');
  return l + '@' + d;
}
function cleanSkin(s) {                                        // skin: { a:{…2D…}, f:{…3D…} } — khóa 1–3 chữ cái, giá trị là số nguyên nhỏ hoặc màu #rrggbb
  if (!s || typeof s !== 'object' || Array.isArray(s)) return null;
  const out = {};
  for (const g of ['a', 'f', 'h', 'e']) {                                  // a = 2D, f = FF 3D, h = Kinh dị, e = Elemental
    const o = s[g]; if (!o || typeof o !== 'object' || Array.isArray(o)) continue;
    const r = {}; let n = 0;
    for (const k in o) {
      if (!/^[a-z]{1,3}$/.test(k) || ++n > 24) continue;
      const v = o[k];
      if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 1000) r[k] = v;
      else if (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)) r[k] = v.toLowerCase();
    }
    if (Object.keys(r).length) out[g] = r;
  }
  if (typeof s.m === 'string' && /^[a-z0-9]{10}$/.test(s.m)) out.m = s.m;                 // id model 3D (đã tải lên qua /api/skm)
  return Object.keys(out).length && JSON.stringify(out).length <= 1100 ? out : null;
}
const cleanText = s => String(s).replace(new RegExp('[' + cc([0, 31], [127, 159], [0x200b, 0x200f], [0x202a, 0x202e], [0x2060, 0x206f], [0xfeff, 0xfeff]) + ']', 'g'), '').replace(/\s+/g, ' ').trim();
// văn bản nhiều dòng (thông báo): giữ xuống dòng, bỏ ký tự điều khiển / chữ vô hình, tối đa 2 dòng trống liên tiếp
const cleanMulti = s => String(s ?? '').replace(/\r\n?/g, '\n').replace(/\t/g, ' ').replace(new RegExp('[' + cc([0, 9], [11, 31], [127, 159], [0x200b, 0x200f], [0x202a, 0x202e], [0x2060, 0x206f], [0xfeff, 0xfeff]) + ']', 'g'), '').replace(/[ ]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

// ---- kho lưu trữ: KV (có bộ nhớ đệm) hoặc RAM nếu chưa gắn KV ----
class Store {
  constructor(kv) { this.kv = kv || null; this.mem = new Map(); this.cache = new Map(); }
  async get(k) {
    if (!this.kv) return this.mem.has(k) ? this.mem.get(k) : null;
    if (this.cache.has(k)) return this.cache.get(k);
    const v = await this.kv.get(k, 'json'); this.keep(k, v); return v;
  }
  async put(k, v) {                                              // cập nhật bộ nhớ đệm NGAY (đọc tiếp theo thấy bản mới) rồi mới ghi KV; ghi lỗi thì bỏ đệm để lần đọc sau lấy lại từ KV
    if (!this.kv) { this.mem.set(k, v); return; }
    this.keep(k, v);
    try { await this.kv.put(k, JSON.stringify(v)); } catch (e) { this.cache.delete(k); throw e; }
  }
  async del(k) { if (!this.kv) { this.mem.delete(k); return; } await this.kv.delete(k); this.cache.delete(k); }
  peek(k) { return this.kv ? this.cache.get(k) : this.mem.get(k); }                               // đọc ĐỒNG BỘ bản đang nằm trong bộ nhớ đệm (không chờ KV) — dùng cho giao dịch xu (sửa hai tài khoản không bị lượt khác xen vào)
  async list(prefix, max = 400) {                                // liệt kê khóa theo tiền tố (chỉ dùng 1 lần khi tìm lại tài khoản Google cũ của chủ web)
    if (!this.kv) return [...this.mem.keys()].filter(k => k.startsWith(prefix)).slice(0, max);
    const out = []; let cursor;
    while (out.length < max) {
      const o = { prefix, limit: Math.min(1000, max - out.length) }; if (cursor) o.cursor = cursor;
      const r = await this.kv.list(o);
      for (const x of r.keys) out.push(x.name);
      if (r.list_complete || !r.cursor) break; cursor = r.cursor;
    }
    return out;
  }
  async keys(prefix, max) {                                       // liệt kê khóa theo tiền tố (dùng cho /find quét tài khoản)
    if (!this.kv) return [...this.mem.keys()].filter(k => k.startsWith(prefix)).slice(0, max);
    const out = []; let cursor;
    for (let i = 0; i < 3 && out.length < max; i++) { const r = await this.kv.list({ prefix, cursor, limit: 1000 }); for (const k of r.keys) out.push(k.name); if (r.list_complete) break; cursor = r.cursor; }
    return out.slice(0, max);
  }
  keep(k, v) { this.cache.delete(k); if (v === null || v === undefined) return; this.cache.set(k, v); if (this.cache.size > 600) this.cache.delete(this.cache.keys().next().value); }
}

export { ELobby, EMatch } from './elem.js';
export { HRoom } from './hroom.js';                            // Ngọn Nến Thứ Bảy co-op (phòng chơi)
export { SFRoom } from './sfroom.js';                          // Stick Fight online (phòng chơi)
import SFSPEC from './public/sf/spec.js';                    // bộ lọc nhân vật Stick Fight (dùng chung với trình duyệt)          // game Elemental Arena (xem elem.js)

export class Hub {
  constructor(state, env) {
    this.br = new Bridge(env || {}, (n, x) => this.fromDc(n, x), { ask: i => this.aiMention(i) });   // cầu nối chat Global ⇄ kênh Discord (tự tắt nếu chưa cấu hình)
    this.cq = new Map(); this.topC = null;                       // cq: gom tin Cốt truyện / Raid của cả đội thành một bảng · topC: bảng xếp hạng lưu tạm 1 phút
    this.aiN = 0; this.aiMem = {}; this.kt = 0;                  // aiN: số câu hỏi AI đang chạy · aiMem: nhớ mô hình Gemini đã chạy được · kt: lần cuối hẹn báo thức giữ bot online
    this.lc = new Map();                                        // mã liên kết Discord đang chờ: code → { uid, exp } (chỉ trong RAM, sống 10 phút, dùng 1 lần)
    this.state = state || null; this.gcfg = undefined;          // gcfg: cấu hình sống do Discord chỉnh (lưu trong kho riêng của Durable Object, không cần KV)
    this.env = env || {}; this.st = new Store(this.env.KV);
    this.c = new Map(); this.r = new Map(); this.d = 0;
    this.hist = []; this.dirty = false; this.ft = 0;            // chat sảnh
    this.rl = new Map(); this.fl = new Map(); this.busy = new Set(); this.jw = null; this.tt = 0;
    this.lv = 0; this.rkp = new Map(); this.ann = undefined;                  // rkp: số trận xếp hạng gần đây của từng đội hình (chống nâng sao qua lại) · ann: thông báo khi vào web (undefined = chưa tải; null = dùng bản mặc định của client)
    this.ready = this.boot();
  }
  async boot() {
    let s = this.env.SESSION_SECRET || '';
    try { if (!s) { s = await this.st.get('cfg:key'); if (!s) { s = b64u(rand(32)); await this.st.put('cfg:key', s); } } } catch (e) { s = s || b64u(rand(32)); }
    this.key = await crypto.subtle.importKey('raw', enc.encode(s), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
    await this.gcGet().catch(() => { });
    await this.aiKeys().catch(() => { });                       // đếm khóa Gemini (env + kho) để biết có bật bot online 24/7 không
    try { const h = await this.st.get('chat:g'); if (Array.isArray(h)) this.hist = h.filter(x => x && typeof x.x === 'string').slice(-HIST_KEEP); } catch (e) { }
  }
  admins() {
    if (!this._adm) this._adm = new Set([this.env.OWNER_EMAIL, ...String(this.env.ADMIN_EMAILS || '').split(',')].map(normEmail).filter(Boolean));
    return this._adm;
  }

  /* ------------------------------------------------------------ kết nối ------------------------------------------------------------ */
  // ---- cấu hình sống (Discord) ----
  async gcGet() {
    if (this.gcfg === undefined) { try { this.gcfg = (this.state && await this.state.storage.get('gcfg')) || { v: 0, o: {} }; } catch (e) { this.gcfg = { v: 0, o: {} }; } try { gcApply(this.gcfg); } catch (e) { } }
    return this.gcfg;
  }
  async maintGet() {                                                // danh sách game đang BẢO TRÌ { idGame: 1 } — lưu riêng khóa 'maint' (lệnh Discord ghi đè gcfg không làm mất)
    if (this.maint === undefined) { try { this.maint = (this.state && await this.state.storage.get('maint')) || {}; } catch (e) { this.maint = {}; } }
    return this.maint;
  }
  async elWho(tok) {                                                // cho Elemental Arena: xác minh phiên + cho biết có phải admin web không (nội bộ giữa các Durable Object)
    await this.ready; const p = await this.unmint(tok); if (!p) return null;
    const acc = await this.getAcc(p.u); if (!acc || (acc.tv | 0) !== (p.tv | 0)) return null;
    const via = p.v === 'g' ? 'g' : p.v === 'o' && acc.ow ? 'o' : 'p', perm = (via === 'g' || (via === 'o' && acc.ow)) && this.admins().has(acc.em), tmp = !perm && taOn(acc, Date.now());
    return { id: acc.id, n: acc.n, adm: perm || tmp ? 1 : 0, mg: !(perm || tmp) && acc.mg ? 1 : 0, ow: perm && acc.ow ? 1 : 0 };
  }
  async api(req) {
    const u = new URL(req.url);
    if (u.pathname === '/api/_sfreg') { const c = String(u.searchParams.get('c') || '').toUpperCase(); if (/^[A-Z0-9]{4,8}$/.test(c)) { const l = (await this.st.get('sfr:codes')) || {}; l[c] = Date.now(); const ks = Object.keys(l); if (ks.length > 80) for (const k of ks.sort((a, b) => l[a] - l[b]).slice(0, ks.length - 80)) delete l[k]; await this.st.put('sfr:codes', l); } return new Response('ok'); }
    if (u.pathname === '/api/_elwho') { const w = await this.elWho(u.searchParams.get('tok')); return w ? Response.json(w) : new Response('no', { status: 401 }); }
    if (u.pathname === '/api/status') return Response.json({ ok: 1, v: 2, kv: !!this.env.KV, google: !!this.env.GOOGLE_CLIENT_ID, owner: !!this.env.OWNER_EMAIL, ai: !!this.env.GEMINI_API_KEY, bot: !!this.env.DISCORD_BOT_TOKEN }, { headers: { 'cache-control': 'no-store' } });
    if (u.pathname === '/api/config' && req.method === 'GET') return Response.json({ ...gcPublic(await this.gcGet()), m: await this.maintGet() }, { headers: { 'cache-control': 'no-store', 'access-control-allow-origin': '*' } });
    if (u.pathname === '/api/discord' && req.method === 'POST') {
      const body = await req.text();
      if (!(await discordVerify(req.headers, body, this.env.DISCORD_PUBLIC_KEY))) return new Response('Chữ ký không hợp lệ', { status: 401 });
      let it; try { it = JSON.parse(body); } catch (e) { return new Response('JSON hỏng', { status: 400 }); }
      return Response.json(await this.dcInteract(it));
    }
    if (u.pathname.startsWith('/api/sf/')) return this.sfApi(req, u);
    if (u.pathname.startsWith('/api/ag/')) return this.agApi(req, u);
    if (u.pathname.startsWith('/api/skm/')) return this.skmApi(req, u);
    if (u.pathname.startsWith('/api/az/')) return this.azApi(req, u);
    if (u.pathname.startsWith('/api/bk/')) return this.bkApi(req, u);
    return new Response('Not found', { status: 404 });
  }
  // ---- NGÂN HÀNG KB qua HTTP: các thao tác có ẢNH (biên lai, mã QR) — tin WebSocket bị giới hạn 4096 ký tự nên không gửi ảnh qua đó được. Xác thực bằng token (header x-sgt) như các API khác. ----
  async bkApi(req, u) {
    await this.ready;
    const J = (o, s) => Response.json(o, { status: s || 200, headers: { 'cache-control': 'no-store' } });
    const a = u.pathname.slice(8);
    if (!['proof', 'ocfg', 'oimg', 'qr'].includes(a)) return J({ ok: false, error: 'Không tìm thấy.' }, 404);
    if (req.method !== 'POST') return J({ ok: false, error: 'Phương thức không hỗ trợ.' }, 405);
    const tok = req.headers.get('x-sgt') || '', who = tok ? await this.elWho(tok) : null;
    if (!who) return J({ ok: false, e: 'login', error: 'Hãy đăng nhập trước.' }, 401);
    if (+(req.headers.get('content-length') || 0) > 700000) return J({ ok: false, e: 'img', error: 'Ảnh quá lớn.' }, 413);
    let b; try { const raw = await req.text(); if (raw.length > 700000) return J({ ok: false, e: 'img', error: 'Ảnh quá lớn.' }, 413); b = raw ? JSON.parse(raw) : {}; } catch (e) { return J({ ok: false, error: 'Dữ liệu không hợp lệ.' }, 400); }
    if (!b || typeof b !== 'object') return J({ ok: false, error: 'Dữ liệu không hợp lệ.' }, 400);
    const acc = await this.getAcc(who.id); if (!acc) return J({ ok: false, e: 'login', error: 'Tài khoản không còn tồn tại.' }, 401);
    try {
      const x = await bankAct(this.bankCtx({ own: !!who.ow }, acc), { ...b, a });
      return J({ ok: true, x });
    } catch (e) {
      if (e instanceof E) return J({ ok: false, e: e.code, error: e.message }, 400);
      console.error('bk', e && e.stack || e); return J({ ok: false, error: 'Có lỗi xảy ra, thử lại sau.' }, 500);
    }
  }
  // ---- AZOTA WORKSPACE (chỉ tài khoản đã đăng nhập / admin Shadow Game — không cần License Key) ----
  async azApi(req, u) {
    await this.ready;
    const J = (o, s) => Response.json(o, { status: s || 200, headers: { 'cache-control': 'no-store' } });
    const ER = (m, s) => J({ ok: false, error: m }, s || 400);
    const path = u.pathname.slice(8);
    const tok = req.headers.get('x-sgt') || '', who = tok ? await this.elWho(tok) : null;
    if (path === 'auth' && req.method === 'GET') {
      if (!who) return ER('Cần đăng nhập tài khoản Shadow Game (Member / Admin) để sử dụng Azota Workspace.', 401);
      const acc = await this.getAcc(who.id), free = !!(who.adm || who.mg || who.ow);
      return J({ ok: true, user: { id: who.id, n: who.n, adm: who.adm, mg: who.mg, ow: who.ow, free, cost: free ? 0 : 5000, co: coOf(acc, !!who.ow) } });
    }
    if (!who) return ER('Cần đăng nhập tài khoản Shadow Game (Member / Admin) để sử dụng Azota Workspace.', 401);
    if (!this.lim('az:' + who.id, 60, 60000)) return ER('Tần suất yêu cầu quá nhanh. Vui lòng đợi vài giây rồi thử lại.', 429);
    if (req.method !== 'POST') return ER('Phương thức không hỗ trợ.', 405);

    const maxBytes = path === 'decode_envelope' ? 2_097_152 : 5_242_880;
    const cl = +(req.headers.get('content-length') || 0);
    if (cl > maxBytes) return ER('Payload quá lớn.', 413);
    let b = {};
    try {
      const raw = await req.text();
      if (raw.length > maxBytes) return ER('Payload quá lớn.', 413);
      b = raw ? JSON.parse(raw) : {};
    } catch (e) { return ER('Dữ liệu JSON không hợp lệ.', 400); }

    const sessions = this.azSessions || (this.azSessions = new Map());
    const pruneSessions = now => { for (const [k, v] of sessions) if (now - v.time > 3600000) sessions.delete(k); };
    const takeAzFee = async (useId, hashId) => {
      const free = !!(who.adm || who.mg || who.ow), cost = free ? 0 : 5000;
      const id = String(useId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80) || b64u(rand(18));
      const lockKey = 'az:' + who.id, recordKey = 'azuse:' + who.id + ':' + id;
      this.azLocks || (this.azLocks = new Map());
      this.azUseMemo || (this.azUseMemo = new Map());
      const previous = this.azLocks.get(lockKey) || Promise.resolve();
      let release; const current = new Promise(resolve => { release = resolve; });
      this.azLocks.set(lockKey, current);
      await previous;
      try {
        let prior = this.azUseMemo.get(recordKey) || null;
        if (!prior && this.env.KV) {
          try { prior = await this.env.KV.get(recordKey, 'json'); } catch (e) { }
        }
        if (prior && String(prior.hash || '') === String(hashId || '').slice(0, 80) && Date.now() - (+prior.at || 0) < 86400000) {
          const acc = await this.getAcc(who.id);
          return { free, cost, charged: 0, co: coOf(acc, !!who.ow), reused: 1 };
        }
        if (free) {
          const acc = await this.getAcc(who.id);
          return { free: 1, cost: 0, charged: 0, co: coOf(acc, !!who.ow) };
        }
        const acc = await this.getAcc(who.id);
        if (!acc) return { ok: false, error: 'Không tìm thấy tài khoản Shadow Game.', billing: { cost, charged: 0, co: 0 } };
        const balance = coOf(acc, false);
        if (balance < cost) return { ok: false, error: `Azota cần ${cost.toLocaleString('vi-VN')} xu cho mỗi lượt. Bạn hiện có ${balance.toLocaleString('vi-VN')} xu.`, billing: { free: 0, cost, charged: 0, co: balance } };
        acc.co = balance - cost;
        await this.saveAcc(acc);
        const record = { at: Date.now(), hash: String(hashId || '').slice(0, 80), cost };
        this.azUseMemo.set(recordKey, record);
        if (this.azUseMemo.size > 5000) for (const [k, v] of this.azUseMemo) if (Date.now() - v.at > 86400000) this.azUseMemo.delete(k);
        if (this.env.KV) {
          try { await this.env.KV.put(recordKey, JSON.stringify(record), { expirationTtl: 86400 }); } catch (e) { }
        }
        return { free: 0, cost, charged: cost, co: coOf(acc, false) };
      } finally {
        release();
        if (this.azLocks.get(lockKey) === current) this.azLocks.delete(lockKey);
      }
    };
    const authorizeExam = async (result, fIndex, hashId, useId) => {
      if (!result.ok) return J(result);
      const billing = await takeAzFee(useId, hashId);
      if (billing.ok === false) return J({ ...billing, ok: false }, 402);
      const now = Date.now(); pruneSessions(now);
      if (result.exam_result_id) sessions.set(`${who.id}:${result.exam_result_id}`, { f: fIndex, hashId: String(hashId || ''), time: now, submits: 0 });
      return J({ ...result, billing });
    };
    const buildExamRes = (obj, fIndex, hashId) => {
      const errCode = String(obj.errorMessage || '');
      if (errCode === 'lang_core_exam_only_allow_on_app') return { ok: false, need_app_fallback: true, error: 'Đề thi yêu cầu làm trên App (allowAppOnly). Cần gọi Fallback App API.' };
      if (errCode === 'lang_core_exam_password_invalid' || (!obj.questionObjs && errCode.toLowerCase().includes('password'))) return { ok: false, need_password: true, error: 'Đề thi yêu cầu mật khẩu để mở khóa. Vui lòng nhập mật khẩu đề thi.' };
      if (errCode === 'lang_core_must_in_classroom' || (!obj.questionObjs && errCode.toLowerCase().includes('classroom'))) return { ok: false, need_student_select: true, error: 'Đề thi yêu cầu chọn Lớp học và Họ tên học sinh để vào thi.' };
      const items = extractQuestions(obj);
      if (!items.length) return { ok: false, error: 'Đề thi hiện chưa có câu hỏi nào hoặc chưa được phát hành.' };
      const name = (obj.examObj && obj.examObj.name) || '';
      const student_name = (obj.studentObj && obj.studentObj.fullName) || '';
      const classroom_name = (obj.classroomObj && obj.classroomObj.name) || '';
      const ter = obj.testingExamResultObj || {};
      const exam_result_id = ter.id || null;
      const student_exam_id = String(ter.tenantId || (obj.studentObj && obj.studentObj.id) || '0');
      const exam_id = (obj.examObj && obj.examObj.id) || ter.examId || 0;
      return { ok: true, hashId: String(hashId || ''), name, student_name, classroom_name, n_questions: items.length, items, text: azToText(items, name), exam_result_id, student_exam_id, exam_id };
    };

    try {
      if (path === 'decode_envelope') {
        let content = b.content || '';
        if (!content && b.envelope && typeof b.envelope === 'object') content = (b.envelope.data && b.envelope.data.content) || b.envelope.content || '';
        if (!content && b.data && typeof b.data === 'object') content = b.data.content || '';
        if (!content) content = b.cipher_b64 || b.cipher || '';
        if (!content || typeof content !== 'string') return J({ ok: false, error: 'Không tìm thấy chuỗi dữ liệu mã hóa (content) trong yêu cầu.' });
        const { obj, fIndex } = decodeEnvelope(content);
        return await authorizeExam(buildExamRes(obj, fIndex, b.hashId || ''), fIndex, b.hashId || '', b.useId);
      }
      if (path === 'get_classrooms') {
        const hashId = String(b.hashId || '').trim();
        if (!hashId) return J({ ok: false, error: 'Chưa nhập mã đề thi (hashId).' });
        const classrooms = await getExamClassroomsAndStudents(hashId, b.token || '');
        return J({ ok: true, hashId, classrooms });
      }
      if (path === 'select_student') {
        const hashId = String(b.hashId || '').trim(), token = String(b.token || '').trim(), password = String(b.password || '').trim();
        const joinRes = await joinExamStudent(hashId, b.classroomId, b.studentId, token);
        if (!joinRes || !joinRes.success) return J({ ok: false, error: (joinRes && joinRes.message) || 'Không thể chọn học sinh này.' });
        let data = await fetchInitData(hashId, token, '', password, false);
        let { obj, fIndex } = decodeEnvelope((data.data && data.data.content) || '');
        if (String(obj.errorMessage || '') === 'lang_core_exam_only_allow_on_app') {
          data = await fetchInitData(hashId, token, '', password, true);
          ({ obj, fIndex } = decodeEnvelope((data.data && data.data.content) || ''));
        }
        return await authorizeExam(buildExamRes(obj, fIndex, hashId), fIndex, hashId, b.useId);
      }
      if (path === 'prepare_submit_payload') {
        const hashId = String(b.hashId || '').trim(), examResultId = String(b.exam_result_id || '').trim();
        if (!hashId) return J({ ok: false, error: 'Thiếu hashId đề thi.' });
        if (!examResultId) return J({ ok: false, error: 'Thiếu exam_result_id phiên làm bài.' });
        const now = Date.now();
        pruneSessions(now);
        const sk = `${who.id}:${examResultId}`, ses = sessions.get(sk);
        if (ses && ses.submits >= 10) return ER('Đã đạt giới hạn tối đa 10 lần nộp cho phiên thi này.', 429);
        if (ses) ses.submits++;
        const fIndex = ses ? ses.f : 0;
        const payload = prepareSaveResultPayload({
          hashId,
          examId: b.exam_id || 0,
          studentExamId: String(b.student_exam_id || '0'),
          examResultId,
          answersInput: b.answers || [],
          questionsMeta: b.questions_meta || b.items || [],
          examSeconds: b.exam_seconds || 0,
          fIndex
        });
        return J({ ok: true, payload });
      }
    } catch (e) {
      return J({ ok: false, error: String((e && e.message) || e) });
    }
    return ER('Không tìm thấy endpoint Azota.', 404);
  }
  // ---- MODEL 3D CHO SKIN (VRM / GLB / FBX / OBJ, tối đa 300MB) ----
  // Tải lên theo từng khúc 12MB (mỗi yêu cầu nhỏ hơn giới hạn 100MB của Cloudflare), mỗi khúc là 1 khóa KV (≤ 25MB). Gộp lại khi tải xuống.
  // Quota: người thường 3 model, admin 12 model; tổng dung lượng toàn web SKM_TOTAL. Model chưa tải xong sẽ bị xóa sau 6 giờ.
  async skmApi(req, u) {
    await this.ready;
    const J = (o, s) => Response.json(o, { status: s || 200, headers: { 'cache-control': 'no-store' } }), ER = (m, s) => J({ err: m }, s || 400);
    const kv = this.env.KV; if (!kv) return ER('Máy chủ chưa gắn KV nên chưa lưu được model 3D.', 503);
    const MAXB = 300 * 1024 * 1024, CH = 12 * 1024 * 1024, SKM_TOTAL = 700 * 1024 * 1024, EXTS = ['vrm', 'glb', 'fbx', 'obj', 'png'], now = Date.now();
    const path = u.pathname.slice(9), tok = req.headers.get('x-sgt') || '', who = tok ? await this.elWho(tok) : null, ip = req.headers.get('CF-Connecting-IP') || '?';
    const pk = (id, i) => 'skd:' + id + ':' + String(i).padStart(3, '0');
    const all = async () => { const out = []; for (const k of await this.st.list('skm:', 400)) { const r = await this.st.get(k); if (r) out.push(r); } return out; };
    const wipe = async r => { for (let i = 0; i < r.n; i++) { try { await kv.delete(pk(r.id, i)); } catch (e) { } } await this.st.del('skm:' + r.id); };
    const pub = r => ({ id: r.id, name: r.name, ext: r.ext, size: r.size, by: r.by, bn: r.bn, at: r.at, ok: r.ok });
    try {
      if (path.startsWith('f/') && req.method === 'GET') {                     // tải model: công khai (id khó đoán), cache lâu dài
        const id = path.slice(2); if (!/^[a-z0-9]{10}$/.test(id)) return ER('Mã không hợp lệ.', 404);
        const r = await this.st.get('skm:' + id); if (!r || !r.ok) return ER('Model không tồn tại.', 404);
        let i = 0; const body = new ReadableStream({ async pull(c) { if (i >= r.n) { c.close(); return; } const b = await kv.get(pk(id, i++), 'arrayBuffer'); if (!b) { c.error(new Error('missing part')); return; } c.enqueue(new Uint8Array(b)); } });
        return new Response(body, { headers: { 'content-type': 'application/octet-stream', 'content-length': String(r.size), 'cache-control': 'public, max-age=31536000, immutable', 'access-control-allow-origin': '*' } });
      }
      if (path.startsWith('info/') && req.method === 'GET') { const r = await this.st.get('skm:' + path.slice(5)); return r && r.ok ? J(pub(r)) : ER('Không tồn tại.', 404); }
      if (!who) return ER('Cần đăng nhập tài khoản web để dùng model 3D.', 401);
      if (path === 'mine' && req.method === 'GET') return J({ list: (await all()).filter(r => r.by === who.id).map(pub), max: MAXB, ch: CH, quota: who.adm ? 12 : 3 });
      if (path === 'all' && req.method === 'GET') { if (!who.adm) return ER('Chỉ admin.', 403); return J({ list: (await all()).map(pub), total: SKM_TOTAL }); }
      const jbody = async () => { try { return JSON.parse(await req.text()); } catch (e) { throw new E('bad', 'JSON hỏng'); } };
      if (path === 'init' && req.method === 'POST') {
        if (!this.lim('skmi:' + who.id, 8, 3600000)) return ER('Bạn tải lên quá nhiều lần — đợi một chút.', 429);
        const b = await jbody(), ext = String(b.ext || '').toLowerCase(), size = Math.floor(+b.size);
        if (!EXTS.includes(ext)) return ER('Chỉ nhận file ' + EXTS.map(x => '.' + x).join(' ') + '.');
        if (ext === 'png' ? !(size >= 200 && size <= 524288) : !(size >= 1024 && size <= MAXB)) return ER(ext === 'png' ? 'Skin Minecraft (.png) tối đa 512KB.' : 'File phải từ 1KB đến 300MB.');
        let ms = await all();
        for (const r of ms) if (!r.ok && now - r.at > 6 * 3600000) await wipe(r);                  // dọn bản tải dở
        ms = ms.filter(r => r.ok || now - r.at <= 6 * 3600000);
        if (ms.filter(r => r.by === who.id).length >= (who.adm ? 12 : 3)) return ER('Bạn đã đạt số model tối đa (' + (who.adm ? 12 : 3) + ') — hãy xóa bớt.');
        if (ms.reduce((s, r) => s + r.size, 0) + size > SKM_TOTAL) return ER('Kho model của web đã đầy (' + Math.round(SKM_TOTAL / 1048576) + 'MB) — nhờ admin xóa bớt.', 507);
        const a = crypto.getRandomValues(new Uint8Array(10)), id = [...a].map(x => 'abcdefghijklmnopqrstuvwxyz0123456789'[x % 36]).join('');
        const r = { id, by: who.id, bn: String(who.n || '?').slice(0, 24), name: cleanText(String(b.name || 'Model')).slice(0, 40) || 'Model', ext, size, n: Math.ceil(size / CH), ok: 0, at: now };
        await this.st.put('skm:' + id, r); return J({ ok: 1, id, ch: CH, n: r.n });
      }
      if (path === 'part' && req.method === 'PUT') {
        const id = u.searchParams.get('id') || '', i = +u.searchParams.get('i'), r = /^[a-z0-9]{10}$/.test(id) ? await this.st.get('skm:' + id) : null;
        if (!r || r.by !== who.id || r.ok) return ER('Không hợp lệ.', 403); if (!Number.isInteger(i) || i < 0 || i >= r.n) return ER('Khúc không hợp lệ.');
        const want = i < r.n - 1 ? CH : r.size - (r.n - 1) * CH, buf = await req.arrayBuffer();
        if (buf.byteLength !== want) return ER('Khúc ' + i + ' sai kích thước (' + buf.byteLength + ' ≠ ' + want + ').');
        await kv.put(pk(id, i), buf, { metadata: { n: want } }); return J({ ok: 1 });
      }
      if (path === 'done' && req.method === 'POST') {
        const b = await jbody(), id = String(b.id || ''), r = /^[a-z0-9]{10}$/.test(id) ? await this.st.get('skm:' + id) : null;
        if (!r || r.by !== who.id) return ER('Không hợp lệ.', 403); if (r.ok) return J({ ok: 1, id });
        let got = 0, cnt = 0, cur; do { const l = await kv.list({ prefix: 'skd:' + id + ':', cursor: cur }); for (const k of l.keys) { cnt++; got += (k.metadata && k.metadata.n) || 0; } cur = l.list_complete ? null : l.cursor; } while (cur);
        if (cnt !== r.n || got !== r.size) return ER('Chưa đủ dữ liệu (' + cnt + '/' + r.n + ' khúc) — hãy tải lại.');
        const h = new Uint8Array((await kv.get(pk(id, 0), 'arrayBuffer')).slice(0, 4096)), asc = s => String.fromCharCode(...h.slice(0, s)), txt = String.fromCharCode(...h);
        const okMagic = r.ext === 'png' ? (h[0] === 0x89 && asc(4).slice(1) === 'PNG') : r.ext === 'glb' || r.ext === 'vrm' ? asc(4) === 'glTF' : r.ext === 'fbx' ? (asc(18) === 'Kaydara FBX Binary' || /FBX/.test(txt.slice(0, 400))) : /^[\x09\x0a\x0d\x20-\x7e]+$/.test(txt.slice(0, 2000));
        if (!okMagic) { await wipe(r); return ER('File không đúng định dạng .' + r.ext + ' — đã hủy.'); }
        r.ok = 1; await this.st.put('skm:' + id, r); return J({ ok: 1, id });
      }
      if (path === 'del' && req.method === 'POST') {
        const b = await jbody(), id = String(b.id || ''), r = /^[a-z0-9]{10}$/.test(id) ? await this.st.get('skm:' + id) : null;
        if (!r) return ER('Không tồn tại.', 404); if (r.by !== who.id && !who.adm) return ER('Chỉ admin hoặc người tải lên mới xóa được.', 403);
        await wipe(r); return J({ ok: 1 });
      }
    } catch (e) { return ER(e instanceof E ? e.message : 'Lỗi máy chủ: ' + (e && e.message || e), 400); }
    return ER('Không tìm thấy', 404);
  }
  // ---- STICK FIGHT: nhân vật do AI tạo. Chỉ lưu "bản mô tả" JSON ĐÃ LỌC (SFSPEC.clean) — không bao giờ chạy mã lạ.
  // Hết hạn: 2 ngày không ai chơi (lu = lần chơi gần nhất) → tự xóa khi có người tải danh sách. Admin xóa được mọi nhân vật; người tạo xóa được của mình.
  async sfApi(req, u) {
    await this.ready;
    const J = (o, s) => Response.json(o, { status: s || 200, headers: { 'cache-control': 'no-store' } }), ER = (m, s) => J({ err: m }, s || 400);
    const path = u.pathname.slice(8), ip = req.headers.get('CF-Connecting-IP') || '?', now = Date.now(), TTL = 2 * 86400000, MAX = 40;
    const tok = req.headers.get('x-sgt') || '', who = tok ? await this.elWho(tok) : null;
    if (path === 'whoami') return J({ ok: !!who, ow: who && who.ow ? 1 : 0, adm: who && who.adm ? 1 : 0, id: who ? who.id : null, n: who ? who.n : null });                      // Thủ Thành: chủ web được vàng vô hạn + tháp thần
    const all = async () => { const out = []; for (const k of await this.st.list('sf:', 200)) { const r = await this.st.get(k); if (!r) continue; if (now - (r.lu || r.at) > TTL) { await this.st.del(k); continue; } out.push(r); } return out; };
    const body = async (lim) => { const t = await req.text(); if (t.length > (lim || 12000)) throw new E('big', 'Dữ liệu quá lớn'); try { return JSON.parse(t); } catch (e) { throw new E('bad', 'JSON hỏng'); } };
    try {
      if (path === 'tdlb') {                                              // THỦ THÀNH — bảng xếp hạng chế độ Vô tận theo từng bản đồ (chủ web dùng đặc quyền cũng được vào bảng)
        if (req.method === 'GET') {
          if (!this.lim('tdl:' + ip, 90, 60000)) return ER('Tải quá nhanh — đợi một chút.', 429);
          const m = +u.searchParams.get('m'); if (!(m >= 0 && m < 5) || m !== (m | 0)) return ER('Bản đồ không hợp lệ.');
          const rec = (await this.st.get('tdlb:' + m)) || {}, rows = Object.keys(rec).map(id => ({ id, ...rec[id] })).sort((a, b) => b.w - a.w || a.t - b.t || a.at - b.at);
          return J({ list: rows.slice(0, 30).map((r, i) => ({ r: i + 1, n: r.n, w: r.w, k: r.k, t: r.t, ch: r.ch ? 1 : 0, me: !!(who && who.id === r.id) })), total: rows.length, me: who ? rows.findIndex(r => r.id === who.id) + 1 : 0 });
        }
        if (req.method === 'POST') {
          if (!who) return ER('Hãy đăng nhập để lên bảng xếp hạng.', 401);
          if (!this.lim('tdp:' + who.id, 20, 60000)) return ER('Gửi quá nhanh.', 429);
          const b = await body(), m = b.m | 0, w = b.w | 0, k = Math.max(0, Math.min(1e6, b.k | 0)), t = Math.max(0, Math.min(1e7, Math.round(+b.t || 0)));
          if (!(m >= 0 && m < 5) || w < 1 || w > 400) return ER('Dữ liệu không hợp lệ.');
          if (t < w * 8) return ER('Dữ liệu không hợp lệ (thời gian).');                 // mỗi đợt tối thiểu vài chục giây trong game → chặn gửi điểm bừa
          const key = 'tdlb:' + m, rec = (await this.st.get(key)) || {}, old = rec[who.id], ch = b.ch && who.ow ? 1 : 0;
          if (!old || w > old.w || (w === old.w && t < old.t)) rec[who.id] = { n: who.n, w, k, t, ch, at: now }; else if (old.n !== who.n) old.n = who.n;
          const ids = Object.keys(rec); if (ids.length > 400) { ids.sort((a, c) => rec[a].w - rec[c].w); for (const d of ids.slice(0, ids.length - 400)) delete rec[d]; }
          await this.st.put(key, rec);
          const rows = Object.keys(rec).sort((a, c) => rec[c].w - rec[a].w || rec[a].t - rec[c].t || rec[a].at - rec[c].at); return J({ ok: 1, rank: rows.indexOf(who.id) + 1, best: rec[who.id].w, total: rows.length, newBest: !old || w > old.w ? 1 : 0 });
        }
      }
      if (path === 'list' && req.method === 'GET') {
        if (!this.lim('sfl:' + ip, 90, 60000)) return ER('Tải quá nhanh — đợi một chút.', 429);
        const l = (await all()).sort((a, b) => b.lu - a.lu); return J({ list: l.map(r => ({ id: r.id, by: r.by, bn: r.bn, at: r.at, lu: r.lu, spec: r.spec })), me: who ? { id: who.id, adm: who.adm, mg: who.mg } : null, now, ttl: TTL });
      }
      if (path === 'rooms' && req.method === 'GET') {                       // ADMIN / QUẢN LÍ: danh sách phòng Stick Fight đang hoạt động để vào XEM
        if (!who || !(who.adm || who.mg)) return ER('Chỉ admin hoặc quản lí mới xem được danh sách phòng.', 403);
        if (!this.lim('sfr:' + who.id, 40, 60000)) return ER('Tải quá nhanh — đợi một chút.', 429);
        const reg = (await this.st.get('sfr:codes')) || {}, out = [], dead = [];
        for (const c of Object.keys(reg).filter(k => now - reg[k] < 6 * 3600000).sort((a, b) => reg[b] - reg[a]).slice(0, 30)) {
          try { const r = await this.env.SFROOM.get(this.env.SFROOM.idFromName(c)).fetch('https://sfroom/__info'); const i = await r.json(); if (i.live) out.push({ code: c, phase: i.phase, mode: i.mode, players: i.players, spectators: i.spectators, boss: i.boss }); else dead.push(c); } catch (e) { dead.push(c); }
        }
        if (dead.length) { for (const c of dead) delete reg[c]; await this.st.put('sfr:codes', reg); }
        return J({ rooms: out });
      }
      if (path === 'add' && req.method === 'POST') {
        if (!who) return ER('Cần đăng nhập tài khoản web để đăng nhân vật.', 401);
        if (!this.lim('sfa:' + who.id, 6, 86400000) || !this.lim('sfi:' + ip, 20, 86400000)) return ER('Bạn đăng quá nhiều nhân vật hôm nay (tối đa 6/ngày).', 429);
        const b = await body(), spec = SFSPEC.clean(b.spec); if (!spec) return ER('Bản mô tả nhân vật không hợp lệ.');
        const cur = await all(); if (cur.length >= MAX) return ER('Danh sách nhân vật cộng đồng đã đầy (' + MAX + ') — nhờ admin xóa bớt hoặc đợi nhân vật cũ hết hạn.', 507);
        if (cur.filter(r => r.by === who.id).length >= 5) return ER('Bạn đang có 5 nhân vật trong danh sách — hãy xóa bớt trước.', 409);
        const id = Math.random().toString(36).slice(2, 10), rec = { id, by: who.id, bn: String(who.n || '?').slice(0, 24), at: now, lu: now, spec };
        await this.st.put('sf:' + id, rec); return J({ ok: 1, id });
      }
      if (path === 'use' && req.method === 'POST') {                         // có người chơi nhân vật này → gia hạn thêm 2 ngày
        if (!this.lim('sfu:' + ip, 40, 600000)) return ER('Quá nhanh.', 429);
        const b = await body(), ids = (Array.isArray(b.ids) ? b.ids : []).slice(0, 4);
        for (const id of ids) if (/^[a-z0-9]{4,12}$/.test(String(id))) { const r = await this.st.get('sf:' + id); if (r && now - r.lu <= TTL) { r.lu = now; await this.st.put('sf:' + id, r); } }
        return J({ ok: 1 });
      }
      if (path === 'del' && req.method === 'POST') {
        if (!who) return ER('Cần đăng nhập.', 401);
        const b = await body(), id = String(b.id || ''); if (!/^[a-z0-9]{4,12}$/.test(id)) return ER('Mã không hợp lệ.');
        const r = await this.st.get('sf:' + id); if (!r) return ER('Nhân vật không còn tồn tại.', 404);
        if (!who.adm && r.by !== who.id) return ER('Chỉ admin hoặc người tạo mới xóa được.', 403);
        await this.st.del('sf:' + id); return J({ ok: 1 });
      }
    } catch (e) { return ER(e instanceof E ? e.message : 'Lỗi máy chủ', 400); }
    return ER('Không tìm thấy', 404);
  }
  // ---- GAME DO AI TẠO (Xưởng Game AI → "Game cộng đồng"). Mỗi game là 1 trang HTML tự chứa do Gemini viết.
  // AN TOÀN: máy chủ KHÔNG bao giờ chạy mã này. Trình duyệt chỉ chạy trong iframe sandbox (không cookie / localStorage / mạng của web).
  // Ngoài ra máy chủ từ chối mã có dấu hiệu gọi mạng / chuyển trang / chạm vào trang cha (agBad) — lớp phòng thủ thứ hai.
  // Lưu: ag:m:<id> = thông tin (JSON, nhỏ) · ag:h:<id> = mã HTML (chuỗi thô). Hết hạn 14 ngày không ai chơi. Tối đa 60 game; mỗi người giữ 5 game, đăng 4 game/ngày.
  agBad(h) { return agBadHit(h); }                                                                    // danh sách mẫu cấm nằm trong gamezip.js (AG_BAD) để dùng chung với bộ kiểm tra zip
  async agApi(req, u) {
    await this.ready;
    const J = (o, s) => Response.json(o, { status: s || 200, headers: { 'cache-control': 'no-store' } }), ER = (m, s) => J({ err: m }, s || 400);
    const path = u.pathname.slice(8), ip = req.headers.get('CF-Connecting-IP') || '?', now = Date.now(), TTL = 14 * 86400000, MAX = 60, kv = this.env.KV;
    const tok = req.headers.get('x-sgt') || '', who = tok ? await this.elWho(tok) : null;
    const dirty = this.agDirty || (this.agDirty = new Set());
    const flush = async force => {                                               // lượt chơi chỉ cập nhật trong bộ nhớ, ghi KV gộp ≤ 1 lần / 2 phút (tiết kiệm hạn mức ghi KV)
      if (!dirty.size || (!force && now - (this.agFl || 0) < 120000)) return; this.agFl = now;
      for (const id of [...dirty]) { dirty.delete(id); const r = await this.st.get('ag:m:' + id); if (r) { try { await this.st.put('ag:m:' + id, r); } catch (e) { } } }
    };
    const delGame = async id => { await this.st.del('ag:m:' + id); if (kv) { await kv.delete('ag:h:' + id); await kv.delete('ag:i:' + id); } else { await this.st.del('ag:h:' + id); await this.st.del('ag:i:' + id); } dirty.delete(id); };
    const metas = async () => { const out = []; for (const k of await this.st.list('ag:m:', 200)) { const r = await this.st.get(k); if (!r) continue; if (!r.off && now - (r.lu || r.at) > TTL) { await delGame(r.id); continue; } out.push(r); } return out; };          // game ở Sảnh (off = admin đăng bằng zip) KHÔNG tự hết hạn
    const pub = r => ({ id: r.id, t: r.t, d: r.d, e: r.e, c: r.c, by: r.by, bn: r.bn, at: r.at, pl: r.pl | 0, lk: (r.lk || []).length, sz: r.sz | 0, rx: r.rx || '', ic: r.ic ? 1 : 0, zp: r.zp ? 1 : 0, off: r.off ? 1 : 0, ai: r.ai || null });
    const body = async () => { const t = await req.text(); if (t.length > 420000) throw new E('big', 'Game quá lớn (tối đa ~400KB).'); try { return JSON.parse(t); } catch (e) { throw new E('bad', 'JSON hỏng'); } };
    const idOk = id => /^[a-z0-9]{4,12}$/.test(String(id || ''));
    try {
      await flush(false);
      if (path === 'maint' && req.method === 'POST') {                          // admin bật / tắt BẢO TRÌ một game: { id, on }
        if (!who || !who.adm) return ER('Chỉ admin được bật / tắt bảo trì.', 403);
        const b = await body(), id = String(b.id || '').toLowerCase(); if (!/^[a-z0-9_-]{2,16}$/.test(id)) return ER('Mã game không hợp lệ.');
        const m = { ...(await this.maintGet()) }; if (b.on) { if (!m[id] && Object.keys(m).length >= 60) return ER('Quá nhiều game đang bảo trì.'); m[id] = 1; } else delete m[id];
        this.maint = m; if (this.state) await this.state.storage.put('maint', m); return J({ ok: 1, m });
      }
      if (path.startsWith('drs-')) {                                             // ===== Dragon Raja Sentinal: tài khoản web · lưu tiến trình · phòng Đấu Solo · xếp hạng =====
        const rooms = this.drsRooms || (this.drsRooms = new Map()), pairs = this.drsPair || (this.drsPair = new Map());
        for (const [c, r] of rooms) if (now - r.at > 900000) rooms.delete(c);
        const RK = 'drs:r:';
        const rk = async id => Object.assign({ w: 0, l: 0, d: 0, elo: 1000, n: '' }, (await this.st.get(RK + id)) || {});
        const apply = async (A, B, ra) => {                                      // A, B = {id, n}; ra: 1 = A thắng · 0 = B thắng · .5 = hòa
          const a = await rk(A.id), b = await rk(B.id); a.n = A.n; b.n = B.n;
          const ea = 1 / (1 + Math.pow(10, (b.elo - a.elo) / 400)), da = Math.round(24 * (ra - ea));
          a.elo = Math.max(0, a.elo + da); b.elo = Math.max(0, b.elo - da);
          if (ra === 1) { a.w++; b.l++; } else if (ra === 0) { a.l++; b.w++; } else { a.d++; b.d++; }
          await this.st.put(RK + A.id, a); await this.st.put(RK + B.id, b); this.drsTop = null; return da;
        };
        const settle = async (room, m, force) => {
          const k = room.rep && room.rep[m]; if (!k || k.done) return;
          const A = room.a, B = room.b; if (!A || !B) return;
          let ra = null;
          if (k.a && k.b) { if (k.a === 'w' && k.b === 'l') ra = 1; else if (k.a === 'l' && k.b === 'w') ra = 0; else if (k.a === 'd' && k.b === 'd') ra = .5; k.done = 1; }
          else if (force && (k.a === 'w' || k.b === 'w') && now - k.t > 30000) { ra = k.a === 'w' ? 1 : 0; k.done = 1; }       // đối thủ thoát giữa trận nên không báo thua: chấp nhận lời báo thắng sau 30 giây
          if (ra === null) return;
          const day = new Date(now).toISOString().slice(0, 10), pk = day + [A.id, B.id].sort().join('~'), n = pairs.get(pk) || 0;
          if (n >= 10) { k.cap = 1; return; }                                       // chống cày điểm: mỗi cặp tối đa 10 trận xếp hạng / ngày
          pairs.set(pk, n + 1); if (pairs.size > 2000) pairs.clear(); k.da = await apply(A, B, ra);
        };
        const sweep = async () => { for (const r of rooms.values()) if (r.rep) for (const m of Object.keys(r.rep)) await settle(r, +m, true); };
        if (path === 'drs-top' && req.method === 'GET') {
          await sweep();
          if (!this.drsTop || now - this.drsTop.t > 20000) {
            const out = []; for (const k of await this.st.list(RK, 300)) { const r = await this.st.get(k); if (r && (r.w + r.l + r.d) > 0) out.push({ n: r.n, elo: r.elo, w: r.w, l: r.l, d: r.d }); }
            out.sort((x, y) => y.elo - x.elo); this.drsTop = { t: now, l: out.slice(0, 10) };
          }
          return J({ top: this.drsTop.l });
        }
        if (!who) return ER('Hãy đăng nhập tài khoản web để dùng tính năng này.', 401);
        if (path === 'drs-save' && req.method === 'GET') { const r = await this.st.get('drs:s:' + who.id); return J({ ok: 1, ts: r ? r.ts : 0, data: r ? r.data : null }); }
        if (path === 'drs-save' && req.method === 'POST') {
          const b = await body(); if (!b || typeof b.data !== 'object' || !b.data) return ER('Dữ liệu lưu không hợp lệ.');
          if (JSON.stringify(b.data).length > 250000) return ER('Bản lưu quá lớn.');
          const old = await this.st.get('drs:s:' + who.id); if (old && (old.ts | 0) > (b.ts | 0)) return J({ ok: 1, ts: old.ts, stale: 1 });
          await this.st.put('drs:s:' + who.id, { ts: Math.min(+b.ts || now, now + 60000), data: b.data }); return J({ ok: 1 });
        }
        if (path === 'drs-me' && req.method === 'GET') { await sweep(); const r = await rk(who.id); return J({ ok: 1, me: { n: who.n, elo: r.elo, w: r.w, l: r.l, d: r.d } }); }
        if (path === 'drs-open' && req.method === 'POST') {
          const b = await body(), sdp = String(b.sdp || ''); if (sdp.length < 50 || sdp.length > 20000) return ER('Mã kết nối không hợp lệ.');
          for (const [c, r] of rooms) if (r.a.id === who.id && !r.b) rooms.delete(c);
          let c; do { const rb = crypto.getRandomValues(new Uint8Array(5)); c = [...rb].map(x => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[x % 31]).join(''); } while (rooms.has(c));
          rooms.set(c, { c, a: { id: who.id, n: who.n }, b: null, sdp, ans: null, at: now, rep: {} }); return J({ ok: 1, c });
        }
        if (path === 'drs-rooms' && req.method === 'GET') {
          const out = []; for (const r of rooms.values()) if (!r.b && now - r.at < 180000 && r.a.id !== who.id) out.push({ c: r.c, n: r.a.n, s: Math.round((now - r.at) / 1000) });
          return J({ ok: 1, rooms: out.slice(0, 20) });
        }
        const code = String(u.searchParams.get('c') || '').toUpperCase();
        if (path === 'drs-get' && req.method === 'GET') {
          const r = rooms.get(code); if (!r || r.b || now - r.at > 180000) return ER('Phòng không còn tồn tại hoặc đã có người vào.', 404);
          if (r.a.id === who.id) return ER('Đây là phòng của chính bạn.'); return J({ ok: 1, sdp: r.sdp, n: r.a.n });
        }
        if (path === 'drs-ans' && req.method === 'POST') {
          const b = await body(), c = String(b.c || '').toUpperCase(), sdp = String(b.sdp || ''), r = rooms.get(c);
          if (!r || r.b || now - r.at > 180000) return ER('Phòng không còn tồn tại hoặc đã có người vào.', 404); if (r.a.id === who.id) return ER('Đây là phòng của chính bạn.');
          if (sdp.length < 50 || sdp.length > 20000) return ER('Mã trả lời không hợp lệ.'); r.b = { id: who.id, n: who.n }; r.ans = sdp; r.at = now; return J({ ok: 1 });
        }
        if (path === 'drs-poll' && req.method === 'GET') {
          const r = rooms.get(code); if (!r || r.a.id !== who.id) return ER('Phòng đã đóng.', 404); return J({ ok: 1, ans: r.ans || null, bn: r.b ? r.b.n : null });
        }
        if (path === 'drs-close' && req.method === 'POST') { const b = await body(), c = String(b.c || '').toUpperCase(), r = rooms.get(c); if (r && r.a.id === who.id && !r.b) rooms.delete(c); return J({ ok: 1 }); }
        if (path === 'drs-rec' && req.method === 'POST') {
          const b = await body(), c = String(b.c || '').toUpperCase(), m = b.m | 0, res = String(b.r || ''), r = rooms.get(c);
          if (!/^[wld]$/.test(res) || m < 0 || m > 999) return ER('Kết quả không hợp lệ.');
          if (!r || !r.b || (r.a.id !== who.id && r.b.id !== who.id)) return ER('Không tìm thấy trận xếp hạng này.', 404);
          const me = r.a.id === who.id ? 'a' : 'b', k = r.rep[m] || (r.rep[m] = { t: now }); r.at = now; if (!k[me]) k[me] = res;
          await settle(r, m, false); const mine = await rk(who.id);
          return J({ ok: 1, st: k.done ? (k.cap ? 'cap' : 'done') : 'pending', da: k.da === undefined ? 0 : (me === 'a' ? k.da : -k.da), me: { elo: mine.elo, w: mine.w, l: mine.l, d: mine.d } });
        }
        return ER('Không rõ yêu cầu.', 404);
      }
      if (path === 'list' && req.method === 'GET') {
        if (!this.lim('agl:' + ip, 90, 60000)) return ER('Tải quá nhanh — đợi một chút.', 429);
        const l = (await metas()).filter(r => !r.off).sort((a, b) => b.at - a.at);
        return J({ list: l.map(pub), mine: who ? l.filter(r => r.by === who.id).length : 0, me: who ? { id: who.id, n: who.n, adm: who.adm, mg: who.mg, liked: l.filter(r => (r.lk || []).includes(who.id)).map(r => r.id) } : null, now, ttl: TTL, max: MAX });
      }
      if (path === 'official' && req.method === 'GET') {                       // game admin đăng bằng zip → hiện ở bảng CHƠI GAME ngoài Sảnh
        if (!this.lim('ago:' + ip, 120, 60000)) return ER('Tải quá nhanh — đợi một chút.', 429);
        const l = (await metas()).filter(r => r.off).sort((a, b) => b.at - a.at); return J({ list: l.map(pub), me: who ? { id: who.id, adm: who.adm } : null });
      }
      if (path === 'icon' && req.method === 'GET') {
        const id = String(u.searchParams.get('id') || ''); if (!idOk(id)) return ER('Mã game không hợp lệ.');
        if (!this.lim('agic:' + ip, 400, 60000)) return ER('Tải quá nhanh.', 429);
        const r = await this.st.get('ag:m:' + id); if (!r || !r.ic) return ER('Game không có biểu tượng.', 404);
        const b = kv ? await kv.get('ag:i:' + id, 'text') : await this.st.get('ag:i:' + id); if (!b) return ER('Game không có biểu tượng.', 404);
        return new Response(fromB64(b), { headers: { 'content-type': /^image\/(png|jpeg|webp)$/.test(r.im) ? r.im : 'image/png', 'cache-control': 'public, max-age=60', 'x-content-type-options': 'nosniff' } });
      }
      if (path === 'job' && req.method === 'GET') {                            // tiến độ xử lý game zip (trình duyệt hỏi mỗi ~1,5 giây)
        if (!who) return ER('Cần đăng nhập.', 401); if (!this.lim('agj:' + who.id, 150, 60000)) return ER('Hỏi quá nhanh.', 429);
        const j = (this.agJobs || new Map()).get(String(u.searchParams.get('id') || '')); if (!j || j.uid !== who.id) return ER('Không tìm thấy tiến trình xử lý (máy chủ có thể vừa khởi động lại) — hãy tải game lên lại.', 404);
        return J({ st: j.st, step: j.step, msg: j.msg || '', kind: j.kind || '', id: j.gid || '', off: j.off ? 1 : 0, rep: j.rep || null, log: j.log || [], el: now - j.at, max: GZ_MAX_MIN * 60 });
      }
      /* ---- KHÓA GEMINI RIÊNG CHO TẢI GAME ZIP — admin quản lý ngay trên web (⚙ Cài đặt AI), lưu ở máy chủ (gz:pool), KHÔNG cần wrangler secret ---- */
      if (path === 'gkeys' && req.method === 'GET') { if (!who || !who.adm) return ER('Chỉ admin mới xem được khóa.', 403); return J(await this.gzKeyInfo()); }
      if (path === 'gkey-add' && req.method === 'POST') {
        if (!who || !who.adm) return ER('Chỉ admin mới thêm được khóa.', 403); if (!this.lim('gza:' + who.id, 10, 600000)) return ER('Thêm khóa quá nhanh — đợi vài phút.', 429);
        const b = await body(), k = String(b.k || '').trim(); if (!/^[A-Za-z0-9_.\-]{20,100}$/.test(k)) return ER('Khóa Gemini không đúng dạng (thường bắt đầu bằng AIza…, chỉ gồm chữ / số / - / _).');
        const pool = (await this.st.get('gz:pool').catch(() => null)) || []; if (!Array.isArray(pool)) return ER('Kho khóa lỗi.', 500);
        if (pool.length >= 10) return ER('Đã đủ 10 khóa — xóa bớt trước.'); if (pool.some(e => e && e.k === k)) return ER('Khóa này đã có rồi.');
        const t = await this.gzPing(k); if (t.why === 'key') return ER('Gemini từ chối khóa này: ' + (t.last || 'khóa sai / chưa bật API') + '. Chưa lưu.');
        pool.push({ k, n: cleanText(b.n || '').slice(0, 30), by: who.id, at: Date.now() }); await this.st.put('gz:pool', pool);
        return J({ ok: 1, test: t.ok ? 'ok' : t.why, warn: t.ok ? '' : 'Đã lưu, nhưng lần thử đầu báo: ' + (t.last || t.why) + ' (có thể chỉ là tạm hết lượt).', info: await this.gzKeyInfo() });
      }
      if (path === 'gkey-del' && req.method === 'POST') {
        if (!who || !who.adm) return ER('Chỉ admin mới xóa được khóa.', 403); const b = await body(), id = String(b.id || '').trim().toLowerCase();
        const pool = (await this.st.get('gz:pool').catch(() => null)) || [], ix = Array.isArray(pool) ? pool.findIndex(e => e && keyId(e.k) === id) : -1; if (ix < 0) return ER('Không tìm thấy khóa này.', 404);
        pool.splice(ix, 1); await this.st.put('gz:pool', pool); return J({ ok: 1, info: await this.gzKeyInfo() });
      }
      if (path === 'gkey-test' && req.method === 'POST') {                      // thử gọi Gemini bằng 1 khóa (hoặc tất cả khóa đang dùng) và trả NHẬT KÝ chi tiết
        if (!who || !who.adm) return ER('Chỉ admin mới thử được khóa.', 403); if (!this.lim('gzt:' + who.id, 12, 600000)) return ER('Thử quá nhanh — đợi vài phút.', 429);
        const b = await body(), id = String(b.id || '').trim().toLowerCase(), all = await this.gzKeys(), ks = id ? all.filter(k => keyId(k) === id) : all; if (!ks.length) return ER('Không có khóa nào để thử.', 404);
        const log = []; const t = await this.gzPing(ks, m => log.push(m)); return J({ ok: t.ok ? 1 : 0, why: t.why || '', last: t.last || '', model: t.model || '', log });
      }
      if (path === 'meta' && req.method === 'POST') {                          // đổi tên / giới thiệu / icon của game đã đăng (chủ game hoặc admin)
        if (!who) return ER('Cần đăng nhập tài khoản web.', 401); if (!this.lim('agm:' + who.id, 30, 3600000)) return ER('Sửa thông tin quá nhiều — đợi một lát.', 429);
        const b = await body(500000), id = String(b.id || ''); if (!idOk(id)) return ER('Mã game không hợp lệ.');
        const r = await this.st.get('ag:m:' + id); if (!r) return ER('Game không còn tồn tại.', 404);
        if (r.off ? !who.adm : (!who.adm && r.by !== who.id)) return ER(r.off ? 'Game ở Sảnh chỉ admin sửa được.' : 'Chỉ chủ game hoặc admin mới sửa được.', 403);
        const t = cleanText(b.t || '').slice(0, 40), d = cleanText(b.d || '').slice(0, 300); if (t.length < 2) return ER('Tên game cần ít nhất 2 ký tự.'); if (d.length < 10) return ER('Giới thiệu cần ít nhất 10 ký tự.');
        let icb = null, im = ''; if (b.icon) { try { icb = fromB64(String(b.icon)); } catch (e) { return ER('Icon bị hỏng.'); } im = sniffImage(icb); if (!im) return ER('Icon phải là ảnh PNG, JPG hoặc WebP.'); if (icb.length > 300000) return ER('Icon quá lớn (tối đa ~300 KB).'); }
        if (icb) { if (kv) await kv.put('ag:i:' + id, toB64(icb)); else await this.st.put('ag:i:' + id, toB64(icb)); r.ic = 1; r.im = im; }
        r.t = t; r.d = d; r.lu = now; await this.st.put('ag:m:' + id, r); return J({ ok: 1, game: pub(r) });
      }
      if (path === 'zedit' && req.method === 'POST') return this.agZedit(who, await body(1700000), now, J, ER);      // chỉnh sửa game ĐÃ ĐĂNG bằng AI (chủ game / admin)
      if (path === 'zip' && req.method === 'POST') return this.agZip(req, who, ip, now, J, ER, metas, MAX);
      if (path === 'get' && req.method === 'GET') {
        const id = String(u.searchParams.get('id') || ''); if (!idOk(id)) return ER('Mã game không hợp lệ.');
        if (!this.lim('agg:' + ip, 60, 60000)) return ER('Tải quá nhanh — đợi một chút.', 429);
        const r = await this.st.get('ag:m:' + id); if (!r || (!r.off && now - (r.lu || r.at) > TTL)) return ER('Game không còn tồn tại (hết hạn hoặc đã bị xóa).', 404);
        const html = kv ? await kv.get('ag:h:' + id, 'text') : await this.st.get('ag:h:' + id); if (!html) return ER('Mã nguồn game bị mất.', 404);
        if (this.lim('agp:' + ip + ':' + id, 1, 1800000)) { r.pl = (r.pl | 0) + 1; r.lu = now; dirty.add(id); }                    // mỗi IP tính 1 lượt chơi / game / 30 phút
        return J({ game: pub(r), html });
      }
      if (path === 'add' && req.method === 'POST') {
        if (!who) return ER('Cần đăng nhập tài khoản web để đăng game.', 401);
        if (!this.lim('agx:' + who.id, 60, 86400000)) return ER('Thử quá nhiều lần hôm nay — để mai nhé.', 429);                 // chặn spam yêu cầu hỏng (chưa tính vào hạn mức đăng)
        const b = await body(), html = String(b.html || '');
        if (html.length < 800) return ER('Mã game quá ngắn.'); if (!/<canvas|<body|<div/i.test(html) || !/<script/i.test(html)) return ER('Mã game không phải một trang HTML có script.');
        if (this.agBad(html)) return ER('Mã game chứa lệnh không được phép (gọi mạng / chuyển trang / tải tài nguyên ngoài). Hãy nhờ AI viết lại, không dùng những thứ đó.');
        const t = cleanText(b.t || '').slice(0, 40), d = cleanText(b.d || '').slice(0, 200), e = Array.from(String(b.e || '🎮')).slice(0, 2).join('') || '🎮', c = /^#[0-9a-fA-F]{6}$/.test(String(b.c || '')) ? b.c : '#38bdf8';
        if (t.length < 2) return ER('Game cần có tên (ít nhất 2 ký tự).');
        const cur = (await metas()).filter(r => !r.off); if (cur.length >= MAX) return ER('Danh sách game cộng đồng đã đầy (' + MAX + ') — nhờ admin xóa bớt hoặc đợi game cũ hết hạn.', 507);
        if (cur.filter(r => r.by === who.id).length >= 5) return ER('Bạn đang có 5 game trong danh sách — hãy xóa bớt trước.', 409);
        if (!this.lim('aga:' + who.id, 4, 86400000) || !this.lim('agi:' + ip, 10, 86400000)) return ER('Bạn đăng quá nhiều game hôm nay (tối đa 4/ngày).', 429);   // chỉ tính khi đăng hợp lệ
        const id = Math.random().toString(36).slice(2, 10), rx = idOk(b.rx) ? String(b.rx) : '';
        const rec = { id, t, d, e, c, by: who.id, bn: String(who.n || '?').slice(0, 24), at: now, lu: now, pl: 0, lk: [], sz: html.length, rx };
        if (kv) await kv.put('ag:h:' + id, html); else await this.st.put('ag:h:' + id, html);
        await this.st.put('ag:m:' + id, rec); return J({ ok: 1, id });
      }
      if (path === 'like' && req.method === 'POST') {
        if (!who) return ER('Cần đăng nhập để thả tim.', 401); if (!this.lim('agk:' + who.id, 30, 600000)) return ER('Quá nhanh.', 429);
        const b = await body(), id = String(b.id || ''); if (!idOk(id)) return ER('Mã không hợp lệ.');
        const r = await this.st.get('ag:m:' + id); if (!r) return ER('Game không còn tồn tại.', 404);
        r.lk = r.lk || []; const i = r.lk.indexOf(who.id); if (i >= 0) r.lk.splice(i, 1); else if (r.lk.length < 2000) r.lk.push(who.id);
        await this.st.put('ag:m:' + id, r); return J({ ok: 1, lk: r.lk.length, liked: i < 0 });
      }
      if (path === 'del' && req.method === 'POST') {
        if (!who) return ER('Cần đăng nhập.', 401);
        const b = await body(), id = String(b.id || ''); if (!idOk(id)) return ER('Mã không hợp lệ.');
        const r = await this.st.get('ag:m:' + id); if (!r) return ER('Game không còn tồn tại.', 404);
        if (r.off ? !who.adm : (!who.adm && r.by !== who.id)) return ER(r.off ? 'Chỉ admin mới gỡ được game đang ở Sảnh.' : 'Chỉ admin hoặc người đăng mới xóa được.', 403);
        await delGame(id); return J({ ok: 1 });
      }
    } catch (e) { return ER(e instanceof E ? e.message : 'Lỗi máy chủ', 400); }
    return ER('Không tìm thấy', 404);
  }
  /* ---- TẢI GAME BẰNG ZIP (gamezip.js) ----
     Người đăng chọn icon + tên + giới thiệu + file .zip. Máy chủ giải nén → gộp thành 1 trang HTML → GEMINI (khóa riêng GEMINI_GAME_KEY[S], bắt buộc) phân tích,
     TỪ CHỐI DUY NHẤT game 18+, còn lại tự vá để chạy được trong hộp cát. Admin → game lên bảng "Chơi game" ở Sảnh (off = 1, không hết hạn);
     role khác → "Game cộng đồng" (bảng Game AI, hết hạn 14 ngày không ai chơi, giữ tối đa 5 game / người).
     Xử lý chạy nền trong Durable Object; trình duyệt hỏi tiến độ bằng GET /api/ag/job?id=… */
  /* thứ tự ưu tiên: ① khóa admin thêm ngay trên web (gz:pool) ② secret GEMINI_GAME_KEY(S) ③ dùng chung kho khóa của bot */
  async gzKeys() {
    const pool = ((await this.st.get('gz:pool').catch(() => null)) || []).map(e => e && e.k).filter(Boolean), env = [...splitIds(this.env.GEMINI_GAME_KEYS), String(this.env.GEMINI_GAME_KEY || '').trim()].filter(Boolean);
    const own = [...new Set([...pool, ...env])]; this._gzSrc = own.length ? (pool.length ? 'khóa riêng (nhập trên web' + (env.length ? ' + secret' : '') + ')' : 'khóa riêng (secret GEMINI_GAME_KEY)') : 'khóa CHUNG với bot (chưa nhập khóa riêng)';
    return own.length ? own : [...new Set((await this.aiKeys()).map(k => k.k))];
  }
  async gzKeyInfo() {
    const pool = (await this.st.get('gz:pool').catch(() => null)) || [], mask = k => k.length > 10 ? k.slice(0, 4) + '…' + k.slice(-4) : '••••', keys = await this.gzKeys();
    return { keys: pool.map(e => ({ id: keyId(e.k), mask: mask(e.k), n: e.n || '', at: e.at || 0 })), secret: [...splitIds(this.env.GEMINI_GAME_KEYS), String(this.env.GEMINI_GAME_KEY || '').trim()].filter(Boolean).length, shared: pool.length || String(this.env.GEMINI_GAME_KEY || this.env.GEMINI_GAME_KEYS || '').trim() ? 0 : keys.length, src: this._gzSrc || '', max: 10 };
  }
  async gzPing(k, lg) {                                                       // 1 lượt gọi nhỏ để biết khóa còn dùng được không (kể cả khóa chưa lưu)
    return gzCall(this.env, Array.isArray(k) ? k : [k], { contents: [{ role: 'user', parts: [{ text: 'Trả về đúng JSON {"ok":true}' }] }], generationConfig: { temperature: 0, maxOutputTokens: 30, responseMimeType: 'application/json' } }, { timeout: 25000, log: lg, mem: {} });
  }
  async agZip(req, who, ip, now, J, ER, metas, MAX) {
    const ZIP_MAX = 10e6, OFF_MAX = 100;
    if (!who) return ER('Cần đăng nhập tài khoản web để tải game lên.', 401);
    if (!/multipart\/form-data/i.test(req.headers.get('content-type') || '')) return ER('Gửi sai định dạng (cần multipart/form-data).');
    if ((+req.headers.get('content-length') || 0) > ZIP_MAX + 500000) return ER('File quá lớn — zip tối đa ' + ZIP_MAX / 1e6 + ' MB.', 413);
    const keys = await this.gzKeys(); if (!keys.length) return ER(GZ_WHY.off, 503);          // AI là BẮT BUỘC: không có khóa thì không nhận game (không bỏ qua bước kiểm duyệt)
    let fd; try { fd = await req.formData(); } catch (e) { return ER('Không đọc được dữ liệu tải lên.'); }
    const t = cleanText(fd.get('t') || '').slice(0, 40), d = cleanText(fd.get('d') || '').slice(0, 300), w = cleanText(fd.get('w') || '').slice(0, 1000), ic = fd.get('icon'), zf = fd.get('zip');
    if (t.length < 2) return ER('Cần nhập tên game (ít nhất 2 ký tự).');
    if (d.length < 10) return ER('Cần viết giới thiệu game (ít nhất 10 ký tự).');
    if (!ic || typeof ic === 'string' || !ic.size) return ER('Cần chọn biểu tượng (icon) cho game.');
    if (!zf || typeof zf === 'string' || !zf.size) return ER('Cần chọn file .zip của game.');
    if (ic.size > 300000) return ER('Icon quá lớn (tối đa ~300 KB).'); if (zf.size > ZIP_MAX) return ER('File zip quá lớn — tối đa ' + ZIP_MAX / 1e6 + ' MB.', 413);
    const icb = new Uint8Array(await ic.arrayBuffer()), im = sniffImage(icb); if (!im) return ER('Icon phải là ảnh PNG, JPG hoặc WebP.');
    const zb = new Uint8Array(await zf.arrayBuffer()); if (!(zb[0] === 0x50 && zb[1] === 0x4b)) return ER('File tải lên không phải file .zip.');
    const off = who.adm ? 1 : 0, cur = await metas();
    if (off) { if (cur.filter(r => r.off).length >= OFF_MAX) return ER('Bảng game ở Sảnh đã đủ ' + OFF_MAX + ' game — hãy gỡ bớt trước.', 507); }
    else {
      if (cur.filter(r => !r.off).length >= MAX) return ER('Danh sách game cộng đồng đã đầy (' + MAX + ') — nhờ admin xóa bớt hoặc đợi game cũ hết hạn.', 507);
      if (cur.filter(r => !r.off && r.by === who.id).length >= 5) return ER('Bạn đang có 5 game trong danh sách — hãy xóa bớt trước.', 409);
    }
    const jobs = this.agJobs || (this.agJobs = new Map()); for (const [k, j] of jobs) if (now - j.at > 1800000) jobs.delete(k);
    const run = [...jobs.values()].filter(j => j.st === 'run');
    if (run.some(j => j.uid === who.id)) return ER('Bạn đang có một game đang được AI xử lý — đợi xong đã.', 409);
    if (run.length >= 3) return ER('Máy chủ đang xử lý game của nhiều người — thử lại sau ít phút.', 503);
    if (!this.lim('agz:' + who.id, who.adm ? 30 : 6, 86400000) || !this.lim('agzi:' + ip, 20, 86400000)) return ER('Bạn tải game lên quá nhiều hôm nay (tối đa ' + (who.adm ? 30 : 6) + ' lần / ngày) — để mai nhé.', 429);
    const job = { id: Math.random().toString(36).slice(2, 12), uid: who.id, st: 'run', step: 'Đã nhận file, đang bắt đầu…', at: now, off, log: [] };
    jobs.set(job.id, job);
    this.agZipJob(job, { who, t, d, w, icb, im, zb, off }).catch(e => { job.st = 'err'; job.msg = 'Lỗi máy chủ khi xử lý game.'; try { console.error('agZipJob', e && e.stack || e); } catch (_) { } });
    return J({ ok: 1, job: job.id, off });
  }
  /* ---- CHỈNH SỬA GAME ĐÃ ĐĂNG BẰNG AI ---- chủ game hoặc admin gửi yêu cầu → Gemini vá mã đang lưu (cùng bộ lọc an toàn + tối đa 15 phút) → ghi đè nếu thành công; thất bại thì giữ nguyên bản cũ. Tiến độ hỏi qua GET /api/ag/job */
  async agZedit(who, b, now, J, ER) {
    if (!who) return ER('Cần đăng nhập tài khoản web.', 401);
    const idOk = x => /^[a-z0-9]{4,12}$/.test(String(x || '')), id = String(b.id || ''), w = cleanText(b.w || '').slice(0, 1000), err = cleanText(b.err || '').slice(0, 3000); if (!idOk(id)) return ER('Mã game không hợp lệ.');
    const imgs = []; for (const x of (Array.isArray(b.imgs) ? b.imgs : []).slice(0, 3)) { let u8; try { u8 = fromB64(String(x && x.b || '')); } catch (e) { return ER('Ảnh đính kèm bị hỏng.'); } const mm = sniffImage(u8); if (!mm) return ER('Ảnh đính kèm phải là PNG, JPG hoặc WebP.'); if (u8.length > 400000) return ER('Ảnh đính kèm quá lớn (tối đa ~400 KB mỗi ảnh).'); imgs.push({ mime: mm, b64: toB64(u8) }); }
    if (w.length < 4 && !err && !imgs.length) return ER('Hãy mô tả điều bạn muốn AI chỉnh (ít nhất 4 ký tự), hoặc đính kèm ảnh.');
    const r = await this.st.get('ag:m:' + id); if (!r) return ER('Game không còn tồn tại.', 404);
    if (!who.adm && r.by !== who.id) return ER('Chỉ chủ game hoặc admin mới chỉnh sửa được.', 403);
    if (r.off && !who.adm) return ER('Game ở Sảnh chỉ admin chỉnh sửa được.', 403);
    const keys = await this.gzKeys(); if (!keys.length) return ER(GZ_WHY.off, 503);
    const jobs = this.agJobs || (this.agJobs = new Map()); for (const [k, j] of jobs) if (now - j.at > 1800000) jobs.delete(k);
    const run = [...jobs.values()].filter(j => j.st === 'run');
    if (run.some(j => j.uid === who.id)) return ER('Bạn đang có một game đang được AI xử lý — đợi xong đã.', 409);
    if (run.some(j => j.gid0 === id)) return ER('Game này đang được chỉnh bởi người khác — đợi xong đã.', 409);
    if (run.length >= 3) return ER('Máy chủ đang xử lý game của nhiều người — thử lại sau ít phút.', 503);
    if (!this.lim('agze:' + who.id, who.adm ? 60 : 15, 86400000)) return ER('Hôm nay bạn đã nhờ AI chỉnh quá nhiều lần — để mai nhé.', 429);
    const job = { id: Math.random().toString(36).slice(2, 12), uid: who.id, st: 'run', step: 'Đã nhận yêu cầu, đang bắt đầu…', at: now, off: r.off ? 1 : 0, log: [], gid0: id };
    jobs.set(job.id, job);
    this.agEditJob(job, { who, id, w, err, imgs }).catch(e => { job.st = 'err'; job.msg = 'Lỗi máy chủ khi xử lý game.'; try { console.error('agEditJob', e && e.stack || e); } catch (_) { } });
    return J({ ok: 1, job: job.id, off: job.off });
  }
  async agEditJob(job, a) {
    const kv = this.env.KV, set = s => { job.step = s; }, max = kv ? 4e6 : 1.8e6, deadline = job.at + GZ_MAX_MIN * 60000;
    const lg = m => { const t = Math.round((Date.now() - job.at) / 100) / 10; job.log.push([t, String(m).slice(0, 600)]); if (job.log.length > 220) job.log.splice(1, 1); try { console.log('[edit ' + job.id + '] +' + t + 's ' + m); } catch (_) { } };
    const fail = (kind, msg, rep) => { job.st = kind === 'adult' ? 'adult' : 'err'; job.kind = kind; job.msg = msg; job.rep = rep || null; lg((kind === 'adult' ? '🔞 TỪ CHỐI (18+): ' : '✗ THẤT BẠI (' + kind + '): ') + msg + ' — game cũ được giữ nguyên.'); };
    const pubRep = r => r ? { s: r.summary, g: r.genre, k: r.controls, f: r.applied, x: r.issues, n: [], m: r.model, r: r.rounds, w: 1, wd: r.wishDone || '' } : null;
    try {
      const r0 = await this.st.get('ag:m:' + a.id); if (!r0) return fail('err', 'Game đã bị xóa.');
      const html0 = kv ? await kv.get('ag:h:' + a.id, 'text') : await this.st.get('ag:h:' + a.id); if (!html0) return fail('err', 'Mã nguồn game bị mất.');
      lg('Chỉnh game “' + r0.t + '” theo yêu cầu của ' + (a.who.n || '?') + ': ' + (a.w.slice(0, 200) || '(không có chữ)') + (a.imgs.length ? ' · ' + a.imgs.length + ' ảnh đính kèm' : '') + (a.err ? ' · kèm lỗi chạy thực tế: ' + a.err.slice(0, 160) : '') + '. AI có tối đa ' + GZ_MAX_MIN + ' phút.');
      this.gzMem = this.gzMem || {}; const keys = await this.gzKeys(); lg('Dùng ' + keys.length + ' khóa Gemini — ' + (this._gzSrc || '?'));
      const images = [...a.imgs]; if (r0.ic) { const ib = kv ? await kv.get('ag:i:' + a.id, 'text') : await this.st.get('ag:i:' + a.id); if (ib && /^image\/(png|jpeg|webp)$/.test(r0.im || '')) images.push({ mime: r0.im, b64: ib }); }
      const wishTxt = '[GAME ĐÃ ĐĂNG — đây là lượt chỉnh sửa theo ý chủ game; hãy ưu tiên thực hiện yêu cầu bằng patches] ' + (a.w || '(không ghi chữ — xem ảnh / lỗi bên dưới)') + (a.imgs.length ? '\n[Có ' + a.imgs.length + ' ảnh ĐẦU TIÊN do người đăng gửi để minh hoạ yêu cầu hoặc lỗi; ảnh cuối có thể là icon game]' : '') + (a.err ? '\n=== LỖI THU ĐƯỢC KHI CHẠY THỬ GAME THẬT TRÊN WEB (trong hộp cát, có mô phỏng phím / chuột) ===\n' + a.err + '\nHãy tìm NGUYÊN NHÂN gốc trong mã rồi sửa; ghi nguyên nhân + cách sửa vào wish_done (bắt đầu bằng "Nguyên nhân: ").' : '');
      const run = wish => gzReview({ env: this.env, keys, html: html0, entry: 'index.html', cand: [], notes: [], files: new Map(), meta: { t: r0.t, d: r0.d }, wish, images, step: set, log: lg, deadline, mem: this.gzMem });
      let r = await run(wishTxt);
      if (r.ok && !r.rep.applied) {                                                   // AI trả patches rỗng → ép làm lại 1 lần (thường gặp: game cần máy chủ ngoài → làm chế độ demo offline bằng __sgMockH)
        lg('↻ AI chưa đề xuất chỗ sửa nào (' + (r.rep.wishDone || r.rep.issues[0] || 'không nêu lý do').slice(0, 200) + ') → yêu cầu AI làm lại, bắt buộc đưa patches.');
        const r2 = await run(wishTxt + '\n=== LẦN TRƯỚC BẠN TRẢ patches RỖNG — KHÔNG ĐƯỢC LẶP LẠI ===\nLý do bạn nêu: ' + String(r.rep.wishDone || r.rep.issues.join('; ') || '?').slice(0, 400) + '\nLần này BẮT BUỘC trả ít nhất một patch hợp lệ. Nếu nguyên nhân là game cần máy chủ / mạng ngoài (bị hộp cát chặn) thì làm "chế độ demo offline": điền trường JSON "mock" = function(url,opts){…} trả dữ liệu mẫu đúng cấu trúc mã game đọc (xem quy tắc "GAME CẦN MÁY CHỦ / API NGOÀI"); hệ thống tự chèn, không cần find. Đừng chỉ nói là đã làm — phải có nội dung trong "mock" hoặc patches. Với các yêu cầu khác, sửa trực tiếp mã.');
        if (r2.ok || !r.ok) r = r2;
      }
      if (!r.ok) return fail(r.kind, r.msg, pubRep(r.rep));
      if (!r.rep.applied) return fail('ai', 'AI đã thử hai lần nhưng không đề xuất được chỗ sửa nào cho yêu cầu này' + (r.rep.wishDone ? '. AI nhận định: ' + r.rep.wishDone : '') + (r.rep.issues.length ? ' — ' + r.rep.issues.slice(0, 2).join('; ') : '') + '. Hãy mô tả cụ thể hơn hoặc đính ảnh chỗ cần sửa.', pubRep(r.rep));
      if (r.html.length > max) return fail('tech', 'Game sau khi AI chỉnh quá nặng (' + Math.round(r.html.length / 1e5) / 10 + ' MB, tối đa ' + max / 1e6 + ' MB).', pubRep(r.rep));
      if (agBadHit(r.html)) return fail('tech', 'Mã game vẫn còn lệnh bị cấm sau khi AI chỉnh.', pubRep(r.rep));
      set('Đang lưu bản đã chỉnh…');
      const cur = await this.st.get('ag:m:' + a.id); if (!cur) return fail('err', 'Game đã bị xóa trong lúc AI chỉnh.');
      if (kv) await kv.put('ag:h:' + a.id, r.html); else await this.st.put('ag:h:' + a.id, r.html);
      cur.sz = r.html.length; cur.lu = Date.now(); cur.ed = Date.now(); cur.ai = { s: (r.rep.summary || (cur.ai && cur.ai.s) || '').slice(0, 300), g: r.rep.genre || (cur.ai && cur.ai.g) || '', k: r.rep.controls || (cur.ai && cur.ai.k) || '', f: ((cur.ai && cur.ai.f) | 0) + r.rep.applied };
      await this.st.put('ag:m:' + a.id, cur);
      job.gid = a.id; job.rep = pubRep(r.rep); job.st = 'ok'; job.step = 'Xong!'; lg('✅ Đã lưu bản chỉnh (' + r.rep.applied + ' chỗ sửa, ' + Math.round(r.html.length / 1024) + ' KB). Tổng ' + Math.round((Date.now() - job.at) / 1000) + 's.');
    } catch (e) {
      if (e && e.kind) return fail(e.kind, e.message); try { console.error('agEditJob', e && e.stack || e); } catch (_) { } lg('💥 Lỗi nội bộ: ' + String(e && (e.stack || e.message) || e).split('\n').slice(0, 3).join(' | ')); fail('err', 'Lỗi máy chủ khi xử lý game: ' + String(e && e.message || e).slice(0, 200));
    }
  }
  async agZipJob(job, a) {
    /* AI có tối đa GZ_MAX_MIN (15) phút cho việc phân tích + sửa; mọi bước ghi vào job.log (hiện cho người đăng ngay trên trang + console / wrangler tail) */
    const kv = this.env.KV, set = s => { job.step = s; }, max = kv ? 4e6 : 1.8e6, deadline = job.at + GZ_MAX_MIN * 60000;
    const lg = m => { const t = Math.round((Date.now() - job.at) / 100) / 10; job.log.push([t, String(m).slice(0, 600)]); if (job.log.length > 220) job.log.splice(1, 1); try { console.log('[zip ' + job.id + '] +' + t + 's ' + m); } catch (_) { } };
    const fail = (kind, msg, rep) => { job.st = kind === 'adult' ? 'adult' : 'err'; job.kind = kind; job.msg = msg; job.rep = rep || null; lg((kind === 'adult' ? '🔞 TỪ CHỐI (18+): ' : '✗ THẤT BẠI (' + kind + '): ') + msg); };
    const pubRep = r => r ? { s: r.summary, g: r.genre, k: r.controls, f: r.applied, x: r.issues, n: (r.notes || []).slice(0, 8), m: r.model, r: r.rounds, w: r.wish ? 1 : 0, wd: r.wishDone || '' } : null;
    try {
      lg('Nhận game “' + a.t + '” từ ' + (a.who.n || '?') + ' (' + (a.off ? 'admin → Sảnh' : 'cộng đồng') + '), zip ' + Math.round(a.zb.length / 1024) + ' KB. AI có tối đa ' + GZ_MAX_MIN + ' phút.');
      set('Đang giải nén file zip…'); const z = await zipRead(a.zb); lg('Giải nén xong: ' + z.files.size + ' file, ' + Math.round(z.total / 1024) + ' KB' + (z.skipped.length ? ' · bỏ qua: ' + z.skipped.slice(0, 3).join(', ') : ''));
      set('Đang gộp game thành một trang web…'); const mk = entry => bundleGame(z.files, { entry, max }); const b = await mk();
      lg('Gộp xong: trang chính “' + b.entry + '”' + (b.cand.length > 1 ? ' (' + b.cand.length + ' file HTML)' : '') + ', ' + Math.round(b.html.length / 1024) + ' KB' + (b.usesNet ? ' · game có đọc file qua fetch/XHR (đã giả lập)' : '')); for (const n of b.notes.slice(0, 8)) lg('ℹ ' + n);
      const notes = [...b.notes]; if (z.skipped.length) notes.push('Bỏ qua file quá lớn: ' + z.skipped.slice(0, 3).join(', '));
      this.gzMem = this.gzMem || {}; const keys = await this.gzKeys(); lg('Dùng ' + keys.length + ' khóa Gemini — ' + (this._gzSrc || '?') + (String(this.env.GEMINI_PROXY_URL || '').trim() ? ', qua proxy' : ', gọi trực tiếp'));
      const r = await gzReview({ env: this.env, keys, html: b.html, entry: b.entry, cand: b.cand, notes, files: z.files, meta: { t: a.t, d: a.d }, wish: a.w || '', images: [{ mime: a.im, b64: toB64(a.icb) }, ...pickImages(z.files, 5)], rebuild: mk, step: set, log: lg, deadline, mem: this.gzMem });
      if (!r.ok) return fail(r.kind, r.msg, pubRep(r.rep));
      if (r.html.length > max) return fail('tech', 'Game sau khi AI chỉnh quá nặng (' + Math.round(r.html.length / 1e5) / 10 + ' MB, tối đa ' + max / 1e6 + ' MB).', pubRep(r.rep));
      if (agBadHit(r.html)) return fail('tech', 'Mã game vẫn còn lệnh bị cấm sau khi AI chỉnh.', pubRep(r.rep));
      set('Đang lưu game…');
      const id = Math.random().toString(36).slice(2, 10), now = Date.now(), rep = r.rep;
      const rec = { id, t: a.t, d: a.d, e: '🎮', c: '#38bdf8', by: a.who.id, bn: String(a.who.n || '?').slice(0, 24), at: now, lu: now, pl: 0, lk: [], sz: r.html.length, rx: '', zp: 1, off: a.off ? 1 : 0, ic: 1, im: a.im, ai: { s: rep.summary.slice(0, 300), g: rep.genre, k: rep.controls, f: rep.applied } };
      if (kv) { await kv.put('ag:h:' + id, r.html); await kv.put('ag:i:' + id, toB64(a.icb)); } else { await this.st.put('ag:h:' + id, r.html); await this.st.put('ag:i:' + id, toB64(a.icb)); }
      await this.st.put('ag:m:' + id, rec);
      job.gid = id; job.rep = pubRep(rep); job.st = 'ok'; job.step = 'Xong!'; lg('✅ Đã lưu game (' + Math.round(r.html.length / 1024) + ' KB) → ' + (a.off ? 'bảng Chơi game ở Sảnh' : 'Game cộng đồng') + '. Tổng ' + Math.round((Date.now() - job.at) / 1000) + 's.');
    } catch (e) {
      if (e && e.kind) return fail(e.kind, e.message); try { console.error('agZipJob', e && e.stack || e); } catch (_) { } lg('💥 Lỗi nội bộ: ' + String(e && (e.stack || e.message) || e).split('\n').slice(0, 3).join(' | ')); fail('err', 'Lỗi máy chủ khi xử lý game: ' + String(e && e.message || e).slice(0, 200));
    }
  }
  fetch(req) {
    this.keepOn();
    if (new URL(req.url).pathname.startsWith('/api/')) return this.api(req);
    const [cl, sv] = Object.values(new WebSocketPair());
    sv.accept();
    const c = this.open(sv, req.headers.get('CF-Connecting-IP'));
    sv.addEventListener('message', e => this.msg(c, e.data));
    sv.addEventListener('close', () => this.bye(c));
    sv.addEventListener('error', () => this.bye(c));
    return new Response(null, { status: 101, webSocket: cl });
  }
  open(ws, ip) {                                                // tách riêng để chạy thử được trong Node
    const c = { id: Math.random().toString(36).slice(2, 10), ws, ip: ip || '?', p: {}, rooms: new Set(), sec: {}, adm: 0, mg: 0, own: 0, tmp: 0, te: 0, at: Date.now(), seen: Date.now(), tid: '', ts: 0, uid: null, via: null, ro: 'guest', gn: 'PlayerGay' + (100 + (Math.random() * 900 | 0)), tsk: 0 };
    c.p.n = c.gn; c.p.ro = 'guest';
    this.c.set(c.id, c); this.br.start(); this.armLive();
    this.tx(c, { t: 'hi', id: c.id, cfg: { gid: this.env.GOOGLE_CLIENT_ID || '', kv: this.env.KV ? 1 : 0, v: 2 } });
    this.push();
    this.ready.then(() => { if (this.c.has(c.id) && this.hist.length) this.tx(c, { t: 'ch', l: this.hist.slice(-HIST_SEND) }); });
    this.annGet().then(() => { if (this.c.has(c.id)) this.tx(c, { t: 'an', a: this.annPub() }); }).catch(() => { });          // thông báo khi vào web (client tự hiện / tắt / "không hiện lại")
    return c;
  }
  // ---- thông báo khi vào web: một bản duy nhất lưu trong KV (khóa cfg:ann). Chỉ admin (kể cả admin tạm) sửa được; null = dùng bản mặc định có sẵn trong client ----
  async annGet() {
    if (this.ann === undefined) { await this.ready; try { const a = await this.st.get('cfg:ann'); this.ann = a && typeof a === 'object' ? a : null; } catch (e) { this.ann = null; } }
    return this.ann;
  }
  annPub() { const a = this.ann; return a ? { v: String(a.v || ''), on: a.on ? 1 : 0, t: String(a.t || ''), x: String(a.x || ''), by: String(a.by || ''), at: +a.at || 0 } : null; }
  tx(c, o) { try { c.ws.send(JSON.stringify(o)); } catch (e) { } }

  // gửi danh sách người trong sảnh (gộp để đỡ tốn lượt)
  push() {
    if (this.d) return;
    this.d = 1;
    setTimeout(() => {
      this.d = 0;
      const l = [...this.c.values()].map(c => [c.id, c.p]);
      for (const c of this.c.values()) this.tx(c, { t: 'ps', l });
    }, 60);
  }

  /* ------------------------------------------------------------ giới hạn tốc độ ------------------------------------------------------------ */
  lim(key, max, win) {
    const now = Date.now(); let r = this.rl.get(key);
    if (!r || now - r.t > win) { r = { t: now, n: 0 }; this.rl.set(key, r); if (this.rl.size > 3000) for (const [k, v] of this.rl) if (now - v.t > 600000) this.rl.delete(k); }
    return ++r.n <= max;
  }
  locked(key, max) { const r = this.fl.get(key); return !!r && Date.now() - r.t < 600000 && r.n >= max; }
  bad(key) { const now = Date.now(); let r = this.fl.get(key); if (!r || now - r.t > 600000) r = { t: now, n: 0 }; r.n++; this.fl.set(key, r); }
  good(key) { this.fl.delete(key); }

  /* ------------------------------------------------------------ tài khoản ------------------------------------------------------------ */
  async getAcc(id) { const a = await this.st.get('a:' + id); return a ? { ...a } : null; }
  /* ---- XỔ SỐ CHUNG: mỗi vòng 30 phút, 1 vé = 500 xu (tối đa 50 vé / người). Hết vòng → bốc 1 vé trúng 90% quỹ (quỹ = 1.000 xu nhà thêm + tiền vé). Chốt lười: khi có người gọi. ---- */
  async lotto(acc, m, own) {
    const PRICE = 500, MAXT = 50, SEED = 1000, ROUND = 1800000, now = Date.now();
    let cur = await this.st.get('lot:cur'), last = await this.st.get('lot:last') || null;
    if (cur && now >= cur.end) {                                  // chốt vòng đã hết giờ
      const ids = Object.keys(cur.tk), tot = ids.reduce((a, i) => a + cur.tk[i].c, 0);
      if (tot > 0) {
        let r = Math.floor(prand() * tot), wid = ids[0]; for (const i of ids) { r -= cur.tk[i].c; if (r < 0) { wid = i; break; } }
        const pot = SEED + tot * PRICE, amt = Math.floor(pot * 0.9), w = cur.tk[wid];
        if (!w.own) { const wa = wid === acc.id ? acc : await this.getAcc(wid); if (wa) { wa.co = Math.min(CO_MAX, coOf(wa, false) + amt); if (wa !== acc) { await this.saveAcc(wa); this.syncMe(wa, '🎟️ Bạn trúng xổ số: +' + amt + ' xu!'); } } }
        last = { id: wid, n: w.n, amt, tk: w.c, tot, at: cur.end };
      } else last = { id: '', n: '', amt: 0, tk: 0, tot: 0, at: cur.end };
      await this.st.put('lot:last', last); cur = null;
    }
    if (!cur) { cur = { end: Math.floor(now / ROUND) * ROUND + ROUND, tk: {} }; await this.st.put('lot:cur', cur); }
    if (m.a === 'buy') {
      const n = Math.trunc(+m.n), mine = cur.tk[acc.id] ? cur.tk[acc.id].c : 0;
      if (!(n >= 1 && n <= MAXT) || mine + n > MAXT) throw new E('bad', 'Tối đa ' + MAXT + ' vé / người / vòng (bạn đang có ' + mine + ').');
      const cost = n * PRICE; if (!own) { if (coOf(acc, false) < cost) throw new E('coin', 'Không đủ xu — cần ' + cost + ' xu.'); acc.co = coOf(acc, false) - cost; }
      cur.tk[acc.id] = { c: mine + n, n: String(acc.n || '?').slice(0, 24), own: own ? 1 : 0 }; await this.st.put('lot:cur', cur);
    }
    const ids = Object.keys(cur.tk), tot = ids.reduce((a, i) => a + cur.tk[i].c, 0);
    return { g: 'lot', end: cur.end, now, price: PRICE, max: MAXT, mine: cur.tk[acc.id] ? cur.tk[acc.id].c : 0, tot, pot: Math.floor((SEED + tot * PRICE) * 0.9), ppl: ids.length, last: last ? { ...last, me: last.id === acc.id ? 1 : 0 } : null };
  }
  saveAcc(a) { return this.st.put('a:' + a.id, a); }
  async mint(acc, via) {
    const body = b64u(enc.encode(JSON.stringify({ u: acc.id, tv: acc.tv | 0, v: via, e: Date.now() + TOKEN_TTL })));
    return body + '.' + b64u(new Uint8Array(await crypto.subtle.sign('HMAC', this.key, enc.encode(body))));
  }
  async unmint(tok) {
    const [body, sig] = String(tok || '').split('.'); if (!body || !sig) return null;
    try {
      if (!(await crypto.subtle.verify('HMAC', this.key, unb64u(sig), enc.encode(body)))) return null;
      const p = JSON.parse(dec.decode(unb64u(body))); return p && p.e > Date.now() ? p : null;
    } catch (e) { return null; }
  }
  async checkPw(acc, pw) { if (!acc.h) return false; return same(await pbk(String(pw), unb64u(acc.s), acc.it || PBKDF2_IT), acc.h); }

  /* ---- tài khoản CHỦ WEB đăng nhập bằng tên + mật khẩu (xem OWNER_USER ở đầu file) ---- */
  ownerEm() { return normEmail(this.env.OWNER_EMAIL); }
  async ownerFind(em) {                                          // chủ đã từng đăng nhập Google từ trước → tìm lại đúng tài khoản đó (quét tối đa 400 tài khoản; chỉ chạy 1 lần duy nhất)
    for (const key of await this.st.list('a:', 400)) { const a = await this.st.get(key); if (a && a.em === em) return { ...a }; }
    return null;
  }
  async ownerAcc(pw) {                                           // trả về tài khoản của chủ NẾU mật khẩu đúng, ngược lại null
    const em = this.ownerEm(); if (!em) return null;
    const key = 'o:' + em; let id = await this.st.get(key), acc = id ? await this.getAcc(id) : null;
    if (acc && acc.h) return acc.ow && (await this.checkPw(acc, pw)) ? acc : null;                // tài khoản đã có mật khẩu riêng (đổi được trong Cài đặt) → chỉ dùng mật khẩu đó; mật khẩu mặc định hết tác dụng
    if (!same(await pbk(pw, unb64u(OWNER_SALT), PBKDF2_IT), OWNER_HASH)) return null;               // lần đầu: phải đúng mật khẩu mặc định
    if (this.busy.has(key)) throw new E('busy', 'Đang xử lý, thử lại sau giây lát.');
    this.busy.add(key);
    try {
      id = await this.st.get(key); acc = id ? await this.getAcc(id) : null;                       // kiểm tra lại: có thể lượt khác vừa tạo xong
      if (acc && acc.h) return acc.ow && (await this.checkPw(acc, pw)) ? acc : null;
      if (!acc) acc = await this.ownerFind(em);                                                    // tài khoản Google cũ của chủ (nếu có) → dùng lại, không tạo tài khoản thứ hai
      if (!acc) acc = { id: hex(rand(9)), un: null, unl: null, n: cleanName(OWNER_USER), h: null, s: null, it: 0, gs: null, em, sk: null, c: Date.now(), tv: 0 };
      if (acc.unl && acc.unl !== OWNER_UL) await this.st.del('u:' + acc.unl).catch(() => { });     // bỏ tên đăng nhập cũ (nếu tài khoản cũ có đặt tên khác)
      if (acc.h) acc.tv = (acc.tv | 0) + 1;                                                        // đang ghi đè một mật khẩu cũ → các thiết bị khác phải đăng nhập lại
      const salt = rand(16);
      acc.un = OWNER_USER; acc.unl = OWNER_UL; acc.s = b64u(salt); acc.it = PBKDF2_IT; acc.h = await pbk(pw, salt, PBKDF2_IT); acc.em = em; acc.ow = 1;
      await this.saveAcc(acc); await this.st.put('u:' + OWNER_UL, acc.id); await this.st.put(key, acc.id);
      return acc;
    } finally { this.busy.delete(key); }
  }
  async needPw(c, acc, pw) {                                    // xác nhận mật khẩu hiện tại cho thao tác nhạy cảm
    if (this.locked('x:' + acc.id, 6)) throw new E('rate', 'Nhập sai quá nhiều lần — thử lại sau ít phút.');
    if (typeof pw !== 'string' || !pw || pw.length > 72 || !(await this.checkPw(acc, pw))) { this.bad('x:' + acc.id); throw new E('pw', 'Mật khẩu hiện tại không đúng'); }
    this.good('x:' + acc.id);
  }
  meOf(c, acc) { return { n: acc.n, ro: c.ro, un: acc.un || null, em: acc.em || null, hp: acc.h ? 1 : 0, g: acc.gs ? 1 : 0, sk: acc.sk || null, dc: acc.dc ? { id: acc.dc.id, n: acc.dc.n || '' } : null, via: c.via, pg: arPub(acc, c.ro === 'admin'), rk: rkPub(acc, c.ro === 'admin'), co: coOf(acc, !!c.own), kb: kbOf(acc, !!c.own), sh: shOf(acc), eq: eqOf(acc, c.ro === 'admin'), ep: epOf(acc), ow: c.own ? 1 : 0, mg: c.mg ? 1 : 0, ta: c.tmp ? { e: tms(c.te) } : null, pe: petPub(acc), dq: dqPub(acc, Date.now()) }; }
  rkPres(c, acc) { const adm = c.ro === 'admin', a = rkRec(acc, 'a', adm).s, f = rkRec(acc, 'f', adm).s; if (a || f) c.p.rk = [a, f]; else delete c.p.rk; const es = eqOf(acc, adm); if (es) c.p.es = es; else delete c.p.es; const pq = petRec(acc).q; if (pq) c.p.pe = pq; else delete c.p.pe; }     // bậc xếp hạng công khai (số sao) để người khác thấy trong danh sách phòng / online — admin luôn hiện bậc CAO NHẤT

  // đặt danh tính (tên + role + skin) lên kết nối và phát lại presence
  ident(c, acc) {
    if (acc && c.uid) {
      const perm = (c.via === 'g' || (c.via === 'o' && acc.ow)) && this.admins().has(acc.em);      // admin vĩnh viễn (chủ web): đăng nhập bằng Google đúng email chủ, HOẶC bằng tên + mật khẩu của tài khoản chủ (acc.ow)
      const tmp = !perm && taOn(acc, Date.now());                                   // admin tạm thời do chủ cấp: đăng nhập cách nào cũng được, tự hết hạn
      c.own = perm ? 1 : 0; c.tmp = tmp ? 1 : 0; c.te = tmp ? tms(acc.ta.e) : 0;
      c.ro = perm || tmp ? 'admin' : 'member';
      c.p.n = acc.n; if (acc.sk) c.p.sk = acc.sk; this.rkPres(c, acc);
      if (c.te) this.armTa();
    } else { c.ro = 'guest'; c.own = c.tmp = c.te = 0; c.p.n = c.gn; delete c.p.pt; delete c.p.rm; delete c.p.rq; delete c.p.rk; delete c.p.es; delete c.p.pe; }
    c.p.ro = c.ro;
    const was = c.adm || c.mg || c.spy; c.adm = c.ro === 'admin' ? 1 : 0;
    c.spy = !c.adm && acc && c.uid && shOf(acc).includes('spy') ? 1 : 0;                  // món "Xem + phá phòng chơi" (mua bằng xu): được vào xem phòng + tác động phòng thường (KHÔNG phòng xếp hạng)
    c.mg = !c.adm && acc && c.uid && acc.mg ? 1 : 0;                          // QUẢN LÍ: role do admin / chủ web cấp — chỉ XEM phòng (khán giả vô hình) + dùng nền động, không tác động được
    if (was && !(c.adm || c.mg || c.spy)) for (const s of this.r.values()) if (s.sp) s.sp.delete(c);
    this.push();
  }
  fail(c, t, k, e) {
    if (!(e instanceof E)) console.error(t, k, e && e.stack || e);
    this.tx(c, { t, ok: 0, k, e: e instanceof E ? e.code : 'err', m: e instanceof E ? e.message : (e && /KV/.test(String(e.message)) ? 'Kho lưu trữ KV đang lỗi hoặc hết hạn mức hôm nay — thử lại sau.' : 'Có lỗi xảy ra, thử lại sau.') });
  }

  async verifyGoogle(cred) {
    const gid = this.env.GOOGLE_CLIENT_ID;
    if (!gid) throw new E('gcfg', 'Máy chủ chưa cấu hình GOOGLE_CLIENT_ID nên chưa đăng nhập Google được.');
    const bad = () => new E('gbad', 'Token Google không hợp lệ hoặc đã hết hạn — hãy thử lại.');
    const parts = String(cred || '').split('.'); if (parts.length !== 3) throw bad();
    let hd, pl; try { hd = JSON.parse(dec.decode(unb64u(parts[0]))); pl = JSON.parse(dec.decode(unb64u(parts[1]))); } catch (e) { throw bad(); }
    if (!hd || hd.alg !== 'RS256' || !hd.kid || !pl) throw bad();
    const key = await this.gkey(hd.kid); if (!key) throw bad();
    let ok = false; try { ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, unb64u(parts[2]), enc.encode(parts[0] + '.' + parts[1])); } catch (e) { }
    if (!ok) throw bad();
    const now = Date.now() / 1000;
    if (!['accounts.google.com', 'https://accounts.google.com'].includes(pl.iss) || pl.aud !== gid || !(pl.exp > now - 30) || !(pl.iat < now + 300) || typeof pl.sub !== 'string' || !pl.sub || typeof pl.email !== 'string') throw bad();
    if (pl.email_verified !== true && pl.email_verified !== 'true') throw new E('gmail', 'Email Google chưa được xác minh.');
    return pl;
  }
  async gkey(kid) {
    const now = Date.now();
    if (!this.jw || now > this.jw.exp || (!this.jw.k.has(kid) && now - this.jw.t > 60000)) {
      const r = await fetch(JWKS_URL); if (!r.ok) throw new E('gnet', 'Không lấy được khóa xác thực của Google — thử lại sau.');
      const j = await r.json(), k = new Map();
      for (const x of j.keys || []) if (x && x.kty === 'RSA' && x.kid) { try { k.set(x.kid, await crypto.subtle.importKey('jwk', { kty: 'RSA', n: x.n, e: x.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])); } catch (e) { } }
      const cc = /max-age=(\d+)/.exec(r.headers && r.headers.get && r.headers.get('cache-control') || '');
      this.jw = { k, t: now, exp: now + Math.min(86400, cc ? +cc[1] : 3600) * 1000 };
    }
    return this.jw.k.get(kid) || null;
  }

  async auth(c, m) {
    const k = m.k;
    if (k === 'out') { this.rkDrop(c); c.uid = null; c.via = null; this.ident(c, null); return this.tx(c, { t: 'au', ok: 1, k: 'out' }); }
    if (!this.lim('a:' + c.id, 14, 60000) || !this.lim('i:' + c.ip, 80, 600000)) throw new E('rate', 'Thử quá nhiều lần — đợi một chút rồi thử lại.');
    await this.ready;
    let acc = null, via = 'p';
    if (k === 'resume') {
      const p = await this.unmint(m.tok); if (!p) throw new E('tok', 'Phiên đăng nhập đã hết hạn — hãy đăng nhập lại.');
      acc = await this.getAcc(p.u); if (!acc || (acc.tv | 0) !== (p.tv | 0)) throw new E('tok', 'Phiên đăng nhập không còn hiệu lực — hãy đăng nhập lại.');
      via = p.v === 'g' ? 'g' : p.v === 'o' && acc.ow ? 'o' : 'p';
    } else if (k === 'reg') {
      const u = String(m.u ?? '').trim(), pw = String(m.pw ?? '');
      if (!UN_RE.test(u)) throw new E('user', 'Tên đăng nhập 3–20 ký tự: chữ, số, _ . -');
      if (pw.length < 6 || pw.length > 72) throw new E('pw', 'Mật khẩu từ 6 đến 72 ký tự');
      const n = cleanName(m.n || u), er = nameErr(n); if (er) throw new E('name', er);
      if (!this.lim('r:' + c.ip, 5, 3600000) || !this.lim('r:*', 120, 3600000)) throw new E('rate', 'Tạo quá nhiều tài khoản — thử lại sau.');
      const ul = u.toLowerCase();
      if (ul === OWNER_UL) throw new E('taken', 'Tên đăng nhập đã có người dùng');                  // tên dành riêng cho chủ web
      if (this.busy.has(ul)) throw new E('busy', 'Đang xử lý, thử lại sau giây lát.');
      this.busy.add(ul);
      try {
        if (await this.st.get('u:' + ul)) throw new E('taken', 'Tên đăng nhập đã có người dùng');
        const salt = rand(16);
        acc = { id: hex(rand(9)), un: u, unl: ul, n, h: await pbk(pw, salt, PBKDF2_IT), s: b64u(salt), it: PBKDF2_IT, gs: null, em: null, sk: null, c: Date.now(), tv: 0 };
        await this.saveAcc(acc); await this.st.put('u:' + ul, acc.id);
      } finally { this.busy.delete(ul); }
    } else if (k === 'login') {
      const u = String(m.u ?? '').trim().toLowerCase(), pw = String(m.pw ?? '');
      if (!u || !pw || u.length > 20 || pw.length > 72) throw new E('cred', 'Sai tên đăng nhập hoặc mật khẩu');
      if (this.locked('u:' + u, 8) || this.locked('i:' + c.ip, 40)) throw new E('rate', 'Nhập sai quá nhiều lần — thử lại sau ít phút.');
      if (u === OWNER_UL) acc = await this.ownerAcc(pw);                                            // tên dành riêng cho chủ web: đi đường riêng (kể cả khi trước đó có ai lỡ đăng ký trùng tên)
      else { const id = await this.st.get('u:' + u); acc = id ? await this.getAcc(id) : null; if (acc && !(await this.checkPw(acc, pw))) acc = null; }
      if (!acc) { this.bad('u:' + u); this.bad('i:' + c.ip); throw new E('cred', 'Sai tên đăng nhập hoặc mật khẩu'); }
      this.good('u:' + u); if (acc.ow) via = 'o';                                                    // đăng nhập bằng mật khẩu vào TÀI KHOẢN CỦA CHỦ → quyền chủ web
    } else if (k === 'google') {
      const p = await this.verifyGoogle(m.cred), em = normEmail(p.email), isOw = !!em && em === this.ownerEm();
      const id = await this.st.get('g:' + p.sub); acc = id ? await this.getAcc(id) : null;
      if (!acc && isOw) {                                          // chủ web đã có tài khoản tạo bằng tên + mật khẩu → gắn Google vào ĐÚNG tài khoản đó (không tạo tài khoản thứ hai)
        const oid = await this.st.get('o:' + em), oa = oid ? await this.getAcc(oid) : null;
        if (oa && !oa.gs) { acc = oa; acc.gs = p.sub; await this.saveAcc(acc); await this.st.put('g:' + p.sub, acc.id); }
      }
      if (!acc) {
        if (!this.lim('r:' + c.ip, 5, 3600000) || !this.lim('r:*', 120, 3600000)) throw new E('rate', 'Tạo quá nhiều tài khoản — thử lại sau.');
        let n = cleanName(p.given_name || p.name || em.split('@')[0]); if (nameErr(n)) n = 'Người chơi ' + (100 + (Math.random() * 900 | 0));
        acc = { id: hex(rand(9)), un: null, unl: null, n, h: null, s: null, it: 0, gs: p.sub, em, sk: null, c: Date.now(), tv: 0 };
        await this.saveAcc(acc); await this.st.put('g:' + p.sub, acc.id);
      } else if (acc.em !== em) { acc.em = em; await this.saveAcc(acc); }
      if (isOw) {                                                  // ghi nhớ đây là tài khoản của chủ để đăng nhập bằng tên + mật khẩu cũng vào đúng tài khoản này
        if (!acc.ow) { acc.ow = 1; await this.saveAcc(acc); }
        if (!(await this.st.get('o:' + em))) await this.st.put('o:' + em, acc.id);
      }
      via = 'g';
    } else throw new E('bad', 'Yêu cầu không hợp lệ');
    if (c.uid && c.uid !== acc.id) this.rkDrop(c);                 // đổi sang tài khoản khác giữa chừng → rời phòng xếp hạng cũ
    c.uid = acc.id; c.via = via; this.ident(c, acc);
    if (acc.ta && !c.tmp && !taOn(acc, Date.now())) { delete acc.ta; this.saveAcc(acc).catch(() => { }); this.taIdx(acc, false).catch(() => { }); }   // admin tạm đã hết hạn → dọn
    acc.ls = Date.now(); this.saveAcc(acc).catch(() => { });                                       // ghi lần đăng nhập cuối (chủ web xem trong bảng Tất cả tài khoản)
    this.tx(c, { t: 'au', ok: 1, k, tok: await this.mint(acc, via), me: this.meOf(c, acc) });
  }

  // cập nhật tên / tên đăng nhập / mật khẩu / skin của chính mình
  async acct(c, m) {
    if (!c.uid) throw new E('login', 'Hãy đăng nhập trước');
    const ul = m.k === 'ulist';                                    // bảng người chơi của chủ web tự làm mới mỗi vài giây → giới hạn riêng
    const cs = m.k === 'cas';
    if (!this.lim((ul ? 'ul:' : cs ? 'ct:' : 't:') + c.id, ul ? 40 : cs ? 60 : 20, 60000)) throw new E('rate', 'Thao tác quá nhanh — đợi một chút.');
    await this.ready;
    const acc = await this.getAcc(c.uid); if (!acc) throw new E('login', 'Tài khoản không còn tồn tại');
    const k = m.k; let tok, extra;
    if (k === 'name') {
      const n = cleanName(m.n), er = nameErr(n); if (er) throw new E('name', er);
      acc.n = n; await this.saveAcc(acc);
    } else if (k === 'user') {
      const u = String(m.u ?? '').trim(); if (!UN_RE.test(u)) throw new E('user', 'Tên đăng nhập 3–20 ký tự: chữ, số, _ . -');
      if (!acc.h) throw new E('nopw', 'Tài khoản này chưa có mật khẩu — hãy dùng "Đặt tên đăng nhập + mật khẩu".');
      await this.needPw(c, acc, m.pw);
      const ul = u.toLowerCase();
      if (ul === OWNER_UL && !acc.ow) throw new E('taken', 'Tên đăng nhập đã có người dùng');          // tên dành riêng cho chủ web
      if (ul !== acc.unl) {
        if (this.busy.has(ul)) throw new E('busy', 'Đang xử lý, thử lại sau giây lát.');
        this.busy.add(ul);
        try {
          if (await this.st.get('u:' + ul)) throw new E('taken', 'Tên đăng nhập đã có người dùng');
          await this.st.put('u:' + ul, acc.id); if (acc.unl) await this.st.del('u:' + acc.unl).catch(() => { });
        } finally { this.busy.delete(ul); }
        acc.unl = ul;
      }
      acc.un = u; await this.saveAcc(acc);
    } else if (k === 'pass') {
      const pw = String(m.pw ?? ''); if (pw.length < 6 || pw.length > 72) throw new E('pw', 'Mật khẩu mới từ 6 đến 72 ký tự');
      if (!acc.h) throw new E('nopw', 'Tài khoản này chưa có mật khẩu — hãy dùng "Đặt tên đăng nhập + mật khẩu".');
      await this.needPw(c, acc, m.old);
      const salt = rand(16); acc.s = b64u(salt); acc.it = PBKDF2_IT; acc.h = await pbk(pw, salt, PBKDF2_IT); acc.tv = (acc.tv | 0) + 1;     // đổi mật khẩu → các thiết bị khác phải đăng nhập lại
      await this.saveAcc(acc); tok = await this.mint(acc, c.via);
    } else if (k === 'setcred') {                               // tài khoản Google chưa có mật khẩu: đặt tên đăng nhập + mật khẩu để đăng nhập thường
      if (acc.h) throw new E('bad', 'Tài khoản đã có mật khẩu rồi');
      if (c.via !== 'g') throw new E('bad', 'Hãy đăng nhập bằng Google để đặt mật khẩu');
      const u = String(m.u ?? '').trim(), pw = String(m.pw ?? '');
      if (!UN_RE.test(u)) throw new E('user', 'Tên đăng nhập 3–20 ký tự: chữ, số, _ . -');
      if (pw.length < 6 || pw.length > 72) throw new E('pw', 'Mật khẩu từ 6 đến 72 ký tự');
      const ul = u.toLowerCase();
      if (ul === OWNER_UL && !acc.ow) throw new E('taken', 'Tên đăng nhập đã có người dùng');          // tên dành riêng cho chủ web
      if (this.busy.has(ul)) throw new E('busy', 'Đang xử lý, thử lại sau giây lát.');
      this.busy.add(ul);
      try {
        if (await this.st.get('u:' + ul)) throw new E('taken', 'Tên đăng nhập đã có người dùng');
        const salt = rand(16); acc.s = b64u(salt); acc.it = PBKDF2_IT; acc.h = await pbk(pw, salt, PBKDF2_IT); acc.un = u; acc.unl = ul;
        await this.saveAcc(acc); await this.st.put('u:' + ul, acc.id);
      } finally { this.busy.delete(ul); }
    } else if (k === 'skin') {
      if (Date.now() - c.tsk < 1200) throw new E('rate', 'Lưu skin quá nhanh — đợi một chút.'); c.tsk = Date.now();
      const s = m.sk === null ? null : cleanSkin(m.sk); if (m.sk !== null && !s) throw new E('skin', 'Skin không hợp lệ');
      if (s && s.m) { const mr = await this.st.get('skm:' + s.m); if (!mr || !mr.ok || (mr.by !== acc.id && c.ro !== 'admin')) delete s.m; }          // model đã bị xóa / không phải của bạn → lưu skin không kèm model (không báo lỗi)
      if (s && s.f && s.f.mg && c.ro !== 'admin') delete s.f.mg;          // "súng tàng hình" chỉ dành cho admin
      if (s && s.f && s.f.xp && !c.own && !(XP_ID[s.f.xp] && shOf(acc).includes(XP_ID[s.f.xp]))) delete s.f.xp;          // skin cửa hàng (Ác Quỷ / Gái Anime): chưa mua thì không lưu được
      acc.sk = s; await this.saveAcc(acc);
    } else if (k === 'alloc') {                                  // phân điểm kỹ năng (Máu / Kiếm / Mana / Nguyên tố)
      const adm = c.ro === 'admin', pg = arPg(acc, adm), al = {}, cap = adm ? AR_ADMAX : AR_CAP; let sum = 0;
      for (const st of AR_STATS) { const v = m.a && m.a[st]; if (!Number.isInteger(v) || v < 0 || v > cap) throw new E('bad', 'Điểm kỹ năng không hợp lệ'); al[st] = v; sum += v; }
      if (!adm && sum > AR_PTS * (arLv(pg.xp) - 1)) throw new E('pts', 'Bạn không đủ điểm kỹ năng');          // admin (chủ web / admin tạm thời): vô hạn điểm
      pg.al = al; acc.pg = pg; await this.saveAcc(acc);
    } else if (k === 'clear') {                                  // nhận thưởng sau khi chơi xong 1 màn Cốt truyện (máy chủ tự tính XP, chặn nhận quá nhanh)
      const i = m.i | 0, win = m.ok ? 1 : 0, pg = arPg(acc, c.ro === 'admin'), now = Date.now();
      if (i < 0 || i >= AR_NST) throw new E('bad', 'Màn chơi không hợp lệ');
      if (i > pg.sg + 3) throw new E('lock', 'Bạn chưa mở màn này');
      if (win && (+m.s || 0) < arStMin(i)) throw new E('fast', 'Hoàn thành quá nhanh — không nhận thưởng.');
      if (now - pg.ct < arStMin(i) * 1000 * (win ? 1 : .3)) throw new E('fast', 'Nhận thưởng quá nhanh — thử lại sau ít giây.');
      const lv0 = arLv(pg.xp); let gain = 0, first = 0; if (win) qAdd(acc, 'st', 1);
      if (win) { first = i === pg.sg ? 1 : 0; gain = Math.round(arStXp(i) * (first ? 1 : .6)); if (first) pg.sg = Math.min(AR_NST, i + 1); }
      else gain = Math.round(arStXp(i) * .1 * Math.min(3, Math.max(0, m.w | 0)));
      pg.xp = Math.min(1e8, pg.xp + gain); pg.ct = now; acc.pg = pg; await this.saveAcc(acc);
      extra = { gain, first, lv0, lv1: arLv(pg.xp), win };
      this.dcCoop('s', acc, { i, win, secs: Math.round(+m.s || 0), waves: m.w | 0, n: 1 }, extra);
    } else if (k === 'raid') {                                   // nhận thưởng Raid: thắng Raid ĐÚNG nguyên tố mình đang chơi → mở chiêu F của nguyên tố đó
      const el = String(m.e || ''), pe = String(m.pe || ''), win = m.ok ? 1 : 0, pg = arPg(acc, c.ro === 'admin'), now = Date.now();
      if (!AR_RAID.includes(el)) throw new E('bad', 'Raid không hợp lệ');
      if (win && (+m.s || 0) < AR_RAID_MIN) throw new E('fast', 'Hoàn thành quá nhanh — không nhận thưởng.');
      if (win && c.ro !== 'admin' && ((m.n | 0) < 2 || (m.w | 0) < 5)) throw new E('bad', 'Raid cần ít nhất 2 người và phải vượt đủ 5 màn.');   // một người không thể thắng (admin được thử một mình)
      if (now - pg.ct < (win ? AR_RAID_MIN : 20) * 1000) throw new E('fast', 'Nhận thưởng quá nhanh — thử lại sau ít giây.');
      const lv0 = arLv(pg.xp), had = pg.rf.includes(el); let gain = 0, newF = 0;
      if (win) { gain = had ? Math.round(AR_RAID_XP * .5) : AR_RAID_XP; if (pe === el && !had) { pg.rf.push(el); newF = 1; } }
      else gain = Math.round(AR_RAID_XP * .03 * Math.min(4, Math.max(0, m.w | 0)));
      pg.xp = Math.min(1e8, pg.xp + gain); pg.ct = now; acc.pg = pg; await this.saveAcc(acc);
      extra = { gain, newF, el, lv0, lv1: arLv(pg.xp), win, had: had ? 1 : 0, same: pe === el ? 1 : 0 };
      this.dcCoop('r', acc, { el, win, secs: Math.round(+m.s || 0), waves: Math.min(5, m.w | 0), n: m.n | 0 }, extra);
    } else if (k === 'buy') {                                    // mua một món trong cửa hàng bằng xu (CHỦ WEB: không bị trừ xu · admin tạm thời trả xu như người thường)
      const id = String(m.id || ''), it = shopIt(id), adm = c.ro === 'admin', own = !!c.own;
      if (!it) throw new E('bad', 'Món này không có trong cửa hàng');
      if (shOf(acc).includes(id)) throw new E('have', 'Bạn đã sở hữu món này rồi');
      if (it.adm && !adm) throw new E('perm', 'Món này chỉ bán cho admin');
      const co = coOf(acc, false);
      if (!own && co < it.p) throw new E('coin', 'Không đủ xu — cần ' + it.p + ' xu, bạn đang có ' + co + ' xu.');
      if (!own) acc.co = co - it.p;
      acc.sh = [...shOf(acc), id]; await this.saveAcc(acc);
      if (id === 'spy') for (const o of this.c.values()) if (o.uid === acc.id) this.ident(o, acc);         // vừa mua "Xem + phá phòng chơi" → có quyền ngay, không cần đăng nhập lại
      extra = { id, n: it.n, p: it.p };
    } else if (k === 'equip') {                                  // trang bị 1 kiếm pháp / võ (chỉ 1 món cùng lúc) hoặc gỡ (id = null)
      const id = m.id == null ? null : String(m.id), adm = c.ro === 'admin';
      let slot = m.s === 'pt' ? 'ep' : 'eq';                    // eq = kiếm pháp / võ · ep = pet game 3D (gỡ: id = null kèm s:'pt')
      if (id !== null) {
        const it = shopIt(id); if (!it || (it.k !== 'st' && it.k !== 'pt')) throw new E('bad', 'Không thể trang bị món này');
        if (!shOf(acc).includes(id)) throw new E('nohave', 'Bạn chưa sở hữu món này');
        if (it.adm && !adm) throw new E('perm', 'Chỉ admin mới dùng được món này');
        slot = it.k === 'pt' ? 'ep' : 'eq';
      }
      if ((acc[slot] || null) !== id) { acc[slot] = id; await this.saveAcc(acc); }
      extra = { id, s: slot === 'ep' ? 'pt' : 'st' };
    } else if (k === 'proll') {                                  // QUAY PET (×1 / ×10): máy chủ rút thăm + trừ xu (5 xu / lượt; lượt MIỄN PHÍ từ điểm danh ngày 7 dùng trước; CHỦ WEB không bị trừ)
      const n = m.n === 10 ? 10 : 1, own = !!c.own, pe = petRec(acc), co = coOf(acc, false), free = own ? 0 : Math.min(n, pe.f), pay = (n - free) * PET_ROLL;
      if (!own && co < pay) throw new E('coin', 'Không đủ xu — cần ' + pay + ' xu, bạn đang có ' + co + ' xu.');
      let back = 0, top = null; const res = [];
      for (let i = 0; i < n; i++) {
        const id = (own && !pe.o.cl) ? 'cl' : prand() < PET_SP ? 'cl' : petDraw(pe.y), r = PETS[id].r; pe.n++; pe.y = r === 3 ? 0 : pe.y + 1; const have = pe.o[id];
        if (!have) { pe.o[id] = { l: 1, s: 0 }; res.push({ id, nw: 1 }); }
        else if (have.s < PET_STMAX) { have.s++; res.push({ id, st: have.s }); }
        else { back += PET_DUPE; res.push({ id, rf: PET_DUPE }); }
        if (r === 3) top = id;
      }
      pe.f -= free; if (!pe.q) pe.q = res[0].id;                 // lần đầu có pet → tự mang theo
      acc.pe = pe; if (!own) acc.co = Math.min(CO_MAX, co - pay + back);
      qAdd(acc, 'pg', n); await this.saveAcc(acc);
      extra = { r: res, pay, free, back };
      if (top && this.lim('pa:' + c.id, 3, 10000)) this.petAnnounce(acc.n, top);
    } else if (k === 'pup') {                                    // NÂNG CẤP pet bằng xu: cấp L → L+1 tốn PET_BASE[độ hiếm] × L xu (CHỦ WEB không bị trừ)
      const id = String(m.id || ''), it = petIt(id), pe = petRec(acc), have = it && pe.o[id], own = !!c.own;
      if (!have) throw new E('nohave', 'Bạn chưa có pet này');
      if (have.l >= PET_LVMAX) throw new E('max', 'Pet đã đạt cấp tối đa');
      const cost = PET_BASE[it.r] * have.l, co = coOf(acc, false);
      if (!own && co < cost) throw new E('coin', 'Không đủ xu — cần ' + cost + ' xu, bạn đang có ' + co + ' xu.');
      if (!own) acc.co = co - cost;
      have.l++; acc.pe = pe; qAdd(acc, 'pu', 1); await this.saveAcc(acc);
      extra = { id, l: have.l, cost };
    } else if (k === 'peq') {                                    // mang / cất pet (id = null)
      const id = m.id == null ? null : String(m.id), pe = petRec(acc);
      if (id !== null && !pe.o[id]) throw new E('nohave', 'Bạn chưa có pet này');
      if (pe.q !== id) { pe.q = id; acc.pe = pe; await this.saveAcc(acc); }
      extra = { id };
    } else if (k === 'prev') {                                   // HỒI SINH pet đã chết (miễn phí, làm ở sảnh) — id = 'all' để hồi sinh hết
      const id = String(m.id || ''), pe = petRec(acc);
      if (id === 'all') pe.d = {}; else { if (!pe.o[id]) throw new E('nohave', 'Bạn chưa có pet này'); delete pe.d[id]; }
      acc.pe = pe; await this.saveAcc(acc); extra = { id };
    } else if (k === 'pdie') {                                   // client báo pet đang mang vừa chết trong trận → ghi lại: phải ra sảnh hồi sinh mới dùng tiếp
      const id = String(m.id || ''), pe = petRec(acc);
      if (!pe.o[id] || pe.q !== id) throw new E('bad', 'Yêu cầu không hợp lệ');
      if (!pe.d[id]) { pe.d[id] = 1; acc.pe = pe; await this.saveAcc(acc); }
      extra = { id };
    } else if (k === 'dcheck') {                                 // ĐIỂM DANH hằng ngày (giờ Việt Nam): quà tăng dần 7 ngày; ngày 7 tặng thêm lượt quay pet miễn phí
      const now = Date.now(), d = dlOf(acc, now), own = !!c.own;
      if (d.t) throw new E('done', 'Hôm nay bạn đã điểm danh rồi — mai quay lại nhé!');
      const xu = DL_REW[d.nx], tk = d.nx === 6 ? DL_TICKET : 0, pe = petRec(acc);
      acc.dl = { n: dayNo(now), s: d.nx + 1 };
      if (!own) acc.co = Math.min(CO_MAX, coOf(acc, false) + xu);
      if (tk) { pe.f = Math.min(99, pe.f + tk); acc.pe = pe; }
      await this.saveAcc(acc); extra = { xu, tk, s: d.nx + 1 };
    } else if (k === 'qclaim') {                                 // nhận thưởng 1 nhiệm vụ ngày đã hoàn thành
      const now = Date.now(), id = String(m.id || ''), q = qsOf(acc, now), own = !!c.own;
      if (!QT[id] || !qtToday(q.n).includes(id)) throw new E('bad', 'Nhiệm vụ không hợp lệ');
      if (q.c[id]) throw new E('done', 'Bạn đã nhận thưởng nhiệm vụ này rồi');
      if ((q.p[id] | 0) < QT[id].g) throw new E('nope', 'Chưa hoàn thành nhiệm vụ');
      q.c[id] = 1; acc.qs = q; if (!own) acc.co = Math.min(CO_MAX, coOf(acc, false) + QT[id].r);
      await this.saveAcc(acc); extra = { id, xu: QT[id].r };
    } else if (k === 'cas') {                                    // SÒNG BẠC: slots · coin · snail · hl · mn · bj (casino.js) + xổ số chung (lot). Mọi luật & random chạy ở máy chủ.
      if (!this.lim('cas:' + c.id, 45, 60000)) throw new E('rate', 'Chơi quá nhanh — đợi một chút.');
      const own = !!c.own;
      if (m.g === 'lot') extra = await this.lotto(acc, m, own);
      else { extra = casinoAct(acc, m, { E, own, CO_MAX }); if (m.g === 'info') { extra.cfg = CAS_INFO; extra.lot = await this.lotto(acc, { a: 'info' }, own); } }
      await this.saveAcc(acc);
    } else if (k === 'ulist') {                                  // ADMIN / CHỦ WEB: danh sách người chơi đang đăng nhập (+ admin tạm thời đang có hiệu lực + quản lí). Chỉ chủ web thấy email.
      this.needAdm(c); extra = await this.userList(c);
    } else if (k === 'mgset') {                                  // ADMIN / CHỦ WEB: cấp / thu hồi role QUẢN LÍ (xem trận + nền động) cho một tài khoản
      this.needAdm(c);
      if (!this.lim('mg:' + c.id, 30, 60000)) throw new E('rate', 'Thao tác quá nhanh — đợi một chút.');
      const id = String(m.id || ''), on = m.on ? 1 : 0;
      if (!/^[0-9a-f]{18}$/.test(id)) throw new E('bad', 'Yêu cầu không hợp lệ');
      const t = id === acc.id ? acc : await this.getAcc(id); if (!t) throw new E('none', 'Tài khoản này không còn tồn tại');
      if (on && (t.ow || (t.em && this.admins().has(t.em)) || taOn(t, Date.now()))) throw new E('bad', 'Người này đã là admin — không cần role quản lí.');
      if (on) t.mg = { at: Date.now(), by: acc.n }; else delete t.mg;
      await this.saveAcc(t); await this.mgIdx(t, on);
      extra = { id, n: t.n, on }; this.taApply(t);
    } else if (k === 'alist') {                                  // CHỦ WEB (đầy đủ) + QUẢN LÍ (chỉ XEM, đã lược email / tên đăng nhập / Discord / ID): TẤT CẢ tài khoản, cả đang offline
      if (!c.own && !c.mg) throw new E('perm', 'Chỉ chủ web hoặc quản lí mới xem được danh sách tài khoản');
      if (!this.lim('al:' + c.id, 12, 60000)) throw new E('rate', 'Tải danh sách quá nhanh — đợi một chút.');
      extra = await this.allAccts(!c.own);
    } else if (k === 'aedit') {                                  // CHỦ WEB: chỉnh MỌI thông tin game của một tài khoản (kể cả đang offline)
      this.needOwn(c);
      if (!this.lim('ae:' + c.id, 30, 60000)) throw new E('rate', 'Thao tác quá nhanh — đợi một chút.');
      const id = String(m.id || ''), f = m.f && typeof m.f === 'object' ? m.f : null;
      if (!/^[0-9a-f]{18}$/.test(id) || !f) throw new E('bad', 'Yêu cầu không hợp lệ');
      const t = id === acc.id ? acc : await this.getAcc(id); if (!t) throw new E('none', 'Tài khoản này không còn tồn tại');
      const now = Date.now(), tAdm = !!(t.ow || (t.em && this.admins().has(t.em))) || taOn(t, now), pg = { ...(t.pg && typeof t.pg === 'object' ? t.pg : {}) };
      const int = (v, lo, hi, nm) => { v = +v; if (!Number.isInteger(v) || v < lo || v > hi) throw new E('bad', nm + ' phải là số nguyên từ ' + lo + ' đến ' + hi); return v; };
      if (f.n != null) { const n = cleanName(f.n); if (!n) throw new E('bad', 'Tên không được để trống'); t.n = n; }
      if (f.lv != null) { const lv = int(f.lv, 1, AR_LVMAX, 'Cấp độ'); if (lv !== arLv(pg.xp)) pg.xp = arTotal(lv); }
      if (f.sg != null) pg.sg = int(f.sg, 0, AR_NST, 'Màn cốt truyện đã qua');
      if (f.rf != null) { if (f.rf === 'all') pg.rf = [...AR_RAID]; else if (f.rf === 'none') pg.rf = []; else if (Array.isArray(f.rf)) pg.rf = AR_RAID.filter(e => f.rf.includes(e)); else throw new E('bad', 'Chiêu F không hợp lệ'); }
      if (f.al != null) {
        if (typeof f.al !== 'object') throw new E('bad', 'Điểm kỹ năng không hợp lệ'); const al = {}; let sum = 0;
        for (const q of AR_STATS) { al[q] = int(f.al[q] || 0, 0, tAdm ? AR_ADMAX : AR_CAP, 'Điểm ' + q.toUpperCase()); sum += al[q]; }
        const mx = AR_PTS * (arLv(pg.xp) - 1); if (!tAdm && sum > mx) throw new E('bad', 'Tổng điểm kỹ năng (' + sum + ') vượt số điểm của cấp độ này (' + mx + ')');
        pg.al = al;
      }
      if (f.co != null) t.co = int(f.co, 0, CO_MAX, 'Xu');
      if (f.kb != null) t.kb = int(f.kb, 0, 1e9, 'KB');
      if (f.sh != null) { if (!Array.isArray(f.sh)) throw new E('bad', 'Danh sách đồ đã mua không hợp lệ'); t.sh = f.sh.filter((x, i, ar) => shopIt(x) && ar.indexOf(x) === i); if (t.eq && !t.sh.includes(t.eq)) t.eq = null; }
      if (f.eq !== undefined) { if (f.eq === null || f.eq === '') t.eq = null; else if (shopIt(f.eq) && shOf(t).includes(f.eq)) t.eq = f.eq; else throw new E('bad', 'Món đang trang bị phải nằm trong đồ đã mua'); }
      if (f.rk != null) { if (typeof f.rk !== 'object') throw new E('bad', 'Xếp hạng không hợp lệ'); for (const g of ['a', 'f']) if (f.rk[g] != null) { const rr = rkRec(t, g, false); rr.s = int(f.rk[g], 0, 200, 'Số sao'); rr.b = Math.max(rr.b, rr.s); rr.st = 0; t.rk = { ...(t.rk || {}), [g]: rr }; } }
      t.pg = pg; await this.saveAcc(t); this.taApply(t);           // áp ngay lên mọi kết nối đang đăng nhập tài khoản đó
      extra = this.acctRow(t, now, [...this.c.values()].filter(o => o.uid === t.id).length);
    } else if (k === 'apw') {                                    // CHỦ WEB: ĐẶT LẠI mật khẩu cho một tài khoản (mật khẩu cũ không xem được — chỉ có bản băm một chiều)
      this.needOwn(c);
      if (!this.lim('apw:' + c.id, 10, 60000)) throw new E('rate', 'Thao tác quá nhanh — đợi một chút.');
      const id = String(m.id || ''), pw = String(m.pw ?? '');
      if (!/^[0-9a-f]{18}$/.test(id)) throw new E('bad', 'Yêu cầu không hợp lệ');
      if (pw.length < 6 || pw.length > 72) throw new E('pw', 'Mật khẩu mới từ 6 đến 72 ký tự');
      if (id === acc.id) throw new E('bad', 'Tài khoản của bạn: đổi mật khẩu ở phần tài khoản của mình.');
      const t = await this.getAcc(id); if (!t) throw new E('none', 'Tài khoản này không còn tồn tại');
      if (t.ow || (t.em && this.admins().has(t.em))) throw new E('bad', 'Không đặt lại mật khẩu của chủ web ở đây.');
      if (!t.un) throw new E('bad', 'Tài khoản này chỉ đăng nhập bằng Google/Discord nên không có mật khẩu để đặt lại.');
      const salt = rand(16); t.h = await pbk(pw, salt, PBKDF2_IT); t.s = b64u(salt); t.it = PBKDF2_IT; t.tv = (t.tv | 0) + 1;      // tv tăng → mọi phiên cũ của người này hết hiệu lực
      await this.saveAcc(t);
      for (const o of [...this.c.values()]) if (o.uid === t.id) { this.rkDrop(o); o.uid = null; o.via = null; this.ident(o, null); this.tx(o, { t: 'au', ok: 1, k: 'out' }); }
      extra = { id, n: t.n };
    } else if (k === 'tgrant' || k === 'trevoke') {              // CHỦ WEB: cấp / thu hồi admin tạm thời cho một tài khoản
      this.needOwn(c);
      if (!this.lim('tg:' + c.id, 30, 60000)) throw new E('rate', 'Thao tác quá nhanh — đợi một chút.');
      const id = String(m.id || ''), dk = String(m.d || '');
      if (!/^[0-9a-f]{18}$/.test(id) || (k === 'tgrant' && !Object.prototype.hasOwnProperty.call(TA_DUR, dk))) throw new E('bad', 'Yêu cầu không hợp lệ');
      if (id === acc.id) throw new E('bad', 'Bạn là chủ web rồi, không cần cấp.');
      const t = await this.getAcc(id); if (!t) throw new E('none', 'Tài khoản này không còn tồn tại');
      if (k === 'tgrant') {
        if (t.em && this.admins().has(t.em)) throw new E('bad', 'Người này đã là admin vĩnh viễn (email chủ web).');
        const now = Date.now(); t.ta = { e: TA_DUR[dk] ? now + TA_DUR[dk] : 0, at: now, by: acc.n, d: dk };
        await this.saveAcc(t); await this.taIdx(t, true);
        extra = { id, n: t.n, d: dk, lb: TA_LAB[dk], e: t.ta.e, k: 'grant' };
      } else {
        const had = !!t.ta; delete t.ta; if (had) await this.saveAcc(t); await this.taIdx(t, false);
        extra = { id, n: t.n, k: 'revoke', had: had ? 1 : 0 };
      }
      this.taApply(t);                                            // áp ngay lên mọi kết nối đang đăng nhập tài khoản đó
    } else if (k === 'pedit') {                                  // CHỦ WEB: chỉnh CẤP ĐỘ (lv) và/hoặc CHIÊU F đã mở (rf) của một người chơi đã đăng nhập — giữ nguyên điểm kỹ năng và tiến độ màn
      this.needOwn(c);                                            // (giới hạn tốc độ chung của acct: 20 lần / phút / kết nối)
      const id = String(m.id || ''); if (!/^[0-9a-f]{18}$/.test(id)) throw new E('bad', 'Yêu cầu không hợp lệ');
      if (m.lv == null && m.rf == null) throw new E('bad', 'Không có gì để chỉnh');
      const t = id === acc.id ? acc : await this.getAcc(id); if (!t) throw new E('none', 'Tài khoản này không còn tồn tại');
      const pg = { ...(t.pg && typeof t.pg === 'object' ? t.pg : {}) }, lv0 = arLv(pg.xp);
      if (m.lv != null) {
        if (!Number.isInteger(m.lv) || m.lv < 1 || m.lv > AR_LVMAX) throw new E('bad', 'Cấp độ phải là số nguyên từ 1 đến ' + AR_LVMAX);
        if (m.lv !== lv0) pg.xp = arTotal(m.lv);                  // cùng cấp thì giữ nguyên XP lẻ
      }
      if (m.rf != null) {
        if (m.rf === 'all') pg.rf = [...AR_RAID]; else if (m.rf === 'none') pg.rf = [];
        else if (Array.isArray(m.rf)) pg.rf = AR_RAID.filter(e => m.rf.includes(e));
        else throw new E('bad', 'Yêu cầu không hợp lệ');
      }
      t.pg = pg; await this.saveAcc(t);
      const pub = arPub(t, false);
      extra = { id: t.id, n: t.n, lv: arLv(pub.xp), xp: pub.xp, rf: pub.rf };
      if (t !== acc) for (const o of this.c.values()) if (o.uid === t.id) this.tx(o, { t: 'ac', ok: 1, k: 'sync', me: this.meOf(o, t), note: '👑 Chủ web vừa chỉnh cấp độ / chiêu F của bạn' });      // người bị chỉnh thấy ngay
    } else if (k === 'dev') {                                    // công cụ thử nghiệm: CHỈ chủ web (admin đăng nhập Google)
      if (c.ro !== 'admin') throw new E('perm', 'Chỉ chủ web mới dùng được công cụ này');
      const pg = arPg(acc, true), d = m.d && typeof m.d === 'object' ? m.d : {};
      if (d.lv != null) pg.xp = arTotal(Math.max(1, Math.min(AR_LVMAX, d.lv | 0)));
      if (d.xp != null) pg.xp = Math.max(0, Math.min(1e7, Number(d.xp) | 0));
      if (d.sg != null) pg.sg = Math.max(0, Math.min(AR_NST, d.sg | 0));
      if (d.rf === 'all') pg.rf = [...AR_RAID]; else if (d.rf === 'none') pg.rf = [];
      if (d.reset) pg.al = { hp: 0, sw: 0, mp: 0, el: 0 };
      if ((d.rk || d.rkreset) && !c.own) throw new E('perm', 'Chỉ chủ web thật mới chỉnh được xếp hạng');
      if (d.rk && typeof d.rk === 'object') {                    // đặt số sao xếp hạng để thử (g: 'a' | 'f', s: tổng số sao)
        const g = d.rk.g === 'f' ? 'f' : 'a', r = rkRec(acc, g); r.s = Math.max(0, Math.min(200, d.rk.s | 0)); r.b = Math.max(r.b, r.s); r.st = 0;
        acc.rk = { ...(acc.rk || {}), [g]: r };
      }
      if (d.rkreset) acc.rk = null;
      acc.pg = pg; await this.saveAcc(acc);
    } else if (k === 'annset' || k === 'annreset') {             // ADMIN (kể cả admin tạm thời): soạn / đăng / tắt / khôi phục thông báo khi vào web
      if (c.ro !== 'admin') throw new E('perm', 'Chỉ admin mới soạn được thông báo');
      if (!this.lim('an:' + c.id, 12, 60000)) throw new E('rate', 'Thao tác quá nhanh — đợi một chút.');
      await this.annGet();
      if (k === 'annset') {
        const t = cleanText(m.ti ?? '').slice(0, ANN_T), x = cleanMulti(m.x).slice(0, ANN_X);          // m.ti = tiêu đề (m.t là loại tin nhắn nên không dùng được)
        if (!t && !x) throw new E('bad', 'Hãy nhập tiêu đề hoặc nội dung thông báo');
        this.ann = { v: String(Date.now()), on: m.on ? 1 : 0, t, x, by: acc.n, at: Date.now() };
        await this.st.put('cfg:ann', this.ann);
      } else { this.ann = null; await this.st.del('cfg:ann'); }
      const pub = this.annPub(); extra = { a: pub };
      for (const o of this.c.values()) this.tx(o, { t: 'an', a: pub, ch: 1 });          // mọi người đang online nhận ngay
    } else if (k === 'dclink') {                                 // lấy mã liên kết Discord: gõ /link <mã> ở server Discord (sống 10 phút, dùng 1 lần)
      const now = Date.now(); for (const [cd, v] of this.lc) if (v.exp < now || v.uid === acc.id) this.lc.delete(cd);
      if (this.lc.size > 500) this.lc.clear();
      const al = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', rb = rand(8); let code = ''; for (let i = 0; i < 8; i++) code += al[rb[i] % al.length];
      this.lc.set(code, { uid: acc.id, exp: now + 600000 }); extra = { code, exp: now + 600000, on: this.env.DISCORD_PUBLIC_KEY ? 1 : 0 };
    } else if (k === 'dcun') {                                   // hủy liên kết Discord từ phía web
      if (acc.dc) { const did = acc.dc.id; delete acc.dc; await this.saveAcc(acc); await this.st.del('d:' + did).catch(() => { }); }
    } else if (k === 'bank') {                                   // NGÂN HÀNG KB (bank.js): thông tin ví · tạo đơn nạp · gửi bằng chứng · đổi xu · mua role · (chủ web) duyệt đơn, cài Zalo Pay
      extra = await bankAct(this.bankCtx(c, acc), m);
    } else throw new E('bad', 'Yêu cầu không hợp lệ');
    // đồng bộ mọi tab/thiết bị đang đăng nhập cùng tài khoản
    for (const o of this.c.values()) if (o.uid === acc.id) { o.p.n = acc.n; if (acc.sk) o.p.sk = acc.sk; else delete o.p.sk; this.rkPres(o, acc); if (o !== c) this.tx(o, { t: 'ac', ok: 1, k: 'sync', me: this.meOf(o, acc) }); }
    this.push();
    this.tx(c, { t: 'ac', ok: 1, k, tok, me: this.meOf(c, acc), x: extra });
  }

  /* ------------------------------------------------------------ admin tạm thời (chủ web cấp) ------------------------------------------------------------ */
  bankCtx(c, acc) {                                              // cầu nối giữa bank.js (thuần logic) và Hub: kho, khóa, đồng bộ client, áp role
    const now = Date.now();
    return {
      st: this.st, acc, uid: acc.id, own: !!c.own, now, E, coMax: CO_MAX,
      lim: (k, n, ms) => this.lim(k, n, ms), getAcc: id => this.getAcc(id), saveAcc: a => this.saveAcc(a),
      lock: k => (this.busy.has(k) ? false : (this.busy.add(k), true)), unlock: k => { this.busy.delete(k); },
      sync: (a, note) => this.syncMe(a, note),
      notifyOwner: note => { for (const o of this.c.values()) if (o.own) this.tx(o, { t: 'ac', ok: 1, k: 'bnote', note }); },
      role: async (a, id, def) => {                              // áp role mua bằng KB lên tài khoản (CHƯA lưu — bank.js lưu sau khi trừ KB)
        const perm = !!(a.ow || (a.em && this.admins().has(a.em)));
        if (perm) throw new E('bad', 'Bạn là chủ web / admin vĩnh viễn rồi — không cần mua role.');
        if (id === 'mg') {
          if (taOn(a, now)) throw new E('bad', 'Bạn đang là admin — không cần role quản lí.');
          if (a.mg) throw new E('have', 'Bạn đã có role Quản lí rồi.');
          a.mg = { at: now, by: 'Cửa hàng KB' }; return 'Đã mở role Quản lí';
        }
        if (a.ta && !a.ta.e) throw new E('bad', 'Bạn đang có admin vô hạn do chủ web cấp — không cần mua.');
        const base = a.ta && a.ta.e > now ? a.ta.e : now;           // đang có admin tạm → gia hạn nối tiếp
        a.ta = { e: base + def.days * 864e5, at: (a.ta && a.ta.at) || now, by: 'Cửa hàng KB', d: 'kb' };
        return 'Admin đến ' + new Date(a.ta.e + VN_OFF).toISOString().slice(0, 10);
      },
      roleDone: async (a, id) => { if (id === 'mg') await this.mgIdx(a, true); else await this.taIdx(a, true); this.taApply(a); },
    };
  }
  needAdm(c) { if (!c.adm) throw new E('perm', 'Chỉ admin / chủ web mới dùng được chức năng này'); }
  async mgIdx(a, on) {                                           // chỉ mục quản lí { accId: {n, at, by} } — để thu hồi được cả khi họ offline
    const idx = (await this.st.get('mg:idx')) || {};
    if (!a) return idx;                                           // gọi không tham số = chỉ ĐỌC chỉ mục (userList) — trước đây đọc a.id nên văng TypeError → "Có lỗi xảy ra"
    if (on) idx[a.id] = { n: a.n, at: a.mg.at, by: a.mg.by }; else if (idx[a.id]) delete idx[a.id]; else return idx; await this.st.put('mg:idx', idx); return idx;
  }
  needOwn(c) { if (!c.own) throw new E('perm', 'Chỉ chủ web mới dùng được chức năng này'); }
  // chỉ mục admin tạm thời { accId: {n, e, at, by, d} } — để chủ thấy / thu hồi được cả khi họ đang offline
  async taIdx(a, on) {
    const idx = (await this.st.get('ta:idx')) || {};
    if (a) { if (on) idx[a.id] = { n: a.n, e: tms(a.ta.e), at: a.ta.at, by: a.ta.by, d: a.ta.d }; else if (idx[a.id]) delete idx[a.id]; else return idx; await this.st.put('ta:idx', idx); }
    return idx;
  }
  // gán lại role cho mọi kết nối của tài khoản (sau khi cấp / thu hồi / hết hạn) và báo cho client
  taApply(acc) {
    for (const o of this.c.values()) if (o.uid === acc.id) { this.ident(o, acc); this.tx(o, { t: 'ac', ok: 1, k: 'sync', me: this.meOf(o, acc) }); }
    this.push();
  }
  armTa() { if (!this.tt) this.tt = setInterval(() => { this.taSweep().catch(e => console.error('ta', e && e.stack || e)); }, 15000); }
  async taSweep() {
    const now = Date.now(), ids = new Set();
    for (const c of this.c.values()) if (c.te && now >= c.te && c.uid) ids.add(c.uid);
    for (const id of ids) {
      const acc = await this.getAcc(id); if (!acc) continue;
      if (acc.ta && acc.ta.e && acc.ta.e <= now) { delete acc.ta; await this.saveAcc(acc); await this.taIdx(acc, false); }
      this.taApply(acc);
    }
    if (![...this.c.values()].some(c => c.te)) { clearInterval(this.tt); this.tt = 0; }
  }
  acctRow(a, now, on) {                                          // 1 dòng tài khoản cho bảng của chủ web (đầy đủ để chỉnh sửa)
    const perm = !!(a.ow || (a.em && this.admins().has(a.em))), pg = arPub(a, perm || taOn(a, now));
    return { a: a.id, n: a.n, un: a.un || null, em: a.em || null, ro: perm ? 'owner' : taOn(a, now) ? 'tmp' : a.mg ? 'mgr' : 'member', mg: a.mg ? 1 : 0, lv: arLv(pg.xp), xp: pg.xp, sg: pg.sg, al: pg.al, rf: pg.rf, xu: coOf(a, false), sh: shOf(a), eq: eqOf(a, true), rk: { a: rkRec(a, 'a', false).s, f: rkRec(a, 'f', false).s }, c: a.c || 0, ls: a.ls || 0, on: on || 0, pw: a.h ? 1 : 0, it: a.it | 0, g: a.gs ? 1 : 0, dc: a.dc ? (a.dc.n || a.dc.id) : null, ta: a.ta ? { e: tms(a.ta.e), by: a.ta.by || null } : null };
  }
  async allAccts(ro) {                                           // ro = true: bản CHỈ XEM cho quản lí — bỏ thông tin nhạy cảm (email, tên đăng nhập, Discord, ID, trạng thái mật khẩu)
    const now = Date.now(), keys = await this.st.list('a:', 600), on = new Map(), out = [];
    for (const o of this.c.values()) if (o.uid) on.set(o.uid, (on.get(o.uid) || 0) + 1);
    for (let i = 0; i < keys.length; i += 25) await Promise.all(keys.slice(i, i + 25).map(async k => { const a = await this.st.get(k); if (a && a.id) { const r = this.acctRow(a, now, on.get(a.id)); if (ro) Object.assign(r, { a: '', un: null, em: null, dc: null, pw: 0, it: 0, g: 0 }); out.push(r); } }));
    out.sort((x, y) => (!!y.on - !!x.on) || (y.ls - x.ls) || String(x.n).localeCompare(String(y.n)));
    return { ro: ro ? 1 : 0, l: out, total: keys.length, now, lvmax: AR_LVMAX, nst: AR_NST, cap: AR_CAP, pts: AR_PTS, shop: Object.fromEntries(Object.entries(SHOP).map(([k, v]) => [k, v.n])), raid: AR_RAID, coMax: CO_MAX };
  }
  async userList(me) {
    const now = Date.now(), by = new Map(); let guests = 0;
    for (const o of this.c.values()) { if (!o.uid) { guests++; continue; } (by.get(o.uid) || by.set(o.uid, []).get(o.uid)).push(o); }
    const rows = (await Promise.all([...by].map(async ([uid, cs]) => {
      const acc = await this.getAcc(uid); if (!acc) return null;
      const o = cs.slice().sort((x, y) => y.at - x.at)[0], rm = [...cs.flatMap(x => [...x.rooms])][0], s = rm && this.r.get(rm), pg = arPub(acc, o.ro === 'admin');
      return { a: uid, n: acc.n, un: acc.un || null, em: me.own ? (acc.em || null) : null, mg: o.mg ? 1 : 0, ro: o.ro, ow: o.own ? 1 : 0, ta: o.tmp ? { e: tms(o.te), by: acc.ta && acc.ta.by || null } : null, lv: arLv(pg.xp), xp: pg.xp, rf: pg.rf, st: String(o.p.st || 'l').slice(0, 1), gm: s ? s.g : null, nc: cs.length, via: o.via, at: Math.min(...cs.map(x => x.at)), me: uid === me.uid ? 1 : 0 };
    }))).filter(Boolean).sort((x, y) => (y.ow - x.ow) || ((y.ro === 'admin') - (x.ro === 'admin')) || String(x.n).localeCompare(String(y.n)));
    // admin tạm thời còn hiệu lực nhưng đang OFFLINE
    const idx = await this.taIdx(), on = new Set(rows.map(r => r.a)), off = []; let dirty = false;
    for (const id in idx) { const t = idx[id]; if (t.e && t.e <= now) { delete idx[id]; dirty = true; continue; } if (!on.has(id)) off.push({ a: id, n: t.n, e: tms(t.e), by: t.by || null, d: t.d || null }); }
    if (dirty) await this.st.put('ta:idx', idx).catch(() => { });
    const mi = await this.mgIdx(), mo = []; for (const id in mi) if (!on.has(id)) mo.push({ a: id, n: mi[id].n, by: mi[id].by || null });
    return { l: rows, ti: off, mo, gu: guests, n: this.c.size, now, own: me.own ? 1 : 0 };
  }

  /* ------------------------------------------------------------ XẾP HẠNG: máy chủ tự suy ra kết quả ------------------------------------------------------------ */
  // Phòng xếp hạng có s.rk = 'a' | 'f' và s.rm = bản ghi trận đang chạy. Kết quả do MÁY CHỦ tính từ các tin trong phòng — client không "báo thắng / thua":
  //  • 'a' Đấu trường 2D (1 đấu 1): cờ còn sống 'a' trong tin 'st' của từng người · cả hai cùng gục = hòa (không tính)
  //  • 'f' FF Nhái (1v1 / 2v2): đội hình lấy từ tin 'go' của chủ phòng (máy chủ kiểm tra) · điểm đếm từ tin 'kl' (nạn nhân tự báo mình bị hạ) · đội nào đủ số mạng trước thắng
  //  • rời phòng / mất kết nối giữa trận = thua · trận quá ngắn, hòa, lặp lại đội hình quá nhiều, số liệu không khớp, có người rời trước khi bắt đầu = KHÔNG TÍNH
  // rm = { g, st:'pick'|'live'|'done', t0, t1 (lúc vào đánh thật), ref (chủ phòng / trọng tài), ord (thứ tự người chơi), u (id→tài khoản), n (id→tên), q (id→giờ rời), bad (lý do không tính), … }
  rkRef(s) {                                                    // chủ phòng (trọng tài) hiện tại — giống quy tắc chuyển chủ phòng bên client
    const rm = s.rm;
    if (rm) { for (const o of s) if (o.id === rm.ref) return o; return null; }
    for (const o of s) return o;
    return null;
  }
  rkDrop(c) { for (const r of [...c.rooms]) { const s = this.r.get(r); if (s && s.rk) this.leave(c, r); } }     // đăng xuất / đổi tài khoản → rời mọi phòng xếp hạng (tính như rời trận)
  rkWatch(c, s, rid, d) {                                       // true = chuyển tiếp tin này cho cả phòng · false = chặn
    const t = d.t, host = this.rkRef(s) === c;
    if (t === 'ox') return false;                               // kỹ năng riêng của Owner (FF Nhái): tắt trong xếp hạng, kể cả chủ web
    if (s.rk === 'a') {
      if (t === 'go') return host && this.rkGoA(c, s, rid, d);
      if (t === 'ro') return host;
      if (t === 'ys') { const rm = s.rm, sid = String(d.s || '').split('.')[0]; return !!(rm && rm.es && sid && rm.es[c.id] === sid && this.lim('ys:' + c.id, 40, 1000)); }      // kỹ năng kiếm pháp: phải đúng món đã trang bị lúc vào trận
      if (t === 'st') this.rkStA(c, s, rid, d);
      else if (t === 'ht') {                                    // sát thương bị kẹp ở mức hợp lý + giới hạn tốc độ (chống gửi hàng loạt / số khổng lồ)
        if (!this.lim('ht:' + c.id, 60, 1000)) return false;
        if ('d' in d) { const v = +d.d; d.d = Number.isFinite(v) ? Math.max(0, Math.min(160, v)) : 0; }
        if ('p' in d) { const v = +d.p; d.p = Number.isFinite(v) ? Math.max(0, Math.min(.55, v)) : 0; }
      }
      else if (t === 'ls') {                                    // Nichirin hút máu: nạn nhân báo lượng sát thương thật cho kẻ đánh — kẹp số + giới hạn tốc độ
        if (!this.lim('ls:' + c.id, 12, 1000)) return false;
        const v = +d.d; d.d = Number.isFinite(v) ? Math.max(0, Math.min(400, v)) : 0;
      }
      return true;
    }
    if (t === 'go') return host && this.rkGoF(c, s, rid, d);
    if (t === 'ro' || t === 'sc') return host;
    if (t === 'bg') { if (!host) return false; this.rkBgF(s); return true; }
    if (t === 'kl') { this.rkKl(c, s, rid, d); return true; }
    if (t === 'fe') { if (!host) return false; this.rkFe(c, s, rid); return true; }
    return true;
  }
  // ---- Đấu trường 2D ----
  rkGoA(c, s, rid, d) {
    const rm = s.rm; if (rm && rm.st !== 'done') return false;               // đang có trận → không nhận lệnh bắt đầu mới
    const mem = [...s], ids = Array.isArray(d.pl) ? d.pl.map(a => Array.isArray(a) ? String(a[0]) : '') : [], u = {}, n = {}, al = {}, ad = {}, ow = {}, es = {};
    let bad = '';
    if (mem.length !== 2 || ids.length !== 2 || ids[0] === ids[1] || !ids.every(i => mem.some(o => o.id === i)) || (d.md | 0) !== 0) bad = 'rules';       // chỉ 1 đấu 1, chế độ PvP
    for (const o of mem) { u[o.id] = o.uid || ''; n[o.id] = String(o.p.n || '?'); al[o.id] = 1; ad[o.id] = o.ro === 'admin' ? 1 : 0; ow[o.id] = o.own ? 1 : 0; es[o.id] = String(o.p.es || ''); if (!o.uid) bad = 'rules'; }
    if (new Set(Object.values(u)).size !== mem.length) bad = 'rules';        // hai tab cùng một tài khoản đấu với nhau
    s.rm = { g: 'a', st: 'pick', t0: Date.now(), t1: 0, td: 0, ref: c.id, ord: mem.map(o => o.id), u, n, al, ad, ow, es, seen: {}, q: {}, tm: 0, bad };
    if (bad) for (const o of mem) this.tx(o, { t: 'rr', r: rid, g: 'a', ok: 0, why: bad, pre: 1 });
    return true;
  }
  rkStA(c, s, rid, d) {                                          // theo dõi cờ còn sống ('a') trong tin trạng thái của từng người
    const rm = s.rm; if (!rm || rm.g !== 'a' || rm.st === 'done' || rm.u[c.id] === undefined || rm.u[c.id] !== c.uid) return;
    const now = Date.now(); if (now - rm.t0 < 800 || rm.al[c.id] === 0) return;     // tin trạng thái còn sót của trận trước · đã gục thì không "sống lại"
    if (rm.st === 'pick') { rm.seen[c.id] = 1; if (Object.keys(rm.u).every(i => rm.seen[i])) { rm.st = 'live'; rm.t1 = now; } }
    if (rm.st !== 'live') return;
    if (d.a === 0 || d.a === false) {
      rm.al[c.id] = 0; if (!rm.td) rm.td = now;
      if (!rm.tm) rm.tm = setTimeout(() => { rm.tm = 0; try { this.rkSettleA(s, rid, ''); } catch (e) { console.error('rk', e && e.stack || e); } }, 700);        // chờ 0,7 giây: cả hai cùng gục = hòa
    }
  }
  rkSettleA(s, rid, leaver) {
    const rm = s.rm; if (!rm || rm.g !== 'a' || rm.st !== 'live') return;
    const ids = Object.keys(rm.u), alive = ids.filter(i => rm.al[i] !== 0), now = Date.now(), long = (rm.td || now) - rm.t1 >= RK_MIN.a * 1000, out = {};
    let why = '';
    if (alive.length === 1) { for (const i of ids) out[i] = long ? (i === alive[0] ? 'w' : 'l') : 'x'; if (!long) why = 'short'; }
    else if (!alive.length) { for (const i of ids) out[i] = 'x'; why = 'draw'; }
    else if (leaver) { for (const i of ids) out[i] = i === leaver ? 'l' : (long ? 'w' : 'x'); if (!long) why = 'short'; }        // cả hai còn sống mà có người bỏ đi → người bỏ thua
    else return;
    this.rkFinish(s, rid, out, why);
  }
  // ---- FF Nhái ----
  rkGoF(c, s, rid, d) {
    const rm = s.rm; if (rm && rm.st !== 'done') return false;               // đang có trận → không nhận lệnh bắt đầu mới (kể cả lệnh ép x)
    const mem = [...s], pl = Array.isArray(d.pl) ? d.pl : [], tm = {}, u = {}, n = {}, ad = {}, ow = {}, ord = [], cnt = [0, 0];
    let bad = d.bm >= 0 ? 'rules' : '';                                       // chế độ Boss không phải xếp hạng
    for (const a of pl) {
      const id = Array.isArray(a) ? String(a[0]) : '', o = mem.find(x => x.id === id), t = Array.isArray(a) && a[2] === 1 ? 1 : 0;
      if (!o || tm[id] !== undefined) { bad = 'rules'; continue; }
      tm[id] = t; u[id] = o.uid || ''; n[id] = String(o.p.n || '?'); ad[id] = o.ro === 'admin' ? 1 : 0; ow[id] = o.own ? 1 : 0; ord.push(id); cnt[t]++; if (!o.uid) bad = 'rules';
    }
    if (ord.length !== mem.length || (ord.length !== 2 && ord.length !== 4) || cnt[0] !== cnt[1] || new Set(Object.values(u)).size !== ord.length) bad = 'rules';      // chỉ 1v1 hoặc 2v2, chia đều, mỗi tài khoản một người
    s.rm = { g: 'f', st: 'pick', t0: Date.now(), t1: 0, ref: c.id, ord, u, n, ad, ow, tm, sc: [0, 0], lim: Math.max(5, Math.min(30, d.lim | 0 || 10)), q: {}, kt: {}, bad };
    if (bad) for (const o of mem) this.tx(o, { t: 'rr', r: rid, g: 'f', ok: 0, why: bad, pre: 1 });
    return true;
  }
  rkBgF(s) { const rm = s.rm; if (rm && rm.g === 'f' && rm.st === 'pick') { rm.st = 'live'; rm.t1 = Date.now(); } }
  rkKl(c, s, rid, d) {                                           // nạn nhân tự báo mình bị hạ ('kl') → máy chủ cộng điểm cho đội của người hạ
    const rm = s.rm; if (!rm || rm.g !== 'f' || rm.st !== 'live') return;
    const v = c.id, k = typeof d.k === 'string' ? d.k : '', now = Date.now();
    if (String(d.v) !== v || rm.tm[v] === undefined || !k || k === v || rm.tm[k] === undefined || rm.tm[k] === rm.tm[v]) return;      // phải đúng người bị hạ báo · người hạ là đối thủ
    if (rm.kt[v] && now - rm.kt[v] < RK_KL) return;               // một lần bị hạ không đếm hai lần (giống phía client)
    rm.kt[v] = now;
    if (now - rm.t1 < RK_CD) return;                              // còn đang đếm ngược
    const t = rm.tm[k]; rm.sc[t]++;
    if (rm.sc[t] >= rm.lim) this.rkEndF(s, rid, t);
  }
  rkEndF(s, rid, wt) {                                           // đội wt thắng (đủ mạng, hoặc đội kia đã rời hết)
    const rm = s.rm; if (!rm || rm.g !== 'f' || rm.st !== 'live') return;
    const long = Date.now() - rm.t1 >= RK_MIN.f * 1000, out = {};
    for (const i of rm.ord) out[i] = rm.q[i] ? 'l' : long ? (rm.tm[i] === wt ? 'w' : 'l') : 'x';          // ai đã rời giữa trận luôn thua
    this.rkFinish(s, rid, out, long ? '' : 'short');
  }
  rkFe(c, s, rid) {                                              // trọng tài báo kết thúc. Bình thường máy chủ đã tự kết thúc trước (đủ mạng / hết người) → ở đây chỉ chuyển tiếp
    const rm = s.rm; if (!rm || rm.g !== 'f' || rm.st === 'done') return;
    if (rm.st === 'live') { const out = {}; for (const i of rm.ord) out[i] = 'x'; out[c.id] = 'l'; this.rkFinish(s, rid, out, 'mismatch'); }      // kết thúc khi máy chủ chưa thấy đủ mạng → phạt trọng tài (chống hủy trận đang thua)
    else this.rkFinish(s, rid, Object.fromEntries(rm.ord.map(i => [i, 'x'])), 'left');
  }
  // ---- dùng chung ----
  rkLeave(c, s, rid) {                                           // gọi TRƯỚC khi bỏ c khỏi phòng
    const rm = s.rm; if (!rm || rm.u[c.id] === undefined) return;
    if (rm.ref === c.id) { const nx = rm.ord.find(i => i !== c.id && [...s].some(o => o.id === i)); rm.ref = nx || ''; }        // chủ phòng rời → người kế tiếp (theo thứ tự trong 'go') làm trọng tài, giống phía client
    if (rm.st === 'done') return;
    rm.q[c.id] = Date.now();
    if (rm.g === 'a') {
      if (rm.st === 'live') this.rkSettleA(s, rid, c.id);
      else this.rkFinish(s, rid, Object.fromEntries(Object.keys(rm.u).map(i => [i, 'x'])), 'left');                         // chưa vào đánh thật → không ai mất / được sao
      return;
    }
    const t = rm.tm[c.id], mates = rm.ord.filter(i => rm.tm[i] === t);
    if (rm.st === 'live') { if (mates.every(i => rm.q[i])) this.rkEndF(s, rid, 1 - t); }
    else { rm.bad = rm.bad || 'left'; if (mates.every(i => rm.q[i])) this.rkFinish(s, rid, Object.fromEntries(rm.ord.map(i => [i, 'x'])), 'left'); }       // có người rời trước khi bắt đầu → trận không tính
  }
  rkFinish(s, rid, out, why) {                                   // chốt trận NGAY (đồng bộ) rồi mới ghi sao (bất đồng bộ)
    const rm = s.rm; if (!rm || rm.st === 'done') return;
    rm.st = 'done'; clearTimeout(rm.tm); rm.tm = 0;
    if (rm.bad) { for (const i in out) out[i] = 'x'; why = rm.bad; }
    this.rkApply(rid, rm, out, why).catch(e => console.error('rk', e && e.stack || e));
  }
  async rkApply(rid, rm, out, why) {
    const g = rm.g, ids = Object.keys(rm.u), now = Date.now();
    if (ids.some(i => out[i] === 'w' || out[i] === 'l')) {          // chống nâng sao qua lại: cùng một đội hình chỉ tính tối đa RK_PAIR trận mỗi giờ
      const key = g + ':' + ids.map(i => rm.u[i]).sort().join('+'), rec = (this.rkp.get(key) || []).filter(t => now - t < 36e5);
      if (rec.length >= RK_PAIR) { for (const i of ids) out[i] = 'x'; why = 'pair'; } else rec.push(now);
      this.rkp.set(key, rec);
      if (this.rkp.size > 400) for (const [k, v] of this.rkp) if (!v.length || now - v[v.length - 1] > 36e5) this.rkp.delete(k);
    }
    const res = {};
    for (const i of ids) {
      const uid = rm.u[i], o = out[i]; let msg = { t: 'rr', r: rid, g, ok: 0, why: why || 'x' }, acc = null, xu = 0;
      if (o === 'w' || o === 'l') {
        try {
          acc = await this.getAcc(uid); if (!acc) throw new Error('no account');
          const adm = !!(rm.ad && rm.ad[i]), own = !!(rm.ow && rm.ow[i]), raw = rkRec(acc, g);
          qAdd(acc, 'rk'); if (o === 'w') qAdd(acc, 'rw');                 // nhiệm vụ ngày (được lưu cùng lần ghi sao / xu bên dưới)
          let r;
          if (adm) {                                                // ADMIN: bậc luôn là CAO NHẤT mặc định → KHÔNG đổi sao (sao thật trong tài khoản giữ nguyên, hết admin thì trở lại như cũ); chỉ ghi số trận thắng / thua
            if (!own) { xu = o === 'w' ? CO_WIN : CO_LOSE; acc.co = Math.min(CO_MAX, coOf(acc, false) + xu); }      // admin tạm thời vẫn kiếm xu như người thường (chủ web có sẵn 1 tỉ nên không cộng)
            acc.rk = { ...(acc.rk || {}), [g]: { ...raw, w: raw.w + (o === 'w' ? 1 : 0), l: raw.l + (o === 'w' ? 0 : 1) } }; await this.saveAcc(acc);
            r = { rec: rkRec(acc, g, true), s0: RK_MAX, s1: RK_MAX, t0: RK_N.length, t1: RK_N.length, d: 0, st: 0, prot: 0 };
          } else {
            r = rkStep(raw, o === 'w'); xu = o === 'w' ? CO_WIN : CO_LOSE;                       // thắng +10 xu · thua +1 xu (ghi cùng lần lưu với sao)
            acc.rk = { ...(acc.rk || {}), [g]: r.rec }; acc.co = Math.min(CO_MAX, coOf(acc, false) + xu); await this.saveAcc(acc);
          }
          msg = { t: 'rr', r: rid, g, ok: 1, w: o === 'w' ? 1 : 0, q: rm.q[i] ? 1 : 0, s0: r.s0, s1: r.s1, t0: r.t0, t1: r.t1, d: r.d, st: r.st, prot: r.prot, rec: r.rec, xu, co: coOf(acc, own) };
          if (adm) msg.adm = 1;
        } catch (e) { console.error('rk', e && e.stack || e); msg = { t: 'rr', r: rid, g, ok: 0, why: 'err' }; acc = null; }
      }
      res[i] = msg; this.rkTell(uid, acc, msg);
    }
    this.dcMatch(rm, out, res, now);
  }
  rkTell(uid, acc, msg) {                                        // báo kết quả cho MỌI kết nối của tài khoản (kể cả người đã rời phòng) + cập nhật bậc công khai
    for (const o of this.c.values()) if (o.uid === uid) { if (acc) this.rkPres(o, acc); this.tx(o, msg); }
    if (acc) this.push();
  }

  /* ------------------------------------------------------------ presence / chat / voice ------------------------------------------------------------ */
  pres(c, p) {
    if (!p || typeof p !== 'object') return;
    const np = { ...c.p };
    for (const k of KEYS) {
      if (!(k in p)) continue; const v = p[k];
      if (v === null) { delete np[k]; continue; }
      if ((k === 'rm' || k === 'pt' || k === 'rq') && !c.uid) continue;        // khách không tạo được phòng riêng / tổ đội / tìm trận xếp hạng
      if (typeof v === 'string' && v.length > 40) continue;
      np[k] = v;
    }
    if ('sk' in p) { const s = p.sk === null ? null : cleanSkin(p.sk); if (s) np.sk = s; else delete np.sk; }
    if ('vr' in p) {                                            // phòng voice: phải là phòng đang ở, hoặc tổ đội của mình
      const v = p.vr;
      if (v === null) delete np.vr; else if (typeof v === 'string' && (c.rooms.has(v) || (np.pt && v === 'pt:' + np.pt))) np.vr = v;
    }
    if (JSON.stringify(np).length < 1900) { c.p = np; this.push(); }
  }
  markDirty() { this.dirty = true; if (!this.ft) this.ft = setTimeout(() => this.flush(), FLUSH_MS); }
  async flush() {
    clearTimeout(this.ft); this.ft = 0; if (!this.dirty) return; this.dirty = false;
    try { await this.st.put('chat:g', this.hist); } catch (e) { this.dirty = true; this.ft = setTimeout(() => this.flush(), 300000); }
  }
  chat(c, m) {
    if (typeof m.x !== 'string' || Date.now() - c.ts < 500) return;
    const x = cleanText(m.x).slice(0, 200); if (!x) return;
    c.ts = Date.now();
    const n = String(c.p.n || '?'), o = { t: 'c', ch: m.ch, n, ro: c.ro, x, ts: c.ts };
    if (m.ch === 'g') {
      if (x === '/clear' && c.adm) { this.hist = []; this.markDirty(); for (const q of this.c.values()) this.tx(q, { t: 'ch', l: [], clr: 1 }); return; }
      this.hist.push({ n, ro: c.ro, x, ts: c.ts }); if (this.hist.length > HIST_KEEP) this.hist.splice(0, this.hist.length - HIST_KEEP); this.markDirty();
      for (const q of this.c.values()) this.tx(q, o);
      this.br.send(n, c.ro, x);
    } else if (m.ch === 'p') { if (c.uid && c.p.pt) for (const q of this.c.values()) if (q.p.pt === c.p.pt) this.tx(q, o); }
    else if (m.ch === 'w') { const q = this.c.get(m.to); if (q) { this.tx(q, o); this.tx(c, { ...o, n: '→ ' + (q.p.n || '?'), w: 1 }); } }
  }
  /* ------------------------------------------------------------ Discord: liên kết tài khoản, lệnh người dùng, /find ------------------------------------------------------------ */
  accAdmin(acc) { return !!(acc && acc.em && this.admins().has(normEmail(acc.em))); }      // admin VĨNH VIỄN (cùng quy tắc với đăng nhập Google ở web); admin tạm thời KHÔNG dùng được lệnh quản trị trên Discord
  /* ---- PHÂN QUYỀN (roles.js): owner > admin > manager > member > none ---- */
  async grGet() {                                                // role được trao (theo ID Discord) — nhớ trong RAM, lưu ở kho khóa 'dr:all'
    if (!this._gr) this._gr = cleanGrants(await this.st.get('dr:all').catch(() => null));
    return this._gr;
  }
  async grSave() { await this.st.put('dr:all', this._gr || {}); }
  async grLog(e) { try { const l = (await this.st.get('dr:log').catch(() => null)) || []; l.push({ ...e, at: Date.now() }); await this.st.put('dr:log', l.slice(-40)); } catch (er) { } }
  async grLive(now) {                                            // dọn role hết hạn rồi trả về những role còn hiệu lực
    const g = await this.grGet(), s = sweepGrants(g, now);
    if (s.gone.length) { this._gr = s.grants; await this.grSave().catch(() => { }); for (const id of s.gone) await this.grLog({ a: 'expire', id, r: g[id] && g[id].r, by: 'hệ thống' }); }
    return this._gr;
  }
  async dcRole(did) {                                            // người gõ lệnh là ai? → { role, src, perm, exp, acc, lvl }  (lvl: tương thích code cũ — 'admin' chỉ cho quyền VĨNH VIỄN theo cấu hình)
    let acc = null;
    try { const id = await this.st.get('d:' + did), a = id ? await this.getAcc(id) : null; if (a && a.dc && a.dc.id === did) acc = a; } catch (e) { console.error('dcRole', e && e.stack || e); }
    const now = Date.now(), grants = await this.grLive(now).catch(() => ({}));
    const r = resolveRole({ did, env: this.env, acc, grants, now });
    return { ...r, acc, lvl: r.perm ? 'admin' : (r.role === 'none' ? 'none' : 'user') };
  }
  roleOfAcc(acc) {                                               // role Discord của một tài khoản web (để /find hiển thị)
    if (!acc || !acc.dc) return this.accAdmin(acc) ? 'admin' : 'member';
    return resolveRole({ did: acc.dc.id, env: this.env, acc, grants: this._gr || {}, now: Date.now() }).role;
  }
  syncMe(acc, note) {                                            // báo mọi tab đang đăng nhập tài khoản này cập nhật ngay
    for (const o of this.c.values()) if (o.uid === acc.id) { o.p.n = acc.n; this.rkPres(o, acc); this.tx(o, { t: 'ac', ok: 1, k: 'sync', me: this.meOf(o, acc), note }); }
    this.push();
  }
  dcView(acc, note) {                                            // số liệu tài khoản để dựng bảng /find
    const adm = this.accAdmin(acc), pg = arPg(acc, adm), rk = g => { const r = rkRec(acc, g), tr = rkTier(r.s); return { ...r, t: tr, ss: r.s - rkStart(tr), nn: RK_N[tr] || 0 }; };
    return {
      id: acc.id, n: acc.n, un: acc.un || null, g: !!acc.gs, role: this.roleOfAcc(acc), online: [...this.c.values()].some(o => o.uid === acc.id), lv: arLv(pg.xp), xp: pg.xp, sg: pg.sg, nst: AR_NST, lvmax: AR_LVMAX, co: coOf(acc, !!acc.ow), ow: !!acc.ow, co: coOf(acc, !!acc.__own),
      al: pg.al, used: AR_STATS.reduce((s, k) => s + pg.al[k], 0), max: adm ? '∞' : AR_PTS * (arLv(pg.xp) - 1), cap: adm ? AR_ADMAX : AR_CAP, rf: pg.rf, rk: { a: rk('a'), f: rk('f') }, dc: acc.dc ? { id: acc.dc.id } : null, c: acc.c || 0, note: note || ''
    };
  }
  async dcInteract(it) {
    if (it.type === 1) return { type: 1 };                                                 // PING kiểm tra endpoint
    const say = c => ({ type: 4, data: { content: c, flags: 64, allowed_mentions: { parse: [] } } });
    if (!discordGuildOk(it, this.env)) return say('⛔ Lệnh này chỉ dùng được trong server Shadow Game.');
    await this.ready.catch(() => { });
    const did = it.member.user.id, R = await this.dcRole(did), { role, acc, lvl } = R;
    try {
      if (it.type === 2) {
        const nm = it.data && it.data.name;
        if (nm === 'shadow') {                                                             // quyền từng lệnh con do discordRun kiểm theo roles.js (SHADOW_MIN)
          const r = discordRun(it, await this.gcGet(), this.env, Date.now(), role);
          if (r.cfg) { this.gcfg = r.cfg; gcApply(r.cfg); if (this.state) await this.state.storage.put('gcfg', r.cfg); }
          return r.res;
        }
        const min = CMD_MIN[nm]; if (min === undefined) return say('Lệnh không hợp lệ.');
        if (!atLeast(role, min)) return say(denyText(role, min));
        if (nm === 'link') return await this.dcLink(it, did);
        if (nm === 'relink') return await this.dcRelink(it, did, R);
        if (nm === 'role') return await this.dcRoleCmd(it, did, R);
        if (nm === 'gemini') return await this.dcGemini(it, did, R);
        if (nm === 'ask') return await this.dcAsk(it, did);
        if (nm === 'bank') return await this.dcBank(it, did, lvl, acc);
        if (nm === 'coin') return await this.dcCoin(it, role);
        if (nm === 'watch') return await this.dcWatch(String((((it.data.options || []).find(x => x.name === 'player')) || {}).value || ''), role, false);
        if (nm === 'unlink' || nm === 'me' || nm === 'online') {
          if (!acc) return say(denyText('none', 'member'));
          if (nm === 'unlink') { const did2 = acc.dc.id; delete acc.dc; await this.saveAcc(acc); await this.st.del('d:' + did2).catch(() => { }); this.syncMe(acc, '🔗 Đã hủy liên kết Discord'); return say('✅ Đã hủy liên kết với tài khoản **' + acc.n + '**.'); }
          if (nm === 'me') { const v = panelMsg(this.dcView(acc)); return { type: 4, data: { embeds: v.embeds, flags: 64, allowed_mentions: { parse: [] } } }; }
          const on = [...this.c.values()], li = on.filter(o => o.uid);
          const rooms = [...this.r.values()].filter(s => s.size).length;
          return say('🟢 Đang online: **' + li.length + '** người đăng nhập + **' + (on.length - li.length) + '** khách · 🏟 **' + rooms + '** phòng đang mở' + (li.length ? '\n' + li.slice(0, 25).map(o => '• ' + String(o.p.n || '?').replace(/([\\*_~`|>\[\]])/g, '\\$1') + (o.ro === 'admin' ? ' 👑' : '')).join('\n') : ''));
        }
        if (nm === 'top') {
          const g = ((it.data.options || []).find(x => x.name === 'game') || {}).value === 'f' ? 'f' : 'a';
          return await this.dcSlow(it, this.dcTopData(), d => topMsg({ g, rows: d[g] }), false);
        }
        if (nm === 'announce') return await this.dcAnnounce(it, acc);
        if (nm === 'find') return await this.dcFind(it);
      } else if (it.type === 3 && /^wt:/.test(String(it.data && it.data.custom_id || ''))) return await this.dcWatch(String(it.data.custom_id).slice(3), role, true);
      else if ((it.type === 5) && /^gk:/.test(String(it.data && it.data.custom_id || ''))) return await this.dcGeminiModal(it, did, R);
      else if (it.type === 3 || it.type === 5) return await this.dcComp(it, role, acc);
    } catch (e) { console.error('dc', e && e.stack || e); return say('⚠ Có lỗi xảy ra, thử lại sau.'); }
    return say('Lệnh không hợp lệ.');
  }
  async dcLink(it, did) {
    const say = c => ({ type: 4, data: { content: c, flags: 64, allowed_mentions: { parse: [] } } });
    const o = ((it.data && it.data.options) || []).find(x => x.name === 'code'), code = String(o && o.value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!this.lim('dl:' + did, 6, 60000)) return say('⏳ Thử quá nhiều lần — đợi một phút rồi thử lại.');
    const v = code && this.lc.get(code);
    if (!v || v.exp < Date.now()) return say('❌ Mã sai hoặc đã hết hạn (mã sống 10 phút, dùng 1 lần). Vào web → **Tài khoản** → “Liên kết Discord” để lấy mã mới.');
    const acc = await this.getAcc(v.uid); if (!acc) { this.lc.delete(code); return say('❌ Tài khoản web không còn tồn tại.'); }
    this.lc.delete(code);
    const oldId = await this.st.get('d:' + did);                                           // Discord này đang gắn với tài khoản khác → gỡ cái cũ (một Discord ↔ một tài khoản)
    if (oldId && oldId !== acc.id) { const ob = await this.getAcc(oldId); if (ob && ob.dc && ob.dc.id === did) { delete ob.dc; await this.saveAcc(ob); this.syncMe(ob, '🔗 Discord của bạn đã chuyển sang tài khoản khác'); } }
    if (acc.dc && acc.dc.id !== did) await this.st.del('d:' + acc.dc.id).catch(() => { });  // tài khoản web này đang gắn Discord khác → gỡ cái cũ
    const u = it.member.user; acc.dc = { id: did, n: String(u.global_name || u.username || '').slice(0, 40), at: Date.now() };
    await this.saveAcc(acc); await this.st.put('d:' + did, acc.id);
    this.syncMe(acc, '🔗 Đã liên kết Discord');
    const rr = resolveRole({ did, env: this.env, acc, grants: await this.grLive(Date.now()).catch(() => ({})), now: Date.now() });
    return say('✅ Đã liên kết với tài khoản web **' + acc.n + '** — quyền: **' + (ROLE_LABEL[rr.role] || rr.role) + '**. Gõ `/relink` bất cứ lúc nào để xem lại quyền của bạn.');
  }
  async dcSearch(q) {                                            // tìm tài khoản theo tên hiển thị / tên đăng nhập / ID (tối đa 6 kết quả)
    const ql = q.toLowerCase(), out = new Map(), add = a => { if (a && out.size < 6) out.set(a.id, a); };
    if (/^[0-9a-f]{18}$/.test(ql)) add(await this.getAcc(ql));
    for (const o of this.c.values()) if (o.uid && String(o.p.n || '').toLowerCase() === ql) add(await this.getAcc(o.uid));
    const uid = await this.st.get('u:' + ql); if (uid) add(await this.getAcc(uid));
    if (out.size) return [...out.values()];
    const keys = await this.st.keys('a:', 600), ex = [], pa = [];
    for (let i = 0; i < keys.length; i += 25) {
      for (const a of await Promise.all(keys.slice(i, i + 25).map(k => this.st.get(k).catch(() => null)))) {
        if (!a) continue; const n = String(a.n || '').toLowerCase(), un = String(a.un || '').toLowerCase();
        if (n === ql || un === ql) ex.push(a); else if (n.includes(ql) || un.includes(ql)) pa.push(a);
      }
      if (ex.length >= 6) break;
    }
    return [...ex, ...pa].slice(0, 6).map(a => ({ ...a }));
  }
  dcFound(q, list) {
    if (!list.length) return textMsg('❌ Không tìm thấy tài khoản nào khớp “' + String(q).replace(/([\\*_~`|>\[\]])/g, '\\$1') + '”. Thử tên hiển thị, tên đăng nhập hoặc ID tài khoản.');
    return list.length === 1 ? panelMsg(this.dcView(list[0])) : pickMsg(q, list);
  }
  async dcFind(it) {
    const o = ((it.data && it.data.options) || []).find(x => x.name === 'name'), q = String(o && o.value || '').trim().slice(0, 40);
    if (q.length < 2) return { type: 4, data: { content: 'Nhập ít nhất 2 ký tự.', flags: 64 } };
    return await this.dcSlow(it, this.dcSearch(q), list => this.dcFound(q, list), true);
  }
  async dcComp(it, role, byAcc) {
    const say = c => ({ type: 4, data: { content: c, flags: 64, allowed_mentions: { parse: [] } } });
    if (!atLeast(role, 'admin')) return say('⛔ Chỉ **admin** trở lên mới dùng được bảng này. ' + 'Quyền hiện tại: **' + (ROLE_LABEL[role] || role) + '**.');
    const m = FD.exec(String(it.data && it.data.custom_id || '')); if (!m) return say('Nút không hợp lệ.');
    const act = m[1], id = m[2], upd = d => ({ type: 7, data: d }), by = '<@' + it.member.user.id + '>';
    if (act === 'no') return upd(textMsg('Đã hủy.'));
    const tg = id ? await this.getAcc(id) : null; if (!tg) return upd(textMsg('❌ Tài khoản này không còn tồn tại.'));
    const adm = this.accAdmin(tg);
    if (it.type === 3) {
      if (act === 'ref' || act === 'pk') return upd(panelMsg(this.dcView(tg)));
      if (act === 'm1' || act === 'm2' || act === 'm3' || act === 'm4' || act === 'm5') return { type: 9, data: modalFor(act, this.dcView(tg)) };
      if (act === 'rfa' || act === 'rfn') { const pg = { ...(tg.pg || {}) }; pg.rf = act === 'rfa' ? [...AR_RAID] : []; tg.pg = pg; await this.saveAcc(tg); this.syncMe(tg, '⚙ Admin vừa chỉnh tài khoản của bạn'); return upd(panelMsg(this.dcView(tg, '✅ ' + (act === 'rfa' ? 'Đã mở hết chiều F' : 'Đã khóa chiều F') + ' (bởi ' + by + ')'))); }
      if (act === 'del') {
        if (adm) return say('⛔ Không thể xóa tài khoản admin vĩnh viễn.');
        if (byAcc && byAcc.id === tg.id) return say('⛔ Không thể tự xóa tài khoản đang liên kết với chính bạn.');
        return { type: 4, data: { ...confirmDel(this.dcView(tg)), flags: 64 } };
      }
      if (act === 'delok') {
        if (adm || (byAcc && byAcc.id === tg.id)) return say('⛔ Không thể xóa tài khoản này.');
        await this.dcDelete(tg); return upd(textMsg('🗑️ Đã xóa tài khoản **' + String(tg.n).replace(/([\\*_~`|>\[\]])/g, '\\$1') + '** (bởi ' + by + ').'));
      }
      return say('Nút không hợp lệ.');
    }
    // it.type === 5: hộp nhập đã gửi
    const v = modalVals(it.data), int = (s, lo, hi) => (/^\d{1,10}$/.test(s) && +s >= lo && +s <= hi) ? +s : null, bad = c => say('⚠ ' + c), pg = { ...(tg.pg && typeof tg.pg === 'object' ? tg.pg : {}) };
    let note = '';
    if (act === 'm1') {
      const lv = int(v.lv, 1, AR_LVMAX), sg = int(v.sg, 0, AR_NST);
      if (lv === null) return bad('Cấp độ phải là số nguyên từ 1 đến ' + AR_LVMAX + '.');
      if (sg === null) return bad('Màn đã mở phải là số nguyên từ 0 đến ' + AR_NST + '.');
      if (lv !== arLv(pg.xp)) pg.xp = arTotal(lv);
      pg.sg = sg;
      const used = AR_STATS.reduce((s, k) => s + (((pg.al || {})[k]) | 0), 0);
      if (!adm && used > AR_PTS * (lv - 1)) { pg.al = { hp: 0, sw: 0, mp: 0, el: 0 }; note = '\n⚠ Cấp thấp hơn số điểm kỹ năng đã cộng nên điểm kỹ năng được trả về 0.'; }
      tg.pg = pg; note = '✅ Đã đổi cấp độ & màn (bởi ' + by + ')' + note;
    } else if (act === 'm2') {
      const cap = adm ? AR_ADMAX : AR_CAP, al = {}; let sum = 0;
      for (const k of AR_STATS) { const x = int(v[k], 0, cap); if (x === null) return bad('Mỗi chỉ số phải là số nguyên từ 0 đến ' + cap + '.'); al[k] = x; sum += x; }
      const mx = AR_PTS * (arLv(pg.xp) - 1); if (!adm && sum > mx) return bad('Tổng điểm kỹ năng (' + sum + ') vượt số điểm tối đa của cấp ' + arLv(pg.xp) + ' (' + mx + '). Hãy nâng cấp độ trước.');
      pg.al = al; tg.pg = pg; note = '✅ Đã đổi điểm kỹ năng (bởi ' + by + ')';
    } else if (act === 'm3') {
      const ra = int(v.ra, 0, 999), rf = int(v.rf, 0, 999);
      if (ra === null || rf === null) return bad('Số sao phải là số nguyên từ 0 đến 999.');
      const st = (g, s) => { const r = rkRec(tg, g); return { ...r, s, b: Math.max(r.b, s), st: 0 }; };
      tg.rk = { ...(tg.rk || {}), a: st('a', ra), f: st('f', rf) }; note = '✅ Đã đổi sao xếp hạng (bởi ' + by + ')';
    } else if (act === 'm5') {
      if (tg.ow) return bad('Chủ web luôn có 1 tỉ xu, không chỉnh được.');
      const raw = String(v.co || '').replace(/[.,\s]/g, ''), rel = /^[+-]\d{1,10}$/.test(raw), cur = coOf(tg, false);
      if (!/^[+-]?\d{1,10}$/.test(raw)) return bad('Nhập số xu (vd 500) hoặc +100 / -50 để cộng / trừ.');
      const nv = Math.max(0, Math.min(CO_MAX, rel ? cur + parseInt(raw, 10) : parseInt(raw, 10)));
      tg.co = nv; note = '✅ Xu: ' + cur + ' → **' + nv + '** (bởi ' + by + ')';
    } else if (act === 'm4') {
      const n = cleanName(v.nm), er = nameErr(n); if (er) return bad(er);
      tg.n = n; note = '✅ Đã đổi tên hiển thị (bởi ' + by + ')';
    } else return say('Hộp nhập không hợp lệ.');
    await this.saveAcc(tg); this.syncMe(tg, '⚙ Admin vừa chỉnh tài khoản của bạn');
    return upd(panelMsg(this.dcView(tg, note)));
  }
  async dcCoin(it, role) {                                        // /coin player mode amount — admin chỉnh xu của một người (đặt / cộng / trừ)
    const say = c => ({ type: 4, data: { content: c, flags: 64, allowed_mentions: { parse: [] } } });
    if (!atLeast(role, 'admin')) return say(denyText(role, 'admin'));
    const A = {}; for (const o of (it.data && it.data.options) || []) A[o.name] = o.value;
    const q = String(A.player || '').trim().slice(0, 40), amt = Math.trunc(+A.amount);
    if (q.length < 2) return say('Nhập ít nhất 2 ký tự tên người chơi.');
    if (!Number.isFinite(amt) || amt < 0 || amt > CO_MAX) return say('⚠ Số xu phải từ 0 đến ' + CO_MAX + '.');
    const list = await this.dcSearch(q), esc = x => String(x).replace(/([\\*_~`|>\[\]])/g, '\\$1');
    if (!list.length) return say('❌ Không tìm thấy tài khoản khớp “' + esc(q) + '”.');
    if (list.length > 1) return say('⚠ Có ' + list.length + ' người khớp: ' + list.map(a => '**' + esc(a.n) + '**').join(', ') + '. Gõ tên chính xác hơn hoặc ID tài khoản (xem bằng /find).');
    const tg = list[0]; if (tg.ow) return say('Chủ web luôn có 1 tỉ xu, không chỉnh được.');
    const cur = coOf(tg, false), mode = A.mode === 'add' ? 'add' : A.mode === 'take' ? 'take' : 'set';
    const nv = Math.max(0, Math.min(CO_MAX, mode === 'set' ? amt : mode === 'add' ? cur + amt : cur - amt));
    tg.co = nv; await this.saveAcc(tg); this.syncMe(tg, '⚙ Admin vừa chỉnh xu của bạn');
    return { type: 4, data: { content: '💰 **' + esc(tg.n) + '**: ' + cur + ' → **' + nv + '** xu (' + (mode === 'set' ? 'đặt thành ' + amt : mode === 'add' ? '+' + amt : '−' + amt) + ') · bởi <@' + it.member.user.id + '>', allowed_mentions: { parse: [] } } };
  }
  async dcWatch(q, role, upd) {                                   // /watch player — thẻ "trận đang diễn ra" của một người (bot KHÔNG thể phát hình vào voice, xem ghi chú ở HUONG-DAN-DISCORD)
    const say = c => (upd ? { type: 7, data: { content: c, embeds: [], components: [], allowed_mentions: { parse: [] } } } : { type: 4, data: { content: c, flags: 64, allowed_mentions: { parse: [] } } });
    if (!atLeast(role, 'manager')) return say(denyText(role, 'manager'));
    q = q.trim().slice(0, 40).toLowerCase(); if (q.length < 2) return say('Nhập ít nhất 2 ký tự tên người chơi.');
    const esc = x => String(x).replace(/([\\*_~`|>\[\]])/g, '\\$1').slice(0, 40), GN = { arena: '⚔️ Đấu trường 2D', fps: '🔫 FF Nhái 3D', caro: '⭕ Cờ Caro', guess: '🔢 Đoán số' };
    let hit = null; for (const [rid, set] of this.r) { if (!set.size) continue; const m = [...set].find(o => String(o.p.n || '').toLowerCase() === q) || [...set].find(o => String(o.p.n || '').toLowerCase().includes(q)); if (m) { hit = { rid, set, m }; break; } }
    if (!hit) { const on = [...this.c.values()].find(o => String(o.p.n || '').toLowerCase().includes(q)); return say(on ? '😴 **' + esc(on.p.n) + '** đang online nhưng không ở trong phòng chơi nào.' : '❌ Không thấy ai tên “' + esc(q) + '” đang online.'); }
    const { rid, set, m } = hit, ob = set.ob, mem = [...set], now = Date.now();
    const f = [{ name: '🎮 Game', value: (GN[set.g] || String(set.g || '?')) + (set.rk ? ' · 🏆 xếp hạng' : ''), inline: true }, { name: '🚪 Phòng', value: '`' + rid + '`', inline: true }, { name: '👁 Khán giả', value: String(set.sp ? set.sp.size : 0), inline: true },
      { name: '👥 Người chơi (' + mem.length + '/' + (set.cap || '?') + ')', value: mem.map(o => (o.p.st === 'p' ? '🟢 ' : '⚪ ') + esc(o.p.n || '?')).join('\n').slice(0, 900) || '—', inline: false }];
    if (ob && ob.st) f.push({ name: '⏱ Trạng thái trận', value: (ob.st === 'pick' ? 'đang chọn / chuẩn bị' : ob.st === 'live' ? 'đang diễn ra' : ob.st === 'done' ? 'vừa kết thúc' : 'đang chơi') + (ob.t1 ? ' · ' + Math.max(0, Math.round((now - ob.t1) / 1000)) + ' giây' : ''), inline: false });
    const em = { title: '📺 Trận của ' + esc(m.p.n || '?'), color: 0x5865f2, fields: f, description: 'Để **xem trực tiếp hình ảnh**: vào web bằng tài khoản admin → bảng Admin → **Phòng đang chơi** → bấm vào phòng `' + rid + '` (khán giả vô hình, không chiếm chỗ).', timestamp: new Date().toISOString() };
    return { type: upd ? 7 : 4, data: { embeds: [em], flags: upd ? undefined : 64, allowed_mentions: { parse: [] }, components: [{ type: 1, components: [{ type: 2, style: 2, label: '🔄 Làm mới', custom_id: 'wt:' + String(m.p.n || q).slice(0, 40) }] }] } };
  }
  async dcDelete(t) {                                            // xóa hẳn tài khoản + mọi chỉ mục; người đang online bị đăng xuất ngay
    for (const [cd, v] of this.lc) if (v.uid === t.id) this.lc.delete(cd);
    for (const o of [...this.c.values()]) if (o.uid === t.id) { this.rkDrop(o); o.uid = null; o.via = null; this.ident(o, null); this.tx(o, { t: 'au', ok: 1, k: 'out' }); }
    if (t.unl && (await this.st.get('u:' + t.unl)) === t.id) await this.st.del('u:' + t.unl);
    if (t.gs && (await this.st.get('g:' + t.gs)) === t.id) await this.st.del('g:' + t.gs);
    if (t.dc && (await this.st.get('d:' + t.dc.id)) === t.id) await this.st.del('d:' + t.dc.id);
    if (t.ta) await this.taIdx(t, false).catch(() => { });
    await this.st.del('a:' + t.id);
    this.push();
  }
  dcMatch(rm, out, res, now) {                                   // trận xếp hạng vừa chốt → gửi bảng kết quả vào kênh trận đấu
    try {
      const ch = this.env.DISCORD_MATCH_CHANNEL_ID, ids = Object.keys(rm.u);
      if (!ch || !ids.length || !ids.every(i => res[i] && res[i].ok)) return;
      const mk = i => ({ n: rm.n[i], adm: !!(rm.ad && rm.ad[i]), s0: res[i].s0, s1: res[i].s1, d: res[i].d, t0: res[i].t0, t1: res[i].t1 }), teams = [];
      if (rm.g === 'f' && rm.tm) for (const tt of [0, 1]) { const mem = ids.filter(i => rm.tm[i] === tt); if (mem.length) teams.push({ win: mem.some(i => out[i] === 'w'), players: mem.map(mk) }); }
      else for (const i of ids) teams.push({ win: out[i] === 'w', players: [mk(i)] });
      if (teams.length !== 2 || teams[0].win === teams[1].win) return;
      const sec = Math.max(1, Math.round(((rm.g === 'a' && rm.td ? rm.td : now) - (rm.t1 || rm.t0)) / 1000));
      dcPost(this.env, ch, matchMsg({ g: rm.g, rank: true, sec, teams })).catch(() => { });
    } catch (e) { console.error('dcMatch', e && e.stack || e); }
  }
  /* ------------------------------------------------------------ Discord: ghi nhận MỌI trận (thường + xếp hạng + Cốt truyện / Raid + FF Boss) ------------------------------------------------------------ */
  dcSlow(it, p, mk, eph) {                                       // trả lời ngay nếu xong trong ~2 giây; không thì báo "đang tìm…" rồi sửa tin khi xong (Discord chỉ cho 3 giây)
    return Promise.race([p, new Promise(r => setTimeout(() => r(undefined), this.dcWait || 2200))]).then(first => {
      const fl = eph === false ? 0 : 64;
      if (first !== undefined) return { type: 4, data: { ...mk(first), flags: fl } };
      p.then(async v => { await new Promise(r => setTimeout(r, 200)); await dcFollow(it, mk(v)); }).catch(e => { console.error('dcSlow', e && e.stack || e); });
      return { type: 5, data: { flags: fl } };
    });
  }
  obOn() { return !!(this.env.DISCORD_MATCH_CHANNEL_ID && this.env.DISCORD_BOT_TOKEN); }
  obSend(rid, msg) { if (this.lim('dm:' + rid, 4, 60000) && this.lim('dm:*', 40, 60000)) dcPost(this.env, this.env.DISCORD_MATCH_CHANNEL_ID, msg).catch(() => { }); }       // chống spam: ≤ 4 bảng / phút / phòng, ≤ 40 / phút toàn game
  obWatch(c, s, rid, d) {                                        // phòng THƯỜNG: chỉ quan sát tin của chủ phòng / người chơi để biết kết quả (không chặn, không đổi sao)
    if (!this.obOn()) return;
    const t = d.t, now = Date.now(), host = this.rkRef(s) === c;
    if (s.g === 'arena') {
      if (t === 'go' && host) {
        const mem = [...s], ids = Array.isArray(d.pl) ? d.pl.map(a => Array.isArray(a) ? String(a[0]) : '') : [];
        if (s.ob && s.ob.tm) clearTimeout(s.ob.tm);
        if ((d.md | 0) !== 0 || ids.length !== 2 || ids[0] === ids[1] || !ids.every(i => mem.some(o => o.id === i))) { s.ob = null; return; }      // chỉ 1 đấu 1 chế độ PvP; Cốt truyện / Raid báo qua tin nhận thưởng
        const n = {}, al = {}; for (const o of mem) if (ids.includes(o.id)) { n[o.id] = String(o.p.n || '?'); al[o.id] = 1; }
        s.ob = { g: 'a', st: 'pick', t0: now, t1: 0, td: 0, tm: 0, ids, n, al, seen: {} };
      } else if (t === 'st' && s.ob && s.ob.g === 'a') {
        const ob = s.ob; if (ob.st === 'done' || ob.n[c.id] === undefined || now - ob.t0 < 800 || ob.al[c.id] === 0) return;
        if (ob.st === 'pick') { ob.seen[c.id] = 1; if (ob.ids.every(i => ob.seen[i])) { ob.st = 'live'; ob.t1 = now; } }
        if (ob.st !== 'live') return;
        if (d.a === 0 || d.a === false) { ob.al[c.id] = 0; if (!ob.td) ob.td = now; if (!ob.tm) ob.tm = setTimeout(() => { ob.tm = 0; try { this.obSettleA(s, rid, ''); } catch (e) { console.error('ob', e && e.stack || e); } }, 700); }
      }
    } else if (s.g === 'fps') {
      if (t === 'go' && host) {
        const mem = [...s], pl = Array.isArray(d.pl) ? d.pl : [], tm = {}, n = {}, ids = [], cnt = [0, 0], bm = Number.isInteger(d.bm) && d.bm >= 0 ? d.bm : -1;
        let bad = !pl.length;
        for (const a of pl) { const id = Array.isArray(a) ? String(a[0]) : '', o = mem.find(x => x.id === id); if (!o || tm[id] !== undefined) { bad = true; continue; } tm[id] = Array.isArray(a) && a[2] === 1 ? 1 : 0; n[id] = String(o.p.n || '?'); ids.push(id); cnt[tm[id]]++; }
        if (bad || (bm < 0 && (!cnt[0] || !cnt[1]))) { s.ob = null; return; }
        s.ob = { g: 'f', st: 'pick', t0: now, t1: 0, ids, n, tm, bm };
      } else if (t === 'bg' && host && s.ob && s.ob.g === 'f') s.ob.t1 = now;
      else if (t === 'fe' && host && s.ob && s.ob.g === 'f' && s.ob.st !== 'done') {
        const ob = s.ob; ob.st = 'done';
        if (d.y === 2) return;                                                              // admin ép kết thúc / chỉnh tỉ số → không báo
        const w = d.w === 1 ? 1 : 0, bx = d.bx && typeof d.bx === 'object' ? d.bx : null;
        const sec = ob.bm >= 0 && bx && Number.isFinite(+bx.e) ? Math.round(+bx.e / 1000) : Math.round((now - (ob.t1 || ob.t0)) / 1000);
        if (sec < 3 || sec > 7200) return;
        if (ob.bm >= 0) {                                                                   // chế độ Boss: tất cả người chơi cùng đội 1, đội 1 thắng = hạ Boss
          const bn = (GC_FF[ob.bm + 1] || ['Boss'])[0], left = bx && Number.isFinite(+bx.h) ? Math.max(0, Math.min(100, Math.round(+bx.h / 10))) : null;
          this.obSend(rid, bossMsg({ boss: bn, win: w === 1, players: ob.ids.map(i => ob.n[i]), sec, left: w === 1 ? null : left }));
        } else {
          const mk = tt => ({ win: w === tt, players: ob.ids.filter(i => ob.tm[i] === tt).map(i => ({ n: ob.n[i] })) });
          this.obSend(rid, matchMsg({ g: 'f', rank: false, sec, score: Number.isFinite(+d.r) && Number.isFinite(+d.b) ? [d.r | 0, d.b | 0] : null, teams: [mk(0), mk(1)] }));
        }
      }
    }
  }
  obSettleA(s, rid, leaver) {
    const ob = s.ob; if (!ob || ob.g !== 'a' || ob.st !== 'live') return;
    const alive = ob.ids.filter(i => ob.al[i] !== 0), now = Date.now(); let win = '';
    if (alive.length === 1) win = alive[0]; else if (!alive.length) { ob.st = 'done'; return; } else if (leaver) win = ob.ids.find(i => i !== leaver); else return;
    ob.st = 'done'; clearTimeout(ob.tm); ob.tm = 0;
    const sec = Math.round(((ob.td || now) - ob.t1) / 1000); if (sec < 3) return;
    this.obSend(rid, matchMsg({ g: 'a', rank: false, sec, teams: ob.ids.map(i => ({ win: i === win, players: [{ n: ob.n[i] }] })) }));
  }
  obLeave(c, s, rid) {
    const ob = s.ob; if (!ob || ob.st === 'done' || ob.g !== 'a' || ob.n[c.id] === undefined) return;
    if (ob.st === 'live') this.obSettleA(s, rid, c.id); else { ob.st = 'done'; clearTimeout(ob.tm); ob.tm = 0; }
  }
  dcCoop(kind, acc, info, x) {                                   // Cốt truyện / Raid: gom các tin nhận thưởng của cả đội trong ~6 giây thành MỘT bảng
    try {
      if (!this.obOn()) return;
      const key = kind + ':' + (kind === 's' ? info.i : info.el) + ':' + (info.win ? 1 : 0);
      let q = this.cq.get(key);
      if (!q) { q = { kind, info: { ...info }, players: [] }; this.cq.set(key, q); q.t = setTimeout(() => { this.cq.delete(key); this.dcCoopSend(q); }, this.coopWait || 6000); }
      q.players.push({ n: acc.n, gain: x.gain | 0, lv1: x.lv1, up: x.lv1 > x.lv0, first: kind === 's' && !!x.first, newF: kind === 'r' && !!x.newF });
      q.info.n = Math.max(q.info.n | 0, info.n | 0, q.players.length); q.info.secs = Math.max(q.info.secs | 0, info.secs | 0); q.info.waves = Math.max(q.info.waves | 0, info.waves | 0);
    } catch (e) { console.error('dcCoop', e && e.stack || e); }
  }
  dcCoopSend(q) {
    try {
      const f = q.info, i = f.i | 0, chap = Math.floor(i / 4) + 1, st = i % 4 + 1, bn = st === 4 ? ((Object.values(GC_BOSS)[chap - 1] || [''])[0]) : '';
      this.obSend('co:' + q.kind, coopMsg({ kind: q.kind, win: !!f.win, chap, st, boss: bn, el: f.el, secs: f.secs, waves: f.waves, n: f.n, players: q.players }));
    } catch (e) { console.error('dcCoopSend', e && e.stack || e); }
  }
  async dcTopData() {                                            // bảng xếp hạng: quét tối đa 600 tài khoản, bỏ admin, lưu tạm 1 phút
    const now = Date.now(); if (this.topC && now - this.topC.t < 60000) return this.topC;
    const keys = await this.st.keys('a:', 600), rows = { a: [], f: [] };
    for (let i = 0; i < keys.length; i += 25) {
      for (const a of await Promise.all(keys.slice(i, i + 25).map(k => this.st.get(k).catch(() => null)))) {
        if (!a || this.accAdmin(a)) continue;
        for (const g of ['a', 'f']) { const r = rkRec(a, g); if (r.s > 0) { const tr = rkTier(r.s); rows[g].push({ n: a.n, s: r.s, w: r.w, l: r.l, t: tr, ss: r.s - rkStart(tr), nn: RK_N[tr] || 0 }); } }
      }
    }
    for (const g of ['a', 'f']) rows[g] = rows[g].sort((x, y) => y.s - x.s || y.w - x.w || x.l - y.l).slice(0, 10);
    return this.topC = { t: now, a: rows.a, f: rows.f };
  }
  async dcAnnounce(it, acc) {                                    // /announce: soạn / tắt thông báo hiện khi vào web (cùng thông báo mà admin soạn trên web)
    const say = c => ({ type: 4, data: { content: c, flags: 64, allowed_mentions: { parse: [] } } }), A = {}; for (const o of (it.data && it.data.options) || []) A[o.name] = o.value;
    await this.annGet();
    if (A.off) {
      if (!this.ann) return say('ℹ️ Hiện chưa có thông báo nào để tắt.');
      this.ann = { ...this.ann, v: String(Date.now()), on: 0 };
    } else {
      const ti = cleanText(A.title ?? '').slice(0, ANN_T) || '📢 Thông báo', x = cleanMulti(String(A.text ?? '')).slice(0, ANN_X);
      if (!x) return say('Hãy nhập nội dung thông báo (`text`) hoặc dùng `off:true` để tắt.');
      this.ann = { v: String(Date.now()), on: 1, t: ti, x, by: acc ? acc.n : String(it.member.user.global_name || it.member.user.username || 'Discord').slice(0, 20), at: Date.now() };
    }
    await this.st.put('cfg:ann', this.ann);
    const pub = this.annPub(); for (const o of this.c.values()) this.tx(o, { t: 'an', a: pub, ch: 1 });
    return say(A.off ? '✅ Đã tắt thông báo trên web.' : '✅ Đã đăng thông báo — người đang online thấy ngay, người khác thấy khi mở web.\n**' + this.ann.t + '**\n' + this.ann.x.slice(0, 300));
  }
  /* ------------------------------------------------------------ Discord: trợ lý AI Gemini (/ask + tag bot) · ngân hàng xu (/bank) · bot online 24/7 ------------------------------------------------------------ */
  get always() { const v = String(this.env.DISCORD_BOT_ALWAYS_ON == null ? '' : this.env.DISCORD_BOT_ALWAYS_ON).trim(); return v === '1' || (v !== '0' && (!!this.env.GEMINI_API_KEY || !!this.env.GEMINI_API_KEYS || this._gkN > 0)); }      // bot online 24/7: bật nếu đặt "1", hoặc khi có GEMINI_API_KEY (đặt "0" để tắt)
  keepOn() {                                                     // giữ kết nối Gateway của Discord + hẹn báo thức mỗi phút để tự nối lại sau khi máy chủ khởi động lại → tag bot hỏi AI được cả khi không ai mở web
    try {
      if (!this.always || !this.br.on) return;
      this.br.start();
      const s = this.state && this.state.storage, now = Date.now();
      if (s && s.setAlarm && s.getAlarm && now - this.kt > 30000) { this.kt = now; Promise.resolve(s.getAlarm()).then(a => a ? 0 : s.setAlarm(Date.now() + 60000)).catch(() => { }); }
    } catch (e) { console.error('keepOn', e && e.stack || e); }
  }
  async alarm() {
    try { if (this.always && this.br.on) { this.br.start(); const s = this.state && this.state.storage; if (s && s.setAlarm) await s.setAlarm(Date.now() + 60000); } } catch (e) { console.error('alarm', e && e.stack || e); }
  }
  aiText(r) { return r && r.ok ? r.text : (AI_MSG[r && r.why] || '⚠ AI đang bận, thử lại sau nhé.') + (String(this.env.AI_DEBUG || '') === '1' && r && r.dbg ? '\n```' + r.dbg + '```' : ''); }
  aiOwner(did) { return String(this.env.AI_OWNER_IDS || '1424379453164879953').split(/[\s,]+/).includes(String(did || '')); }   // ID Discord của chủ web (lấy từ tác giả tin nhắn do Discord gửi, không giả mạo được bằng chữ) → AI trả lời mọi câu hỏi
  aiGate(did) {                                                  // giới hạn: mỗi người 4 câu / phút · cả bot 30 câu / phút · tối đa 3 câu chạy cùng lúc ('' = cho hỏi, ngược lại là lý do từ chối)
    if (!this.lim('ai:' + did, 4, 60000) || !this.lim('ai:*', 30, 60000)) return '⏳ Hỏi chậm thôi — đợi vài giây rồi hỏi tiếp nhé.';
    if (this.aiN >= 3) return '⏳ AI đang trả lời người khác — thử lại sau vài giây nhé.';
    return '';
  }
  async dcAsk(it, did) {                                         // /ask câu hỏi → trả lời CÔNG KHAI trong kênh (xong trong ~2 giây thì trả ngay, không thì "đang suy nghĩ…" rồi sửa tin)
    const say = c => ({ type: 4, data: { content: c, flags: 64, allowed_mentions: { parse: [] } } });
    const o = ((it.data && it.data.options) || []).find(x => x.name === 'question'), q = String(o && o.value || '').trim();
    if (!(await this.aiKeys()).length) return say(AI_MSG.off);
    if (!q) return say('Hãy nhập câu hỏi sau lệnh `/ask`.');
    const g = this.aiGate(did); if (g) return say(g);
    const u = it.member.user, name = it.member.nick || u.global_name || u.username || '';
    this.aiN++;
    const p = this.aiRun(q, { name, mem: this.aiMem, owner: this.aiOwner(did) }).finally(() => { this.aiN--; });
    return await this.dcSlow(it, p, r => ({ content: this.aiText(r), allowed_mentions: { parse: [] } }), false);
  }
  async aiMention(i) {                                           // có người TAG bot trong server → hỏi Gemini rồi trả lời ngay dưới tin đó (không ping @everyone / role)
    const ref = { message_id: i.id, channel_id: i.ch, guild_id: i.gid, fail_if_not_exists: false };
    const reply = c => dcPost(this.env, i.ch, { content: String(c).slice(0, 1990), message_reference: ref, allowed_mentions: { parse: [], replied_user: true } });
    try {
      let q = String(i.q || '').trim();
      if (!q && i.ref) q = 'Hãy trả lời / giải thích tin nhắn mà tôi vừa trả lời.';
      if (!q) { if (this.lim('aih:' + i.did, 1, 20000)) await reply('👋 Mình là **Shadow AI**! Tag mình kèm câu hỏi (vd: `@Shadow AI luật cờ caro là gì?`) hoặc dùng lệnh `/ask`.'); return; }
      const g = this.aiGate(i.did); if (g) { if (this.lim('aiw:' + i.did, 1, 30000)) await reply(g); return; }
      this.aiN++; aiTyping(this.env, i.ch).catch(() => { });
      let r; try { r = await this.aiRun(q, { name: i.name, ctx: i.ref, mem: this.aiMem, owner: this.aiOwner(i.did) }); } finally { this.aiN--; }
      await reply(this.aiText(r));
    } catch (e) { console.error('aiMention', e && e.stack || e); }
  }
  /* ------------------------------------------------------------ KHO KHÓA GEMINI (xoay vòng, tự chuyển khóa khi hết lượt / sai khóa) ------------------------------------------------------------
     Khóa lấy từ: secret GEMINI_API_KEY · secret GEMINI_API_KEYS (nhiều khóa, cách nhau dấu phẩy) · kho 'gk:pool' (chủ web thêm bằng /gemini add — nhập qua hộp thoại, không lộ trong kênh chat).
     KHÓA NGƯỜI CHƠI nhập ở Xưởng tạo nhân vật Stick Fight chỉ nằm trong trình duyệt của họ — máy chủ không bao giờ thấy nên không có trong danh sách này. */
  async aiKeys() {
    const out = [], seen = new Set(), add = (k, src, x) => { k = String(k || '').trim(); if (!k || seen.has(k)) return; seen.add(k); out.push({ id: keyId(k), k, src, ...(x || {}) }); };
    add(this.env.GEMINI_API_KEY, 'secret GEMINI_API_KEY');
    for (const k of splitIds(this.env.GEMINI_API_KEYS)) add(k, 'secret GEMINI_API_KEYS');
    const pool = await this.st.get('gk:pool').catch(() => null);
    for (const e of Array.isArray(pool) ? pool : []) if (e && typeof e.k === 'string') add(e.k, 'kho (/gemini add)', { by: e.by, at: e.at, n: e.n });
    this._gkN = out.length; return out;
  }
  async aiRun(q, o) {                                            // hỏi Gemini bằng lần lượt từng khóa (xoay vòng); chỉ đổi khóa khi lỗi do KHÓA (sai khóa / hết lượt)
    const keys = await this.aiKeys(); if (!keys.length) return { ok: 0, why: 'off' };
    this.gkSt = this.gkSt || {}; const n = keys.length, now0 = Date.now(); this.gkRR = ((this.gkRR || 0) + 1) % n; let last = null;
    for (let t = 0; t < Math.min(n, 4); t++) {
      const kk = keys[(this.gkRR + t) % n], st = this.gkSt[kk.id] = this.gkSt[kk.id] || { uses: 0, fails: 0, last: 0, err: '', rest: 0 };
      if (st.rest > now0 && n > 1 && t < n - 1) continue;        // khóa đang nghỉ (vừa hết lượt / sai) → thử khóa khác trước
      const r = await aiAsk({ ...this.env, GEMINI_API_KEY: kk.k }, q, o); st.uses++; st.last = Date.now();
      if (r.ok) { st.err = ''; st.rest = 0; return r; }
      st.fails++; st.err = r.why || '?'; last = r;
      if (r.why === 'key') st.rest = Date.now() + 600000; else if (r.why === 'quota') st.rest = Date.now() + 60000; else return r;   // lỗi không do khóa (bị chặn nội dung, mô hình, mạng…) → đổi khóa cũng vô ích
    }
    return last || { ok: 0, why: 'quota' };
  }
  gkState(id) { const s = (this.gkSt || {})[id]; if (!s || !s.uses) return '⚪ chưa dùng'; return s.err ? (s.err === 'key' ? '❌ sai / bị khóa' : s.err === 'quota' ? '⏳ hết lượt' : '⚠ ' + s.err) : '✅ hoạt động'; }
  async dcGemini(it, did, R) {
    const say = c => ({ type: 4, data: { content: String(c).slice(0, 1900), flags: 64, allowed_mentions: { parse: [] } } });
    const sub = ((it.data && it.data.options) || [])[0] || {}, A = {}; for (const o of sub.options || []) A[o.name] = o.value;
    if (sub.name === 'list') {
      const keys = await this.aiKeys(), px = String(this.env.GEMINI_PROXY_URL || '').trim();
      if (!keys.length) return say('🔑 Máy chủ **chưa có khóa Gemini nào** — AI đang tắt.\nChủ web thêm bằng `/gemini add` hoặc `npx wrangler secret put GEMINI_API_KEY`.\n_Khóa người chơi nhập trong Xưởng nhân vật Stick Fight chỉ nằm trong trình duyệt của họ, máy chủ không thấy._');
      const rows = keys.map((k, i) => (i + 1) + '. `' + k.id + '` ' + maskKey(k.k) + '\n   ' + this.gkState(k.id) + ' · nguồn: ' + k.src + (k.by ? ' · thêm bởi <@' + k.by + '>' : '') + (k.at ? ' <t:' + Math.floor(k.at / 1000) + ':R>' : '') + (k.n ? ' · “' + mdq(k.n) + '”' : '') + (((this.gkSt || {})[k.id] || {}).uses ? ' · dùng ' + this.gkSt[k.id].uses + ' lần, lỗi ' + this.gkSt[k.id].fails : ''));
      return say('🔑 **' + keys.length + ' khóa Gemini** trong máy chủ (khóa đã che, chỉ admin thấy):\n' + rows.join('\n') + '\n\n🤖 Mô hình đang chạy: `' + (this.aiMem.model || 'chưa hỏi lần nào') + '`' + (px ? ' · qua proxy' : '') + '\n_Thống kê dùng / lỗi tính từ lần khởi động gần nhất. Khóa từ secret chỉ gỡ được bằng wrangler; khóa trong kho gỡ bằng `/gemini remove id:<mã>`._');
    }
    if (!atLeast(R.role, 'owner')) return say('⛔ Chỉ **chủ web** được thêm / xóa / kiểm tra khóa Gemini. Admin dùng `/gemini list` để xem.');
    if (sub.name === 'add') {
      if (!this.lim('gk:' + did, 6, 60000)) return say('⏳ Chậm thôi — đợi một phút.');
      return { type: 9, data: { custom_id: 'gk:add', title: 'Thêm khóa Gemini', components: [
        { type: 1, components: [{ type: 4, custom_id: 'key', label: 'Khóa API Gemini (AIza…)', style: 1, required: true, min_length: 30, max_length: 80, placeholder: 'Dán khóa từ aistudio.google.com/apikey' }] },
        { type: 1, components: [{ type: 4, custom_id: 'name', label: 'Ghi chú (tuỳ chọn)', style: 1, required: false, max_length: 24 }] }] } };
    }
    if (sub.name === 'remove') {
      const id = String(A.id || '').trim().toLowerCase(), pool = (await this.st.get('gk:pool').catch(() => null)) || [];
      const ix = Array.isArray(pool) ? pool.findIndex(e => e && keyId(e.k) === id) : -1;
      if (ix < 0) return say('❌ Không có khóa trong kho với mã `' + mdq(id) + '`. (Khóa từ secret không gỡ được bằng lệnh này — dùng `npx wrangler secret delete GEMINI_API_KEY`.) Xem mã bằng `/gemini list`.');
      const gone = pool.splice(ix, 1)[0]; await this.st.put('gk:pool', pool); await this.aiKeys(); if (this.gkSt) delete this.gkSt[id];
      await this.grLog({ a: 'gemini-remove', id: did, r: id, by: did });
      return say('🗑️ Đã xóa khóa `' + id + '` ' + maskKey(gone.k) + ' khỏi kho. Còn **' + this._gkN + '** khóa.');
    }
    if (sub.name === 'test') {
      const keys = await this.aiKeys(), want = String(A.id || '').trim().toLowerCase(), pick = want ? keys.filter(k => k.id === want) : keys.slice(0, 6);
      if (!pick.length) return say(keys.length ? '❌ Không có khóa mã `' + mdq(want) + '`.' : '🔑 Chưa có khóa nào để kiểm tra.');
      const run = async () => { const out = []; for (const k of pick) { const r = await aiAsk({ ...this.env, GEMINI_API_KEY: k.k }, 'Trả lời đúng một chữ: OK', { name: 'test', mem: {}, timeout: 9000 }); const st = this.gkSt = this.gkSt || {}; const s = st[k.id] = st[k.id] || { uses: 0, fails: 0, last: 0, err: '', rest: 0 }; s.uses++; s.last = Date.now(); if (r.ok) { s.err = ''; s.rest = 0; } else { s.fails++; s.err = r.why || '?'; } out.push({ k, r }); } return out; };
      return await this.dcSlow(it, run(), out => ({ content: '🧪 Kết quả kiểm tra:\n' + out.map(x => '`' + x.k.id + '` ' + maskKey(x.k.k) + ' → ' + (x.r.ok ? '✅ dùng được (`' + x.r.model + '`)' : '❌ ' + ({ key: 'sai khóa / bị khóa / chưa bật Gemini API', quota: 'hết lượt', busy: 'Google đang quá tải', net: 'lỗi mạng (thử đặt GEMINI_PROXY_URL)', model: 'mô hình không dùng được', blocked: 'nội dung bị chặn', empty: 'trả rỗng' }[x.r.why] || x.r.why))).join('\n'), allowed_mentions: { parse: [] } }), true);
    }
    return say('Lệnh con không hợp lệ.');
  }
  async dcGeminiModal(it, did, R) {                              // hộp thoại /gemini add: khóa chỉ đi qua hộp thoại riêng tư, không hiện trong kênh
    const say = c => ({ type: 4, data: { content: String(c).slice(0, 1900), flags: 64, allowed_mentions: { parse: [] } } });
    if (!atLeast(R.role, 'owner')) return say('⛔ Chỉ **chủ web** được thêm khóa Gemini.');
    if (String(it.data.custom_id) !== 'gk:add') return say('Hộp nhập không hợp lệ.');
    const v = modalVals(it.data), k = String(v.key || '').trim(), nm = cleanText(v.name || '').slice(0, 24);
    if (!looksLikeGeminiKey(k)) return say('⚠ Khóa không đúng dạng (phải bắt đầu bằng `AIza…`, lấy ở aistudio.google.com/apikey). Không lưu gì cả.');
    const all = await this.aiKeys(), id = keyId(k); if (all.some(x => x.k === k)) return say('ℹ️ Khóa này đã có trong máy chủ (mã `' + id + '`).');
    const pool = (await this.st.get('gk:pool').catch(() => null)) || []; if (pool.length >= 10) return say('⚠ Kho đã đủ 10 khóa — `/gemini remove` bớt trước.');
    pool.push({ k, n: nm, by: did, at: Date.now() }); await this.st.put('gk:pool', pool); await this.aiKeys();
    await this.grLog({ a: 'gemini-add', id: did, r: id, by: did });
    return say('✅ Đã thêm khóa `' + id + '` ' + maskKey(k) + (nm ? ' (“' + mdq(nm) + '”)' : '') + '. Máy chủ có **' + this._gkN + '** khóa — bot tự xoay vòng và chuyển khóa khi hết lượt.\nDùng `/gemini test` để thử khóa vừa thêm.');
  }

  /* ------------------------------------------------------------ /role · /relink ------------------------------------------------------------ */
  cmdList(role) {                                                // lệnh dùng được theo cấp (hiện trong /relink)
    const L = ['🙂 member: `/me` `/online` `/top` `/bank` `/ask` `/relink`'];
    if (rankOf(role) >= 2) L.push('🛠️ quản lí: `/shadow` (chỉnh chỉ số game 2D + 3D, Stick Fight, Elemental Arena) · `/watch`');
    if (rankOf(role) >= 3) L.push('🛡️ admin: `/shadow` (cả xu, tên game, preset) · `/coin` `/find` `/announce` · `/gemini list` · `/role list`');
    if (rankOf(role) >= 4) L.push('👑 chủ web: `/role grant|revoke` · `/relink user:` · `/gemini add|remove|test`');
    return L.join('\n');
  }
  relinkCard(did, R, title) {
    return title + '\n• Quyền: **' + (ROLE_LABEL[R.role] || R.role) + '**\n• Nguồn: ' + srcText(R.src) + (R.src === 'grant' ? '\n• Thời hạn: ' + expText(R.exp) : '')
      + '\n• Tài khoản web: ' + (R.acc ? '**' + mdq(R.acc.n) + '** (đã liên kết)' : 'chưa liên kết — gõ `/link` + mã lấy ở web → Tài khoản → “Liên kết Discord”') + '\n\n' + this.cmdList(R.role);
  }
  async dcRelink(it, did, R) {                                   // /relink: xem lại quyền của mình · chủ web: /relink user:@ action:check|reset|unlink để sửa quyền người khác
    const say = c => ({ type: 4, data: { content: String(c).slice(0, 1900), flags: 64, allowed_mentions: { parse: [] } } });
    const A = {}; for (const o of (it.data && it.data.options) || []) A[o.name] = o.value;
    if (!this.lim('rl:' + did, 10, 60000)) return say('⏳ Thử quá nhiều lần — đợi một phút.');
    if (!A.user) {
      if (R.acc && R.acc.dc && R.acc.dc.id === did) { const u = it.member.user, nn = String(u.global_name || u.username || '').slice(0, 40); if (nn && R.acc.dc.n !== nn) { R.acc.dc.n = nn; await this.saveAcc(R.acc).catch(() => { }); } }
      return say(this.relinkCard(did, R, '🔄 **Đã kiểm tra lại quyền của bạn**'));
    }
    if (!atLeast(R.role, 'owner')) return say('⛔ Chỉ **chủ web** được dùng `/relink user:` để sửa quyền người khác. Gõ `/relink` (không chọn người) để xem quyền của chính bạn.');
    const tid = String(A.user), act = ['check', 'reset', 'unlink'].includes(A.action) ? A.action : 'check';
    if (!/^\d{5,25}$/.test(tid)) return say('Hãy chọn người cần kiểm tra.');
    const ru = it.data.resolved && it.data.resolved.users && it.data.resolved.users[tid]; if (ru && ru.bot) return say('⛔ Bot không có quyền để sửa.');
    const before = await this.dcRole(tid); let did_ = [];
    if (act !== 'check') {
      if (before.role === 'owner') return say('👑 Đây là chủ web — không thể hạ quyền hay hủy liên kết.');
      const g = await this.grLive(Date.now());
      if (g[tid]) { const old = g[tid]; delete g[tid]; this._gr = g; await this.grSave(); await this.grLog({ a: 'revoke', id: tid, r: old.r, by: did, note: 'relink ' + act }); did_.push('thu hồi role **' + old.r + '** đã trao'); }
      if (act === 'unlink' && before.acc && before.acc.dc && before.acc.dc.id === tid) {
        const a = before.acc; delete a.dc; await this.saveAcc(a); await this.st.del('d:' + tid).catch(() => { }); this.syncMe(a, '🔗 Chủ web đã hủy liên kết Discord của tài khoản này');
        await this.grLog({ a: 'unlink', id: tid, r: a.n, by: did }); did_.push('hủy liên kết với tài khoản web **' + mdq(a.n) + '** (họ phải `/link` lại)');
      }
      if (!did_.length) did_.push('không có gì để sửa (không có role được trao' + (act === 'unlink' ? ', không có liên kết' : '') + ')');
    }
    const after = act === 'check' ? before : await this.dcRole(tid);
    return say('🔧 **/relink** <@' + tid + '> — ' + ({ check: 'kiểm tra', reset: 'đưa về quyền gốc', unlink: 'hủy liên kết' }[act]) + '\n• Trước: **' + (ROLE_LABEL[before.role] || before.role) + '** (' + srcText(before.src) + ')\n• Sau: **' + (ROLE_LABEL[after.role] || after.role) + '** (' + srcText(after.src) + ')' + (after.src === 'grant' ? ' · ' + expText(after.exp) : '')
      + '\n• Tài khoản web: ' + (after.acc ? '**' + mdq(after.acc.n) + '**' : 'chưa liên kết') + (did_.length ? '\n• Đã làm: ' + did_.join('; ') : '') + (act === 'check' && before.src !== 'grant' ? '\n_Muốn sửa: `action:reset` (bỏ role được trao) hoặc `action:unlink` (cắt liên kết)._' : ''));
  }
  async dcRoleCmd(it, did, R) {                                  // /role grant | revoke | list | log
    const say = c => ({ type: 4, data: { content: String(c).slice(0, 1900), flags: 64, allowed_mentions: { parse: [] } } });
    const sub = ((it.data && it.data.options) || [])[0] || {}, A = {}; for (const o of sub.options || []) A[o.name] = o.value;
    const now = Date.now();
    if (sub.name === 'list') {
      const g = await this.grLive(now), ids = Object.keys(g).sort((a, b) => rankOf(g[b].r) - rankOf(g[a].r) || (g[a].e || 9e15) - (g[b].e || 9e15));
      const mails = splitIds(this.env.ADMIN_EMAILS).length;
      return say('📜 **Danh sách quyền**\n👑 Chủ web: <@' + OWNER_ID_FALLBACK + '> + mọi tài khoản web có email chủ web\n🛡️ Admin vĩnh viễn theo email (ADMIN_EMAILS): **' + mails + '** email\n\n' + (ids.length ? ids.map(id => '• <@' + id + '> — ' + ROLE_LABEL[g[id].r] + ' — ' + expText(g[id].e) + ' — trao bởi <@' + g[id].by + '>').join('\n') : '_Chưa trao role nào bằng `/role grant`._'));
    }
    if (sub.name === 'log') {
      const l = ((await this.st.get('dr:log').catch(() => null)) || []).slice(-15).reverse();
      const T = { grant: '➕ trao', update: '✏️ đổi', revoke: '➖ thu hồi', expire: '⌛ hết hạn', unlink: '✂️ hủy liên kết', 'gemini-add': '🔑 thêm khóa Gemini', 'gemini-remove': '🗑️ xóa khóa Gemini' };
      return say(l.length ? '🧾 **Nhật ký quyền** (mới nhất ở trên):\n' + l.map(e => '• <t:' + Math.floor(e.at / 1000) + ':R> ' + (T[e.a] || e.a) + (e.a.startsWith('gemini') ? ' `' + mdq(e.r) + '`' : ' <@' + e.id + '>' + (e.r ? ' (' + mdq(e.r) + ')' : '') + (e.e ? ' · hết hạn <t:' + Math.floor(e.e / 1000) + ':R>' : '')) + ' · bởi ' + (/^\d+$/.test(String(e.by)) ? '<@' + e.by + '>' : mdq(e.by))).join('\n') : '🧾 Chưa có thay đổi quyền nào.');
    }
    if (!atLeast(R.role, 'owner')) return say('⛔ Chỉ **chủ web** được trao / thu hồi role. Admin dùng được `/role list` và `/role log`.');
    const tid = String(A.user || ''); if (!/^\d{5,25}$/.test(tid)) return say('Hãy chọn người.');
    const ru = it.data.resolved && it.data.resolved.users && it.data.resolved.users[tid]; if (ru && ru.bot) return say('⛔ Không thể trao role cho bot.');
    if (!this.lim('rg:' + did, 20, 60000)) return say('⏳ Thao tác quá nhanh — đợi một chút.');
    const cur = await this.dcRole(tid);
    if (sub.name === 'grant') {
      const rl = String(A.role || ''), dk = DURATIONS[A.duration] ? A.duration : 'inf';
      if (!GRANTABLE.includes(rl)) return say('Role chỉ có thể là `admin` hoặc `manager`.');
      if (cur.role === 'owner') return say('👑 Người này đã là chủ web — không cần (và không thể) trao role.');
      if (cur.src === 'admin-mail' && rl === 'manager') return say('ℹ️ Người này đã là admin vĩnh viễn (ADMIN_EMAILS) — cao hơn quản lí nên không cần trao.');
      const g = await this.grLive(now), had = g[tid], e = DURATIONS[dk][0] ? now + DURATIONS[dk][0] : 0;
      g[tid] = { r: rl, e, at: now, by: did, n: String(ru && (ru.global_name || ru.username) || '').slice(0, 40) }; this._gr = g; await this.grSave();
      await this.grLog({ a: had ? 'update' : 'grant', id: tid, r: rl, e, by: did });
      const t = await this.dcRole(tid); if (t.acc) this.syncMe(t.acc, '🛡️ Bạn vừa được trao quyền ' + rl + ' trên Discord');
      return say('✅ Đã ' + (had ? 'đổi' : 'trao') + ' <@' + tid + '> quyền **' + ROLE_LABEL[rl] + '** — ' + expText(e) + '.' + (t.acc ? '' : '\n_Người này chưa `/link` tài khoản web nên lệnh cơ bản (`/me`, `/bank`…) vẫn cần liên kết; lệnh quản trị thì dùng được ngay._') + '\nThu hồi: `/role revoke`. Kiểm tra: `/relink user:`.');
    }
    if (sub.name === 'revoke') {
      const g = await this.grLive(now), had = g[tid];
      if (!had) return say('ℹ️ <@' + tid + '> không có role nào do `/role grant` trao' + (cur.src === 'admin-mail' ? ' — họ là admin nhờ email trong ADMIN_EMAILS (muốn thu hồi phải xóa email khỏi cấu hình)' : cur.role === 'owner' ? ' — đây là chủ web' : '') + '. Quyền hiện tại: **' + ROLE_LABEL[cur.role] + '**.');
      delete g[tid]; this._gr = g; await this.grSave(); await this.grLog({ a: 'revoke', id: tid, r: had.r, by: did });
      const after = await this.dcRole(tid); if (after.acc) this.syncMe(after.acc, '🛡️ Quyền ' + had.r + ' trên Discord của bạn đã bị thu hồi');
      return say('✅ Đã thu hồi quyền **' + ROLE_LABEL[had.r] + '** của <@' + tid + '>. Quyền hiện tại: **' + ROLE_LABEL[after.role] + '** (' + srcText(after.src) + ').');
    }
    return say('Lệnh con không hợp lệ.');
  }
  async dcBank(it, did, lvl, acc) {                              // /bank balance | send | history — xu chuyển giữa các tài khoản ĐÃ LIÊN KẾT Discord
    const say = (c, pub, users) => ({ type: 4, data: { content: String(c).slice(0, 1900), flags: pub ? 0 : 64, allowed_mentions: { parse: [], users: users || [] } } });
    if (lvl === 'none' || (lvl === 'user' && !acc)) return say('🔗 Bạn chưa liên kết tài khoản web. Vào web → **Tài khoản** → “Liên kết Discord” lấy mã, rồi gõ `/link` + mã.');
    const sub = ((it.data && it.data.options) || [])[0] || {}, A = {}; for (const o of sub.options || []) A[o.name] = o.value;
    const own = lvl === 'admin';                                  // chủ web (admin vĩnh viễn): luôn có 1 tỉ xu nên chuyển KHÔNG bị trừ
    if (sub.name === 'balance') return say(own ? '💰 Bạn là **chủ web** — luôn có **' + vnum(CO_MAX) + ' xu**; chuyển bao nhiêu cũng không bị trừ.' : '💰 Số dư của bạn: **' + vnum(coOf(acc, false)) + ' xu**.');
    if (sub.name === 'history') {
      const l = acc && Array.isArray(acc.bk) ? acc.bk.slice(-10).reverse() : [];
      if (!l.length) return say('📒 Chưa có giao dịch nào.');
      return say('📒 **' + l.length + ' giao dịch gần nhất**\n' + l.map(x => (x.o === 'in' ? '⬅️ nhận **' + vnum(x.a) + ' xu** từ ' : '➡️ chuyển **' + vnum(x.a) + ' xu** cho ') + mdq(x.n || '?') + ' · <t:' + Math.floor((+x.t || 0) / 1000) + ':R>').join('\n'));
    }
    if (sub.name === 'send') return await this.bankSend(it, did, own, acc, A);
    return say('Lệnh không hợp lệ.');
  }
  async bankSend(it, did, own, acc, A) {
    const say = (c, pub, users) => ({ type: 4, data: { content: String(c).slice(0, 1900), flags: pub ? 0 : 64, allowed_mentions: { parse: [], users: users || [] } } });
    if (String(this.env.DISCORD_BANK_ADMIN_ONLY || '').trim() === '1' && !own) return say('⛔ Hiện chỉ **chủ web** được chuyển xu.');
    const tid = String(A.user || ''), amt = Number(A.amount);
    if (!/^\d{5,25}$/.test(tid)) return say('Hãy chọn người nhận.');
    if (!Number.isInteger(amt) || amt < 1 || amt > CO_MAX) return say('Số xu phải là số nguyên từ 1 đến ' + vnum(CO_MAX) + '.');
    if (tid === did) return say('⛔ Không thể tự chuyển xu cho chính mình.');
    const ru = it.data && it.data.resolved && it.data.resolved.users && it.data.resolved.users[tid];
    if (ru && ru.bot) return say('⛔ Không thể chuyển xu cho bot.');
    if (!this.lim('bk:' + did, 1, 3000) || !this.lim('bk:>' + tid, 3, 3000)) return say('⏳ Chậm thôi — đợi vài giây rồi chuyển tiếp.');
    const rid = await this.st.get('d:' + tid), ra0 = rid ? await this.getAcc(rid) : null;
    if (!ra0 || !ra0.dc || ra0.dc.id !== tid) return say('❌ <@' + tid + '> chưa liên kết Discord với tài khoản web nên chưa nhận xu được (vào web → **Tài khoản** → “Liên kết Discord”, rồi gõ `/link`).');
    if (this.accAdmin(ra0)) return say('⛔ Tài khoản chủ web luôn có ' + vnum(CO_MAX) + ' xu — không cần nhận thêm.');
    if (acc && acc.id === ra0.id) return say('⛔ Không thể tự chuyển xu cho chính mình.');
    const sid = acc ? acc.id : null;                              // chủ web chưa liên kết (vào bằng DISCORD_ADMIN_USER_IDS) → không có tài khoản người gửi
    await Promise.all([sid ? this.getAcc(sid) : null, this.getAcc(ra0.id)]);                // nạp cả hai tài khoản vào bộ nhớ đệm
    const sOld = sid ? this.st.peek('a:' + sid) : null, rOld = this.st.peek('a:' + ra0.id);
    if ((sid && !sOld) || !rOld) return say('⚠ Không đọc được tài khoản, thử lại sau vài giây.');
    // ↓ TỪ ĐÂY ĐẾN LÚC BẮT ĐẦU LƯU không có await nào → không lượt nào (trận vừa xong, mua đồ…) xen vào giữa để ghi đè số xu
    const s = sOld ? { ...sOld } : null, r = { ...rOld };
    if (!own && coOf(s, false) < amt) return say('❌ Không đủ xu — bạn đang có **' + vnum(coOf(s, false)) + ' xu**, cần **' + vnum(amt) + '**.');
    if (coOf(r, false) + amt > CO_MAX) return say('❌ Người nhận sẽ vượt giới hạn **' + vnum(CO_MAX) + ' xu**.');
    const u = it.member.user, from = String(s ? s.n : (it.member.nick || u.global_name || u.username || 'Chủ web')).slice(0, 24), now = Date.now();
    const log = (a, o, n) => [...(Array.isArray(a.bk) ? a.bk : []), { t: now, o, n: String(n).slice(0, 24), a: amt }].slice(-10);
    if (s) { if (!own) s.co = coOf(s, false) - amt; s.bk = log(s, 'out', r.n); }
    r.co = coOf(r, false) + amt; r.bk = log(r, 'in', from);
    const pS = s ? this.saveAcc(s).then(() => 1, () => 0) : Promise.resolve(2), pR = this.saveAcc(r).then(() => 1, () => 0);
    const [okS, okR] = await Promise.all([pS, pR]);              // 2 = không có tài khoản người gửi
    if (okS === 0 || okR === 0) {                                // lưu hỏng một bên → trả bên còn lại về như cũ để không mất / nhân đôi xu
      if (okS === 1) await this.saveAcc(sOld).catch(() => { });
      if (okR === 1) await this.saveAcc(rOld).catch(() => { });
      return say('⚠ Lưu giao dịch bị lỗi nên đã hủy — thử lại sau vài giây.');
    }
    if (s) this.syncMe(s, '💸 Đã chuyển ' + vnum(amt) + ' xu cho ' + r.n);
    this.syncMe(r, '💰 Bạn nhận ' + vnum(amt) + ' xu từ ' + from);
    return say('💸 **' + mdq(from) + '** đã chuyển **' + vnum(amt) + ' xu** cho <@' + tid + '> (**' + mdq(r.n) + '**).', true, [tid]);
  }
  fromDc(n, x) {                                                 // tin từ kênh Discord → chat Global (tên hiện "Tên (Discord)", không có thẻ role)
    x = cleanText(String(x)).slice(0, 200); if (!x) return;
    const nm = cleanName(n) || 'Discord', o = { t: 'c', ch: 'g', n: nm + ' (Discord)', ro: '', x, ts: Date.now() };
    this.hist.push({ n: o.n, ro: '', x, ts: o.ts }); if (this.hist.length > HIST_KEEP) this.hist.splice(0, this.hist.length - HIST_KEEP); this.markDirty();
    for (const q of this.c.values()) this.tx(q, o);
  }
  voice(c, m) {                                                  // chuyển tín hiệu WebRTC giữa hai người cùng phòng voice
    const o = this.c.get(m.to), d = m.d;
    if (!o || o === c || !c.p.vr || c.p.vr !== o.p.vr || !d || typeof d !== 'object' || !VC_KINDS.has(d.k)) return;
    if (!this.lim('v:' + c.id, 300, 10000)) return;
    this.tx(o, { t: 'vc', f: c.id, d });
  }

  /* ------------------------------------------------------------ xử lý tin nhắn ------------------------------------------------------------ */
  msg(c, s) {
    c.seen = Date.now();                                        // mọi tin (kể cả nhịp 'pg' mỗi 25 giây của client) = kết nối còn sống
    if (typeof s !== 'string' || s.length > 4096) return;
    let m; try { m = JSON.parse(s); } catch (e) { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'pg') return;
    if (m.t === 'tid') this.tabId(c, m.v);
    else if (m.t === 'pr') this.pres(c, m.p);
    else if (m.t === 'auth') this.auth(c, m).catch(e => this.fail(c, 'au', m.k, e));
    else if (m.t === 'acct') this.acct(c, m).catch(e => this.fail(c, 'ac', m.k, e));
    else if (m.t === 'guest') { if (!c.uid && typeof m.g === 'string' && /^PlayerGay\d{1,6}$/.test(m.g)) { c.gn = m.g; c.p.n = m.g; this.push(); } }
    else if (m.t === 'vc') this.voice(c, m);
    else if (m.t === 'j' && typeof m.r === 'string' && /^[a-z0-9][a-z0-9_.-]{0,47}$/.test(m.r)) {
      const gk = String(m.g || '?').slice(0, 8), want = m.rk ? (gk === 'arena' ? 'a' : gk === 'fps' ? 'f' : '') : '';        // want: phòng XẾP HẠNG của game nào ('a' Đấu trường · 'f' FF Nhái)
      let s2 = this.r.get(m.r);
      if (m.rk && !want) return this.tx(c, { t: 'rj', r: m.r, e: 3 });                                  // game này không có xếp hạng
      if ((s2 ? s2.rk : want) && !c.uid) return this.tx(c, { t: 'rj', r: m.r, e: 2 });                  // phòng xếp hạng: CHỈ tài khoản (member / admin) — khách bị chặn tại máy chủ
      if (s2 && !!s2.rk !== !!want && !s2.has(c)) return this.tx(c, { t: 'rj', r: m.r, e: 3 });          // phòng thường ↔ phòng xếp hạng không lẫn nhau
      if (!s2) {
        s2 = new Set(); s2.cap = Math.min(4, m.cap | 0 || 2); s2.g = gk;
        if (gk === 'fps' && !want) { s2.ffHost = c.id; s2.ffMap = 'base'; s2.ffPlaying = false; }
        if (want) { s2.rk = want; s2.cap = want === 'a' ? 2 : (m.cap | 0) >= 4 ? 4 : 2; }                // xếp hạng: Đấu trường = 1 đấu 1 · FF Nhái = 1v1 hoặc 2v2
        this.r.set(m.r, s2);
      }
      if (s2.size >= s2.cap && !s2.has(c)) return this.tx(c, { t: 'rj', r: m.r, e: 1 }); // phòng đầy
      if (s2.rk && s2.rm && s2.rm.st !== 'done' && !s2.has(c)) return this.tx(c, { t: 'rj', r: m.r, e: 4 });   // đang có trận xếp hạng → không vào giữa chừng
      s2.add(c); c.rooms.add(m.r); this.tx(c, { t: 'rj', r: m.r, rk: s2.rk || 0 });
      if (c.adm) for (const o of s2) if (o !== c && o.sec[m.r]) this.tx(c, { t: 'sc', r: m.r, s: o.sec[m.r], f: o.id });
    } else if (m.t === 'l') this.leave(c, m.r);
    else if (m.t === 'ar' && (c.adm || c.mg || c.spy)) { // admin: danh sách phòng đang có người
      const l = [];
      for (const [r, s] of this.r) if (s.size) { const mem = [...s]; l.push({ r, g: s.g || '?', n: mem.map(o => o.p.n || '?'), p: mem.some(o => o.p.st === 'p') ? 1 : 0, v: s.sp ? s.sp.size : 0 }); }
      this.tx(c, { t: 'ar', l });
    }
    else if (m.t === 'sp' && (c.adm || c.mg || c.spy) && typeof m.r === 'string') { // admin: vào xem phòng (khán giả vô hình, không chiếm chỗ)
      const s = this.r.get(m.r);
      if (!s || !s.size) return this.tx(c, { t: 'rj', r: m.r, e: 1 });
      (s.sp ||= new Set()).add(c);
      this.tx(c, { t: 'rj', r: m.r });
      for (const x of s.log || []) this.tx(c, { t: 'm', r: m.r, d: x.d, f: x.f });
      for (const id in s.last || {}) this.tx(c, { t: 'm', r: m.r, d: s.last[id], f: id });
      if (s.lastB) this.tx(c, { t: 'm', r: m.r, d: s.lastB.d, f: s.lastB.f }); // trạng thái Boss mới nhất (chế độ Boss)
      if (s.lastE) this.tx(c, { t: 'm', r: m.r, d: s.lastE.d, f: s.lastE.f }); // trạng thái quái mới nhất
      if (c.adm) for (const o of s) if (o.sec[m.r]) this.tx(c, { t: 'sc', r: m.r, s: o.sec[m.r], f: o.id });
    }
    else if (m.t === 'ax' && (c.adm || c.spy) && typeof m.r === 'string' && m.d && AX_TYPES.includes(m.d.t) && (c.adm || this.lim('ax:' + c.id, 20, 10000))) { // admin đang xem → tác động lên phòng
      const s = this.r.get(m.r);
      if (s && s.sp && s.sp.has(c) && !s.rk) {          // phòng XẾP HẠNG: admin chỉ được xem, không tác động được
        const out = { t: 'm', r: m.r, d: m.d, f: '$' }; // f:'$' do máy chủ gán, người chơi không giả được (người chơi chỉ thấy "Hệ thống")
        for (const x of s) this.tx(x, out);
        for (const x of s.sp) this.tx(x, out);
        if (m.d.t === 'rst') for (const o of s) delete o.sec[m.r];
        if (!['hp', 'fhp', 'swd', 'fad'].includes(m.d.t)) (s.log ||= []).push({ d: m.d, f: '$' });
      }
    }
    else if (m.t === 'sc' && c.rooms.has(m.r) && /^\d{5}$/.test(m.s)) { // số bí mật: chỉ chuyển cho admin trong phòng
      c.sec[m.r] = m.s;
      const s = this.r.get(m.r);
      for (const o of s) if (o !== c && o.adm) this.tx(o, { t: 'sc', r: m.r, s: m.s, f: c.id });
      for (const o of s.sp || []) if (o.adm) this.tx(o, { t: 'sc', r: m.r, s: m.s, f: c.id });
    }
    else if (m.t === 'c') this.chat(c, m);
    else if (m.t === 'e' && c.rooms.has(m.r)) {
      const s = this.r.get(m.r), d = m.d || {}, out = { t: 'm', r: m.r, d: m.d, f: c.id };
      if (d.t === 'map') { this.ffMap(c, s, m.r, d.id); return; }
      if (s.g === 'fps' && !s.rk) {
        if (d.t === 'ro') { if (c.id !== s.ffHost) return; d.map = s.ffMap || 'base'; }
        if (d.t === 'go') { if (c.id !== s.ffHost) return; d.map = s.ffMap || 'base'; s.ffPlaying = true; }
        if (d.t === 'fe') s.ffPlaying = false;
      }
      if (d.t === 'ox' && !c.adm) return;                 // kỹ năng riêng của Owner (FF Nhái): chỉ kết nối admin (đăng nhập Google đúng email chủ) mới được gửi
      if (s.rk) {                                          // phòng XẾP HẠNG: máy chủ theo dõi trận để tự tính kết quả + chặn tin gian lận (lỗi ở đây không được làm hỏng việc chuyển tin)
        let ok = true; try { ok = this.rkWatch(c, s, m.r, d) !== false; } catch (e) { console.error('rk', e && e.stack || e); }
        if (!ok) return;
      } else { try { this.obWatch(c, s, m.r, d); } catch (e) { console.error('ob', e && e.stack || e); } }      // phòng thường: chỉ quan sát để báo kết quả lên Discord
      for (const x of s) if (x !== c) this.tx(x, out);
      for (const x of s.sp || []) this.tx(x, out);
      if (d.t === 'st') (s.last ||= {})[c.id] = m.d; // trạng thái mới nhất mỗi người (đấu trường)
      else if (d.t === 'bs') s.lastB = { d: m.d, f: c.id }; // trạng thái Boss mới nhất (do chủ phòng gửi)
      else if (d.t === 'es') s.lastE = { d: m.d, f: c.id }; // trạng thái quái mới nhất (Cốt truyện / Raid, do chủ phòng gửi)
      else if (!NOLOG.has(d.t)) { (s.log ||= []).push({ d: m.d, f: c.id }); if (s.log.length > 500) s.log.shift(); }
    }
  }

  async ffMap(c, s, r, id) {
    const err = m => this.tx(c, { t: 'm', r, d: { t: 'mapErr', m }, f: '$' });
    if (!s || s.g !== 'fps' || s.rk || c.id !== s.ffHost || s.ffPlaying) return err('Chỉ chủ phòng FF Nhái mới chọn map trước khi bắt đầu trận.');
    if (id !== 'base' && id !== 'big') return err('Bản đồ không hợp lệ.');
    if (id === 'big') {
      const acc = c.uid ? await this.getAcc(c.uid).catch(() => null) : null;
      if (!acc || !shOf(acc).includes('ffmap')) return err('Cần mua Đảo Chiến Trường trong Cửa hàng với giá 367.000 xu.');
    }
    if (this.r.get(r) !== s || c.id !== s.ffHost || s.ffPlaying) return err('Phòng đã bắt đầu hoặc chủ phòng đã thay đổi.');
    s.ffMap = id;
    const out = { t: 'm', r, d: { t: 'map', id }, f: c.id };
    for (const x of s) this.tx(x, out);
    for (const x of s.sp || []) this.tx(x, out);
  }

  leave(c, r) {
    const s = this.r.get(r);
    if (s && s.sp) s.sp.delete(c);
    if (!s || !s.has(c)) return;
    if (!s.rk && s.ob) { try { this.obLeave(c, s, r); } catch (e) { console.error('ob', e && e.stack || e); } }
    if (s.rk) { try { this.rkLeave(c, s, r); } catch (e) { console.error('rk', e && e.stack || e); } }      // xếp hạng: rời giữa trận = thua (tính trước khi bỏ khỏi phòng)
    s.delete(c);
    if (s.g === 'fps' && s.ffHost === c.id) s.ffHost = s.size ? [...s][0].id : null;
    c.rooms.delete(r); delete c.sec[r];
    if (c.p.vr === r) { delete c.p.vr; this.push(); }
    for (const o of s) this.tx(o, { t: 'rl', r, id: c.id });
    for (const o of s.sp || []) this.tx(o, { t: 'rl', r, id: c.id });
    if (!s.size) this.r.delete(r);
  }

  // ---- F5 / mất mạng: tab đã đóng mà máy chủ chưa nhận được tin đóng thì nhân vật cũ vẫn đứng lại trong sảnh / phòng ("bản sao") → dọn bằng 2 cách ----
  //   1) mỗi tab có mã riêng (sessionStorage, giữ nguyên khi F5): kết nối mới báo mã → mọi kết nối cũ CÙNG MÃ bị đuổi ngay (hai tab khác nhau vẫn song song được).
  //   2) kết nối im lặng quá LIVE_MS (client gửi nhịp 25 giây / lần) bị đóng.
  tabId(c, v) {
    if (typeof v !== 'string' || !/^[A-Za-z0-9_-]{8,40}$/.test(v)) return;
    c.tid = v;
    for (const o of [...this.c.values()]) if (o !== c && o.tid === v) this.evict(o);
  }
  evict(o) { this.tx(o, { t: 'dup' }); try { o.ws.close(1000, 'replaced'); } catch (e) { } this.bye(o); }
  armLive() { if (!this.lv) this.lv = setInterval(() => { try { this.liveSweep(); } catch (e) { console.error('live', e && e.stack || e); } }, 20000); }
  liveSweep() {
    const now = Date.now();
    for (const c of [...this.c.values()]) if (now - c.seen > LIVE_MS) { try { c.ws.close(1001, 'idle'); } catch (e) { } this.bye(c); }
    if (!this.c.size) { clearInterval(this.lv); this.lv = 0; }
  }
  petAnnounce(n, id) {                                          // có người quay trúng pet Huyền thoại → báo cả sảnh
    const p = PETS[id]; if (!p) return;
    const o = { t: 'c', ch: 's', n: '🎰 Gacha', x: '🎉 ' + String(n).slice(0, 24) + ' vừa quay trúng ' + p.ic + ' ' + p.n + ' — ' + PET_RN[p.r] + '!', ts: Date.now(), tt: 1 };
    for (const q of this.c.values()) this.tx(q, o);
  }

  bye(c) {
    if (!this.c.delete(c.id)) return;
    for (const s of this.r.values()) if (s.sp) s.sp.delete(c);
    for (const r of [...c.rooms]) this.leave(c, r);
    this.push();
    if (!this.c.size && !this.always) this.br.stopSoon();
    if (!this.c.size) { clearInterval(this.lv); this.lv = 0; this.flush(); }                             // hết người → ghi chat vào KV ngay
  }
}

export default {
  fetch(req, env) {
    const u = new URL(req.url);
    if (u.pathname === '/ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('Cần WebSocket', { status: 426 });
      return env.HUB.get(env.HUB.idFromName('lobby')).fetch(req);
    }
    if (u.pathname === '/ws/elobby' || u.pathname.startsWith('/api/el/')) return env.ELOBBY.get(env.ELOBBY.idFromName('main')).fetch(req);
    if (u.pathname.startsWith('/ws/ematch/')) { const id = u.pathname.split('/')[3] || ''; if (!/^[a-z0-9]{6,32}$/.test(id)) return new Response('bad', { status: 400 }); return env.EMATCH.get(env.EMATCH.idFromName(id)).fetch(req); }
    if (u.pathname.startsWith('/ws/hroom/')) { const id = (u.pathname.split('/')[3] || '').toUpperCase(); if (!/^[A-Z0-9]{4,8}$/.test(id)) return new Response('bad', { status: 400 }); return env.HROOM.get(env.HROOM.idFromName(id)).fetch(req); }
    if (u.pathname.startsWith('/ws/sfroom/')) { const id = (u.pathname.split('/')[3] || '').toUpperCase(); if (!/^[A-Z0-9]{4,8}$/.test(id)) return new Response('bad', { status: 400 }); return env.SFROOM.get(env.SFROOM.idFromName(id)).fetch(req); }
    if (u.pathname === '/api/config' || u.pathname === '/api/discord' || u.pathname === '/api/status' || u.pathname.startsWith('/api/sf/') || u.pathname.startsWith('/api/ag/') || u.pathname.startsWith('/api/skm/') || u.pathname.startsWith('/api/az/') || u.pathname.startsWith('/api/bk/')) return env.HUB.get(env.HUB.idFromName('lobby')).fetch(req);
    if (u.pathname === '/api/status') return Response.json({ ok: 1, v: 2, kv: !!env.KV, google: !!env.GOOGLE_CLIENT_ID, owner: !!env.OWNER_EMAIL, ai: !!env.GEMINI_API_KEY, bot: !!env.DISCORD_BOT_TOKEN }, { headers: { 'cache-control': 'no-store' } });
    return new Response('Not found', { status: 404 });
  }
};
