/* ============================================================================
   roles.js — PHÂN QUYỀN BOT DISCORD (thuần dữ liệu, chạy được cả trong Node để kiểm thử).
   Bốn cấp (thấp → cao):   member < manager (quản lí) < admin < owner (chủ web)
     • owner   : ID Discord của chủ web (AI_OWNER_IDS / DISCORD_ADMIN_USER_IDS) HOẶC tài khoản web đã liên kết có email chủ web
                 (OWNER_EMAIL / pshadowyeager@gmail.com). Không ai thu hồi được. Là người duy nhất trao / thu hồi role, /relink người khác,
                 thêm / xóa khóa Gemini.
     • admin   : email trong ADMIN_EMAILS (vĩnh viễn) HOẶC được chủ web trao bằng /role grant (có thể kèm thời hạn).
                 Chỉnh chỉ số MỌI game + xu + tên game + /find /coin /announce + xem danh sách khóa Gemini (đã che).
     • manager : được chủ web trao bằng /role grant (có thể kèm thời hạn). Chỉnh chỉ số game 2D + 3D, xem trận (/watch).
     • member  : tài khoản web đã /link — lệnh cơ bản (/me /online /top /bank /ask /relink /unlink).
     • none    : chưa liên kết — chỉ /link, /relink, /ask.
   Role được trao lưu theo ID DISCORD (khóa kho 'dr:all'), kiểm tra lại ở MỖI lệnh nên thu hồi / hết hạn có hiệu lực ngay.
   ============================================================================ */
export const ROLE_RANK = { none: 0, member: 1, manager: 2, admin: 3, owner: 4 };
export const ROLE_LABEL = { none: '🔒 chưa liên kết', member: '🙂 member', manager: '🛠️ quản lí', admin: '🛡️ admin', owner: '👑 chủ web' };
export const OWNER_EMAIL_FALLBACK = 'pshadowyeager@gmail.com';                 // email chủ web (luôn đúng dù chưa cấu hình OWNER_EMAIL)
export const OWNER_ID_FALLBACK = '1424379453164879953';                         // ID Discord của chủ web (trùng AI_OWNER_IDS trong ai.js)
export const GRANTABLE = ['admin', 'manager'];                                  // role có thể trao bằng /role grant

// thời hạn: khóa → [mili-giây (0 = vô hạn), nhãn]
export const DURATIONS = {
  '15m': [9e5, '15 phút'], '30m': [18e5, '30 phút'], '1h': [36e5, '1 giờ'], '6h': [216e5, '6 giờ'], '1d': [864e5, '1 ngày'],
  '3d': [2592e5, '3 ngày'], '1w': [6048e5, '1 tuần'], '30d': [2592e6, '30 ngày'], inf: [0, 'vô hạn']
};
export const rankOf = r => ROLE_RANK[r] | 0;
export const atLeast = (role, min) => rankOf(role) >= rankOf(min);
export const normMail = e => String(e || '').trim().toLowerCase();
export const splitIds = s => String(s || '').split(/[,\s]+/).map(x => x.trim()).filter(Boolean);

// một bản ghi trao role còn hiệu lực?
export const grantLive = (g, now) => !!(g && ROLE_RANK[g.r] && GRANTABLE.includes(g.r) && (!g.e || g.e > now));
export const cleanGrants = raw => {                                             // lọc kho thô: chỉ giữ ID hợp lệ + role hợp lệ
  const o = {}; if (raw && typeof raw === 'object') for (const id of Object.keys(raw)) {
    const g = raw[id]; if (!/^\d{5,25}$/.test(id) || !g || !GRANTABLE.includes(g.r)) continue;
    o[id] = { r: g.r, e: Number.isFinite(+g.e) && +g.e > 0 ? Math.floor(+g.e) : 0, at: +g.at || 0, by: String(g.by || '').slice(0, 25), n: String(g.n || '').slice(0, 40) };
  }
  return o;
};
export const sweepGrants = (grants, now) => { const o = {}, gone = []; for (const id of Object.keys(grants)) (grantLive(grants[id], now) ? (o[id] = grants[id]) : gone.push(id)); return { grants: o, gone }; };

/* ------------------------------------------------------------ XÁC ĐỊNH ROLE ------------------------------------------------------------
   in: { did, env, acc (tài khoản web đã liên kết hoặc null), grants (đã lọc), now }
   out: { role, src, perm, exp, grant }
     src: 'owner-id' | 'owner-mail' | 'admin-mail' | 'grant' | 'linked' | 'none'
     perm: true nếu là quyền VĨNH VIỄN theo cấu hình (owner / email admin) — dùng cho ngân hàng xu (chủ web không bị trừ xu)  */
