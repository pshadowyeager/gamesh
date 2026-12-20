import assert from 'node:assert';
import { bankAct, BK, KB_ROLES, newCode, vndOk, normTx, kbOf } from '../bank.js';

class E extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const mem = new Map();
const st = { get: async k => (mem.has(k) ? structuredClone(mem.get(k)) : null), put: async (k, v) => { mem.set(k, structuredClone(v)); }, del: async k => { mem.delete(k); } };
const accs = new Map(), locks = new Set(), toasts = [], owners = [];
const mkAcc = (id, n, o) => { const a = { id, n, co: 0, kb: 0, ...(o || {}) }; accs.set(id, a); return a; };
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('xxxxxxxx' + Math.random())]).toString('base64');
const PNG2 = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('yyyyyyyyyyyy')]).toString('base64');
let T = 1e12, limOK = true;
const ctx = (acc, own) => ({
  st, acc, uid: acc.id, own: !!own, now: T, E, lim: () => limOK, getAcc: async id => (accs.has(id) ? accs.get(id) : null), saveAcc: async a => { accs.set(a.id, a); },
  lock: k => (locks.has(k) ? false : (locks.add(k), true)), unlock: k => locks.delete(k), coMax: 1e9,
  sync: (a, note) => toasts.push([a.id, note]), notifyOwner: n => owners.push(n),
  role: async (a, id, def) => { if (id === 'adm' && a.ta && !a.ta.e) throw new E('bad', 'đã là admin vĩnh viễn'); if (id === 'mg') a.mg = { at: T, by: 'shop' }; else a.ta = { e: T + def.days * 864e5, at: T, by: 'shop' }; return 'ok'; }, roleDone: async () => { },
});
const run = (acc, m, own) => bankAct(ctx(acc, own), m);
const fails = async (p, code) => { try { await p; } catch (e) { assert.equal(e.code, code, 'mã lỗi ' + e.code + ' · ' + e.message); return; } assert.fail('đáng lẽ phải lỗi ' + code); };

// --- hàm thuần ---
assert.equal(vndOk(10000), true); assert.equal(vndOk(4000), false); assert.equal(vndOk(10500), false); assert.equal(vndOk(5000001), false); assert.equal(vndOk(1.5e4 + 0.5), false);
assert.equal(normTx(' ab-12 c3 '), 'AB12C3'); assert.match(newCode(new Uint8Array([0, 1, 2, 3, 4, 5])), /^SG[A-Z2-9]{6}$/);
assert.equal(BK.VND_PER_KB, 1000); assert.equal(BK.XU_PER_KB, 15000); assert.equal(KB_ROLES.mg.kb, 5); assert.equal(KB_ROLES.adm.kb, 10);

const owner = mkAcc('a'.repeat(18), 'Chu', { kb: 0 }), u = mkAcc('b'.repeat(18), 'Nguoi A'), v = mkAcc('c'.repeat(18), 'Nguoi B');

// --- chưa cài Zalo Pay → chưa tạo đơn ---
await fails(run(u, { a: 'new', vnd: 10000 }), 'off');
let r = await run(u, { a: 'info' }); assert.equal(r.pay.on, 0); assert.equal(r.kb, 0);
// người thường không cài được
await fails(run(u, { a: 'ocfg', on: 1, phone: '0900000000' }), 'perm');
await fails(run(owner, { a: 'ocfg', on: 1, phone: '12' }, true), 'bad');
r = await run(owner, { a: 'ocfg', on: 1, phone: '0912 345 678', name: 'Nguyen <b>Van</b> A', note: 'Ghi mã nạp vào nội dung', qr: PNG }, true);
assert.equal(r.cfg.phone, '0912345678'); assert.equal(r.cfg.qr, 1); assert.ok(!r.cfg.name.includes('<'));
r = await run(u, { a: 'info' }); assert.equal(r.pay.on, 1); assert.equal(r.pay.phone, '0912345678'); assert.equal(r.pay.qr, 1);
assert.match((await run(u, { a: 'qr' })).qr, /^data:image\/png;base64,/);
await fails(run(owner, { a: 'ocfg', on: 1, phone: '0912345678', qr: Buffer.from('khong phai anh nhe!!').toString('base64') }, true), 'img');

