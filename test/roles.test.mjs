// Chạy:  node test/roles.test.mjs   (không cần mạng, không cần Cloudflare)
import assert from 'node:assert/strict';
import { resolveRole, cleanGrants, sweepGrants, atLeast, maskKey, keyId, looksLikeGeminiKey, SHADOW_MIN, resetMin, CMD_MIN, OWNER_ID_FALLBACK } from '../roles.js';
import { discordRun, gcClean, gcSchema, presetBuiltin } from '../discord.js';
import { Hub } from '../worker.js';

let n = 0; const ok = (name, fn) => Promise.resolve().then(fn).then(() => { n++; console.log('  ✓', name); }, e => { console.error('  ✗', name, '\n', e); process.exitCode = 1; });
const OWNER = OWNER_ID_FALLBACK, ADM = '2000000000000000001', MGR = '2000000000000000002', MEM = '2000000000000000003', NEW = '2000000000000000004';
const now = Date.now(), env = { OWNER_EMAIL: 'pshadowyeager@gmail.com', ADMIN_EMAILS: 'boss2@gmail.com', DISCORD_ADMIN_USER_IDS: '' };

console.log('roles.js — xác định quyền');
await ok('ID chủ web luôn là owner (kể cả chưa liên kết)', () => assert.equal(resolveRole({ did: OWNER, env, acc: null, grants: {}, now }).role, 'owner'));
await ok('tài khoản web email pshadowyeager@gmail.com → owner', () => assert.equal(resolveRole({ did: NEW, env, acc: { em: 'PShadowYeager@Gmail.com' }, grants: {}, now }).role, 'owner'));
await ok('người lạ chưa liên kết → none; đã liên kết → member', () => { assert.equal(resolveRole({ did: NEW, env, acc: null, grants: {}, now }).role, 'none'); assert.equal(resolveRole({ did: NEW, env, acc: { em: 'a@b.c' }, grants: {}, now }).role, 'member'); });
await ok('ADMIN_EMAILS → admin vĩnh viễn (perm)', () => { const r = resolveRole({ did: NEW, env, acc: { em: 'boss2@gmail.com' }, grants: {}, now }); assert.equal(r.role, 'admin'); assert.equal(r.perm, true); });
await ok('role được trao còn hạn → áp dụng; hết hạn → về member', () => {
  const g = cleanGrants({ [MGR]: { r: 'manager', e: now + 5000, by: OWNER }, [ADM]: { r: 'admin', e: now - 1, by: OWNER } });
  assert.equal(resolveRole({ did: MGR, env, acc: { em: 'x@y.z' }, grants: g, now }).role, 'manager');
  assert.equal(resolveRole({ did: ADM, env, acc: { em: 'x@y.z' }, grants: g, now }).role, 'member');
  assert.deepEqual(sweepGrants(g, now).gone, [ADM]);
});
await ok('role trao KHÔNG hạ quyền email admin (lấy cái cao hơn)', () => assert.equal(resolveRole({ did: NEW, env, acc: { em: 'boss2@gmail.com' }, grants: { [NEW]: { r: 'manager', e: 0 } }, now }).role, 'admin'));
await ok('không thể trao role "owner" qua kho thô (bị lọc)', () => assert.deepEqual(cleanGrants({ [NEW]: { r: 'owner' }, abc: { r: 'admin' } }), {}));
await ok('che khóa API không lộ giữa khóa', () => { const k = 'AIza' + 'B'.repeat(35); const m = maskKey(k); assert.ok(m.startsWith('AIza…BBBB') && !m.includes('BBBBB')); assert.ok(looksLikeGeminiKey(k)); assert.ok(!looksLikeGeminiKey('hello')); assert.equal(keyId(k), keyId(k)); });

