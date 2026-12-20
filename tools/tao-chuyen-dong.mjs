// Tạo FILE CHUYỂN ĐỘNG RIÊNG cho model Hsin  →  public/models/hsin/motion.json
//
// Game có sẵn hoạt ảnh "tự làm" chung cho mọi model VRM (đơn giản). File này cho Hsin bộ chuyển động riêng:
//   đứng thở/đổi chân · đi · chạy · chạy nước rút · lùi · chạy ngang · nhảy/rơi · tiếp đất · giật mình khi trúng đạn · giật nhẹ khi bắn · ngã.
// Công cụ ĐO xương của model (độ dài đùi/cẳng chân, độ cao hông…) rồi dựng các chu kỳ bước chân sao cho chân KHÔNG lún/nổi khỏi mặt đất
// và bước dài khớp tốc độ chạy (chân không trượt). Kết quả là bảng khung hình (keyframe) trong motion.json — game đọc file này lúc mặc Hsin.
//
// Dùng:    node tools/tao-chuyen-dong.mjs                         (đo từ public/models/hsin đã chia mảnh bằng tools/chia-hsin.mjs)
//          node tools/tao-chuyen-dong.mjs "D:\duong-dan\Hsin.vrm"  (đo thẳng từ file .vrm gốc)
// Rồi:     npx.cmd wrangler pages deploy
// Muốn chỉnh phong cách: sửa các con số trong khối STYLE bên dưới (có chú thích) rồi chạy lại. Muốn tắt: xoá motion.json (game tự dùng hoạt ảnh chung).
// Quy ước trục của file: kiểu VRM 1.0 (mặt hướng +Z, bên trái nhân vật là +X); game tự đổi cho model VRM 0.x.
//
// NHIỀU MODEL / SKIN CỬA HÀNG (mỗi skin một PHONG CÁCH riêng):
//   node tools/tao-chuyen-dong.mjs public/models/john.glb  --style john  --out public/models/john.motion.json --name "John Smith" --gun
//   node tools/tao-chuyen-dong.mjs public/models/moona.glb --style moona --out public/models/moona.motion.json --name Moona --gun
//   --style : hsin (mặc định) | john (điềm tĩnh, thẳng lưng, bước đều) | moona (nhí nhảnh, nảy, đảo hông, nghiêng đầu)
//   --gun   : cho người chơi CẦM SÚNG bình thường — chân/hông/thân/đầu dùng chuyển động riêng, TAY giữ tư thế cầm súng của game (không có --gun: tay buông vung như Hsin, chỉ chạy khi súng tàng hình)
//   Thêm phong cách mới: thêm một mục vào bảng STYLES bên dưới (chỉ cần ghi đè những số muốn đổi).
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url';
import { parseGlb } from './vrm-slim.mjs';
const T = createRequire(import.meta.url)('../public/three.min.js');    // đúng bản three.js của game → toán xoay giống hệt lúc chạy
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), mdir = path.join(root, 'public', 'models', 'hsin');
const D = Math.PI / 180, R = 180 / Math.PI;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t, sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const wrap1 = x => x - Math.floor(x);

