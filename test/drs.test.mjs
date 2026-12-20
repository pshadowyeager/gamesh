// Chạy:  node test/drs.test.mjs   — thử API Dragon Raja Sentinal (/api/ag/drs-*) và nút bảo trì trên Hub thật (RAM)
import assert from 'node:assert/strict';
import { Hub } from '../worker.js';
let n = 0; const ok = (name, fn) => Promise.resolve().then(fn).then(() => { n++; console.log('  ✓', name); }, e => { console.error('  ✗', name, '\n', e); process.exitCode = 1; });
const USERS = { adm: { id: 'a1', n: 'Admin', adm: 1 }, A: { id: 'u1', n: 'Minh', adm: 0 }, B: { id: 'u2', n: 'Linh', adm: 0 }, C: { id: 'u3', n: 'Cuong', adm: 0 } };
const h = new Hub(null, {}); await h.ready; h.elWho = async t => USERS[t] || null;
const call = async (path, o) => { o = o || {}; const init = { method: o.json ? 'POST' : 'GET', headers: { 'x-sgt': o.tok || '', 'content-type': 'application/json', 'CF-Connecting-IP': '1.1.1.1' } }; if (o.json) init.body = JSON.stringify(o.json); const r = await h.agApi(new Request('https://x.test/api/ag/' + path, init), new URL('https://x.test/api/ag/' + path)); let j = null; try { j = await r.json(); } catch (e) { } return { st: r.status, j }; };
const SDP = 'v=0\r\n' + 'a=x'.repeat(40);

console.log('Bảo trì');
await ok('chỉ admin được bật', async () => { assert.equal((await call('maint', { tok: 'A', json: { id: 'drs', on: 1 } })).st, 403); const r = await call('maint', { tok: 'adm', json: { id: 'drs', on: 1 } }); assert.equal(r.j.m.drs, 1); });
await ok('config công khai có m', async () => { const r = await h.api(new Request('https://x.test/api/config')); assert.equal((await r.json()).m.drs, 1); });
await ok('tắt bảo trì', async () => { const r = await call('maint', { tok: 'adm', json: { id: 'drs', on: 0 } }); assert.equal(r.j.m.drs, undefined); });

console.log('DRS · tài khoản / lưu / phòng / xếp hạng');
await ok('cần đăng nhập', async () => assert.equal((await call('drs-rooms')).st, 401));
await ok('lưu tiến trình theo tài khoản', async () => {
  await call('drs-save', { tok: 'A', json: { ts: 100, data: { profile: { name: 'x' } } } });
  assert.equal((await call('drs-save', { tok: 'A' })).j.data.profile.name, 'x'); assert.equal((await call('drs-save', { tok: 'B' })).j.data, null);
  const st = await call('drs-save', { tok: 'A', json: { ts: 50, data: { profile: { name: 'cu' } } } }); assert.equal(st.j.stale, 1);
});
let code;
await ok('tạo phòng + hiện trong danh sách của người khác', async () => { code = (await call('drs-open', { tok: 'A', json: { sdp: SDP } })).j.c; assert.match(code, /^[A-Z0-9]{5}$/); assert.equal((await call('drs-rooms', { tok: 'B' })).j.rooms[0].c, code); assert.equal((await call('drs-rooms', { tok: 'A' })).j.rooms.length, 0); });
await ok('không tự vào phòng mình', async () => assert.equal((await call('drs-get?c=' + code, { tok: 'A' })).st, 400));
await ok('vào phòng + chủ phòng nhận câu trả lời', async () => {
  assert.equal((await call('drs-get?c=' + code, { tok: 'B' })).j.n, 'Minh'); assert.equal((await call('drs-ans', { tok: 'B', json: { c: code, sdp: SDP } })).j.ok, 1);
  const p = await call('drs-poll?c=' + code, { tok: 'A' }); assert.equal(p.j.bn, 'Linh'); assert.ok(p.j.ans);
  assert.equal((await call('drs-ans', { tok: 'C', json: { c: code, sdp: SDP } })).st, 404);                       // phòng đã đủ người
});
await ok('Elo: hai bên báo khớp mới tính', async () => {
  const a = await call('drs-rec', { tok: 'A', json: { c: code, m: 1, r: 'w' } }); assert.equal(a.j.st, 'pending');
  const b = await call('drs-rec', { tok: 'B', json: { c: code, m: 1, r: 'l' } }); assert.equal(b.j.st, 'done'); assert.equal(b.j.da, -12); assert.equal(b.j.me.elo, 988);
  assert.equal((await call('drs-me', { tok: 'A' })).j.me.elo, 1012);
});
await ok('báo trùng / mâu thuẫn không cộng thêm', async () => {
  await call('drs-rec', { tok: 'A', json: { c: code, m: 2, r: 'w' } }); await call('drs-rec', { tok: 'B', json: { c: code, m: 2, r: 'w' } });
  assert.equal((await call('drs-me', { tok: 'A' })).j.me.elo, 1012); assert.equal((await call('drs-rec', { tok: 'C', json: { c: code, m: 3, r: 'w' } })).st, 404);
});
await ok('chống cày: tối đa 10 trận / cặp / ngày', async () => {
  for (let m = 10; m < 22; m++) { await call('drs-rec', { tok: 'A', json: { c: code, m, r: 'w' } }); await call('drs-rec', { tok: 'B', json: { c: code, m, r: 'l' } }); }
  const me = (await call('drs-me', { tok: 'A' })).j.me; assert.equal(me.w + me.l + me.d, 10);
});
await ok('bảng xếp hạng công khai', async () => { const t = (await call('drs-top')).j.top; assert.equal(t[0].n, 'Minh'); assert.ok(t[0].elo > t[1].elo); });
await ok('đóng phòng', async () => { const c2 = (await call('drs-open', { tok: 'C', json: { sdp: SDP } })).j.c; await call('drs-close', { tok: 'C', json: { c: c2 } }); assert.equal((await call('drs-get?c=' + c2, { tok: 'B' })).st, 404); });
console.log(n + ' test đạt');