console.log('discord.js — /shadow theo cấp');
const shadow = (sub, opts, role, cfg) => discordRun({ type: 2, data: { name: 'shadow', options: [{ name: sub, options: Object.entries(opts || {}).map(([name, value]) => ({ name, value })) }] }, member: { user: { id: '9' } } }, cfg || { v: 0, o: {} }, env, now, role);
await ok('member bị chặn /shadow; quản lí chỉnh được game 2D + 3D', () => {
  assert.match(shadow('ffboss', { boss: 1, hp: 999 }, 'member').res.data.content, /⛔/);
  assert.equal(shadow('ffboss', { boss: 1, hp: 999 }, 'member').cfg, null);
  for (const [s, o] of [['ffboss', { boss: 1, hp: 999 }], ['storyboss', { boss: 'bFire', hp: 5000 }], ['raidrule', { rule: 'hold', value: 5 }], ['playerhp', { element: 'f', hp: 400 }], ['sfstat', { stat: 'dmgx', value: 2 }], ['sfmatch', { timer: 30, need: 1 }], ['eastat', { stat: 'maxhp', value: 5000 }], ['eamatch', { kills: 3, minutes: 2 }]]) {
    const r = shadow(s, o, 'manager'); assert.ok(r.cfg, s + ' phải ghi được'); assert.match(r.res.data.content, /✅/);
  }
});
await ok('quản lí KHÔNG được chỉnh xu / tên game / preset / reset tất cả', () => {
  for (const [s, o] of [['coinrate', { win: 99 }], ['title', { text: 'X' }], ['preset', { action: 'apply', name: 'easy' }], ['reset', { scope: 'all' }]]) { const r = shadow(s, o, 'manager'); assert.equal(r.cfg, null, s); assert.match(r.res.data.content, /⛔/); }
  assert.ok(shadow('reset', { scope: 'sf' }, 'manager', { v: 1, o: { 'sf.dmgx': 2 } }).cfg, 'quản lí reset được từng game');
});
await ok('admin chỉnh được mọi thứ', () => { for (const [s, o] of [['coinrate', { win: 99 }], ['title', { text: 'Foo' }], ['preset', { action: 'apply', name: 'party' }], ['reset', { scope: 'all' }]]) assert.ok(shadow(s, o, 'admin').cfg, s); });
await ok('giá trị ngoài khoảng bị từ chối', () => { const r = shadow('sfstat', { stat: 'dmgx', value: 99 }, 'admin'); assert.equal(r.cfg, null); assert.match(r.res.data.content, /từ 0\.1 đến 10/); });
await ok('preset: save / load / delete / builtin hợp lệ', () => {
  let c = shadow('sfstat', { stat: 'hpx', value: 2 }, 'admin').cfg;
  c = shadow('preset', { action: 'save', name: 'nhanh' }, 'admin', c).cfg; assert.ok(c.p.nhanh);
  c = shadow('reset', { scope: 'all' }, 'admin', c).cfg; assert.deepEqual(c.o, {}); assert.ok(c.p.nhanh, 'preset còn sau reset');
  c = shadow('preset', { action: 'load', name: 'nhanh' }, 'admin', c).cfg; assert.equal(c.o['sf.hpx'], 2);
  c = shadow('preset', { action: 'delete', name: 'nhanh' }, 'admin', c).cfg; assert.equal(c.p.nhanh, undefined);
  assert.equal(shadow('preset', { action: 'apply', name: 'zzz' }, 'admin').cfg, null);
  for (const nm of ['easy', 'hard', 'party']) { const o = presetBuiltin(nm); assert.deepEqual(gcClean(o), o, nm + ' phải nằm trong khoảng lược đồ'); }
});
await ok('mọi lệnh con /shadow đều có mức quyền; /role, /gemini cần admin', () => { for (const k of Object.keys(SHADOW_MIN)) assert.ok(SHADOW_MIN[k]); assert.equal(CMD_MIN.role, 'admin'); assert.equal(CMD_MIN.gemini, 'admin'); assert.equal(resetMin('all'), 'admin'); });

