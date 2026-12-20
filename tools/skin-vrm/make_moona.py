"""make_moona.py — gắn khung xương người chuẩn (VRM 1.0) cho model TĨNH Moona (moona.glb) để dùng chung bộ chuyển động của game.
Vị trí khớp đo từ hình học thật của model (tư thế đứng, tay buông). Trọng số: Gaussian theo khoảng cách tới từng đoạn xương (chuẩn hóa theo bán kính).
Tóc: dính đầu, phần buông dài theo thân (không dính tay → không vung theo tay).  Phụ kiện: mỗi mảnh rời theo MỘT xương (không bị kéo giãn).  Viền Outline: chép trọng số từ lưới gốc."""
import sys, json, numpy as np
from glbview import Glb
from skinvrm import *

_a = [x for x in sys.argv[1:] if not x.startswith('--')]
SRC = _a[0] if len(_a) > 0 else 'moona.glb'
OUT = _a[1] if len(_a) > 1 else 'moona_vrm.glb'
g = Glb(SRC); j = g.j

# ---------------- khung xương (mét; mặt hướng +Z, trái nhân vật = +X) ----------------
def V(x, y, z): return [x, y, z]
spec = [  # tên, cha, vị trí khớp
    ('Hips', None, V(0, 0.80, -0.030)), ('Spine', 'Hips', V(0, 0.93, -0.035)), ('Chest', 'Spine', V(0, 1.08, -0.030)), ('UpperChest', 'Chest', V(0, 1.19, -0.030)),
    ('Neck', 'UpperChest', V(0, 1.265, -0.015)), ('Head', 'Neck', V(0, 1.315, -0.010)),
    ('LeftUpperLeg', 'Hips', V(0.075, 0.74, -0.025)), ('LeftLowerLeg', 'LeftUpperLeg', V(0.080, 0.41, -0.030)), ('LeftFoot', 'LeftLowerLeg', V(0.065, 0.09, -0.050)), ('LeftToes', 'LeftFoot', V(0.065, 0.025, 0.040)),
    ('RightUpperLeg', 'Hips', V(-0.075, 0.74, -0.025)), ('RightLowerLeg', 'RightUpperLeg', V(-0.080, 0.41, -0.030)), ('RightFoot', 'RightLowerLeg', V(-0.065, 0.09, -0.050)), ('RightToes', 'RightFoot', V(-0.065, 0.025, 0.040)),
    ('LeftUpperArm', 'UpperChest', V(0.130, 1.200, -0.030)), ('LeftLowerArm', 'LeftUpperArm', V(0.215, 1.020, -0.030)), ('LeftHand', 'LeftLowerArm', V(0.268, 0.868, -0.020)),
    ('RightUpperArm', 'UpperChest', V(-0.130, 1.200, -0.030)), ('RightLowerArm', 'RightUpperArm', V(-0.215, 1.020, -0.030)), ('RightHand', 'RightLowerArm', V(-0.268, 0.868, -0.020)),
]
idx = {n: i for i, (n, p, q) in enumerate(spec)}
bones = [{'name': n, 'parent': (idx[p] if p else -1), 'pos': q} for n, p, q in spec]
pos = {n: np.array(q) for n, p, q in spec}
# đoạn xương dùng để tính khoảng cách: (xương, điểm đầu, điểm cuối, bán kính)
hand_dir = lambda s: (pos[s + 'Hand'] - pos[s + 'LowerArm']) / np.linalg.norm(pos[s + 'Hand'] - pos[s + 'LowerArm'])
segs = [
    ('Hips', pos['Hips'], pos['Spine'], 0.20), ('Spine', pos['Spine'], pos['Chest'], 0.18), ('Chest', pos['Chest'], pos['UpperChest'], 0.19), ('UpperChest', pos['UpperChest'], pos['Neck'], 0.21),
    ('Neck', pos['Neck'], pos['Head'], 0.060), ('Head', pos['Head'], np.array([0, 1.57, -0.02]), 0.135),
]
for s in ('Left', 'Right'):
    segs += [(s + 'UpperLeg', pos[s + 'UpperLeg'], pos[s + 'LowerLeg'], 0.095), (s + 'LowerLeg', pos[s + 'LowerLeg'], pos[s + 'Foot'], 0.075), (s + 'Foot', pos[s + 'Foot'], pos[s + 'Toes'], 0.060),
             (s + 'Toes', pos[s + 'Toes'], pos[s + 'Toes'] + np.array([0, -0.02, 0.07]), 0.050),
             (s + 'UpperArm', pos[s + 'UpperArm'], pos[s + 'LowerArm'], 0.075), (s + 'LowerArm', pos[s + 'LowerArm'], pos[s + 'Hand'], 0.070),
             (s + 'Hand', pos[s + 'Hand'], pos[s + 'Hand'] + hand_dir(s) * 0.12, 0.055)]
