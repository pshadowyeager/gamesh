"""skinvrm.py — dựng file .glb CÓ XƯƠNG NGƯỜI CHUẨN (VRM 1.0) từ lưới + xương + trọng số.
Mọi xương: KHÔNG xoay, KHÔNG scale, chỉ dịch (đúng yêu cầu của bộ chuẩn hóa xương VRM). Ma trận bind = dịch(-vị trí xương trong tư thế nghỉ)."""
import json, struct, numpy as np

VRM_BONES = ['hips', 'spine', 'chest', 'upperChest', 'neck', 'head', 'leftEye', 'rightEye', 'jaw',
             'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'leftToes', 'rightUpperLeg', 'rightLowerLeg', 'rightFoot', 'rightToes',
             'leftShoulder', 'leftUpperArm', 'leftLowerArm', 'leftHand', 'rightShoulder', 'rightUpperArm', 'rightLowerArm', 'rightHand']


class Out:
    def __init__(self):
        self.j = {'asset': {'version': '2.0', 'generator': 'shadow-game skin-vrm'}, 'scene': 0, 'scenes': [{'nodes': []}], 'nodes': [], 'meshes': [], 'materials': [],
                  'textures': [], 'images': [], 'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497}], 'skins': [], 'accessors': [], 'bufferViews': [], 'buffers': [{}]}
        self.bin = bytearray()

    def view(self, data, target=None):
        while len(self.bin) % 4: self.bin.append(0)
        bv = {'buffer': 0, 'byteOffset': len(self.bin), 'byteLength': len(data)}
        if target: bv['target'] = target
        self.bin += data; self.j['bufferViews'].append(bv); return len(self.j['bufferViews']) - 1

    def acc(self, arr, typ, ct, target=None, minmax=False):
        arr = np.ascontiguousarray(arr)
        bv = self.view(arr.tobytes(), target)
        a = {'bufferView': bv, 'componentType': ct, 'count': int(arr.shape[0]), 'type': typ}
        if minmax: a['min'] = [float(x) for x in arr.min(0)]; a['max'] = [float(x) for x in arr.max(0)]
        self.j['accessors'].append(a); return len(self.j['accessors']) - 1

    def image(self, data, mime):
        self.j['images'].append({'bufferView': self.view(data), 'mimeType': mime}); self.j['textures'].append({'sampler': 0, 'source': len(self.j['images']) - 1})
        return len(self.j['textures']) - 1

    def material(self, name, tex=None, double=False, color=(1, 1, 1, 1)):
        m = {'name': name, 'pbrMetallicRoughness': {'baseColorFactor': list(color), 'metallicFactor': 0.0, 'roughnessFactor': 1.0}, 'doubleSided': bool(double)}
        if tex is not None: m['pbrMetallicRoughness']['baseColorTexture'] = {'index': tex}
        self.j['materials'].append(m); return len(self.j['materials']) - 1

    def save(self, path):
        j = self.j; j['buffers'][0]['byteLength'] = len(self.bin)
        js = json.dumps(j, separators=(',', ':')).encode()
        js += b' ' * ((4 - len(js) % 4) % 4); bn = bytes(self.bin) + b'\0' * ((4 - len(self.bin) % 4) % 4)
        open(path, 'wb').write(struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(js) + 8 + len(bn)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(bn), 0x004E4942) + bn)