console.log('worker.js — /role /relink /gemini trên Hub thật (bộ nhớ RAM)');
const hub = new Hub(null, { ...env, GEMINI_API_KEY: 'AIza' + 'S'.repeat(35) }); await hub.ready;
const mkIt = (did, name, options, extra) => ({ type: 2, guild_id: 'G', member: { user: { id: did, username: 'u' + did.slice(-1) } }, data: { name, options, resolved: { users: {} } }, ...(extra || {}) });
const call = async (it) => { const r = await hub.dcInteract(it); return r; };
const txt = r => (r.data && r.data.content) || '';
const link = async (did, em) => { const acc = { id: ('f'.repeat(17) + did.slice(-1)).slice(0, 18), n: 'P' + did.slice(-1), em, c: now, dc: { id: did, n: 'x', at: now } }; await hub.saveAcc(acc); await hub.st.put('d:' + did, acc.id); return acc; };
await link(ADM, 'z1@gmail.com'); await link(MGR, 'z2@gmail.com'); await link(MEM, 'z3@gmail.com');
await ok('member bị chặn /role grant, /gemini list; owner được', async () => {
  assert.match(txt(await call(mkIt(MEM, 'role', [{ name: 'list' }]))), /⛔/);
  assert.match(txt(await call(mkIt(MEM, 'gemini', [{ name: 'list' }]))), /⛔/);
  assert.match(txt(await call(mkIt(OWNER, 'gemini', [{ name: 'list' }]))), /1 khóa Gemini/);
});
await ok('chủ web trao admin có hạn cho ADM → ADM dùng được /find, /shadow coinrate', async () => {
  const it = mkIt(OWNER, 'role', [{ name: 'grant', options: [{ name: 'user', value: ADM }, { name: 'role', value: 'admin' }, { name: 'duration', value: '1h' }] }]);
  const r = txt(await call(it)); assert.match(r, /✅ Đã trao/); assert.match(r, /hết hạn/);
  assert.match(txt(await call(mkIt(ADM, 'shadow', [{ name: 'coinrate', options: [{ name: 'win', value: 77 }] }]))), /✅/);
  assert.match(txt(await call(mkIt(ADM, 'coin', [{ name: 'player', value: 'zzzz' }, { name: 'mode', value: 'set' }, { name: 'amount', value: 5 }]))), /Không tìm thấy/);   // qua cổng quyền
});
await ok('chủ web trao quản lí cho MGR → chỉnh sfstat được, coinrate không', async () => {
  await call(mkIt(OWNER, 'role', [{ name: 'grant', options: [{ name: 'user', value: MGR }, { name: 'role', value: 'manager' }] }]));
  assert.match(txt(await call(mkIt(MGR, 'shadow', [{ name: 'sfstat', options: [{ name: 'stat', value: 'speedx' }, { name: 'value', value: 1.2 }] }]))), /✅/);
  assert.match(txt(await call(mkIt(MGR, 'shadow', [{ name: 'coinrate', options: [{ name: 'win', value: 1 }] }]))), /⛔/);
  assert.match(txt(await call(mkIt(MGR, 'find', [{ name: 'name', value: 'abc' }]))), /⛔/);
  assert.match(txt(await call(mkIt(MGR, 'role', [{ name: 'list' }]))), /⛔/);
});
await ok('admin KHÔNG tự trao role cho người khác (chỉ chủ web)', async () => {
  assert.match(txt(await call(mkIt(ADM, 'role', [{ name: 'grant', options: [{ name: 'user', value: NEW }, { name: 'role', value: 'admin' }] }]))), /Chỉ \*\*chủ web\*\*/);
  assert.match(txt(await call(mkIt(ADM, 'role', [{ name: 'list' }]))), /MGR|<@2000000000000000002>/);
});
await ok('/relink xem quyền của chính mình', async () => {
  assert.match(txt(await call(mkIt(MGR, 'relink', []))), /quản lí/);
  assert.match(txt(await call(mkIt(MEM, 'relink', []))), /member/);
  assert.match(txt(await call(mkIt(OWNER, 'relink', []))), /chủ web/);
});
await ok('thu hồi có hiệu lực NGAY: MGR mất quyền, /relink báo member', async () => {
  assert.match(txt(await call(mkIt(OWNER, 'role', [{ name: 'revoke', options: [{ name: 'user', value: MGR }] }]))), /Đã thu hồi/);
  assert.match(txt(await call(mkIt(MGR, 'shadow', [{ name: 'sfstat', options: [{ name: 'stat', value: 'speedx' }, { name: 'value', value: 1 }] }]))), /⛔/);
  assert.match(txt(await call(mkIt(MGR, 'relink', []))), /member/);
});
await ok('role hết hạn tự rụng (không cần ai thu hồi)', async () => {
  const g = await hub.grGet(); g[ADM].e = Date.now() - 1000;
  assert.match(txt(await call(mkIt(ADM, 'shadow', [{ name: 'coinrate', options: [{ name: 'win', value: 5 }] }]))), /⛔/);
  assert.match(txt(await call(mkIt(OWNER, 'role', [{ name: 'log' }]))), /hết hạn/);
});
await ok('/relink user: chỉ chủ web; reset gỡ role; unlink cắt liên kết', async () => {
  await call(mkIt(OWNER, 'role', [{ name: 'grant', options: [{ name: 'user', value: MEM }, { name: 'role', value: 'admin' }] }]));
  assert.match(txt(await call(mkIt(ADM, 'relink', [{ name: 'user', value: MEM }]))), /Chỉ \*\*chủ web\*\*/);
  const c = txt(await call(mkIt(OWNER, 'relink', [{ name: 'user', value: MEM }, { name: 'action', value: 'check' }]))); assert.match(c, /Sau: \*\*🛡️ admin/);
  const r = txt(await call(mkIt(OWNER, 'relink', [{ name: 'user', value: MEM }, { name: 'action', value: 'reset' }]))); assert.match(r, /thu hồi role/); assert.match(r, /Sau: \*\*🙂 member/);
  const u = txt(await call(mkIt(OWNER, 'relink', [{ name: 'user', value: MEM }, { name: 'action', value: 'unlink' }]))); assert.match(u, /hủy liên kết/); assert.match(u, /chưa liên kết/);
  assert.match(txt(await call(mkIt(MEM, 'me', []))), /chưa liên kết/);
  assert.match(txt(await call(mkIt(OWNER, 'relink', [{ name: 'user', value: OWNER }, { name: 'action', value: 'reset' }]))), /không thể hạ quyền/);
});
await ok('/gemini: thêm khóa qua hộp thoại, danh sách che khóa, xóa; admin không thêm được', async () => {
  const key = 'AIza' + 'Q'.repeat(10) + 'W'.repeat(25);
  const m = await call(mkIt(OWNER, 'gemini', [{ name: 'add' }])); assert.equal(m.type, 9); assert.equal(m.data.custom_id, 'gk:add');
  const modal = k => ({ type: 5, guild_id: 'G', member: { user: { id: OWNER } }, data: { custom_id: 'gk:add', components: [{ components: [{ custom_id: 'key', value: k }] }, { components: [{ custom_id: 'name', value: 'phụ' }] }] } });
  assert.match(txt(await call(modal('rác'))), /không đúng dạng/);
  assert.match(txt(await call(modal(key))), /Đã thêm khóa/);
  assert.match(txt(await call(modal(key))), /đã có/);
  const l = txt(await call(mkIt(ADM, 'gemini', [{ name: 'list' }]))); assert.match(l, /⛔/, 'ADM đã hết hạn nên bị chặn'); 
  await call(mkIt(OWNER, 'role', [{ name: 'grant', options: [{ name: 'user', value: ADM }, { name: 'role', value: 'admin' }] }]));
  const l2 = txt(await call(mkIt(ADM, 'gemini', [{ name: 'list' }]))); assert.match(l2, /2 khóa Gemini/); assert.ok(!l2.includes(key) && !l2.includes('Q'.repeat(10) + 'W'), 'không lộ khóa đầy đủ'); assert.match(l2, /AIza….{4}/);
  assert.match(txt(await call(mkIt(ADM, 'gemini', [{ name: 'remove', options: [{ name: 'id', value: 'abc123' }] }]))), /Chỉ \*\*chủ web\*\*/);
  assert.equal((await call({ ...modal(key), member: { user: { id: ADM } } })).data.content.includes('Chỉ **chủ web**'), true, 'admin không thêm được qua modal');
  assert.match(txt(await call(mkIt(OWNER, 'gemini', [{ name: 'remove', options: [{ name: 'id', value: keyId(key) }] }]))), /Đã xóa khóa/);
});
await ok('xoay vòng khóa Gemini: khóa 1 hết lượt → tự chuyển khóa 2', async () => {
  const h = new Hub(null, { GEMINI_API_KEY: 'AIza' + '1'.repeat(35), GEMINI_API_KEYS: 'AIza' + '2'.repeat(35) }); await h.ready;
  const seen = []; const realFetch = globalThis.fetch;
  globalThis.fetch = async (u, o) => { const k = o.headers['x-goog-api-key']; seen.push(k.slice(4, 6)); return k.includes('1111') ? new Response(JSON.stringify({ error: { message: 'quota' } }), { status: 429 }) : new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'xin chào' }] } }] }), { status: 200 }); };
  try { const r = await h.aiRun('hi', { mem: {} }); assert.equal(r.ok, 1); assert.ok(seen.includes('22')); } finally { globalThis.fetch = realFetch; }
});
console.log(`\n${n} kiểm thử đạt${process.exitCode ? ' — CÓ LỖI ở trên' : ' ✔'}`);
process.exit(process.exitCode || 0);