// ======================================================== PHONG CÁCH (sửa số ở đây) ========================================================
// Góc tính bằng ĐỘ. "stance" = tỉ lệ chu kỳ mà một bàn chân chạm đất. "lean" = độ cúi người về trước. "abd" = tay dang ra khỏi người.
// "armSwing" = biên độ vung tay. "elbow" = độ gập khuỷu. "yaw/roll" = xoay/nghiêng hông. "sway" = hông đảo sang bên (tỉ lệ chiều cao hông).
const STYLE_HSIN = {
  idle:   { breath: 1.0,  sway: 0.006, kneeShift: 2.5, head: 3.0, armBend: 14, abd: 8 },        // đứng: thở, dồn trọng lượng chân, liếc nhìn nhẹ
  walk:   { roll1: 0.12, stance: 0.62, armSwing: 18, elbow: 16, elbowVar: 6,  abd: 7, lean: 2,  yaw: 5, roll: 2.5, sway: 0.018, legIn: 1.0, clear: 0 },
  run:    { roll1: 0.22, stance: 0.34, armSwing: 30, elbow: 34, elbowVar: 8, abd: 9, lean: 9,  yaw: 7, roll: 2.0, sway: 0.010, legIn: 3.0, lift: 0.010 },
  sprint: { roll1: 0.28, stance: 0.30, armSwing: 38, elbow: 46, elbowVar: 8, abd: 8, lean: 15, yaw: 9, roll: 1.8, sway: 0.008, legIn: 3.5, lift: 0.014 },
};
// Đường cong khớp háng/gối qua một chu kỳ (phần trăm chu kỳ, độ gập; 0% = gót/bàn chân trái chạm đất). Gập hông dương = đùi đưa ra trước.
const CURVES = {
  walk:   { hip: [[0, 28], [12, 25], [25, 12], [38, -2], [50, -10], [60, -4], [73, 14], [85, 26], [100, 28]],
            knee: [[0, 4], [8, 16], [15, 18], [28, 8], [40, 6], [50, 14], [60, 38], [73, 62], [87, 30], [100, 4]] },
  run:    { hip: [[0, 32], [10, 26], [20, 8], [32, -10], [45, -4], [58, 20], [72, 42], [85, 44], [100, 32]],
            knee: [[0, 16], [8, 32], [15, 38], [25, 26], [32, 14], [40, 40], [52, 76], [62, 96], [74, 70], [86, 38], [100, 16]] },
  sprint: { hip: [[0, 36], [8, 28], [18, 6], [30, -14], [44, -4], [58, 24], [72, 50], [85, 52], [100, 36]],
            knee: [[0, 18], [8, 34], [15, 42], [25, 28], [30, 16], [40, 46], [52, 86], [62, 108], [74, 78], [86, 42], [100, 18]] },
};
const FRAMES = 32;           // số khung hình mỗi chu kỳ bước
let STYLE = STYLE_HSIN, REACT = 1;
// ---- PHONG CÁCH THEO SKIN (ghi đè lên STYLE_HSIN; khoá mới: bob = nảy hông (m), hipRoll/headTilt = độ nghiêng hông/đầu lúc đứng, react = độ giật khi trúng đạn/bắn) ----
const STYLES = {
  hsin: {},
  // John Smith — điềm tĩnh, kín đáo: thẳng lưng, bước đều, gần như không đảo hông, đầu vững; trúng đạn chỉ khẽ nghiêng
  john: { react: 0.6,
    idle:   { breath: 0.7, sway: 0.003, kneeShift: 1.2, head: 1.6, armBend: 10, abd: 6, hipRoll: 0.35, headTilt: 0.35 },
    walk:   { roll1: 0.12, stance: 0.64, armSwing: 10, elbow: 10, elbowVar: 3, abd: 6, lean: 1,  yaw: 2.5, roll: 1.0, sway: 0.007, legIn: 0.5, clear: 0 },
    run:    { roll1: 0.22, stance: 0.36, armSwing: 20, elbow: 26, elbowVar: 5, abd: 7, lean: 6,  yaw: 3.5, roll: 0.9, sway: 0.004, legIn: 1.5, lift: 0.006 },
    sprint: { roll1: 0.28, stance: 0.32, armSwing: 28, elbow: 38, elbowVar: 5, abd: 7, lean: 11, yaw: 4.5, roll: 0.8, sway: 0.003, legIn: 2.0, lift: 0.009 } },
  // Moona — nhí nhảnh: đảo hông nhiều, bước nhún, chân hơi chụm vào, đầu nghiêng đáng yêu, giật mình rõ
  moona: { react: 1.5,
    idle:   { breath: 1.4, sway: 0.012, kneeShift: 3.5, head: 4.5, armBend: 18, abd: 9, hipRoll: 2.2, headTilt: 3.0 },
    walk:   { roll1: 0.12, stance: 0.60, armSwing: 20, elbow: 20, elbowVar: 8, abd: 9, lean: 2,  yaw: 8,   roll: 4.5, sway: 0.032, legIn: 3.5, clear: 0, bob: 0.010 },
    run:    { roll1: 0.22, stance: 0.34, armSwing: 32, elbow: 38, elbowVar: 10, abd: 10, lean: 7, yaw: 10, roll: 3.8, sway: 0.018, legIn: 4.5, lift: 0.020, bob: 0.012 },
    sprint: { roll1: 0.28, stance: 0.30, armSwing: 40, elbow: 50, elbowVar: 10, abd: 9, lean: 13, yaw: 12, roll: 3.2, sway: 0.012, legIn: 5.0, lift: 0.026, bob: 0.014 } },
};
// ============================================================================================================================================