def write(o, bones, meshes, humanoid, meta, path):
    j = o.j; nb = len(bones)
    # --- nút xương ---
    base = len(j['nodes'])
    for i, b in enumerate(bones):
        p = np.array(b['pos'], float) - (np.array(bones[b['parent']]['pos'], float) if b['parent'] >= 0 else 0)
        j['nodes'].append({'name': b['name'], 'translation': [float(x) for x in p]})
    roots = []
    for i, b in enumerate(bones):
        if b['parent'] >= 0: j['nodes'][base + b['parent']].setdefault('children', []).append(base + i)
        else: roots.append(base + i)
    ibm = np.zeros((nb, 4, 4), np.float32)
    for i, b in enumerate(bones):
        M = np.eye(4, dtype=np.float32); M[:3, 3] = -np.array(b['pos'], np.float32); ibm[i] = M.T      # glTF: cột đầu tiên (column-major)
    ia = o.acc(ibm.reshape(nb, 16), 'MAT4', 5126)
    j['skins'].append({'joints': list(range(base, base + nb)), 'inverseBindMatrices': ia, 'skeleton': roots[0]})
    # --- lưới ---
    mesh_nodes = []
    for m in meshes:
        m['J'] = np.where(m['W'] > 0, m['J'], 0)               # khớp có trọng số 0 → chỉ số 0 (đúng chuẩn glTF)
        at = {'POSITION': o.acc(m['P'].astype(np.float32), 'VEC3', 5126, 34962, True), 'NORMAL': o.acc(m['N'].astype(np.float32), 'VEC3', 5126, 34962),
              'TEXCOORD_0': o.acc(m['UV'].astype(np.float32), 'VEC2', 5126, 34962), 'JOINTS_0': o.acc(m['J'].astype(np.uint16), 'VEC4', 5123, 34962), 'WEIGHTS_0': o.acc(m['W'].astype(np.float32), 'VEC4', 5126, 34962)}
        F = m['F'].reshape(-1); idx = o.acc(F.astype(np.uint32 if F.max() > 65535 else np.uint16), 'SCALAR', 5125 if F.max() > 65535 else 5123, 34963)
        j['meshes'].append({'name': m['name'], 'primitives': [{'attributes': at, 'indices': idx, 'material': m['mat'], 'mode': 4}]})
        j['nodes'].append({'name': m['name'], 'mesh': len(j['meshes']) - 1, 'skin': 0}); mesh_nodes.append(len(j['nodes']) - 1)
    j['scenes'][0]['nodes'] = roots + mesh_nodes
    # --- VRM 1.0 ---
    nm = {b['name']: base + i for i, b in enumerate(bones)}
    j['extensionsUsed'] = ['VRMC_vrm']
    j['extensions'] = {'VRMC_vrm': {'specVersion': '1.0', 'meta': {'name': meta['name'], 'version': '1.0', 'authors': meta['authors'], 'copyrightInformation': meta['copyright'],
        'licenseUrl': 'https://vrm.dev/licenses/1.0/', 'avatarPermission': 'onlyAuthor', 'commercialUsage': 'personalNonProfit', 'creditNotation': 'required', 'modification': 'prohibited'},
        'humanoid': {'humanBones': {k: {'node': nm[v]} for k, v in humanoid.items()}}}}
    o.save(path)
    return nm


# ---------------- skinning (xem trước) ----------------
def quat_mat(q):
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 0], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 0],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y), 0], [0, 0, 0, 1]], float)


def euler_q(ex, ey, ez):                       # three.js 'XYZ' (độ) → quaternion
    d = np.pi / 180; a, b, c = ex * d / 2, ey * d / 2, ez * d / 2
    c1, c2, c3, s1, s2, s3 = np.cos(a), np.cos(b), np.cos(c), np.sin(a), np.sin(b), np.sin(c)
    return np.array([s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 + s1 * s2 * c3, c1 * c2 * c3 - s1 * s2 * s3])


def pose_world(bones, rot, trans=None):
    """rot: {tên xương: quaternion xoay cục bộ}; trans: {tên: dịch thêm}. Trả ma trận thế giới (nb,4,4) và ma trận skin = W·IBM."""
    nb = len(bones); W = [None] * nb; S = np.zeros((nb, 4, 4))
    for i, b in enumerate(bones):
        p = np.array(b['pos'], float) - (np.array(bones[b['parent']]['pos'], float) if b['parent'] >= 0 else 0)
        if trans and b['name'] in trans: p = p + trans[b['name']]
        L = quat_mat(rot[b['name']]) if rot and b['name'] in rot else np.eye(4); L[:3, 3] = p
        W[i] = (W[b['parent']] @ L) if b['parent'] >= 0 else L
        ib = np.eye(4); ib[:3, 3] = -np.array(b['pos'], float); S[i] = W[i] @ ib
    return W, S


def skin_verts(P, J, Wt, S):
    out = np.zeros_like(P)
    for k in range(4):
        M = S[J[:, k]]; v = np.einsum('nij,nj->ni', M[:, :3, :3], P) + M[:, :3, 3]; out += v * Wt[:, k:k + 1]
    return out
