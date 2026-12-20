// vrm-slim.mjs — LÀM GỌN file .vrm / .glb cho game: bỏ morph target (blendshape) game không dùng rồi nén lại vùng dữ liệu nhị phân.
//
// Vì sao cần: Hsin.vrm gốc nặng ~313MB nhưng ~94% là 133 morph target × 47 mesh (nét mặt/biểu cảm) — game chỉ dùng xương + vật liệu + texture,
// còn VRM này khai báo 0 nhóm blendshape nên các morph target đó KHÔNG BAO GIỜ được dùng. Giữ lại thì mỗi người chơi phải tải 313MB, tốn ~1GB RAM
// để dựng và GPU phải cấp ~400MB texture morph cho mỗi lần dựng → model của admin tới rất trễ hoặc không bao giờ hiện.
// Sau khi làm gọn: ~16MB (vừa 1 file Cloudflare Pages <25MB), hình dạng/màu sắc/xương/spring bone y hệt.
//
// Dùng độc lập:   node tools/vrm-slim.mjs "D:\duong-dan\Hsin.vrm" ["ra.vrm"] [--giu-morph]
// Hoặc tự động qua tools/chia-hsin.mjs (khuyên dùng — một lệnh là xong).
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';

const MAGIC = 0x46546C67, T_JSON = 0x4E4F534A, T_BIN = 0x004E4942;
const NCOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 }, CSIZE = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };

/** Đọc GLB → { json, bin } (kiểm tra kỹ để báo lỗi dễ hiểu thay vì sinh file hỏng). */
export function parseGlb(buf) {
  if (buf.length < 20) throw new Error('Tệp quá ngắn — không phải .vrm/.glb');
  if (buf.readUInt32LE(0) !== MAGIC) throw new Error('Không phải .vrm/.glb hợp lệ (thiếu chữ ký "glTF" ở đầu tệp)');
  if (buf.readUInt32LE(4) !== 2) throw new Error('Chỉ hỗ trợ glTF 2.0 (VRM 0.x / 1.0)');
  const len = buf.readUInt32LE(8);
  if (len > buf.length) throw new Error(`Tệp bị cắt cụt: header ghi ${len} byte nhưng chỉ có ${buf.length} byte`);
  let off = 12, json = null, bin = null;
  while (off + 8 <= len) {
    const cl = buf.readUInt32LE(off), ct = buf.readUInt32LE(off + 4); off += 8;
    if (off + cl > len) throw new Error('Chunk vượt quá kích thước tệp (tệp hỏng)');
    if (ct === T_JSON && !json) json = buf.subarray(off, off + cl); else if (ct === T_BIN && !bin) bin = buf.subarray(off, off + cl);
    off += cl;
  }
  if (!json) throw new Error('GLB thiếu chunk JSON');
  return { json: JSON.parse(new TextDecoder().decode(json)), bin: bin || Buffer.alloc(0) };
}

/** Bỏ mọi morph target + trọng số + tên + tham chiếu trong VRM (0.x và 1.0) + kênh animation 'weights'. */
function dropMorphs(g, info) {
  const A = g.accessors || [], seen = new Set();
  for (const m of g.meshes || []) {
    for (const p of m.primitives || []) {
      if (p.targets && p.targets.length) { info.morphTargets = Math.max(info.morphTargets, p.targets.length); for (const t of p.targets) for (const k in t) seen.add(t[k]); delete p.targets; }
    }
    delete m.weights; if (m.extras && m.extras.targetNames) delete m.extras.targetNames;
  }
  for (const n of g.nodes || []) delete n.weights;
  if (g.animations) {
    for (const an of g.animations) {
      const keep = (an.channels || []).filter(c => !(c.target && c.target.path === 'weights'));
      const used = [...new Set(keep.map(c => c.sampler))].sort((a, b) => a - b), mp = new Map(used.map((s, i) => [s, i]));
      an.samplers = used.map(s => an.samplers[s]); keep.forEach(c => { c.sampler = mp.get(c.sampler); }); an.channels = keep;
    }
    g.animations = g.animations.filter(an => an.channels.length); if (!g.animations.length) delete g.animations;
  }
  const x = g.extensions || {};
  if (x.VRM && x.VRM.blendShapeMaster) for (const grp of x.VRM.blendShapeMaster.blendShapeGroups || []) grp.binds = [];      // VRM 0.x: bind trỏ vào morph đã bỏ
  if (x.VRMC_vrm && x.VRMC_vrm.expressions) for (const sec of ['preset', 'custom']) for (const k in (x.VRMC_vrm.expressions[sec] || {})) { const e = x.VRMC_vrm.expressions[sec][k]; if (e) delete e.morphTargetBinds; }   // VRM 1.0
  for (const i of seen) { const a = A[i]; if (a) info.morphBytes += a.count * (NCOMP[a.type] || 1) * (CSIZE[a.componentType] || 4); }
}

