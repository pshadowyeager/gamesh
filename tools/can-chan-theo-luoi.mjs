// Hiệu chỉnh bộ chuyển động riêng cho KHỚP LƯỚI THẬT của model (chân không lún xuống đất).
//
// Vì sao cần: tools/tao-chuyen-dong.mjs chỉ đo XƯƠNG (cổ chân→mặt đất) nên không biết giày dài / mũi giày chúi xuống bao nhiêu → khi chạy, đế giày có thể lún vài cm.
// Công cụ này chạy THẬT code game (public/fp3d_model.js + three.js + bộ đọc VRM) trong Node, ép từng khung hình của chu kỳ đi / chạy / nước rút,
// đo đáy thấp nhất của lưới đã qua xương, rồi NÂNG HÔNG đúng phần lún đó (chỉ nâng, không bao giờ hạ → pha bay khi chạy vẫn giữ nguyên) và ghi lại vào motion.json.
//
// Dùng (sau khi chạy tao-chuyen-dong.mjs):
//   node tools/can-chan-theo-luoi.mjs john  public/models/john.motion.json
//   node tools/can-chan-theo-luoi.mjs moona public/models/moona.motion.json
// (id phải có trong SHOPMDL của public/fp3d_model.js; chạy lại tao-chuyen-dong.mjs trước nếu muốn hiệu chỉnh lại từ đầu — file đã hiệu chỉnh sẽ bị từ chối để khỏi cộng dồn.)
import fs from 'node:fs'; import path from 'node:path';
import { load, sim, meshMinY, restoreWarn } from './_headless.mjs';

const [id, file] = process.argv.slice(2);
if (!id || !file) { console.log('Dùng: node tools/can-chan-theo-luoi.mjs <id> <đường-dẫn motion.json>'); process.exit(1); }
const jf = path.resolve(file), j = JSON.parse(fs.readFileSync(jf, 'utf8'));
if (j.calib) { console.log('⚠ File này đã hiệu chỉnh rồi (' + j.calib + '). Chạy lại tools/tao-chuyen-dong.mjs để tạo bản gốc rồi hiệu chỉnh lại.'); process.exit(1); }
const IH = j.ch.indexOf('hipsPos') * 3, Hj0 = j.rig && j.rig.hipJointY; if (IH < 0 || !(Hj0 > 0.3)) { console.log('⚠ motion.json thiếu rig.hipJointY'); process.exit(1); }

const A = await load(id, {}), sm = sim(A), mp = A.mdl.anim.mp; if (!mp) { console.log('⚠ Game không nhận motion.json hiện tại (' + A.mdl.anim.info + ') — kiểm tra lại model/motion.'); process.exit(1); }
const SPEED = { walk: 2.4, run: 4.8, sprint: 7.4 }, EPS = 0.004;
const measure = (spd, ph) => { mp.S.force = { spd, ph, air: false }; for (let i = 0; i < 36; i++) sm.step(0.016, { speed: 0 }); return meshMinY(A, 1); };

const report = {};
for (const nm of Object.keys(SPEED)) {
  const c = j.clips[nm]; if (!c) continue; const n = c.n, need = [];
  for (let i = 0; i < n; i++) need.push(Math.max(0, -measure(SPEED[nm], i / n) + EPS));
  const before = Math.max(...need) - EPS;
  // làm mượt vòng kín (không để hông giật)
  for (let r = 0; r < 2; r++) { const o = need.slice(); for (let i = 0; i < n; i++) need[i] = Math.max(o[i], 0.25 * o[(i + n - 1) % n] + 0.5 * o[i] + 0.25 * o[(i + 1) % n]); }
  for (let i = 0; i < n; i++) c.f[i][IH + 1] += need[i] / Hj0;
  report[nm] = { lún: +(before * 100).toFixed(1) + ' cm', nângHông: '0…' + (Math.max(...need) * 100).toFixed(1) + ' cm' };
}
j.calib = 'mesh-' + id; fs.writeFileSync(jf, JSON.stringify(j));
restoreWarn(); console.log('Đã hiệu chỉnh', jf, '\n', report); process.exit(0);
