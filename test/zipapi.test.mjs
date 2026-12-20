// Chạy:  node test/zipapi.test.mjs   — thử API /api/ag/zip … trên Hub thật (bộ nhớ RAM), Gemini giả lập
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { Hub } from '../worker.js';

let n = 0; const ok = (name, fn) => Promise.resolve().then(fn).then(() => { n++; console.log('  ✓', name); }, e => { console.error('  ✗', name, '\n', e); process.exitCode = 1; });
const crc32 = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[i] = c >>> 0; } return b => { let c = ~0; for (const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; }; })();
function makeZip(entries) {
  const loc = [], cen = []; let off = 0;
  for (const [name, d0] of entries) {
    const data = Buffer.from(d0), comp = zlib.deflateRawSync(data), nm = Buffer.from(name), crc = crc32(data);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(8, 8); h.writeUInt32LE(crc, 14); h.writeUInt32LE(comp.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(nm.length, 26); loc.push(h, nm, comp);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(8, 10); c.writeUInt32LE(crc, 16); c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(nm.length, 28); c.writeUInt32LE(off, 42); cen.push(c, nm); off += 30 + nm.length + comp.length;
  }
  const cd = Buffer.concat(cen), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(entries.length, 8); e.writeUInt16LE(entries.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...loc, cd, e]);
}
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(500, 3)]);
const ZIP = makeZip([['g/index.html', '<!DOCTYPE html><html><body><canvas id=c></canvas><script src="game.js"></script></body></html>'], ['g/game.js', 'var c=document.getElementById("c");requestAnimationFrame(function f(){requestAnimationFrame(f)});']]);

const USERS = { adm: { id: 'a1', n: 'Admin', adm: 1, mg: 0, ow: 0 }, mem: { id: 'm1', n: 'Member', adm: 0, mg: 0, ow: 0 }, mem2: { id: 'm2', n: 'Member2', adm: 0, mg: 0, ow: 0 } };
const mkHub = async env => { const h = new Hub(null, env || {}); await h.ready; h.elWho = async t => USERS[t] || null; return h; };
const call = async (h, path, o) => {
  o = o || {}; const init = { method: o.method || 'GET', headers: { 'x-sgt': o.tok || '', 'CF-Connecting-IP': o.ip || '1.1.1.1' } };
  if (o.form) init.body = o.form; if (o.json) { init.method = 'POST'; init.headers['content-type'] = 'application/json'; init.body = JSON.stringify(o.json); }
  const r = await h.agApi(new Request('https://x.test/api/ag/' + path, init), new URL('https://x.test/api/ag/' + path)); return r;
};
const jc = async (h, path, o) => { const r = await call(h, path, o); let j = null; try { j = await r.clone().json(); } catch (e) { } return { st: r.status, j, r }; };
const form = (o) => { const f = new FormData(); f.set('t', o.t ?? 'Game Thử'); f.set('d', o.d ?? 'Một game thử nghiệm rất vui nhộn.'); if (o.icon !== null) f.set('icon', new Blob([o.icon || PNG], { type: 'image/png' }), 'icon.png'); if (o.zip !== null) f.set('zip', new Blob([o.zip || ZIP], { type: 'application/zip' }), 'g.zip'); return f; };
const wait = async (h, tok, id) => { for (let i = 0; i < 200; i++) { const r = await jc(h, 'job?id=' + id, { tok }); if (r.j && r.j.st !== 'run') return r.j; await new Promise(r => setTimeout(r, 15)); } throw new Error('job không kết thúc'); };