/**
 * Làm gọn GLB: bỏ morph target (trừ khi opt.keepMorph) rồi loại accessor/bufferView không còn ai dùng, đóng gói lại vùng BIN.
 * @returns {{out:Buffer, info:{before:number,after:number,morphTargets:number,morphBytes:number,accessors:[number,number],bufferViews:[number,number]}}}
 */
export function slimGlb(buf, opt = {}) {
  const { json: g, bin } = parseGlb(buf), info = { before: buf.length, after: 0, morphTargets: 0, morphBytes: 0, accessors: [0, 0], bufferViews: [0, 0] };
  if (!g.buffers || g.buffers.length !== 1 || g.buffers[0].uri) throw new Error('Chỉ hỗ trợ GLB có đúng 1 buffer nhúng sẵn (đây là cấu trúc chuẩn của .vrm xuất từ UniVRM/VRoid)');
  const bad = (g.extensionsUsed || []).filter(e => e === 'KHR_draco_mesh_compression' || e === 'EXT_meshopt_compression');
  if (bad.length) throw new Error('Model dùng nén ' + bad.join(', ') + ' — công cụ này chưa hỗ trợ; hãy xuất lại VRM không nén');
  if ((g.bufferViews || []).some(v => v.extensions && v.extensions.EXT_meshopt_compression)) throw new Error('Model dùng EXT_meshopt_compression — chưa hỗ trợ');
  const A = g.accessors || [], BV = g.bufferViews || []; info.accessors[0] = A.length; info.bufferViews[0] = BV.length;
  if (!opt.keepMorph) dropMorphs(g, info);

  /* 1) accessor còn được tham chiếu */
  const accUsed = new Set(), useA = i => { if (i != null) accUsed.add(i); };
  for (const m of g.meshes || []) for (const p of m.primitives || []) { for (const k in p.attributes || {}) useA(p.attributes[k]); useA(p.indices); for (const t of p.targets || []) for (const k in t) useA(t[k]); }
  for (const s of g.skins || []) useA(s.inverseBindMatrices);
  for (const an of g.animations || []) for (const s of an.samplers || []) { useA(s.input); useA(s.output); }
  for (const n of g.nodes || []) { const ei = n.extensions && n.extensions.EXT_mesh_gpu_instancing; if (ei) for (const k in ei.attributes || {}) useA(ei.attributes[k]); }

  /* 2) bufferView còn được tham chiếu (qua accessor, sparse, hoặc ảnh nhúng) */
  const bvUsed = new Set(), useB = i => { if (i != null) bvUsed.add(i); };
  for (const i of accUsed) { const a = A[i]; if (!a) throw new Error('Tham chiếu accessor ' + i + ' không tồn tại (tệp hỏng)'); useB(a.bufferView); if (a.sparse) { useB(a.sparse.indices.bufferView); useB(a.sparse.values.bufferView); } }
  for (const im of g.images || []) useB(im.bufferView);

  /* 3) dựng lại vùng BIN (giữ nguyên thứ tự + độ lệch căn hàng 4 byte của từng bufferView) */
  const bvMap = new Map(), newBV = [], parts = []; let pos = 0;
  for (const i of [...bvUsed].sort((a, b) => a - b)) {
    const v = BV[i]; if (!v) throw new Error('Tham chiếu bufferView ' + i + ' không tồn tại (tệp hỏng)');
    if ((v.buffer | 0) !== 0) throw new Error('bufferView ' + i + ' không nằm trong buffer nhúng');
    const off = v.byteOffset || 0, len = v.byteLength; if (off + len > bin.length) throw new Error('bufferView ' + i + ' vượt quá vùng dữ liệu nhị phân (tệp hỏng/cắt cụt)');
    const pad = (((off % 4) - (pos % 4)) + 4) % 4; if (pad) { parts.push(Buffer.alloc(pad)); pos += pad; }
    parts.push(bin.subarray(off, off + len)); bvMap.set(i, newBV.length); newBV.push({ ...v, buffer: 0, byteOffset: pos, byteLength: len }); pos += len;
  }
  const accMap = new Map(), newA = [], mb = i => (i == null ? i : bvMap.get(i));
  A.forEach((a, i) => {
    if (!accUsed.has(i)) return; const n = { ...a }; if (n.bufferView != null) n.bufferView = mb(n.bufferView);
    if (n.sparse) n.sparse = { ...n.sparse, indices: { ...n.sparse.indices, bufferView: mb(n.sparse.indices.bufferView) }, values: { ...n.sparse.values, bufferView: mb(n.sparse.values.bufferView) } };
    accMap.set(i, newA.length); newA.push(n);
  });
  const ma = i => (i == null ? i : accMap.get(i));
  for (const m of g.meshes || []) for (const p of m.primitives || []) { for (const k in p.attributes || {}) p.attributes[k] = ma(p.attributes[k]); if (p.indices != null) p.indices = ma(p.indices); for (const t of p.targets || []) for (const k in t) t[k] = ma(t[k]); }
  for (const s of g.skins || []) if (s.inverseBindMatrices != null) s.inverseBindMatrices = ma(s.inverseBindMatrices);
  for (const an of g.animations || []) for (const s of an.samplers || []) { s.input = ma(s.input); s.output = ma(s.output); }
  for (const n of g.nodes || []) { const ei = n.extensions && n.extensions.EXT_mesh_gpu_instancing; if (ei) for (const k in ei.attributes || {}) ei.attributes[k] = ma(ei.attributes[k]); }
  for (const im of g.images || []) if (im.bufferView != null) im.bufferView = bvMap.get(im.bufferView);
  g.accessors = newA; g.bufferViews = newBV; g.buffers = [{ ...g.buffers[0], byteLength: pos }];
  info.accessors[1] = newA.length; info.bufferViews[1] = newBV.length;

  /* 4) ghi GLB mới: header + JSON (đệm khoảng trắng) + BIN (đệm 0) */
  let js = Buffer.from(JSON.stringify(g), 'utf8'); const jp = (4 - js.length % 4) % 4; if (jp) js = Buffer.concat([js, Buffer.alloc(jp, 0x20)]);
  let bn = Buffer.concat(parts, pos); const bp = (4 - bn.length % 4) % 4; if (bp) bn = Buffer.concat([bn, Buffer.alloc(bp)]);
  const total = 12 + 8 + js.length + 8 + bn.length, out = Buffer.alloc(total);
  out.writeUInt32LE(MAGIC, 0); out.writeUInt32LE(2, 4); out.writeUInt32LE(total, 8);
  out.writeUInt32LE(js.length, 12); out.writeUInt32LE(T_JSON, 16); js.copy(out, 20);
  const o2 = 20 + js.length; out.writeUInt32LE(bn.length, o2); out.writeUInt32LE(T_BIN, o2 + 4); bn.copy(out, o2 + 8);
  info.after = total; return { out, info };
}

/* ---- chạy trực tiếp từ dòng lệnh ---- */
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2).filter(a => !a.startsWith('--')), keep = process.argv.includes('--giu-morph');
  const src = args[0]; if (!src || !fs.existsSync(src)) { console.log('Cách dùng:  node tools/vrm-slim.mjs "D:\\duong-dan\\Hsin.vrm" ["ra.vrm"] [--giu-morph]'); process.exit(1); }
  const dst = args[1] || src.replace(/(\.vrm|\.glb)?$/i, '.slim.vrm');
  try {
    const { out, info } = slimGlb(fs.readFileSync(src), { keepMorph: keep }); fs.writeFileSync(dst, out);
    const mb = n => (n / 1048576).toFixed(1) + ' MB';
    console.log(`Đã làm gọn: ${mb(info.before)} → ${mb(info.after)}  (bỏ ${info.morphTargets} morph target = ${mb(info.morphBytes)}; accessor ${info.accessors.join('→')}, bufferView ${info.bufferViews.join('→')})\nGhi ra: ${dst}`);
  } catch (e) { console.error('✗ ' + e.message); process.exit(1); }
}
