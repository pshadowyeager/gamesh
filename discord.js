/* ============================================================================
   discord.js — CẤU HÌNH SỐNG (live config) + BOT DISCORD cho GAME.
   Ý tưởng: các con số cân bằng (máu boss, Raid, chỉ số người chơi…) KHÔNG sửa trong code nữa.
   Mod gõ lệnh /shadow … trong server Discord → worker kiểm tra chữ ký + quyền → lưu "ghi đè" (override) vào kho của máy chủ
   → trình duyệt người chơi tải /api/config khi mở web (public/gcfg.js) và áp đè lên số mặc định. KHÔNG cần deploy lại.
   File này chạy cả trong Node (để kiểm thử) vì chỉ dùng Web Crypto + fetch chuẩn.
   ============================================================================ */

import { SHADOW_MIN, resetMin, atLeast, denyText, ROLE_LABEL } from './roles.js';

const enc = new TextEncoder();

/* ------------------------------------------------------------------ DANH MỤC (phải khớp public/ar_mob.js, ar_data.js, fps_bossai.js, ar_raid.js) ------------------------------------------------------------------ */
export const GC_FF = { 1: ['KẺ CÀN QUÉT', 200], 2: ['THIẾT GIÁP', 300], 3: ['XẠ THỦ BÓNG ĐÊM', 150] };          // FF Nhái: tên + máu mặc định (100 × hệ số)
export const GC_BOSS = {                                                                                        // Cốt truyện: 7 boss chương
  bFire: ['Hỏa Ngưu Vương', 1100], bIce: ['Nữ Hoàng Sương Giá', 1700], bWind: ['Phong Ưng Tối Thượng', 2300], bEarth: ['Thạch Cự Nhân', 3300],
  bLight: ['Lôi Điểu', 4300], bHoly: ['Thiên Sứ Sa Ngã', 5600], bVoid: ['Chúa Tể Hư Vô', 9500]
};
export const GC_MOB = {                                                                                         // Cốt truyện: 21 quái thường
  imp: ['Ma Lửa', 26], fsh: ['Xạ Thủ Lửa', 22], fbr: ['Hỏa Binh', 78], spr: ['Linh Băng', 28], isn: ['Tinh Băng', 24], igd: ['Hộ Vệ Băng', 90],
  wsp: ['Gió Hú', 22], wrv: ['Chim Phong', 24], wtw: ['Xoáy Gió', 40], gol: ['Thạch Binh', 110], gar: ['Xạ Thủ Đá', 34], gch: ['Tinh Thạch', 56],
  zap: ['Điện Cầu', 18], ltm: ['Pháp Sư Sét', 36], lbt: ['Thú Lôi', 52], hac: ['Thiên Binh', 34], hpr: ['Tư Tế Sa Ngã', 46], hsw: ['Hiệp Sĩ Thánh', 96],
  shd: ['Bóng Mờ', 38], sev: ['Ác Quỷ Hư Vô', 40], sgh: ['Hồn Ma', 58]
};
export const GC_RAIDB = { G: ['Thủ Vệ Phong Ấn (màn 2)', 6000], C: ['Pháp Sư Tối Cao (màn 3)', 5200], T: ['Song Sinh — MỖI con (màn 4)', 3800], A: ['Hóa Thân (màn 5)', 12000] };
export const GC_SFSTAT = {                                                                                        // Stick Fight (2D người que): chỉ số nhân vật chung → [nhãn, mặc định, nhỏ nhất, lớn nhất]
  hpx: ['Nhân MÁU mọi nhân vật', 1, 0.1, 10], dmgx: ['Nhân SÁT THƯƠNG mọi chiêu', 1, 0.1, 10], speedx: ['Nhân TỐC ĐỘ bay / chạy', 1, 0.3, 3],
  kix: ['Nhân KI tối đa', 1, 0.1, 10], cdx: ['Nhân thời gian HỒI CHIÊU (nhỏ = hồi nhanh)', 1, 0.1, 5]
};
export const GC_EASTAT = {                                                                                        // Elemental Arena (3D): máy chủ giữ số này khi mở trận mới
  maxhp: ['MÁU tối đa mỗi người', 2500, 100, 100000], heal: ['Máu hồi mỗi bình máu nhặt được', 600, 0, 100000], hitx: ['Nhân SÁT THƯƠNG mọi đòn', 1, 0.1, 10]
};
export const GC_EL = { f: ['🔥 Lửa', 150], w: ['❄️ Băng', 150], a: ['🌪️ Gió', 150], e: ['🪨 Đất', 180], l: ['⚡ Sét', 150], h: ['✨ Ánh sáng', 150], s: ['🌑 Bóng tối', 150] };