SB = np.array([idx[n] for n, a, b, r in segs]); SA = np.array([a for n, a, b, r in segs]); SE = np.array([b for n, a, b, r in segs]); SR = np.array([r for n, a, b, r in segs])
BETA = 2.6


def gauss_weights(P):
    """P (N,3) → (idx (N,4), w (N,4)): Gaussian theo khoảng cách tới đoạn xương / bán kính; giữ 4 xương mạnh nhất."""
    d = SE - SA; L2 = (d * d).sum(1)
    t = np.clip(((P[:, None, :] - SA[None]) * d[None]).sum(2) / L2[None], 0, 1)
    c = SA[None] + t[..., None] * d[None]; dist = np.linalg.norm(P[:, None, :] - c, axis=2)
    w = np.exp(-BETA * (dist / SR[None]) ** 2)
    # cộng dồn các đoạn thuộc cùng một xương (không có, nhưng giữ cho chắc) rồi lấy top 4
    nb = len(bones); full = np.zeros((len(P), nb)); np.add.at(full.T, SB, w.T)
    top = np.argsort(-full, axis=1)[:, :4]; tw = np.take_along_axis(full, top, 1)
    s = tw.sum(1, keepdims=True); bad = s[:, 0] < 1e-9
    tw[bad] = 0; tw[bad, 0] = 1; top[bad, 0] = idx['Hips']; s = tw.sum(1, keepdims=True)
    return top, tw / s


def one_bone(n): return np.array([idx[n], 0, 0, 0]), np.array([1.0, 0, 0, 0])


# ---------------- đọc lưới gốc ----------------
nodes = [n for n in j['nodes'] if 'mesh' in n]; M = []
for n in nodes:
    m = j['meshes'][n['mesh']]; p = m['primitives'][0]; a = p['attributes']
    M.append({'name': m['name'], 'P': g.acc(a['POSITION']).astype(float), 'N': g.acc(a['NORMAL']), 'UV': g.acc(a['TEXCOORD_0']), 'F': g.acc(p['indices']).reshape(-1, 3).astype(int), 'mi': p['material']})
OUTLINE = '--outline' in sys.argv           # mặc định BỎ lớp viền Outline (giảm một nửa số tam giác, nhẹ cho máy yếu); thêm --outline để giữ
if not OUTLINE: M = [m for m in M if not m['name'].endswith('Outline')]
by = {m['name']: m for m in M}


def components(nv, F):
    par = np.arange(nv)
    def find(x):
        while par[x] != x: par[x] = par[par[x]]; x = par[x]
        return x
    for a, b, c in F:
        for u, v in ((a, b), (b, c)):
            ru, rv = find(u), find(v)
            if ru != rv: par[ru] = rv
    return np.array([find(i) for i in range(nv)])


