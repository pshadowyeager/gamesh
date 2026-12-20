// Chạy THẬT code game (public/fp3d_model.js + three.js + bộ đọc VRM) trong Node với 2 skin cửa hàng (John = Ác Quỷ, Moona = Gái Anime):
// nạp model + motion.json → ép các tình huống (đứng, đi, chạy, nước rút, nhảy, tiếp đất, trúng đạn, bắn, chết) → kiểm tra xương/chân/kích thước.
// Có biến môi trường FRAMES=thư_mục thì xuất thêm tư thế đã skinning ra JSON để dựng ảnh xem thử.
import assert from 'node:assert'; import fs from 'node:fs'; import path from 'node:path';
import { load, sim, bones, heights, skinned, meshMinY, warns, restoreWarn, THREE_ as T } from '../tools/_headless.mjs';
const SHOT = process.env.FRAMES, dump = {};
for (const [id, label] of [['john', 'Ác Quỷ (John)'], ['moona', 'Gái Anime (Moona)']]) {
  // ===== 1) nạp + nhận đúng chuyển động riêng =====
  const A = await load(id, {}); const info = A.mdl.anim.info; console.log('•', label, '→', info, '·', A.mdl.tris, 'tam giác');
  assert.equal(A.mdl.anim.kind, 'vrm'); assert.ok(A.mdl.anim.mp, id + ': phải nhận motion.json riêng (info=' + info + ')'); assert.match(info, /chuyển động riêng/);
  // ===== 2) kích thước + tâm =====
  const sm = sim(A); sm.step(0.016); const h0 = heights(A); assert.ok(h0.head > 1.3 && h0.head < 1.9, id + ' chiều cao đầu ' + h0.head); const m0 = meshMinY(A); assert.ok(Math.abs(m0) < 0.03, id + ' đế giày phải chạm đất khi đứng (đáy lưới ' + m0.toFixed(3) + ' m)');
  const hp = bones(A).hips; assert.ok(Math.hypot(hp.x, hp.z) < 0.25, id + ' hông phải nằm gần tâm nhân vật (đạn trúng đúng người): ' + hp.x.toFixed(2) + ',' + hp.z.toFixed(2));
  // ===== 3) đứng yên 4 giây: thở, đổi chân — không có số NaN, hông không trôi =====
  for (let i = 0; i < 250; i++) sm.step(0.016, { speed: 0 }); let b = bones(A); assert.ok(isFinite(b.hips.y + b.head.y), 'NaN khi đứng'); assert.ok(Math.abs(b.hips.y - h0.hips) < 0.04, id + ' hông không được trôi khi đứng');
  // ===== 4) đi / chạy / nước rút: chân không lún sâu xuống đất, không bay quá cao; chân thực sự cử động =====
  const gait = {};
  for (const [nm, sp] of [['walk', 2.4], ['run', 4.8], ['sprint', 7.4]]) {
    for (let i = 0; i < 90; i++) sm.step(0.016, { speed: sp });        // ổn định trọng số
    let minF = 1e9, maxF = -1e9, zl = [], hy = [], nan = false, mmin = 1e9;
    for (let i = 0; i < 160; i++) { sm.step(0.016, { speed: sp }); const hh = heights(A), bb = bones(A); if (!isFinite(hh.foot + hh.hips)) nan = true; if (i % 4 === 0) mmin = Math.min(mmin, meshMinY(A)); minF = Math.min(minF, hh.toes); maxF = Math.max(maxF, hh.foot); zl.push(bb.leftFoot.z - bb.hips.z); hy.push(hh.hips); }
    const zr = Math.max(...zl) - Math.min(...zl); gait[nm] = { minToes: mmin, stepZ: zr, hipRange: Math.max(...hy) - Math.min(...hy) };
    assert.ok(!nan, id + ' ' + nm + ': NaN'); assert.ok(mmin > -0.018, id + ' ' + nm + ': đế giày lún ' + (-mmin * 100).toFixed(1) + ' cm dưới đất (cần chạy tools/can-chan-theo-luoi.mjs)'); assert.ok(zr > 0.15, id + ' ' + nm + ': chân phải bước (biên độ ' + zr.toFixed(2) + ' m)'); assert.ok(maxF < 0.65, id + ' ' + nm + ': chân bay quá cao');
  }
  assert.ok(gait.run.stepZ > gait.walk.stepZ, id + ': chạy bước dài hơn đi'); console.log('  bước chân (m):', Object.fromEntries(Object.entries(gait).map(([k, v]) => [k, +v.stepZ.toFixed(2)])), '· đế giày thấp nhất khi chạy', +gait.run.minToes.toFixed(3), 'm');
  // ===== 5) nhảy → rơi → tiếp đất, trúng đạn, bắn, chết =====
  for (let i = 0; i < 60; i++) sm.step(0.016, { speed: 0 });
  for (let i = 0; i < 40; i++) sm.step(0.016, { air: true, speed: 3 }); b = bones(A); assert.ok(isFinite(b.hips.y), 'NaN khi nhảy');
  for (let i = 0; i < 40; i++) sm.step(0.016, { air: false, speed: 0 });
  sm.step(0.016, { hitT: 0.01 }); for (let i = 0; i < 20; i++) sm.step(0.016, { hitT: 0.02 * i + 0.02 }); assert.ok(isFinite(bones(A).head.y));
  for (let i = 0; i < 20; i++) sm.step(0.016, { kick: 1 - i / 20 }); sm.step(0.016, { kick: 0 });
  for (let i = 0; i < 90; i++) sm.step(0.016, { dead: true, speed: 0 }); assert.ok(isFinite(bones(A).hips.y), 'NaN khi chết');
  // ===== 6) ngắm lên/xuống không làm hỏng đầu =====
  for (let i = 0; i < 30; i++) sm.step(0.016, { dead: false, pitch: -1.0 }); assert.ok(isFinite(bones(A).head.y));
  // ===== 7) tay giữ tư thế CẦM SÚNG (chế độ gun): hai tay không buông thẳng như lúc đứng chào =====
  for (let i = 0; i < 90; i++) sm.step(0.016, { pitch: 0, speed: 0 }); b = bones(A);
  assert.ok(b.hips.z - b.rightHand.z > 0.12 || b.hips.z - b.leftHand.z > 0.12, id + ': tay đưa ra trước để cầm súng (chế độ gun) — nhân vật hướng −Z');
  if (SHOT) {                                                          // xuất tư thế để dựng ảnh
    const fr = [];
    const snap = (nm) => fr.push({ nm, mesh: skinned(A) });
    for (let i = 0; i < 120; i++) sm.step(0.016, { speed: 0, dead: false }); snap('idle');
    for (let i = 0; i < 120; i++) sm.step(0.016, { speed: 2.4 }); for (let k = 0; k < 4; k++) { for (let i = 0; i < 8; i++) sm.step(0.016, { speed: 2.4 }); snap('walk' + k); }
    for (let i = 0; i < 120; i++) sm.step(0.016, { speed: 5.2 }); for (let k = 0; k < 4; k++) { for (let i = 0; i < 5; i++) sm.step(0.016, { speed: 5.2 }); snap('run' + k); }
    for (let i = 0; i < 90; i++) sm.step(0.016, { speed: 7.6 }); snap('sprint');
    for (let i = 0; i < 20; i++) sm.step(0.016, { air: true, speed: 4, vy: 3 }); snap('air');
    for (let i = 0; i < 40; i++) sm.step(0.016, { air: false, speed: 0 }); sm.step(0.016, { hitT: 0.3 }); for (let i = 0; i < 4; i++) sm.step(0.016, { hitT: 0.3 + i * 0.016 }); snap('hit');
    for (let i = 0; i < 60; i++) sm.step(0.016, { dead: true, speed: 0, hitT: 99 }); snap('dead');
    dump[id] = fr;
  }
  assert.ok(!warns.some(w => /không khớp bộ xương|lỗi, quay về/.test(w)), 'motion bị từ chối: ' + warns.join(' | '));
}
restoreWarn();
if (SHOT) { fs.mkdirSync(SHOT, { recursive: true }); for (const id in dump) fs.writeFileSync(path.join(SHOT, id + '.json'), JSON.stringify(dump[id])); }
console.log('shop-model: ok'); process.exit(0);