/* ------------------------------------------------------------------ LƯỢC ĐỒ: khóa phẳng → [nhãn, mặc định, nhỏ nhất, lớn nhất] ------------------------------------------------------------------ */
export function gcSchema() {
  const S = new Map();
  for (const i in GC_FF) S.set('ff.hp.' + i, ['FF Nhái · Boss ' + i + ' ' + GC_FF[i][0] + ' (máu)', GC_FF[i][1], 1, 1e6]);
  const FD_ = { 1: 17, 2: 27, 3: 56 }, FG_ = { 1: 1.15, 2: 1.55, 3: 1.3 }, FS_ = { 1: 5, 2: 4.1, 3: 4.6 };     // mặc định trong public/fps_bossai.js: sát thương mỗi viên · khoảng nghỉ trung bình giữa 2 loạt bắn · tốc độ chạy
  for (const i in GC_FF) {
    const nm = 'FF Nhái · Boss ' + i + ' ' + GC_FF[i][0];
    S.set('ff.dmg.' + i, [nm + ' (sát thương mỗi viên đạn)', FD_[i], 1, 2000]);
    S.set('ff.gap.' + i, [nm + ' (giây nghỉ giữa 2 lần bắn)', FG_[i], 0.1, 30]);
    S.set('ff.speed.' + i, [nm + ' (tốc độ chạy)', FS_[i], 1, 20]);
  }
  for (const i of [1, 2]) S.set('ff.sk.' + i, ['FF Nhái · Boss ' + i + ' ' + GC_FF[i][0] + ' (nhân sát thương chiêu đặc biệt)', 1, 0, 20]);
  S.set('ff.lock.time', ['FF Nhái · Boss 3 (giây khóa mục tiêu trước khi bắn chết ngay)', 0.5, 0.1, 10]);
  S.set('ff.lock.cd', ['FF Nhái · Boss 3 (giây giữa 2 lần khóa)', 1.6, 0.2, 60]);
  for (const k in GC_BOSS) S.set('story.boss.' + k, ['Cốt truyện · boss ' + GC_BOSS[k][0] + ' (máu)', GC_BOSS[k][1], 10, 1e8]);
  for (const k in GC_MOB) S.set('story.mob.' + k, ['Cốt truyện · quái ' + GC_MOB[k][0] + ' (máu)', GC_MOB[k][1], 1, 1e7]);
  S.set('story.hs', ['Cốt truyện · máu quái tăng mỗi màn (hệ số)', 0.11, 0, 5]);
  S.set('story.ds', ['Cốt truyện · sát thương quái tăng mỗi màn (hệ số)', 0.04, 0, 5]);
  for (const k in GC_RAIDB) S.set('raid.hp.' + k, ['Raid · ' + GC_RAIDB[k][0] + ' (máu gốc)', GC_RAIDB[k][1], 100, 1e8]);
  S.set('raid.enr_x', ['Raid · nhân sát thương khi Cuồng Nộ', 1.7, 1, 20]);
  S.set('raid.hold', ['Raid · giây phải đứng giữ Ấn (màn 2, 5)', 3.2, 0.5, 60]);
  S.set('raid.vul_x', ['Raid · nhân sát thương boss chịu sau khi vỡ kết giới', 1.3, 1, 10]);
  for (const k in GC_EL) S.set('player.hp.' + k, ['Người chơi · máu gốc nguyên tố ' + GC_EL[k][0], GC_EL[k][1], 10, 1e6]);
  S.set('player.pt.hp', ['Người chơi · máu cộng mỗi điểm Máu (Cốt truyện/Raid)', 6, 0, 1000]);
  S.set('player.pt.mp', ['Người chơi · mana cộng mỗi điểm Mana (Cốt truyện/Raid)', 4, 0, 1000]);
  S.set('game.lvmax', ['Game · cấp độ tối đa (Cốt truyện / Raid)', 40, 10, 200]);
  S.set('story.sword', ['Cốt truyện / Raid · nhân sát thương Kiếm (Xếp hạng không bị ảnh hưởng)', 1, 0.1, 100]);
  S.set('ff.sword', ['FF Nhái · nhân sát thương kiếm lên Boss', 1, 0.1, 100]);
  S.set('ff.swrange', ['FF Nhái · tầm chém kiếm (mét)', 2.6, 1, 10]);
  S.set('coin.win', ['Xu nhận khi THẮNG trận xếp hạng', 10, 0, 1e6]);
  S.set('coin.lose', ['Xu nhận khi THUA trận xếp hạng', 1, 0, 1e6]);
  for (const k in GC_SFSTAT) S.set('sf.' + k, ['Stick Fight · ' + GC_SFSTAT[k][0], GC_SFSTAT[k][1], GC_SFSTAT[k][2], GC_SFSTAT[k][3]]);
  S.set('sf.timer', ['Stick Fight · giây mỗi hiệp', 90, 10, 600]);
  S.set('sf.need', ['Stick Fight · số hiệp cần thắng (1v1 / 2v2)', 2, 1, 3]);
  for (const k in GC_EASTAT) S.set('ea.' + k, ['Elemental Arena · ' + GC_EASTAT[k][0], GC_EASTAT[k][1], GC_EASTAT[k][2], GC_EASTAT[k][3]]);
  S.set('ea.kills', ['Elemental Arena · số mạng hạ gục để thắng', 8, 1, 50]);
  S.set('ea.minutes', ['Elemental Arena · phút tối đa mỗi trận', 8, 1, 60]);
  S.set('ea.respawn', ['Elemental Arena · giây chờ hồi sinh', 3, 1, 60]);
  S.set('ea.prot', ['Elemental Arena · giây bất tử sau hồi sinh', 1.8, 0, 15]);
  return S;
}
const SCHEMA = gcSchema();
// thiết lập dạng chữ (tên game…): khóa → [nhãn, mặc định, độ dài tối đa]
export const GC_STR = { title: ['Tên game / tiêu đề trang', 'GAME', 40] };
export function gcCleanStr(raw) {
  const o = {}; if (raw && typeof raw === 'object') for (const k of Object.keys(raw)) { const d = GC_STR[k]; if (!d) continue; const v = String(raw[k] == null ? '' : raw[k]).replace(/[<>\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, d[2]); if (v) o[k] = v; }
  return o;
}

// lọc lại một bản cấu hình thô: chỉ giữ khóa có trong lược đồ, ép số vào khoảng cho phép (chống dữ liệu rác / số vô hạn)
export function gcClean(raw) {
  const o = {};
  if (raw && typeof raw === 'object') for (const k of Object.keys(raw)) {
    const s = SCHEMA.get(k); if (!s) continue;
    let v = Number(raw[k]); if (!Number.isFinite(v)) continue;
    v = Math.min(s[3], Math.max(s[2], v)); o[k] = Math.round(v * 1000) / 1000;
  }
  return o;
}
export const gcPublic = cfg => ({ v: (cfg && cfg.v) | 0, o: gcClean(cfg && cfg.o), s: gcCleanStr(cfg && cfg.s) });

/* ------------------------------------------------------------------ XÁC THỰC DISCORD ------------------------------------------------------------------ */
const h2u = h => Uint8Array.from(h.match(/../g).map(x => parseInt(x, 16)));
export async function discordVerify(headers, body, pubHex) {
  try {
    const sig = headers.get('x-signature-ed25519'), ts = headers.get('x-signature-timestamp'); pubHex = String(pubHex || '').trim();
    if (!sig || !ts || !/^[0-9a-f]{128}$/i.test(sig) || !/^[0-9a-f]{64}$/i.test(pubHex)) return false;
    const msg = enc.encode(ts + body);
    for (const alg of [{ name: 'Ed25519' }, { name: 'NODE-ED25519', namedCurve: 'NODE-ED25519' }]) {       // runtime mới dùng 'Ed25519', bản cũ dùng 'NODE-ED25519'
      let key; try { key = await crypto.subtle.importKey('raw', h2u(pubHex), alg, false, ['verify']); } catch (e) { continue; }
      return await crypto.subtle.verify(alg.name, key, h2u(sig), msg);
    }
  } catch (e) { }
  return false;
}
export const dcIds = s => String(s || '').split(/[,\s]+/).map(x => x.trim()).filter(Boolean);
// Quyền do roles.js quyết định (owner / admin / manager / member / none) rồi worker truyền vào discordRun.
export const discordGuildOk = (it, env) => !!(it && it.guild_id && it.member && it.member.user && (!env.DISCORD_GUILD_ID || String(env.DISCORD_GUILD_ID).trim() === it.guild_id));

// gửi tin vào một kênh bằng bot (dùng cho thông báo trận); chịu 429 một lần; không bao giờ ném lỗi
export async function dcPost(env, channelId, body, f) {
  f = f || fetch;
  if (!env.DISCORD_BOT_TOKEN || !/^\d{5,25}$/.test(String(channelId || '').trim())) return false;
  for (let i = 0; i < 2; i++) {
    try {
      const r = await f('https://discord.com/api/v10/channels/' + String(channelId).trim() + '/messages', { method: 'POST', headers: { authorization: 'Bot ' + env.DISCORD_BOT_TOKEN, 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (r.ok) return true;
      if (r.status === 429) { let w = 1500; try { w = Math.min(8000, Math.ceil(((await r.json()).retry_after || 1.5) * 1000)); } catch (e) { } await new Promise(x => setTimeout(x, w)); continue; }
      try { console.error('Discord từ chối gửi tin trận: ' + r.status + (r.status === 403 ? ' — bot thiếu quyền ở kênh trận đấu' : r.status === 404 ? ' — sai ID kênh trận đấu' : '')); } catch (e) { }
      return false;
    } catch (e) { return false; }
  }
  return false;
}
// sửa tin trả lời "đang suy nghĩ…" của một lệnh (dùng khi lệnh chạy lâu hơn 3 giây, vd /find quét kho)
export async function dcFollow(it, data, f) {
  try {
    const r = await (f || fetch)('https://discord.com/api/v10/webhooks/' + it.application_id + '/' + it.token + '/messages/@original', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
    return r.ok;
  } catch (e) { return false; }
}

/* ------------------------------------------------------------------ XỬ LÝ LỆNH /shadow ------------------------------------------------------------------ */
const fmt = n => String(Math.round(n * 1000) / 1000);
const say = (content, ephemeral) => ({ type: 4, data: { content: String(content).slice(0, 1900), flags: ephemeral ? 64 : 0, allowed_mentions: { parse: [] } } });
const line = k => { const s = SCHEMA.get(k); return s ? s[0] : k; };

/* ------------------------------------------------------------------ PRESET (bộ số lưu sẵn) ------------------------------------------------------------------ */
const PRESET_NAME = /^[a-z0-9_\-]{1,20}$/;
const clampTo = (k, v) => { const s = SCHEMA.get(k); return s ? Math.round(Math.min(s[3], Math.max(s[2], v)) * 1000) / 1000 : null; };
// bộ số dựng sẵn — tính từ số mặc định nên luôn khớp lược đồ
export function presetBuiltin(name) {
  const o = {}, mul = (keys, x) => { for (const k of keys) { const s = SCHEMA.get(k); if (s) o[k] = clampTo(k, s[1] * x); } };
  const keysOf = pre => [...SCHEMA.keys()].filter(k => k.startsWith(pre));
  const hp = [...keysOf('ff.hp.'), ...keysOf('story.boss.'), ...keysOf('story.mob.'), ...keysOf('raid.hp.')], dmg = keysOf('ff.dmg.');
  if (name === 'easy') { mul(hp, 0.6); mul(dmg, 0.6); o['story.hs'] = 0.05; o['story.ds'] = 0.02; o['coin.win'] = 20; }
  else if (name === 'hard') { mul(hp, 1.8); mul(dmg, 1.4); o['story.hs'] = 0.2; o['story.ds'] = 0.08; o['raid.enr_x'] = 2.2; }
  else if (name === 'party') { o['sf.speedx'] = 1.3; o['sf.dmgx'] = 1.5; o['sf.timer'] = 45; o['ea.kills'] = 4; o['ea.minutes'] = 4; o['ea.respawn'] = 2; o['coin.win'] = 30; o['coin.lose'] = 5; o['game.lvmax'] = 80; }
  else return null;
  return o;
}
export const PRESET_BUILTIN = { easy: '😌 easy — quái / boss yếu hơn, thưởng xu cao hơn', hard: '😈 hard — quái / boss trâu hơn, Raid cuồng nộ mạnh hơn', party: '🎉 party — Stick Fight nhanh & mạnh, Elemental ngắn, xu thưởng lớn' };
export function cleanPresets(raw) {
  const o = {}; if (raw && typeof raw === 'object') for (const n of Object.keys(raw).slice(0, 20)) { if (!PRESET_NAME.test(n) || !raw[n]) continue; o[n] = { o: gcClean(raw[n].o), s: gcCleanStr(raw[n].s), by: String(raw[n].by || '').slice(0, 25), at: +raw[n].at || 0 }; }
  return o;
}

// trả về { res: phản hồi cho Discord, cfg: cấu hình mới (hoặc null nếu không đổi) }
// role: 'none' | 'member' | 'manager' | 'admin' | 'owner' (do worker.js xác định bằng roles.js — KHÔNG lấy từ client)
export function discordRun(it, cfg, env, now, role) {
  const base = { v: (cfg && cfg.v) | 0, o: gcClean(cfg && cfg.o), s: gcCleanStr(cfg && cfg.s), p: cleanPresets(cfg && cfg.p), log: Array.isArray(cfg && cfg.log) ? cfg.log.slice(-30) : [] };
  if (it.type === 1) return { res: { type: 1 }, cfg: null };                                                    // PING (Discord kiểm tra endpoint)
  if (it.type !== 2 || !it.data || it.data.name !== 'shadow') return { res: say('Lệnh không hợp lệ.', true), cfg: null };
  const sub = (it.data.options || [])[0]; if (!sub) return { res: say('Thiếu lệnh con.', true), cfg: null };
  const A = {}; for (const o of sub.options || []) A[o.name] = o.value;
  const min = sub.name === 'reset' ? resetMin(A.scope || 'all') : SHADOW_MIN[sub.name];
  if (!min) return { res: say('Lệnh con không hợp lệ.', true), cfg: null };
  if (!atLeast(role, min)) return { res: say(denyText(role, min), true), cfg: null };
  const uid = it.member.user.id, who = '<@' + uid + '>';
  const mk = (o, s, log, p) => ({ v: base.v + 1, o, s, p: p || base.p, by: uid, at: now, log: log.slice(-30) });
  const upd = (pairs, title) => {                                                                               // pairs: [[khóa, giá trị]] — kiểm tra rồi ghi đè
    const o = Object.assign({}, base.o), out = [], ent = [];
    for (const [k, raw] of pairs) {
      const s = SCHEMA.get(k), v = Number(raw);
      if (!s) return { res: say('⚠ Khóa không tồn tại: ' + k, true), cfg: null };
      if (!Number.isFinite(v) || v < s[2] || v > s[3]) return { res: say('⚠ ' + s[0] + ': giá trị phải từ ' + fmt(s[2]) + ' đến ' + fmt(s[3]) + '.', true), cfg: null };
      ent.push({ k, f: k in base.o ? base.o[k] : s[1], t: Math.round(v * 1000) / 1000, by: uid, at: now });
      o[k] = Math.round(v * 1000) / 1000; out.push('• ' + s[0] + ': ' + fmt(s[1]) + ' (mặc định) → **' + fmt(o[k]) + '**');
    }
    return { res: say('✅ ' + title + ' (bởi ' + who + ', ' + (ROLE_LABEL[role] || role) + ')\n' + out.join('\n') + '\n_Người chơi nhận số mới khi mở / tải lại web (F5). Elemental Arena áp dụng từ trận kế tiếp._'), cfg: mk(o, base.s, base.log.concat(ent)) };
  };
  const need1 = (p, msg) => (p.length ? null : { res: say(msg, true), cfg: null });
  switch (sub.name) {
    case 'ffboss': return upd([['ff.hp.' + A.boss, A.hp]], 'Đã đổi máu Boss FF Nhái');
    case 'ffdmg': return upd([['ff.dmg.' + A.boss, A.dmg]], 'Đã đổi sát thương đạn Boss FF Nhái');
    case 'ffgap': return upd([['ff.gap.' + A.boss, A.sec]], 'Đã đổi thời gian nghỉ giữa 2 lần bắn của Boss FF Nhái');
    case 'ffspeed': return upd([['ff.speed.' + A.boss, A.speed]], 'Đã đổi tốc độ chạy Boss FF Nhái');
    case 'ffskill': return +A.boss === 3 ? { res: say('Boss 3 không có chiêu đặc biệt gây sát thương (chỉ bắn và khóa đầu) — dùng /shadow fflock để chỉnh khóa đầu.', true), cfg: null } : upd([['ff.sk.' + A.boss, A.mult]], 'Đã đổi sát thương chiêu đặc biệt Boss FF Nhái');
    case 'fflock': {
      const p = []; if (A.time != null) p.push(['ff.lock.time', A.time]); if (A.cd != null) p.push(['ff.lock.cd', A.cd]);
      return need1(p, 'Hãy nhập ít nhất một giá trị (time hoặc cd).') || upd(p, 'Đã đổi khóa mục tiêu của Boss 3 (bắn chết ngay)');
    }
    case 'storyboss': return upd([['story.boss.' + A.boss, A.hp]], 'Đã đổi máu boss Cốt truyện');
    case 'storymob': return upd([['story.mob.' + A.mob, A.hp]], 'Đã đổi máu quái Cốt truyện');
    case 'storyscale': {
      const p = []; if (A.hp != null) p.push(['story.hs', A.hp]); if (A.dmg != null) p.push(['story.ds', A.dmg]);
      return need1(p, 'Hãy nhập ít nhất một giá trị (hp hoặc dmg).') || upd(p, 'Đã đổi độ khó theo màn (Cốt truyện)');
    }
    case 'raidboss': return upd([['raid.hp.' + A.boss, A.hp]], 'Đã đổi máu boss Raid');
    case 'raidrule': return upd([['raid.' + A.rule, A.value]], 'Đã đổi luật Raid');
    case 'playerhp': return upd([['player.hp.' + A.element, A.hp]], 'Đã đổi máu gốc người chơi');
    case 'playerstat': return upd([['player.pt.' + A.stat, A.value]], 'Đã đổi chỉ số mỗi điểm kỹ năng');
    case 'lvmax': return upd([['game.lvmax', A.level]], 'Đã đổi cấp độ tối đa');
    case 'sword': {
      const p = []; if (A.story != null) p.push(['story.sword', A.story]); if (A.boss != null) p.push(['ff.sword', A.boss]); if (A.range != null) p.push(['ff.swrange', A.range]);
      return need1(p, 'Hãy nhập ít nhất một giá trị (story, boss hoặc range).') || upd(p, 'Đã đổi sát thương / tầm kiếm');
    }
    /* ---- game mới ---- */
    case 'sfstat': return upd([['sf.' + A.stat, A.value]], 'Đã đổi chỉ số Stick Fight');
    case 'sfmatch': {
      const p = []; if (A.timer != null) p.push(['sf.timer', A.timer]); if (A.need != null) p.push(['sf.need', A.need]);
      return need1(p, 'Hãy nhập ít nhất một giá trị (timer hoặc need).') || upd(p, 'Đã đổi luật trận Stick Fight');
    }
    case 'eastat': return upd([['ea.' + A.stat, A.value]], 'Đã đổi chỉ số Elemental Arena');
    case 'eamatch': {
      const p = []; for (const k of ['kills', 'minutes', 'respawn', 'prot']) if (A[k] != null) p.push(['ea.' + k, A[k]]);
      return need1(p, 'Hãy nhập ít nhất một giá trị (kills, minutes, respawn hoặc prot).') || upd(p, 'Đã đổi luật trận Elemental Arena');
    }
    /* ---- admin trở lên ---- */
    case 'coinrate': {
      const p = []; if (A.win != null) p.push(['coin.win', A.win]); if (A.lose != null) p.push(['coin.lose', A.lose]);
      return need1(p, 'Hãy nhập ít nhất một giá trị (win hoặc lose).') || upd(p, 'Đã đổi xu thưởng mỗi trận');
    }
    case 'title': {
      const t = String(A.text || '').replace(/[<>\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
      if (!t) return { res: say('Hãy nhập tên (1–40 ký tự), hoặc gõ `reset` để về “GAME”.', true), cfg: null };
      const s = Object.assign({}, base.s); let msg;
      if (t.toLowerCase() === 'reset') { delete s.title; msg = '♻ Đã đổi tên game về mặc định “GAME” (bởi ' + who + ').'; } else { s.title = t; msg = '✅ Đã đổi tên game / tiêu đề thành **' + t.replace(/([\\*_~`|>\[\]])/g, '\\$1') + '** (bởi ' + who + ').'; }
      return { res: say(msg + '\n_Người chơi thấy tên mới khi mở / tải lại web (F5)._'), cfg: mk(base.o, s, base.log) };
    }
    case 'preset': return presetRun(A, base, mk, who, uid, now);
    /* ---- xem / khôi phục ---- */
    case 'show': {
      const ks = Object.keys(base.o); const rows = ks.map(k => '• ' + line(k) + ': ' + fmt(SCHEMA.get(k)[1]) + ' → **' + fmt(base.o[k]) + '**').concat(Object.keys(base.s).map(k => '• ' + GC_STR[k][0] + ': **' + base.s[k] + '**'));
      ks.push(...Object.keys(base.s));
      return { res: say(ks.length ? '📋 Đang ghi đè ' + ks.length + ' thông số (phiên bản ' + base.v + '):\n' + rows.join('\n') : '📋 Chưa ghi đè gì — web đang dùng toàn bộ số mặc định.', true), cfg: null };
    }
    case 'reset': {
      const sc = A.scope || 'all', pre = { all: '', ff: 'ff.', story: 'story.', raid: 'raid.', player: 'player.', sf: 'sf.', ea: 'ea.' }[sc];
      if (pre == null) return { res: say('Phạm vi không hợp lệ.', true), cfg: null };
      const o = {}; let n = 0; for (const k of Object.keys(base.o)) { if (k.startsWith(pre)) n++; else o[k] = base.o[k]; }
      return { res: say('♻ Đã khôi phục mặc định (' + (sc === 'all' ? 'tất cả' : sc) + ') — xóa ' + n + ' thông số ghi đè (bởi ' + who + ').'), cfg: mk(o, sc === 'all' ? {} : base.s, base.log.concat([{ k: '*reset*', sc, n, by: uid, at: now }])) };
    }
    case 'log': {
      const rows = base.log.slice(-15).reverse().map(e => '• <t:' + Math.floor(e.at / 1000) + ':R> <@' + e.by + '> — ' + (e.k === '*reset*' ? '♻ khôi phục mặc định (' + (e.sc === 'all' ? 'tất cả' : e.sc) + ', ' + e.n + ' thông số)' : e.k === '*preset*' ? '🎛️ preset **' + e.pn + '** (' + e.act + ', ' + e.n + ' thông số)' : line(e.k) + ': ' + fmt(e.f) + ' → **' + fmt(e.t) + '**'));
      return { res: say(rows.length ? '🧾 ' + rows.length + ' thay đổi gần nhất (mới nhất ở trên):\n' + rows.join('\n') : '🧾 Chưa có thay đổi nào được ghi lại.', true), cfg: null };
    }
  }
  return { res: say('Lệnh con không hợp lệ.', true), cfg: null };
}

// /shadow preset action name — áp bộ số dựng sẵn (easy / hard / party) hoặc bộ số tự lưu
function presetRun(A, base, mk, who, uid, now) {
  const act = A.action, name = String(A.name || '').toLowerCase().trim();
  if (act === 'list') {
    const mine = Object.keys(base.p).map(n => '• `' + n + '` — ' + Object.keys(base.p[n].o).length + ' thông số' + (base.p[n].at ? ' · <t:' + Math.floor(base.p[n].at / 1000) + ':R>' : ''));
    return { res: say('🎛️ **Preset dựng sẵn** (dùng `apply`):\n' + Object.values(PRESET_BUILTIN).map(x => '• ' + x).join('\n') + '\n\n💾 **Preset đã lưu** (dùng `load`):\n' + (mine.length ? mine.join('\n') : '_chưa có — dùng `save` để lưu số đang chỉnh_'), true), cfg: null };
  }
  if (!PRESET_NAME.test(name)) return { res: say('⚠ Tên preset 1–20 ký tự: chữ thường, số, `_` hoặc `-`.', true), cfg: null };
  if (act === 'apply') {
    const o = presetBuiltin(name); if (!o) return { res: say('⚠ Không có preset dựng sẵn tên `' + name + '` (có: easy, hard, party).', true), cfg: null };
    return { res: say('🎛️ Đã áp preset **' + name + '** — ' + Object.keys(o).length + ' thông số (bởi ' + who + '). Các số khác giữ nguyên.\n_Dùng `/shadow reset` để quay về mặc định._'), cfg: mk(Object.assign({}, base.o, o), base.s, base.log.concat([{ k: '*preset*', pn: name, act: 'apply', n: Object.keys(o).length, by: uid, at: now }])) };
  }
  if (act === 'save') {
    if (!Object.keys(base.o).length) return { res: say('⚠ Chưa có số nào đang ghi đè — không có gì để lưu.', true), cfg: null };
    if (!(name in base.p) && Object.keys(base.p).length >= 12) return { res: say('⚠ Tối đa 12 preset — hãy `delete` bớt.', true), cfg: null };
    const p = Object.assign({}, base.p, { [name]: { o: base.o, s: base.s, by: uid, at: now } });
    return { res: say('💾 Đã lưu **' + Object.keys(base.o).length + '** thông số đang chỉnh thành preset `' + name + '` (bởi ' + who + ').'), cfg: mk(base.o, base.s, base.log, p) };
  }
  if (act === 'load') {
    const pr = base.p[name]; if (!pr) return { res: say('⚠ Chưa có preset đã lưu tên `' + name + '` (xem `/shadow preset action:list`).', true), cfg: null };
    return { res: say('📂 Đã nạp preset `' + name + '` — ' + Object.keys(pr.o).length + ' thông số (bởi ' + who + '); số đang chỉnh trước đó được thay bằng bộ này.'), cfg: mk(Object.assign({}, pr.o), Object.assign({}, pr.s), base.log.concat([{ k: '*preset*', pn: name, act: 'load', n: Object.keys(pr.o).length, by: uid, at: now }])) };
  }
  if (act === 'delete') {
    if (!(name in base.p)) return { res: say('⚠ Không có preset `' + name + '`.', true), cfg: null };
    const p = Object.assign({}, base.p); delete p[name];
    return { res: say('🗑️ Đã xóa preset `' + name + '`.'), cfg: mk(base.o, base.s, base.log, p) };
  }
  return { res: say('Hành động không hợp lệ.', true), cfg: null };
}