// ---------- đo xương model ----------
function loadVrm(arg) {
  if (arg) return fs.readFileSync(arg);
  const man = JSON.parse(fs.readFileSync(path.join(mdir, 'manifest.json'), 'utf8')), parts = [];
  for (let i = 0; i < man.parts; i++) parts.push(fs.readFileSync(path.join(mdir, 'p' + String(i).padStart(3, '0') + '.bin')));
  return Buffer.concat(parts);
}
function measureRig(buf) {
  const { json: g } = parseGlb(buf), ext = g.extensions || {}, v0 = ext.VRM, v1 = ext.VRMC_vrm, map = {};
  if (v0) for (const b of v0.humanoid.humanBones) map[b.bone] = b.node; else if (v1) for (const k in v1.humanoid.humanBones) map[k] = v1.humanoid.humanBones[k].node; else throw new Error('Không phải file VRM');
  const par = new Array(g.nodes.length).fill(-1); g.nodes.forEach((n, i) => (n.children || []).forEach(c => par[c] = i));
  const local = n => new T.Matrix4().compose(new T.Vector3(...(n.translation || [0, 0, 0])), new T.Quaternion(...(n.rotation || [0, 0, 0, 1])), new T.Vector3(...(n.scale || [1, 1, 1])));
  const P = k => { if (map[k] == null) return null; let i = map[k], m = local(g.nodes[i]); for (let p = par[i]; p >= 0; p = par[p]) m = local(g.nodes[p]).multiply(m); return new T.Vector3().setFromMatrixPosition(m); };
  const fwd = v0 ? -1 : 1, L = n => P('left' + n), Rr = n => P('right' + n);   // VRM 0.x: mặt hướng -Z
  const ground = Math.min(...['leftToes', 'rightToes', 'leftFoot', 'rightFoot'].map(P).filter(Boolean).map(v => v.y));
  const hip = L('UpperLeg'), knee = L('LowerLeg'), ank = L('Foot'), hipR = Rr('UpperLeg');
  const ang = (a, b) => Math.atan2(fwd * (b.z - a.z), -(b.y - a.y)) * R;           // góc so với phương thẳng đứng (hướng xuống), dương = ra trước
  const rig = { vrm: v0 ? '0.x' : '1.0', hx: Math.abs(hip.x - hipR.x) / 2, thigh: hip.distanceTo(knee), shin: knee.distanceTo(ank), hipJointY: hip.y - ground, ankleY: ank.y - ground, hipsY: P('hips').y - ground,
    thighA0: ang(hip, knee), shinA0: ang(knee, ank) };
  rig.kneeFlex0 = rig.thighA0 - rig.shinA0; return rig;
}
const DEFAULT_RIG = { vrm: '1.0', hx: 0.08, thigh: 0.43, shin: 0.43, hipJointY: 0.96, ankleY: 0.1, hipsY: 0.83, thighA0: 0, shinA0: 0, kneeFlex0: 0 };

