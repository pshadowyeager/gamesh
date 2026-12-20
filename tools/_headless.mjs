// _headless.mjs — chạy THẬT code game (public/fp3d_model.js + three.js + bộ đọc VRM) trong Node, không cần trình duyệt.
// Dùng cho: test/shop-model.test.mjs (kiểm thử skin cửa hàng) và tools/can-chan-theo-luoi.mjs (hiệu chỉnh chân chạm đất theo lưới thật).
import fs from 'node:fs'; import path from 'node:path'; import vm from 'node:vm'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url), here = path.dirname(fileURLToPath(import.meta.url)), pub = path.join(here, '..', 'public');
export { pub };

// ---------- môi trường giả (trình duyệt) ----------
globalThis.window = globalThis; globalThis.self = globalThis;
globalThis.createImageBitmap = async () => ({ width: 2, height: 2, close() { } });         // texture không cần giải mã thật khi kiểm tra
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, o) => { u = String(u); if (u.startsWith('blob:')) return realFetch(u, o); const f = path.join(pub, u.split('?')[0]); if (!fs.existsSync(f)) return new Response('', { status: 404 }); return new Response(fs.readFileSync(f)); };
const T = require(path.join(pub, 'three.min.js')); window.THREE = T;
vm.runInThisContext(fs.readFileSync(path.join(pub, 'fp3d_loaders.js'), 'utf8'));
if (!(window.FP3DL && window.FP3DL.VRMLoaderPlugin)) throw new Error('bộ đọc VRM không nạp được');
window.FP3D = { mods: [] }; vm.runInThisContext(fs.readFileSync(path.join(pub, 'fp3d_model.js'), 'utf8'));
export const R = { addAvatar() { }, skin() { }, T, lq: true, upd: [], avatars: {} }; window.FP3D.mods[0](R);

export const mkAvatar = () => { const scene = new T.Scene(), root = new T.Group(), wrap = new T.Group(); root.add(wrap); scene.add(root); return { scene, root, wrap, update() { }, guns: {}, arms: [] }; };
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const warns = []; const cw = console.warn; console.warn = (...a) => { warns.push(a.join(' ')); };
export const restoreWarn = () => { console.warn = cw; };

export async function load(id, f) {
  const A = mkAvatar(); let err = null; R.model.apply(A, id, f || {}, { onState: (s, e) => { if (e) err = e; } });
  for (let i = 0; i < 200 && !A.mdl && !err; i++) await sleep(25);
  if (err) throw new Error('nạp ' + id + ' lỗi: ' + err); if (!A.mdl) throw new Error('model ' + id + ' không gắn được'); return A;
}
// trạng thái nhân vật mô phỏng (giống avatar thật mỗi khung hình)
export function sim(A) {
  const S = { px: 0, py: 0, pz: 0, yaw: 0, pitch: 0, speed: 0, phase: 0, air: false, dead: false, hitT: 99, kick: 0, mdl: A.mdl, wrap: A.wrap };
  return { S, step(dt, o = {}) { Object.assign(S, o); S.pz -= S.speed * dt; S.phase += S.speed * dt * 2.1; S.mdl = A.mdl; A.mdl.anim.upd(dt, S); A.scene.updateMatrixWorld(true); } };
}
export function bones(A) { const o = {}; A.mdl.anim.vrm.humanoid && ['hips', 'head', 'leftFoot', 'rightFoot', 'leftToes', 'rightToes', 'leftHand', 'rightHand', 'leftUpperLeg'].forEach(n => { const b = A.mdl.anim.vrm.humanoid.getNormalizedBoneNode(n); if (b) { const v = new T.Vector3(); b.getWorldPosition(v); o[n] = v; } }); return o; }
export function heights(A) { const b = bones(A); return { foot: Math.min(b.leftFoot.y, b.rightFoot.y), toes: Math.min((b.leftToes || b.leftFoot).y, (b.rightToes || b.rightFoot).y), hips: b.hips.y, head: b.head.y }; }
export function skinned(A) {                                                // đỉnh đã qua xương, toạ độ thế giới
  const out = []; A.scene.updateMatrixWorld(true); const v = new T.Vector3();
  A.mdl.holder.traverse(o => {
    if (!o.isSkinnedMesh) return; o.skeleton.update(); const ps = o.geometry.attributes.position, fn = o.applyBoneTransform || o.boneTransform, arr = new Float32Array(ps.count * 3);
    for (let i = 0; i < ps.count; i++) { v.fromBufferAttribute(ps, i); fn.call(o, i, v); v.applyMatrix4(o.matrixWorld); arr[i * 3] = v.x; arr[i * 3 + 1] = v.y; arr[i * 3 + 2] = v.z; }
    out.push({ name: o.name, mat: (Array.isArray(o.material) ? o.material[0] : o.material).name, pos: Array.from(arr, x => +x.toFixed(4)), idx: o.geometry.index ? Array.from(o.geometry.index.array) : null, uv: Array.from(o.geometry.attributes.uv.array, x => +x.toFixed(4)) });
  }); return out;
}


export const THREE_ = T;
/** đáy thấp nhất của lưới (đã qua xương) so với mặt đất y=0 */
export function meshMinY(A, step = 2) { let m = 1e9; for (const s of skinned(A)) for (let i = 1; i < s.pos.length; i += 3 * step) m = Math.min(m, s.pos[i]); return m; }