def smooth(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


for m in M:
    P = m['P']; nm = m['name']; N = len(P)
    if nm == 'Eye':
        J = np.tile([idx['Head'], 0, 0, 0], (N, 1)); W = np.tile([1.0, 0, 0, 0], (N, 1))
    elif nm == 'Hair':
        J, W = gauss_weights(P)
        # phần tóc buông xuống: chỉ theo CỘT SỐNG (không theo tay/chân); trên cao thì theo đầu. y>1.30 → 100% đầu
        wh = smooth(1.10, 1.30, P[:, 1])
        sp = np.array([idx['Spine'], idx['Chest'], idx['UpperChest'], idx['Neck']])
        # trọng số cột sống theo độ cao
        yy = P[:, 1]; cs = np.stack([np.exp(-((yy - 0.95) / 0.16) ** 2), np.exp(-((yy - 1.10) / 0.12) ** 2), np.exp(-((yy - 1.22) / 0.08) ** 2), np.exp(-((yy - 1.28) / 0.05) ** 2)], 1); cs /= cs.sum(1, keepdims=True) + 1e-9
        J = np.concatenate([np.full((N, 1), idx['Head']), np.tile(sp, (N, 1))[:, :3]], 1)
        W = np.concatenate([wh[:, None], (1 - wh)[:, None] * cs[:, :3]], 1)
        W[:, 0] += (1 - wh) * cs[:, 3]          # phần cổ gộp vào đầu
    elif nm == 'Accessories':
        comp = components(N, m['F']); J = np.zeros((N, 4), int); W = np.zeros((N, 4))
        for c in np.unique(comp):
            sel = np.where(comp == c)[0]; ctr = P[sel].mean(0, keepdims=True)
            if ctr[0, 1] > 1.27: j1, w1 = one_bone('Head'); j1, w1 = j1[None], w1[None]
            else:
                j1, w1 = gauss_weights(ctr)
                j1[0, 1:] = 0; w1[0, 1:] = 0; j1[0, 0] = j1[0, 0]; w1[0, 0] = 1       # một xương duy nhất cho cả mảnh
            J[sel] = j1[0]; W[sel] = w1[0]
    elif nm.endswith('Outline'):
        continue
    else:
        J, W = gauss_weights(P)
    m['J'] = J; m['W'] = W
# Outline: chép trọng số từ lưới gốc gần nhất
for m in M:
    if m['name'].endswith('Outline'):
        base = by[m['name'][:-7]]; P = m['P']; bp = base['P']; J = np.zeros((len(P), 4), int); W = np.zeros((len(P), 4))
        for s in range(0, len(P), 2000):
            d = ((P[s:s + 2000, None, :] - bp[None]) ** 2).sum(2); k = d.argmin(1); J[s:s + 2000] = base['J'][k]; W[s:s + 2000] = base['W'][k]
        m['J'] = J; m['W'] = W

# ---------------- vật liệu: chép từ file gốc ----------------
o = Out(); img_map = {}
for mi, mt in enumerate(j['materials']):
    pb = mt.get('pbrMetallicRoughness', {}); tx = None
    if 'baseColorTexture' in pb:
        ii = j['textures'][pb['baseColorTexture']['index']]['source']
        if ii not in img_map:
            im = j['images'][ii]; bv = j['bufferViews'][im['bufferView']]; off = bv.get('byteOffset', 0)
            img_map[ii] = o.image(g.bin[off:off + bv['byteLength']], im.get('mimeType', 'image/png'))
        tx = img_map[ii]
    nm_ = o.material(mt.get('name', 'm%d' % mi), tx, mt.get('doubleSided', False), pb.get('baseColorFactor', [1, 1, 1, 1]))
    if 'alphaMode' in mt: o.j['materials'][nm_]['alphaMode'] = mt['alphaMode']
    if 'alphaCutoff' in mt: o.j['materials'][nm_]['alphaCutoff'] = mt['alphaCutoff']
for m in M: m['mat'] = m['mi']

hum = {'hips': 'Hips', 'spine': 'Spine', 'chest': 'Chest', 'upperChest': 'UpperChest', 'neck': 'Neck', 'head': 'Head',
       'leftUpperArm': 'LeftUpperArm', 'leftLowerArm': 'LeftLowerArm', 'leftHand': 'LeftHand', 'rightUpperArm': 'RightUpperArm', 'rightLowerArm': 'RightLowerArm', 'rightHand': 'RightHand',
       'leftUpperLeg': 'LeftUpperLeg', 'leftLowerLeg': 'LeftLowerLeg', 'leftFoot': 'LeftFoot', 'leftToes': 'LeftToes', 'rightUpperLeg': 'RightUpperLeg', 'rightLowerLeg': 'RightLowerLeg', 'rightFoot': 'RightFoot', 'rightToes': 'RightToes'}
write(o, bones, M, hum, {'name': 'Moona Hoshinova', 'authors': ['Tác giả model gốc (Sketchfab)'], 'copyright': 'Model nhân vật Moona Hoshinova (hololive) — gắn xương tự động để dùng trong game; quyền thuộc tác giả/chủ sở hữu gốc.'}, OUT)
import os; print(OUT, os.path.getsize(OUT), 'bytes')