// ---------- tiện ích đường cong tuần hoàn (Hermite, tiếp tuyến Catmull-Rom) ----------
function spline(keys) {
  const n = keys.length - 1, ks = keys.slice(0, n);            // bỏ khoá cuối (trùng khoá đầu) → vòng khép kín
  const t = ks.map(k => k[0] / 100), v = ks.map(k => k[1]);
  return ph => {
    ph = wrap1(ph); let i = n - 1; for (let j = 0; j < n; j++) if (ph >= t[j] && (j === n - 1 || ph < t[j + 1])) { i = j; break; }
    const j = (i + 1) % n, h = (j === 0 ? 1 : t[j]) - t[i], u = (ph - t[i]) / h;
    const tp = (i - 1 + n) % n, tn = (j + 1) % n;
    const dt = (a, b) => { let d = t[b] - t[a]; if (d <= 0) d += 1; return d; };
    const m0 = (v[j] - v[tp]) / (dt(tp, i) + dt(i, j)) * h, m1 = (v[tn] - v[i]) / (dt(i, j) + dt(j, tn)) * h;
    const u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * v[i] + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * v[j] + (u3 - u2) * m1;
  };
}

// ---------- bố cục 1 khung hình (48 số) ----------
const CH = ['hips', 'spine', 'chest', 'neck', 'head', 'leftUpperLeg', 'rightUpperLeg', 'leftLowerLeg', 'rightLowerLeg', 'leftFoot', 'rightFoot', 'hipsPos', 'leftArmU', 'leftArmL', 'rightArmU', 'rightArmL'];
const IDX = {}; CH.forEach((n, i) => IDX[n] = i * 3);
const NF = CH.length * 3;
const newPose = () => new Array(NF).fill(0);
const set3 = (f, n, a, b, c) => { f[IDX[n]] = a; f[IDX[n] + 1] = b; f[IDX[n] + 2] = c; };
const add3 = (f, n, a, b, c) => { f[IDX[n]] += a; f[IDX[n] + 1] += b; f[IDX[n] + 2] += c; };

// hướng cánh tay: [ra ngoài, lên, ra trước] — vung σ (ra trước dương) rồi dang ab (độ)
function armDir(sig, ab) { const s = sig * D, a = ab * D; return [Math.cos(s) * Math.sin(a), -Math.cos(s) * Math.cos(a), Math.sin(s)]; }
// hướng cẳng tay: tổng góc ρ = σ + gập khuỷu, dang ab2
const foreDir = (sig, elb, ab) => armDir(sig + elb, ab);

// quaternion xoay chân (quy ước VRM 1.0): đùi = Rz(dang) · Rx(−gập hông) ; trả về Euler XYZ (độ) giống three.js
function eulerOf(q) { const e = new T.Euler().setFromQuaternion(q, 'XYZ'); return [e.x * R, e.y * R, e.z * R]; }
const Rx = a => new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), a * D), Rz = a => new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 0, 1), a * D), Ry = a => new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), a * D);

