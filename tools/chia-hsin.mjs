// Chuẩn bị Hsin.vrm cho Cloudflare Pages (giới hạn 25MB/file) — KHÔNG cần thẻ, KHÔNG cần R2.
//   1) LÀM GỌN: bỏ morph target (blendshape) game không dùng (xem tools/vrm-slim.mjs) — thường 300MB → ~15MB, hình dáng y hệt.
//   2) Nếu sau đó vẫn >20MB thì chia mảnh 20MB (loader trong public/hsin.js tự ghép lại).
// Dùng:   node tools/chia-hsin.mjs "D:\duong-dan\Hsin.vrm"            (thêm  --giu-morph  nếu muốn giữ nguyên morph target — không khuyên dùng)
// Kết quả: public/models/hsin/p000.bin (+ p001... nếu còn lớn), hsin/manifest.json và public/models/hsin.json (tự tăng "v" để mọi người tải bản mới).
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url';
import { slimGlb } from './vrm-slim.mjs';
const args = process.argv.slice(2).filter(a => !a.startsWith('--')), keepMorph = process.argv.includes('--giu-morph');
const src = args[0], PART = (+args[1] || 20) * 1048576, MB = n => (n / 1048576).toFixed(1) + ' MB';
if (!src || !fs.existsSync(src)) { console.log('Cách dùng:  node tools/chia-hsin.mjs "D:\\duong-dan\\Hsin.vrm"'); process.exit(1); }
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), dir = path.join(root, 'public', 'models'), pd = path.join(dir, 'hsin');
let data = fs.readFileSync(src);
if (data.length < 20 || data.toString('latin1', 0, 4) !== 'glTF') { console.log('File này không phải .vrm/.glb hợp lệ (thiếu "glTF" ở đầu file).'); process.exit(1); }
if (!keepMorph) {
  try { const { out, info } = slimGlb(data); console.log(`Làm gọn: ${MB(info.before)} → ${MB(info.after)} (bỏ ${info.morphTargets} morph target = ${MB(info.morphBytes)} dữ liệu thừa)`); data = out; }
  catch (e) { console.log('⚠ Không làm gọn được (' + e.message + ') — dùng nguyên bản.'); }
}
const size = data.length;
if (size > 80 * 1048576) console.log(`⚠ Model vẫn rất nặng (${MB(size)}): mỗi người chơi sẽ phải tải ngần ấy. Nên giảm số mesh/texture (Blender, VRoid, "VRM Optimizer") trước khi đưa lên.`);
/* số phiên bản mới = lớn hơn mọi "v" cũ (hsin.json lẫn hsin/manifest.json) để trình duyệt chắc chắn tải lại */
const jp = path.join(dir, 'hsin.json'), rd = f => { try { return parseInt(JSON.parse(fs.readFileSync(f, 'utf8')).v) || 0; } catch (e) { return 0; } };
const v = String(Math.max(rd(jp), rd(path.join(pd, 'manifest.json'))) + 1);
const mo = path.join(pd, 'motion.json'), keepMo = fs.existsSync(mo) ? fs.readFileSync(mo) : null;   // file chuyển động riêng (tools/tao-chuyen-dong.mjs) — giữ lại, đừng xoá cùng các mảnh cũ
fs.rmSync(pd, { recursive: true, force: true }); fs.mkdirSync(pd, { recursive: true }); if (keepMo) fs.writeFileSync(mo, keepMo);
const n = Math.max(1, Math.ceil(size / PART));
for (let i = 0; i < n; i++) { fs.writeFileSync(path.join(pd, 'p' + String(i).padStart(3, '0') + '.bin'), data.subarray(i * PART, Math.min(size, (i + 1) * PART))); process.stdout.write(`\rĐã ghi ${i + 1}/${n}`); }
/* "h" = SHA-256 của model hoàn chỉnh: trình duyệt dùng để phát hiện mảnh hỏng/lẫn bản cũ-mới rồi tự tải lại */
const man = JSON.stringify({ v, parts: n, size, part: PART, h: crypto.createHash('sha256').update(data).digest('hex') });
fs.writeFileSync(path.join(pd, 'manifest.json'), man); fs.writeFileSync(jp, man);
console.log(`\nXong: ${n} mảnh (${MB(size)}), phiên bản v${v}. Giờ chạy:  npx.cmd wrangler pages deploy`);
if (keepMo) console.log('Lưu ý: nếu model MỚI có dáng/xương khác Hsin cũ, chạy thêm  node tools/tao-chuyen-dong.mjs  để tạo lại chuyển động riêng cho khớp (không khớp thì game tự dùng hoạt ảnh chung).');