// --- tạo đơn ---
await fails(run(u, { a: 'new', vnd: 3000 }), 'bad'); await fails(run(u, { a: 'new', vnd: 12500 }), 'bad'); await fails(run(u, { a: 'new', vnd: 'abc' }), 'bad');
const o1 = (await run(u, { a: 'new', vnd: 20000 })).order; assert.equal(o1.kb, 20); assert.equal(o1.st, 'wait'); assert.match(o1.code, /^SG/);
const o2 = (await run(u, { a: 'new', vnd: 50000 })).order, o3 = (await run(u, { a: 'new', vnd: 5000 })).order; assert.notEqual(o2.code, o1.code);
await fails(run(u, { a: 'new', vnd: 10000 }), 'open');                                   // tối đa 3 đơn chờ
await run(u, { a: 'cancel', id: o3.id }); assert.equal((await run(u, { a: 'new', vnd: 10000 })).order.kb, 10);   // hủy 1 → tạo được tiếp
// người khác không đụng được đơn của mình
await fails(run(v, { a: 'cancel', id: o1.id }), 'none'); await fails(run(v, { a: 'proof', id: o1.id, tx: 'ZP123456789', img: PNG }), 'none');

// --- gửi bằng chứng ---
await fails(run(u, { a: 'proof', id: o1.id, tx: '12', img: PNG }), 'tx'); await fails(run(u, { a: 'proof', id: o1.id, tx: 'ZP123456789' }), 'img');
await fails(run(u, { a: 'proof', id: o1.id, tx: 'ZP123456789', img: Buffer.from('this is text, not an image').toString('base64') }), 'img');
r = await run(u, { a: 'proof', id: o1.id, tx: 'zp-1234 56789', img: 'data:image/png;base64,' + PNG, nt: 'ok' }); assert.equal(r.order.st, 'proof'); assert.equal(r.order.tx, 'ZP123456789'); assert.equal(owners.length, 1);
await fails(run(u, { a: 'cancel', id: o1.id }), 'state');                                 // đã gửi bằng chứng → không hủy
// dùng lại cùng mã giao dịch / cùng ảnh cho đơn khác → từ chối
await fails(run(u, { a: 'proof', id: o2.id, tx: 'ZP123456789', img: PNG2 }), 'dup'); await fails(run(u, { a: 'proof', id: o2.id, tx: 'ZP999999999', img: PNG }), 'dup');
// sửa lại bằng chứng của chính đơn đó thì được
r = await run(u, { a: 'proof', id: o1.id, tx: 'ZP123456789', img: PNG }); assert.equal(r.order.st, 'proof');

// --- người thường không duyệt được ---
await fails(run(u, { a: 'ook', id: o1.id }), 'perm'); await fails(run(u, { a: 'olist' }), 'perm'); await fails(run(u, { a: 'oimg', id: o1.id }), 'perm'); await fails(run(u, { a: 'ogive', id: u.id, kb: 100 }), 'perm');
assert.equal(u.kb, 0);

// --- chủ web duyệt ---
r = await run(owner, { a: 'olist' }, true); assert.equal(r.list[0].id, o1.id); assert.equal(r.list[0].st, 'proof'); assert.equal(r.pend, 1);
assert.match((await run(owner, { a: 'oimg', id: o1.id }, true)).img, /^data:image\/png;base64,/);
r = await run(owner, { a: 'ook', id: o1.id }, true); assert.equal(r.kb, 20); assert.equal(accs.get(u.id).kb, 20); assert.equal(accs.get(u.id).kl[0].d, 20); assert.equal(toasts.at(-1)[0], u.id);
await fails(run(owner, { a: 'ook', id: o1.id }, true), 'state'); assert.equal(accs.get(u.id).kb, 20, 'duyệt 2 lần KHÔNG được cộng 2 lần');
await fails(run(owner, { a: 'ono', id: o1.id }, true), 'state');
// duyệt đơn chưa có bằng chứng, chỉnh số tiền thực nhận
r = await run(owner, { a: 'ook', id: o2.id, vnd: 30000 }, true); assert.equal(r.kb, 30); assert.equal(accs.get(u.id).kb, 50);
await fails(run(owner, { a: 'ook', id: o2.id, vnd: 1500 }, true), 'state');
// từ chối
const o4 = (await run(v, { a: 'new', vnd: 10000 })).order; await run(v, { a: 'proof', id: o4.id, tx: 'FAKE000111', img: PNG2 });
r = await run(owner, { a: 'ono', id: o4.id, r: 'Không thấy tiền về' }, true); assert.equal(r.order.st, 'rej'); assert.equal(accs.get(v.id).kb, 0);
await fails(run(owner, { a: 'ook', id: o4.id }, true), 'state');
// mã giao dịch của đơn bị từ chối vẫn bị khóa (không dùng lại được để lách)
const o5 = (await run(v, { a: 'new', vnd: 10000 })).order; await fails(run(v, { a: 'proof', id: o5.id, tx: 'FAKE000111', img: PNG }), 'dup');