// ---------- chu kỳ bước chân (đi / chạy / nước rút) ----------
function gaitClip(name, st, cv, rig, opt = {}) {
  const hipC = spline(cv.hip), kneeC = spline(cv.knee), s = st.stance, dir = opt.reverse ? -1 : 1;
  const hv = []; for (let i = 0; i < 64; i++) hv.push(hipC(i / 64)); const hMid = (Math.max(...hv) + Math.min(...hv)) / 2, hAmp = (Math.max(...hv) - Math.min(...hv)) / 2;
  const Lt = rig.thigh, Ls = rig.shin, ya0 = rig.ankleY, Hj0 = rig.hipJointY, h0 = rig.thighA0, k0 = rig.kneeFlex0, hs0 = rig.shinA0;
  const stanceW = ph => { ph = wrap1(ph); const e = 0.05; return sstep(0, e, ph) * (1 - sstep(s - e, s + e, ph)) + (1 - sstep(1 - e, 1, ph)) * (ph > 0.5 ? 1 : 0) * 0; };
  const leg = ph => { const h = hipC(ph), k = kneeC(ph); const reach = Lt * Math.cos((h) * D) + Ls * Math.cos((h - k) * D); return { h, k, reach, z: Lt * Math.sin(h * D) + Ls * Math.sin((h - k) * D) }; };
  const rec = []; const N = FRAMES, M = 512;
  // 1) quét mịn để tìm độ cao hông & tốc độ bàn chân chạm đất (tính "bước dài" không trượt)
  const Hp = ph => { const a = leg(ph), b = leg(ph + 0.5); return Math.max(ya0 - (-a.reach), ya0 - (-b.reach)); };   // hông đủ cao để chân thấp hơn vừa chạm đất
  let sum = 0, cnt = 0, sq = 0; const zs = [], on = [];
  for (let i = 0; i < M; i++) { const ph = i / M, a = leg(ph); zs.push(a.z); on.push(Hp(ph) - a.reach <= ya0 + 0.012 ? 1 : 0); }
  const sl = []; for (let i = 0; i < M; i++) { const dz = (zs[(i + 1) % M] - zs[(i - 1 + M) % M]) / (2 / M); if (on[i] && on[(i + 1) % M] && on[(i - 1 + M) % M] && stanceW(i / M) > 0.5) { sl.push(-dz * dir); } }
  let stride = sl.length ? sl.reduce((x, y) => x + y, 0) / sl.length : 1.5; stride += (st.roll1 || 0) / s;   // + quãng bàn chân lăn từ gót tới mũi khi chạm đất (mắt cá không phải điểm tiếp đất)
  if (opt.stride) stride = opt.stride;
  const slideStd = sl.length ? Math.sqrt(sl.reduce((x, y) => x + (y - stride) * (y - stride), 0) / sl.length) : 0;
  let hMin = 1e9, hMax = -1e9; const frames = [];
  for (let i = 0; i < N; i++) {
    const ph = i / N, a = leg(ph), b = leg(ph + 0.5), f = newPose();
    const sL = stanceW(ph), sR = stanceW(ph + 0.5), flight = (1 - Math.max(sL, sR));
    // hông: cao đủ để chân thấp hơn chạm đất + nảy nhẹ ở pha bay
    const lift = (st.lift || 0) * Math.sin(Math.PI * clamp(flight * 2, 0, 1)) * flight + (st.bob || 0) * (0.5 - 0.5 * Math.cos(Math.PI * 4 * ph));      // bob: nảy nhẹ mỗi bước (nhí nhảnh)
    const Hpp = Hp(ph) + lift, dy = (Hpp - Hj0), pelvisX = (st.sway || 0) * (sL - sR);
    hMin = Math.min(hMin, dy); hMax = Math.max(hMax, dy);
    set3(f, 'hipsPos', pelvisX, dy / Hj0, 0);
    // chân: đùi = Rz(vào trong) · Rx(−(gập hông − gập hông lúc nghỉ)) ; cẳng = Rx(gập gối − gối lúc nghỉ)
    const legQ = (A, sideSign) => { const q = Rz(sideSign * -(st.legIn || 0)).multiply(Rx(-(A.h - h0))); return eulerOf(q); };
    const eL = legQ(a, +1), eR = legQ(b, -1);
    set3(f, 'leftUpperLeg', ...eL); set3(f, 'rightUpperLeg', ...eR);
    set3(f, 'leftLowerLeg', a.k - k0, 0, 0); set3(f, 'rightLowerLeg', b.k - k0, 0, 0);
    // bàn chân: giữ phẳng so với mặt đất khi chạm đất, thả lỏng + mũi chúi xuống khi đưa chân (gót cao nên giữ biên độ nhỏ)
    const foot = (A, sW) => { const flat = (A.h - A.k) - hs0; return flat * (0.45 + 0.55 * sW) + (1 - sW) * 10; };
    set3(f, 'leftFoot', foot(a, sL), 0, 0); set3(f, 'rightFoot', foot(b, sR), 0, 0);
    // hông xoay + nghiêng, thân vặn ngược, đầu giữ thăng bằng
    const nL = (a.h - hMid) / hAmp, nR = (b.h - hMid) / hAmp, dn = clamp((nL - nR) / 2, -1, 1);
    const yaw = -(st.yaw || 0) * dn, roll = (st.roll || 0) * (sL - sR);
    set3(f, 'hips', 0, yaw, roll);
    const lean = (st.lean || 0);
    set3(f, 'spine', lean * 0.45, -yaw * 0.7, -roll * 0.5 + (st.sway ? 0 : 0));
    set3(f, 'chest', lean * 0.55, -yaw * 1.0, -roll * 0.4);
    set3(f, 'neck', -lean * 0.25, yaw * 0.4, roll * 0.3);
    set3(f, 'head', -lean * 0.6, yaw * 0.9, roll * 0.5);
    // tay: vung ngược chân
    const sigL = -(st.armSwing) * nL, sigR = -(st.armSwing) * nR;
    const elL = st.elbow + st.elbowVar * (-nL), elR = st.elbow + st.elbowVar * (-nR);
    f.splice(IDX.leftArmU, 3, ...armDir(sigL, st.abd)); f.splice(IDX.leftArmL, 3, ...foreDir(sigL, elL, st.abd * 0.7));
    f.splice(IDX.rightArmU, 3, ...armDir(sigR, st.abd)); f.splice(IDX.rightArmL, 3, ...foreDir(sigR, elR, st.abd * 0.7));
    frames.push(f);
  }
  console.log(`  ${name.padEnd(7)} bước dài ${stride.toFixed(2)} m/chu kỳ (trượt chân ±${(slideStd / stride * 100).toFixed(0)}%), hông ${(hMin * 100).toFixed(1)}…${(hMax * 100).toFixed(1)} cm`);
  return { loop: true, n: N, stride: +stride.toFixed(3), speed: +(stride * (opt.cadence || 1)).toFixed(3), f: frames };
}

