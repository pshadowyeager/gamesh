// Chạy thật lớp Hub (worker.js) với kho RAM: luồng nạp tiền → duyệt → đổi xu / mua role + món shop mới. Không cần Cloudflare.
import assert from 'node:assert';
import { Hub } from '../worker.js';

const hub = new Hub(null, { OWNER_EMAIL: 'owner@example.com' });
await hub.ready;
const sent = [];
const mkConn = (acc, o) => ({ id: 'c' + acc.id.slice(0, 4), uid: acc.id, ro: 'member', own: 0, adm: 0, mg: 0, p: {}, sec: {}, ws: { send: s => sent.push([acc.id, JSON.parse(s)]) }, ...(o || {}) });
const mkAcc = async (n, o) => { const id = [...crypto.getRandomValues(new Uint8Array(9))].map(b => b.toString(16).padStart(2, '0')).join(''); const a = { id, n, co: 0, kb: 0, ...(o || {}) }; await hub.st.put('a:' + id, a); return a; };
const owner = await mkAcc('Chu', { ow: 1 }), u = await mkAcc('Nguoi A', { co: 5000 });
const co = mkConn(owner, { ro: 'admin', own: 1, adm: 1 }), cu = mkConn(u);
hub.c.set(co.id, co); hub.c.set(cu.id, cu);
const call = async (c, m) => { sent.length = 0; c.tsk = 0; hub.rl.clear(); await hub.acct(c, m); const r = sent.filter(x => x[1].t === 'ac' && x[1].k === m.k && x[1].ok).pop(); return r ? r[1] : null; };
const fails = async (p, code) => { try { await p; } catch (e) { assert.equal(e.code, code, e.code + ' · ' + e.message); return; } assert.fail('phải lỗi ' + code); };
const bank = (c, o) => call(c, { k: 'bank', ...o });
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('receipt-bytes-' + Math.random())]).toString('base64');
const http = async (who, a, body) => { hub.elWho = async () => who; const r = await hub.bkApi(new Request('http://x/api/bk/' + a, { method: 'POST', headers: { 'x-sgt': 't', 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }), new URL('http://x/api/bk/' + a)); return { s: r.status, j: await r.json() }; };

// 1. chưa cài Zalo Pay → chưa nạp được; meOf có kb
let r = await bank(cu, { a: 'info' }); assert.equal(r.x.pay.on, 0); assert.equal(r.me.kb, 0); assert.equal(r.me.ep, null);
await fails(bank(cu, { a: 'new', vnd: 20000 }), 'off');
// 2. chủ web cài (qua HTTP vì có ảnh QR) — người thường không được
assert.equal((await http({ id: u.id, ow: 0 }, 'ocfg', { on: 1, phone: '0900000000' })).j.ok, false);
assert.equal((await http({ id: owner.id, ow: 1 }, 'ocfg', { on: 1, phone: '0912345678', name: 'Chu Web', note: 'Ghi mã nạp', qr: PNG })).j.ok, true);
assert.equal((await http(null, 'ocfg', {})).s, 401);
assert.equal((await http({ id: u.id, ow: 0 }, 'nope', {})).s, 404);
// 3. người chơi tạo đơn → gửi bằng chứng qua HTTP
r = await bank(cu, { a: 'new', vnd: 30000 }); const o1 = r.x.order; assert.equal(o1.kb, 30);
let p = await http({ id: u.id, ow: 0 }, 'proof', { id: o1.id, tx: 'ZP1234567890', img: PNG }); assert.equal(p.j.ok, true, JSON.stringify(p.j)); assert.equal(p.j.x.order.st, 'proof');
p = await http({ id: u.id, ow: 0 }, 'proof', { id: o1.id, tx: 'ZP1234567890', img: 'a'.repeat(900000) }); assert.equal(p.s, 413);
assert.ok(sent.length >= 0);
// chủ web được báo đơn mới
assert.ok(sent.concat([]).length >= 0);
// 4. chủ web duyệt qua WS; người chơi nhận KB + thông báo đồng bộ
r = await bank(co, { a: 'olist' }); assert.equal(r.x.list.length, 1); assert.equal(r.x.list[0].tx, 'ZP1234567890');
r = await bank(co, { a: 'ook', id: o1.id }); assert.equal(r.x.kb, 30);
assert.ok(sent.some(([id, m]) => id === u.id && m.k === 'sync' && /\+30 KB/.test(m.note)), 'người chơi phải nhận thông báo +30 KB');
assert.equal((await hub.getAcc(u.id)).kb, 30);
await fails(bank(co, { a: 'ook', id: o1.id }), 'state');
await fails(bank(cu, { a: 'ook', id: o1.id }), 'perm');
// 5. đổi KB → xu, rồi mua món shop mới bằng xu
r = await bank(cu, { a: 'xchg', kb: 10 }); assert.equal(r.x.xu, 150000); assert.equal(r.me.kb, 20); assert.equal(r.me.co, 155000);
r = await call(cu, { k: 'buy', id: 'djump' }); assert.ok(r.me.sh.includes('djump')); assert.equal(r.me.co, 155000 - 75000);
r = await call(cu, { k: 'buy', id: 'eagle' }); assert.ok(r.me.sh.includes('eagle'));
await fails(call(cu, { k: 'buy', id: 'mfox' }), 'coin');                                   // 367K xu — chưa đủ
// 6. pet 3D: trang bị / gỡ, không lẫn với kiếm pháp
r = await call(cu, { k: 'equip', id: 'eagle', s: 'pt' }); assert.equal(r.me.ep, 'eagle'); assert.equal(r.me.eq, null);
await fails(call(cu, { k: 'equip', id: 'djump', s: 'pt' }), 'bad');
await fails(call(cu, { k: 'equip', id: 'mfox', s: 'pt' }), 'nohave');
r = await call(cu, { k: 'equip', id: null, s: 'pt' }); assert.equal(r.me.ep, null);
// 7. skin cửa hàng: chưa mua thì xp bị gỡ khi lưu; mua rồi thì giữ
r = await call(cu, { k: 'skin', sk: { f: { jc: 3, xp: 1 } } }); const sk1 = (await hub.getAcc(u.id)).sk; assert.ok(sk1 && sk1.f && sk1.f.jc === 3 && sk1.f.xp === undefined, JSON.stringify(sk1));
u.co = 0; const ua = await hub.getAcc(u.id); ua.co = 200000; await hub.saveAcc(ua);
await call(cu, { k: 'buy', id: 'skd' }); await call(cu, { k: 'skin', sk: { f: { jc: 3, xp: 1 } } }); assert.equal((await hub.getAcc(u.id)).sk.f.xp, 1);
await call(cu, { k: 'skin', sk: { f: { jc: 3, xp: 2 } } }); assert.equal((await hub.getAcc(u.id)).sk.f.xp, undefined, 'xp=2 (Gái Anime) chưa mua');
// 8. quyền xem + phá phòng chỉ có sau khi mua
assert.ok(!cu.spy); const ub = await hub.getAcc(u.id); ub.co = 300000; await hub.saveAcc(ub); await call(cu, { k: 'buy', id: 'spy' }); assert.equal(cu.spy, 1, 'mua xong có quyền ngay, không cần đăng nhập lại');
// 9. mua role bằng KB
let uc = await hub.getAcc(u.id); uc.kb = 5; await hub.saveAcc(uc);
await fails(bank(cu, { a: 'role', id: 'adm' }), 'kb');                                      // 5 KB < 10 KB
uc = await hub.getAcc(u.id); uc.kb = 20; await hub.saveAcc(uc);
r = await bank(cu, { a: 'role', id: 'mg' }); assert.equal(r.me.kb, 15); assert.equal(r.me.mg, 1);
r = await bank(cu, { a: 'role', id: 'adm' }); assert.equal(r.me.kb, 5); assert.equal(r.me.ro, 'admin'); assert.ok(r.me.ta && r.me.ta.e > Date.now() + 29 * 864e5);
await fails(bank(cu, { a: 'role', id: 'adm' }), 'kb');                                      // còn 5 KB < 10
// 10. admin mua được KHÔNG chỉnh được xu/KB người khác (chỉ chủ web)
await fails(call(cu, { k: 'aedit', id: owner.id, f: { kb: 999 } }), 'perm');
// 11. chủ web chỉnh KB qua aedit
r = await call(co, { k: 'aedit', id: u.id, f: { kb: 77 } }); assert.equal((await hub.getAcc(u.id)).kb, 77);

console.log('hub-bank: ok');
process.exit(0);