// Gemini giả lập: trả theo kịch bản toàn cục
let GEM = { adult: false, summary: 'Game canvas thử', genre: 'thử nghiệm', controls: 'chuột', patches: [] }, GEMCALLS = 0, GEMFAIL = 0;
globalThis.fetch = async (url, init) => {
  if (/generativelanguage|gemini-proxy/.test(String(url))) { GEMCALLS++; if (GEMFAIL) return new Response(JSON.stringify({ error: { status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded: limit: 0 PerDay' } }), { status: 429 }); return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(GEM) }] } }] }), { status: 200 }); }
  return new Response('no', { status: 404 });
};

console.log('API /api/ag/zip');
const noKey = await mkHub({});
await ok('chưa có khóa Gemini → từ chối (AI bắt buộc, không bỏ qua kiểm duyệt)', async () => { const r = await jc(noKey, 'zip', { method: 'POST', tok: 'mem', form: form({}) }); assert.equal(r.st, 503); assert.match(r.j.err, /AI chưa được bật/); });
const hub = await mkHub({ GEMINI_GAME_KEY: 'AIza' + 'G'.repeat(35) });
await ok('chưa đăng nhập → 401', async () => { assert.equal((await jc(hub, 'zip', { method: 'POST', tok: '', form: form({}) })).st, 401); });
await ok('thiếu icon / tên / giới thiệu / zip, icon không phải ảnh, zip giả → báo lỗi rõ ràng', async () => {
  const E = async f => (await jc(hub, 'zip', { method: 'POST', tok: 'mem', form: f }));
  assert.match((await E(form({ icon: null }))).j.err, /biểu tượng/); assert.match((await E(form({ t: 'a' }))).j.err, /tên game/); assert.match((await E(form({ d: 'ngắn' }))).j.err, /giới thiệu/);
  assert.match((await E(form({ zip: null }))).j.err, /\.zip/); assert.match((await E(form({ icon: Buffer.from('<svg onload=alert(1)>') }))).j.err, /PNG, JPG hoặc WebP/); assert.match((await E(form({ zip: Buffer.from('not a zip at all') }))).j.err, /không phải file \.zip/);
  assert.equal(GEMCALLS, 0, 'chưa gọi Gemini khi dữ liệu chưa hợp lệ');
});
let memId, admId;
await ok('role thường tải zip → game vào GAME CỘNG ĐỒNG (bảng AI), có icon, không ở Sảnh', async () => {
  const r = await jc(hub, 'zip', { method: 'POST', tok: 'mem', form: form({}) }); assert.equal(r.st, 200, JSON.stringify(r.j)); assert.equal(r.j.off, 0);
  const j = await wait(hub, 'mem', r.j.job); assert.equal(j.st, 'ok', JSON.stringify(j)); memId = j.id; assert.equal(j.rep.s, 'Game canvas thử'); assert.match(j.log.map(x => x[1]).join('\n'), /Giải nén xong: 2 file[\s\S]*Gộp xong[\s\S]*Gemini: không phải 18\+[\s\S]*Đã lưu game/);
  const l = (await jc(hub, 'list')).j.list; assert.equal(l.length, 1); assert.equal(l[0].id, memId); assert.equal(l[0].zp, 1); assert.equal(l[0].ic, 1); assert.equal(l[0].off, 0); assert.equal(l[0].ai.g, 'thử nghiệm');
  assert.equal((await jc(hub, 'official')).j.list.length, 0);
  const g = (await jc(hub, 'get?id=' + memId)).j; assert.match(g.html, /<canvas id=c>/); assert.match(g.html, /requestAnimationFrame/); assert.ok(!/<script[^>]+src=/i.test(g.html));
  const ic = await call(hub, 'icon?id=' + memId); assert.equal(ic.headers.get('content-type'), 'image/png'); assert.deepEqual(Buffer.from(await ic.arrayBuffer()), PNG);
});
await ok('admin tải zip → game lên bảng CHƠI GAME ở Sảnh (official), KHÔNG lẫn vào Game cộng đồng', async () => {
  const r = await jc(hub, 'zip', { method: 'POST', tok: 'adm', ip: '2.2.2.2', form: form({ t: 'Game Admin' }) }); assert.equal(r.j.off, 1);
  const j = await wait(hub, 'adm', r.j.job); assert.equal(j.st, 'ok', JSON.stringify(j)); admId = j.id;
  const o = (await jc(hub, 'official')).j.list; assert.deepEqual(o.map(x => x.t), ['Game Admin']); assert.equal(o[0].off, 1);
  assert.deepEqual((await jc(hub, 'list')).j.list.map(x => x.id), [memId]);
});
await ok('game ở Sảnh không bị tính vào giới hạn 60 / hết hạn 14 ngày', async () => { const rec = await hub.st.get('ag:m:' + admId); rec.lu = rec.at = Date.now() - 400 * 86400000; await hub.st.put('ag:m:' + admId, rec); assert.equal((await jc(hub, 'official')).j.list.length, 1); assert.equal((await jc(hub, 'get?id=' + admId)).st, 200); });
await ok('game 18+ → job báo "adult", KHÔNG lưu gì, KHÔNG có trong danh sách', async () => {
  const before = (await jc(hub, 'list')).j.list.length; GEM = { adult: true, adult_reason: 'Có ảnh hở hang tình dục', patches: [] };
  const r = await jc(hub, 'zip', { method: 'POST', tok: 'mem2', ip: '3.3.3.3', form: form({ t: 'Game Cấm' }) }); const j = await wait(hub, 'mem2', r.j.job);
  assert.equal(j.st, 'adult'); assert.match(j.msg, /18\+/); assert.equal((await jc(hub, 'list')).j.list.length, before); assert.equal([...hub.st.mem.keys()].filter(k => k.startsWith('ag:m:')).length, 2);
  GEM = { adult: false, summary: 'Game canvas thử', genre: 'thử nghiệm', controls: 'chuột', patches: [] };
});
await ok('Gemini hỏng / hết lượt → báo lỗi AI, KHÔNG đăng', async () => {
  GEMFAIL = 1; const r = await jc(hub, 'zip', { method: 'POST', tok: 'mem2', ip: '4.4.4.4', form: form({ t: 'Game Lỗi AI' }) }); const j = await wait(hub, 'mem2', r.j.job); GEMFAIL = 0;
  assert.equal(j.st, 'err'); assert.equal(j.kind, 'ai'); assert.match(j.msg, /TRONG NGÀY|khóa|hạn mức|lượt/i); assert.equal((await jc(hub, 'list')).j.list.length, 1);
  const L = j.log.map(x => x[1]).join('\n'); assert.match(L, /HTTP 429/); assert.match(L, /THẤT BẠI/); assert.equal(j.max, 900);
});
await ok('Gemini vá mã được → bản lưu là bản đã vá; kiểm tra tiến độ chỉ chủ job xem được', async () => {
  const zip = makeZip([['index.html', '<!DOCTYPE html><html><body><canvas></canvas><script>function r(){window["location"].reload()}requestAnimationFrame(r)</script></body></html>']]);
  GEM = { adult: false, summary: 'x', patches: [{ find: 'window["location"].reload()', replace: 'void 0' }] };
  const r = await jc(hub, 'zip', { method: 'POST', tok: 'mem2', ip: '5.5.5.5', form: form({ t: 'Game Cần Vá', zip }) });
  assert.equal((await jc(hub, 'job?id=' + r.j.job, { tok: 'mem' })).st, 404, 'người khác không xem được tiến độ'); const j = await wait(hub, 'mem2', r.j.job);
  assert.equal(j.st, 'ok'); assert.equal(j.rep.f, 1); const g = (await jc(hub, 'get?id=' + j.id)).j; assert.ok(!/\["location"\]/.test(g.html)); assert.match(g.html, /void 0/);
});
await ok('mỗi người 1 game đang xử lý + tối đa 5 game / người', async () => {
  const h = await mkHub({ GEMINI_GAME_KEY: 'AIza' + 'G'.repeat(35) }); const slow = globalThis.fetch; let rel; const gate = new Promise(r => rel = r);
  globalThis.fetch = async (u, i) => { await gate; return slow(u, i); };
  const a = await jc(h, 'zip', { method: 'POST', tok: 'mem', form: form({}) }), b = await jc(h, 'zip', { method: 'POST', tok: 'mem', form: form({}) });
  assert.equal(a.st, 200); assert.equal(b.st, 409); assert.match(b.j.err, /đang được AI xử lý/); rel(); globalThis.fetch = slow; await wait(h, 'mem', a.j.job);
  for (let i = 0; i < 4; i++) { const r = await jc(h, 'zip', { method: 'POST', tok: 'mem', ip: '9.9.9.' + i, form: form({ t: 'Game ' + i }) }); assert.equal(r.st, 200, JSON.stringify(r.j)); await wait(h, 'mem', r.j.job); }
  const six = await jc(h, 'zip', { method: 'POST', tok: 'mem', form: form({ t: 'Game 6' }) }); assert.equal(six.st, 409); assert.match(six.j.err, /5 game/);
});
await ok('xóa: người thường không gỡ được game ở Sảnh; admin gỡ được cả hai, kèm icon', async () => {
  assert.equal((await jc(hub, 'del', { tok: 'mem', json: { id: admId } })).st, 403);
  assert.equal((await jc(hub, 'del', { tok: 'mem2', json: { id: memId } })).st, 403, 'không phải chủ game');
  assert.equal((await jc(hub, 'del', { tok: 'mem', json: { id: memId } })).st, 200); assert.equal((await jc(hub, 'icon?id=' + memId)).st, 404);
  assert.equal((await jc(hub, 'del', { tok: 'adm', json: { id: admId } })).st, 200); assert.equal((await jc(hub, 'official')).j.list.length, 0); assert.equal([...hub.st.mem.keys()].filter(k => k === 'ag:i:' + admId || k === 'ag:h:' + admId).length, 0);
});
await ok('dán HTML kiểu cũ (/add) vẫn chạy, và vẫn chặn mã gọi mạng', async () => {
  const html = '<!DOCTYPE html><html><body><canvas></canvas><script>' + 'var a=1;'.repeat(120) + '</script></body></html>';
  assert.equal((await jc(hub, 'add', { tok: 'mem2', ip: '7.7.7.7', json: { t: 'Cũ', html } })).st, 200);
  assert.equal((await jc(hub, 'add', { tok: 'mem2', ip: '7.7.7.7', json: { t: 'Xấu', html: html.replace('var a=1;', 'fetch("/x");') } })).st, 400);
});

console.log('Khóa Gemini nhập trên web');
await ok('admin thêm / thử / xóa khóa ngay trên web (không cần wrangler); khóa được che; người thường bị chặn', async () => {
  const h = await mkHub({}); const KEY = 'AIza' + 'Z'.repeat(35), seen = [];
  const prev = globalThis.fetch; globalThis.fetch = async (u, i) => { seen.push(i.headers['x-goog-api-key']); return prev(u, i); };
  assert.equal((await jc(h, 'gkeys', { tok: 'mem' })).st, 403); assert.equal((await jc(h, 'gkey-add', { tok: 'mem', json: { k: KEY } })).st, 403);
  assert.equal((await jc(h, 'zip', { method: 'POST', tok: 'mem', form: form({}) })).st, 503, 'chưa có khóa nào → AI chưa bật');
  assert.equal((await jc(h, 'gkey-add', { tok: 'adm', json: { k: 'abc' } })).st, 400);
  const add = await jc(h, 'gkey-add', { tok: 'adm', json: { k: KEY, n: 'Khóa chính' } }); assert.equal(add.st, 200, JSON.stringify(add.j)); assert.equal(add.j.test, 'ok'); assert.ok(seen.includes(KEY), 'đã thử gọi Gemini bằng khóa mới');
  const l = (await jc(h, 'gkeys', { tok: 'adm' })).j; assert.equal(l.keys.length, 1); assert.equal(l.keys[0].mask, 'AIza…ZZZZ'); assert.ok(!JSON.stringify(l).includes(KEY), 'không lộ khóa'); assert.match(l.src, /nhập trên web/);
  assert.match((await jc(h, 'gkey-add', { tok: 'adm', json: { k: KEY } })).j.err, /đã có/);
  const z = await jc(h, 'zip', { method: 'POST', tok: 'mem', form: form({}) }); assert.equal(z.st, 200); const j = await wait(h, 'mem', z.j.job); assert.equal(j.st, 'ok'); assert.match(j.log.map(x => x[1]).join('\n'), /khóa riêng \(nhập trên web\)/); assert.ok(seen.filter(k => k === KEY).length >= 2, 'game zip dùng khóa này');
  const tst = await jc(h, 'gkey-test', { tok: 'adm', json: {} }); assert.equal(tst.j.ok, 1); assert.ok(tst.j.log.some(x => /→ Gọi/.test(x)));
  assert.equal((await jc(h, 'gkey-del', { tok: 'mem', json: { id: l.keys[0].id } })).st, 403);
  assert.equal((await jc(h, 'gkey-del', { tok: 'adm', json: { id: l.keys[0].id } })).st, 200); assert.equal((await jc(h, 'gkeys', { tok: 'adm' })).j.keys.length, 0);
  globalThis.fetch = prev;
});
await ok('khóa bị Gemini từ chối (sai khóa) → KHÔNG lưu, báo rõ lý do', async () => {
  const h = await mkHub({}); const prev = globalThis.fetch; globalThis.fetch = async () => new Response(JSON.stringify({ error: { code: 400, message: 'API key not valid. Please pass a valid API key.' } }), { status: 400 });
  const r = await jc(h, 'gkey-add', { tok: 'adm', json: { k: 'AIza' + 'B'.repeat(35) } }); assert.equal(r.st, 400); assert.match(r.j.err, /API key not valid/); assert.equal((await jc(h, 'gkeys', { tok: 'adm' })).j.keys.length, 0); globalThis.fetch = prev;
});
await ok('khóa riêng nhập trên web được ưu tiên hơn secret và khóa chung của bot', async () => {
  const h = await mkHub({ GEMINI_GAME_KEY: 'ENVKEY' + 'E'.repeat(30), GEMINI_API_KEY: 'BOTKEY' + 'B'.repeat(30) }); const W = 'AIza' + 'W'.repeat(35);
  assert.deepEqual(await h.gzKeys(), ['ENVKEY' + 'E'.repeat(30)]); await h.st.put('gz:pool', [{ k: W }]); assert.deepEqual(await h.gzKeys(), [W, 'ENVKEY' + 'E'.repeat(30)]);
  const h2 = await mkHub({ GEMINI_API_KEY: 'BOTKEY' + 'B'.repeat(30) }); assert.deepEqual(await h2.gzKeys(), ['BOTKEY' + 'B'.repeat(30)]); assert.match(h2._gzSrc, /CHUNG/);
});

console.log('API /api/ag/zedit (AI chỉnh game đã đăng)');
{
  const h = await mkHub({ GEMINI_GAME_KEY: 'AIza' + 'G'.repeat(35) });
  GEM = { adult: false, summary: 'Game canvas thử', genre: 'thử nghiệm', controls: 'chuột', patches: [] };
  const up = await jc(h, 'zip', { method: 'POST', tok: 'mem', form: form({}) }); const j0 = await wait(h, 'mem', up.j.job); const id = j0.id; assert.equal(j0.st, 'ok');
  const E = (tok, w, ip) => jc(h, 'zedit', { tok, json: { id, w }, ip });
  await ok('zedit: chưa đăng nhập 401, người khác 403, yêu cầu quá ngắn lỗi', async () => { assert.equal((await E('', 'đổi nền')).st, 401); assert.equal((await E('mem2', 'đổi nền')).st, 403); assert.match((await E('mem', 'ab')).j.err, /mô tả/); });
  await ok('zedit: chủ game sửa thành công → mã mới được lưu, game cũ thay thế, có model/wish trong báo cáo', async () => {
    GEM = { adult: false, summary: 'Game tối', genre: 'thử nghiệm', controls: 'chuột', wish_done: 'Đã đổi nền tối', patches: [{ find: '<canvas id=c>', replace: '<canvas id=c style="background:#000">' }] };
    const r = await E('mem', 'đổi nền sang màu tối'); assert.equal(r.st, 200, JSON.stringify(r.j)); const j = await wait(h, 'mem', r.j.job); assert.equal(j.st, 'ok', JSON.stringify(j));
    assert.equal(j.rep.wd, 'Đã đổi nền tối'); assert.match((await jc(h, 'get?id=' + id)).j.html, /background:#000/); assert.equal((await jc(h, 'list')).j.list.length, 1);
  });
  await ok('zedit: AI kết luận 18+ → từ chối, game cũ giữ nguyên', async () => {
    const before = (await jc(h, 'get?id=' + id)).j.html; GEM = { adult: true, adult_reason: 'tình dục', patches: [] };
    const r = await E('mem', 'thêm cảnh nóng'); const j = await wait(h, 'mem', r.j.job); assert.equal(j.st, 'adult'); assert.equal((await jc(h, 'get?id=' + id)).j.html, before);
  });
  await ok('zedit: AI không sửa được gì → báo lỗi rõ, không ghi đè', async () => {
    GEM = { adult: false, summary: 'x', patches: [] }; const r = await E('mem', 'làm game hay hơn nữa nhé', '3.3.3.3'); const j = await wait(h, 'mem', r.j.job); assert.equal(j.st, 'err'); assert.match(j.msg, /không đề xuất được chỗ sửa nào/);
  });
  await ok('zedit: admin sửa được game của người khác', async () => {
    GEM = { adult: false, summary: 'x', wish_done: 'ok', patches: [{ find: 'var c=document.getElementById("c");', replace: 'var c=document.getElementById("c");/*ed*/' }] }; const r = await E('adm', 'sửa chút xíu', '4.4.4.4'); const j = await wait(h, 'adm', r.j.job); assert.equal(j.st, 'ok', JSON.stringify(j));
  });
}

await ok('zedit: ảnh + lỗi chạy thực tế được nhận; ảnh giả / quá lớn bị từ chối; chỉ ảnh không chữ vẫn hợp lệ', async () => {
  const h = await mkHub({ GEMINI_GAME_KEY: 'AIza' + 'G'.repeat(35) }); GEM = { adult: false, summary: 'x', patches: [] };
  const id = (await wait(h, 'mem', (await jc(h, 'zip', { method: 'POST', tok: 'mem', form: form({}) })).j.job)).id; const b64 = Buffer.from(PNG).toString('base64');
  assert.match((await jc(h, 'zedit', { tok: 'mem', json: { id, w: '', imgs: [{ b: Buffer.from('<svg/>').toString('base64') }] } })).j.err, /PNG, JPG/);
  assert.match((await jc(h, 'zedit', { tok: 'mem', json: { id, w: '', imgs: [{ b: Buffer.concat([PNG, Buffer.alloc(410000)]).toString('base64') }] } })).j.err, /quá lớn/);
  assert.match((await jc(h, 'zedit', { tok: 'mem', json: { id, w: '' } })).j.err, /mô tả/);
  const r = await jc(h, 'zedit', { tok: 'mem', json: { id, w: '', err: 'ReferenceError: x is not defined', imgs: [{ b: b64 }] } }); assert.equal(r.st, 200, JSON.stringify(r.j));
  const j = await wait(h, 'mem', r.j.job); assert.match(j.log.map(x => x[1]).join('\n'), /1 ảnh đính kèm[\s\S]*ReferenceError/);
});

await ok('meta: đổi tên / giới thiệu / icon game đã đăng — chủ & admin được, người khác không, dữ liệu sai bị từ chối', async () => {
  const h = await mkHub({ GEMINI_GAME_KEY: 'AIza' + 'G'.repeat(35) }); GEM = { adult: false, summary: 'x', patches: [] };
  const id = (await wait(h, 'mem', (await jc(h, 'zip', { method: 'POST', tok: 'mem', form: form({}) })).j.job)).id; const M = (tok, o) => jc(h, 'meta', { tok, json: { id, t: 'Tên Mới', d: 'Giới thiệu mới đủ dài', ...o } });
  assert.equal((await M('', {})).st, 401); assert.equal((await M('mem2', {})).st, 403); assert.match((await M('mem', { t: 'a' })).j.err, /Tên/); assert.match((await M('mem', { d: 'ngắn' })).j.err, /Giới thiệu/);
  assert.match((await M('mem', { icon: Buffer.from('<svg/>').toString('base64') })).j.err, /PNG, JPG/);
  const PNG2 = Buffer.concat([PNG.subarray(0, 8), Buffer.alloc(300, 9)]);
  const r = await M('mem', { icon: PNG2.toString('base64') }); assert.equal(r.st, 200, JSON.stringify(r.j)); assert.equal(r.j.game.t, 'Tên Mới');
  const g = (await jc(h, 'get?id=' + id)).j.game; assert.equal(g.t, 'Tên Mới'); assert.equal(g.d, 'Giới thiệu mới đủ dài');
  assert.deepEqual(Buffer.from(await (await call(h, 'icon?id=' + id)).arrayBuffer()), PNG2);
  assert.equal((await M('adm', { t: 'Admin sửa' })).st, 200);
});
console.log('\n' + n + ' kiểm thử đạt ✔'); process.exit(process.exitCode || 0);