// --- lỗi giữa chừng → hoàn tác, đơn vẫn duyệt lại được ---
const ghost = mkAcc('d'.repeat(18), 'Ghost'); const o6 = (await run(ghost, { a: 'new', vnd: 10000 })).order; accs.delete(ghost.id);
await fails(run(owner, { a: 'ook', id: o6.id }, true), 'none'); assert.equal((await st.get('bk:o:' + o6.id)).st, 'wait', 'phải hoàn lại trạng thái cũ');
accs.set(ghost.id, ghost); r = await run(owner, { a: 'ook', id: o6.id }, true); assert.equal(accs.get(ghost.id).kb, 10);

// --- hai lần duyệt cùng lúc → chỉ một lần được cộng ---
const o7 = (await run(v, { a: 'new', vnd: 10000 })).order; const before = accs.get(v.id).kb;
const res = await Promise.allSettled([run(owner, { a: 'ook', id: o7.id }, true), run(owner, { a: 'ook', id: o7.id }, true)]);
assert.equal(res.filter(x => x.status === 'fulfilled').length, 1); assert.equal(accs.get(v.id).kb, before + 10);

// --- đơn hết hạn ---
const exu = mkAcc('e'.repeat(18), 'Exp'); const oe = (await run(exu, { a: 'new', vnd: 10000 })).order; T += BK.WAIT_MS + 1000;
r = await run(exu, { a: 'info' }); assert.equal(r.orders[0].st, 'exp'); await fails(run(exu, { a: 'proof', id: oe.id, tx: 'LATE123456', img: PNG }), 'exp');
for (let i = 0; i < 3; i++) await run(exu, { a: 'new', vnd: 10000 + i * 1000 });         // đơn hết hạn không tính vào giới hạn 3 đơn
assert.equal((await run(owner, { a: 'ook', id: oe.id }, true)).kb, 10, 'chủ web vẫn duyệt được đơn quá hạn nếu khách đã chuyển');

// --- đổi KB → xu ---
const w = mkAcc('f'.repeat(18), 'W', { kb: 7, co: 100 });
await fails(run(w, { a: 'xchg', kb: 8 }), 'kb'); await fails(run(w, { a: 'xchg', kb: 0 }), 'bad'); await fails(run(w, { a: 'xchg', kb: 1.5 }), 'bad'); await fails(run(owner, { a: 'xchg', kb: 1 }, true), 'own');
r = await run(w, { a: 'xchg', kb: 3 }); assert.equal(r.xu, 45000); assert.equal(w.kb, 4); assert.equal(w.co, 45100); assert.equal(w.kl[0].d, -3);
const rich = mkAcc('1'.repeat(18), 'Rich', { kb: 10, co: 1e9 - 10000 }); await fails(run(rich, { a: 'xchg', kb: 1 }), 'cap'); assert.equal(rich.kb, 10);

// --- mua role bằng KB ---
const rb = mkAcc('2'.repeat(18), 'RB', { kb: 12 });
await fails(run(rb, { a: 'role', id: 'god' }), 'bad'); await fails(run(rb, { a: 'role', id: 'adm' }, false).then(() => run(rb, { a: 'role', id: 'adm' })), 'kb');   // 12 KB: mua admin 10 được, lần hai thiếu KB
assert.equal(rb.kb, 2); assert.ok(rb.ta && rb.ta.e > T);
await fails(run(rb, { a: 'role', id: 'mg' }), 'kb'); rb.kb = 5; r = await run(rb, { a: 'role', id: 'mg' }); assert.equal(rb.kb, 0); assert.ok(rb.mg);
const perm = mkAcc('3'.repeat(18), 'Perm', { kb: 50, ta: { e: 0 } }); await fails(run(perm, { a: 'role', id: 'adm' }), 'bad'); assert.equal(perm.kb, 50, 'lỗi thì không bị trừ KB');
const ow2 = await run(owner, { a: 'role', id: 'mg' }, true); assert.equal(kbOf(owner, true), BK.KB_MAX); assert.equal(ow2.bal, BK.KB_MAX);

// --- tặng KB tay ---
r = await run(owner, { a: 'ogive', id: w.id, kb: 100, nt: 'Quà sự kiện' }, true); assert.equal(w.kb, 104); await fails(run(owner, { a: 'ogive', id: w.id, kb: 0 }, true), 'bad');

// --- chống spam ---
limOK = false; await fails(run(u, { a: 'info' }), 'rate'); limOK = true;

console.log('bank: ok — ' + mem.size + ' khóa trong kho giả');
