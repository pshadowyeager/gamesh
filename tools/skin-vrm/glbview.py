import json, struct, io, numpy as np
from PIL import Image, ImageDraw

CT = {5120: '<i1', 5121: 'u1', 5122: '<i2', 5123: '<u2', 5125: '<u4', 5126: '<f4'}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


class Glb:
    def __init__(self, path):
        b = open(path, 'rb').read()
        l = struct.unpack('<I', b[12:16])[0]
        self.j = json.loads(b[20:20 + l])
        self.bin = b[20 + l + 8:]

    def acc(self, i):
        j = self.j; a = j['accessors'][i]; bv = j['bufferViews'][a['bufferView']]
        n = NC[a['type']]; dt = CT[a['componentType']]
        o = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
        return np.frombuffer(self.bin, dtype=dt, count=a['count'] * n, offset=o).reshape(-1, n).copy()

    def image(self, i):
        im = self.j['images'][i]; bv = self.j['bufferViews'][im['bufferView']]
        o = bv.get('byteOffset', 0)
        return Image.open(io.BytesIO(self.bin[o:o + bv['byteLength']])).convert('RGB')

    def mat_tex(self, mi):
        m = self.j['materials'][mi]; t = m.get('pbrMetallicRoughness', {}).get('baseColorTexture')
        if not t: return None
        return self.image(self.j['textures'][t['index']]['source'])


def render(tris_px, depth, colors, size, bg=(34, 36, 44)):
    """tris_px: (N,3,2) pixel coords; depth: (N,) larger = nearer ; colors: (N,3)."""
    im = Image.new('RGB', size, bg); d = ImageDraw.Draw(im)
    for k in np.argsort(depth):
        p = tris_px[k]
        d.polygon([(p[0][0], p[0][1]), (p[1][0], p[1][1]), (p[2][0], p[2][1])], fill=tuple(int(c) for c in colors[k]))
    return im


def shade_tris(P, F, UV, tex, light=(0.3, 0.5, 0.8)):
    t = P[F]; n = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]); ln = np.linalg.norm(n, axis=1, keepdims=True) + 1e-12; n = n / ln
    L = np.array(light) / np.linalg.norm(light); sh = 0.45 + 0.55 * np.clip(np.abs(n @ L), 0, 1)
    if tex is not None and UV is not None:
        uv = UV[F].mean(1); W, H = tex.size; a = np.asarray(tex)
        x = np.clip((uv[:, 0] % 1.0) * (W - 1), 0, W - 1).astype(int); y = np.clip((uv[:, 1] % 1.0) * (H - 1), 0, H - 1).astype(int)
        col = a[y, x].astype(float)
    else:
        col = np.tile(np.array([200., 200., 210.]), (len(F), 1))
    return np.clip(col * sh[:, None], 0, 255), n