// ---------- tư thế tĩnh dựng từ góc chân (dùng chung cho nhảy / tiếp đất / ngã / đứng) ----------
// hL,kL,hR,kR = gập hông/gối (độ, dương = đùi ra trước / gối gập); dang = dạng chân ra ngoài (độ); trả về dịch chuyển hông cho chân chạm đất
function setLegs(f, rig, hL, kL, hR, kR, dang = 0, footOff = 0, onGround = true) {
  const { thigh: Lt, shin: Ls, ankleY: ya0, hipJointY: Hj0, thighA0: h0, kneeFlex0: k0, shinA0: hs0 } = rig;
  const reach = (h, k) => Lt * Math.cos(h * D) + Ls * Math.cos((h - k) * D);
  set3(f, 'leftUpperLeg', ...eulerOf(Rz(dang).multiply(Rx(-(hL - h0))))); set3(f, 'rightUpperLeg', ...eulerOf(Rz(-dang).multiply(Rx(-(hR - h0)))));
  set3(f, 'leftLowerLeg', kL - k0, 0, 0); set3(f, 'rightLowerLeg', kR - k0, 0, 0);
  set3(f, 'leftFoot', (hL - kL) - hs0 + footOff, 0, 0); set3(f, 'rightFoot', (hR - kR) - hs0 + footOff, 0, 0);
  const dy = onGround ? (ya0 + Math.max(reach(hL, kL), reach(hR, kR)) * Math.cos(dang * D)) - Hj0 : 0;
  f[IDX.hipsPos + 1] = dy / Hj0; return dy;
}
function setArms(f, sigL, sigR, ab, elbL, elbR) {
  f.splice(IDX.leftArmU, 3, ...armDir(sigL, ab)); f.splice(IDX.leftArmL, 3, ...foreDir(sigL, elbL, ab * 0.8));
  f.splice(IDX.rightArmU, 3, ...armDir(sigR, ab)); f.splice(IDX.rightArmL, 3, ...foreDir(sigR, elbR, ab * 0.8));
}