export function resolveRole(o) {
  const { did, acc, grants, now } = o, env = o.env || {};
  const ownerIds = new Set([OWNER_ID_FALLBACK, ...splitIds(env.AI_OWNER_IDS), ...splitIds(env.DISCORD_ADMIN_USER_IDS)]);
  if (ownerIds.has(String(did))) return { role: 'owner', src: 'owner-id', perm: true, exp: 0, grant: null };
  const em = acc && acc.em ? normMail(acc.em) : '';
  const ownerMails = new Set([normMail(env.OWNER_EMAIL), OWNER_EMAIL_FALLBACK].filter(Boolean));
  if (acc && (acc.ow || (em && ownerMails.has(em)))) return { role: 'owner', src: 'owner-mail', perm: true, exp: 0, grant: null };
  const admMails = new Set(splitIds(env.ADMIN_EMAILS).map(normMail));
  const g = grants && grants[String(did)];
  let best = { role: acc ? 'member' : 'none', src: acc ? 'linked' : 'none', perm: false, exp: 0, grant: null };
  if (acc && em && admMails.has(em)) best = { role: 'admin', src: 'admin-mail', perm: true, exp: 0, grant: null };
  if (grantLive(g, now) && rankOf(g.r) > rankOf(best.role)) best = { role: g.r, src: 'grant', perm: false, exp: g.e || 0, grant: g };
  return best;
}

/* ------------------------------------------------------------ MA TRẬN QUYỀN LỆNH ------------------------------------------------------------
   Lệnh /shadow: lệnh con → cấp tối thiểu. Quản lí chỉnh được game 2D + 3D; admin chỉnh được MỌI thứ (xu, tên game, reset tất cả, preset). */
export const SHADOW_MIN = {
  // 3D (FF Nhái) · 2D (Đấu trường: Cốt truyện / Raid / PvP) · Stick Fight 2D · Elemental Arena 3D → quản lí trở lên
  ffboss: 'manager', ffdmg: 'manager', ffgap: 'manager', fflock: 'manager', ffspeed: 'manager', ffskill: 'manager',
  storyboss: 'manager', storymob: 'manager', storyscale: 'manager', raidboss: 'manager', raidrule: 'manager',
  playerhp: 'manager', playerstat: 'manager', lvmax: 'manager', sword: 'manager',
  sfstat: 'manager', sfmatch: 'manager', eastat: 'manager', eamatch: 'manager',
  show: 'manager', log: 'manager',
  // kinh tế / thương hiệu / dọn tất cả → admin trở lên
  coinrate: 'admin', title: 'admin', preset: 'admin'
};
export const resetMin = scope => (scope === 'all' ? 'admin' : 'manager');
// lệnh ngoài /shadow → cấp tối thiểu
export const CMD_MIN = {
  link: 'none', relink: 'none', ask: 'none', unlink: 'member', me: 'member', online: 'member', top: 'member', bank: 'member',
  watch: 'manager', announce: 'admin', coin: 'admin', find: 'admin', gemini: 'admin', role: 'admin'                       // role: admin chỉ được xem list; trao / thu hồi do worker chặn riêng (chủ web)
};
export const denyText = (role, min) => role === 'none'
  ? '🔗 Bạn chưa liên kết tài khoản web. Vào web → **Tài khoản** → “Liên kết Discord” lấy mã, rồi gõ `/link` + mã.'
  : '⛔ Lệnh này cần quyền **' + (ROLE_LABEL[min] || min) + '** trở lên — quyền hiện tại của bạn: **' + (ROLE_LABEL[role] || role) + '**. Dùng `/relink` để xem lại quyền.';

/* ------------------------------------------------------------ TIỆN ÍCH HIỂN THỊ ------------------------------------------------------------ */
export const durLabel = k => (DURATIONS[k] ? DURATIONS[k][1] : '?');
export const expText = e => (e ? '⏳ hết hạn <t:' + Math.floor(e / 1000) + ':R> (<t:' + Math.floor(e / 1000) + ':f>)' : '♾️ không giới hạn');
export const srcText = s => ({
  'owner-id': 'ID Discord chủ web', 'owner-mail': 'tài khoản web chủ (' + OWNER_EMAIL_FALLBACK + ')', 'admin-mail': 'email admin vĩnh viễn (ADMIN_EMAILS)',
  grant: 'chủ web trao bằng /role grant', linked: 'tài khoản web đã liên kết', none: 'chưa liên kết tài khoản'
}[s] || s);
// che khóa API: giữ 4 ký tự đầu + 4 ký tự cuối  (AIza…x9Qd) — KHÔNG BAO GIỜ hiện khóa đầy đủ
export const maskKey = k => { k = String(k || ''); return k.length <= 10 ? '•••' : k.slice(0, 4) + '…' + k.slice(-4) + ' (' + k.length + ' ký tự)'; };
export const looksLikeGeminiKey = k => /^AIza[0-9A-Za-z_\-]{30,60}$/.test(String(k || '').trim());
export const keyId = k => { let h = 5381; k = String(k); for (let i = 0; i < k.length; i++) h = ((h << 5) + h + k.charCodeAt(i)) >>> 0; return h.toString(36).padStart(6, '0').slice(-6); };   // mã ngắn ổn định để nhắc tới 1 khóa mà không lộ khóa