// ---------- đứng yên: thở, đổi trọng tâm, liếc nhìn (chu kỳ 8 giây, lặp khít) ----------
function idleClip(st, rig) {
  const N = 48, frames = [];
  for (let i = 0; i < N; i++) {
    const t = i / N, TAU = Math.PI * 2, br = Math.sin(TAU * 2 * t), sh = Math.sin(TAU * t), gz = Math.sin(TAU * t + 0.6), gz2 = Math.sin(TAU * t * 2 + 1.7), f = newPose();
    const bs = st.breath;
    const hr = st.hipRoll ?? 1.0, ht = st.headTilt ?? 0.9;
    set3(f, 'hips', 0, 1.0 * Math.sin(TAU * t + 0.7) * hr, 1.0 * sh * hr);
    set3(f, 'spine', -0.5 * bs * br, -0.5 * gz, -0.6 * sh);
    set3(f, 'chest', -1.0 * bs * br, -0.8 * gz, -0.3 * sh);
    set3(f, 'neck', 0.3 * bs * br, st.head * 0.35 * gz, 0.6 * (ht / 0.9) * Math.sin(TAU * t + 1.4));
    set3(f, 'head', 0.8 * gz2, st.head * 0.65 * gz, ht * Math.sin(TAU * t + 1.4));
    const wL = 0.5 - 0.5 * sh, wR = 0.5 + 0.5 * sh;                       // chân nào đang "thả lỏng" thì gối gập nhẹ
    setLegs(f, rig, rig.thighA0 + 1.0 * wL, rig.kneeFlex0 + st.kneeShift * wL, rig.thighA0 + 1.0 * wR, rig.kneeFlex0 + st.kneeShift * wR, 0.8 * sh, 0, false);
    f[IDX.hipsPos] = st.sway * sh; f[IDX.hipsPos + 1] = (0.0015 * br - 0.0012 * (wL + wR)) / 1;
    setArms(f, 2.0 * Math.sin(TAU * t + 2.0), 2.0 * Math.sin(TAU * t + 2.0 + Math.PI), st.abd + 0.8 * br, st.armBend + 2 * gz2, st.armBend - 2 * gz2);
    frames.push(f);
  }
  return { loop: true, n: N, dur: 8, f: frames };
}

// ---------- trên không: 3 tư thế (đang bay lên · đỉnh · đang rơi); game chọn theo vận tốc rơi ----------
function airClip(rig) {
  const mk = (hL, kL, hR, kR, lean, ab, sigL, sigR, elb, head) => {
    const f = newPose(); setLegs(f, rig, hL, kL, hR, kR, 2, 14, false);
    set3(f, 'spine', lean * 0.5, 0, 0); set3(f, 'chest', lean * 0.5, 0, 0); set3(f, 'head', head, 0, 0);
    setArms(f, sigL, sigR, ab, elb, elb); return f;
  };
  return { loop: false, n: 3, f: [mk(52, 82, 10, 38, 6, 38, 24, 8, 35, -6), mk(34, 62, -4, 44, 3, 48, 10, 2, 25, -3), mk(20, 28, -10, 22, 2, 56, 0, -6, 12, -1)] };
}
// ---------- tiếp đất: ngồi xuống rồi đứng dậy (game phát khi chạm đất) ----------
function landClip(rig) {
  const f = newPose(); const dy = setLegs(f, rig, 40, 66, 36, 62, 4, 0, true);
  set3(f, 'spine', 14, 0, 0); set3(f, 'chest', 10, 0, 0); set3(f, 'neck', -6, 0, 0); set3(f, 'head', -12, 0, 0);
  setArms(f, -12, -12, 32, 30, 30); return { loop: false, n: 1, atk: 0.05, rel: 0.32, f: [f] };
}
// ---------- nằm xuống (chết): thân đã bị game xoay ngã, ở đây chỉ chỉnh tay chân ----------
function deadClip(rig) {
  const f = newPose(); setLegs(f, rig, 4, 8, -6, 6, 8, 6, false);
  set3(f, 'head', -5, 0, 4); setArms(f, 6, 2, 64, 10, 14); return { loop: false, n: 1, f: [f] };
}
// ---------- phản ứng cộng thêm (không thay tư thế đang chạy): giật mình khi trúng đạn, giật nhẹ khi bắn ----------
function addClip(opts) { const f = newPose(); for (const k in opts) { const v = opts[k]; if (k.endsWith('U') || k.endsWith('L')) f.splice(IDX[k], 3, ...v); else set3(f, k, ...v); } return f; }
function hitClip() {
  const k = REACT, f = addClip({ hips: [0, 3 * k, 0], spine: [-7 * k, 2 * k, 0], chest: [-5 * k, 3 * k, 0], neck: [-4 * k, 0, 0], head: [-6 * k, 4 * k, 0], leftArmU: [0.3 * k, 0.15 * k, -0.15 * k], rightArmU: [0.3 * k, 0.15 * k, -0.15 * k], leftArmL: [0.3 * k, 0.2 * k, -0.1 * k], rightArmL: [0.3 * k, 0.2 * k, -0.1 * k] });
  return { loop: false, add: true, n: 1, atk: 0.03, rel: 0.24, f: [f] };
}
function fireClip() { const k = REACT; return { loop: false, add: true, n: 1, atk: 0.02, rel: 0.1, f: [addClip({ spine: [-2.2 * k, 0, 0], chest: [-1.8 * k, 0, 0], neck: [0.6 * k, 0, 0], head: [1.0 * k, 0, 0] })] }; }

function main() {
  const av = process.argv.slice(2), opt = {}, pos = []; for (let i = 0; i < av.length; i++) { if (av[i].startsWith('--')) { const k = av[i].slice(2); if (k === 'gun') opt.gun = true; else opt[k] = av[++i]; } else pos.push(av[i]); }
  const sname = opt.style || 'hsin', ov = STYLES[sname]; if (!ov) { console.log('Phong cách không có:', sname, '— có:', Object.keys(STYLES).join(', ')); process.exit(1); }
  STYLE = {}; for (const k in STYLE_HSIN) STYLE[k] = Object.assign({}, STYLE_HSIN[k], ov[k] || {}); REACT = ov.react || 1;
  const arg = pos[0]; let rig; try { rig = measureRig(loadVrm(arg)); } catch (e) { console.log('⚠ Không đo được model (' + e.message + ') — dùng tỉ lệ người trung bình.'); rig = DEFAULT_RIG; }
  console.log('Phong cách:', sname, '· xương:', JSON.stringify(Object.fromEntries(Object.entries(rig).map(([k, v]) => [k, typeof v === 'number' ? +v.toFixed(3) : v]))));
  const clips = {};
  console.log('Chu kỳ bước chân:');
  clips.walk = gaitClip('walk', STYLE.walk, CURVES.walk, rig);
  clips.run = gaitClip('run', STYLE.run, CURVES.run, rig);
  clips.sprint = gaitClip('sprint', STYLE.sprint, CURVES.sprint, rig);
  clips.idle = idleClip(STYLE.idle, rig); clips.air = airClip(rig); clips.land = landClip(rig); clips.dead = deadClip(rig); clips.hit = hitClip(); clips.fire = fireClip();
  const out = { format: 'sf-motion', v: 1, name: opt.name || 'Hsin', style: sname, gun: opt.gun ? 1 : 0, frame: 'vrm1', ch: CH, look: { spine: 0.25, chest: 0.15, neck: 0.1, head: 0.25 }, rig: Object.fromEntries(Object.entries(rig).map(([k, v]) => [k, typeof v === 'number' ? +v.toFixed(4) : v])), clips };
  const rnd = (k, v) => typeof v === 'number' ? +v.toFixed(Math.abs(v) < 5 ? 4 : 2) : v;
  const file = opt.out ? path.resolve(opt.out) : path.join(mdir, 'motion.json'); fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(out, rnd)); console.log('Đã ghi', file, (fs.statSync(file).size / 1024).toFixed(0) + ' KB');
}
main();
