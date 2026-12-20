/* ============================================================================
   azota.js — Cổng Azota Workspace cho Shadow Game (chuyển từ azota_tool Python sang JS chạy trên Cloudflare Worker + Node)
   Chức năng:
   • Giải mã / mã hóa payload byte-substitution theo 10 bảng chuẩn (tables_official 0..9)
   • Chuyển MathML → LaTeX & trích xuất câu hỏi chuẩn (extractQuestions)
   • Lấy danh sách lớp / học sinh & tham gia lớp thi (azt-community-api.azota.vn)
   • Đóng gói payload nộp bài SaveResultEncrypt (mỏ neo nội dung chống đảo đề)
   ============================================================================ */

// 10 bảng giải mã chính thức (cipherByte -> plainByte) từ azota_tool/tables_official/0..9.json
export const TABLES_OFFICIAL = [[38,168,161,22,70,131,210,62,128,13,158,169,118,140,253,138,83,185,186,30,183,228,126,181,175,173,143,191,97,223,86,195,164,98,33,3,0,204,84,116,243,104,251,41,103,76,217,163,178,145,124,244,254,43,72,35,208,151,187,162,146,238,53,71,102,129,81,15,52,88,206,155,122,184,180,160,87,188,130,67,99,45,230,106,157,249,110,107,109,176,134,137,89,78,32,177,73,179,26,241,153,226,250,233,85,196,171,16,167,58,214,44,75,59,225,231,215,142,236,23,25,202,20,61,125,232,221,48,82,93,224,245,95,170,101,54,246,8,21,4,121,80,209,9,194,135,90,174,14,31,190,7,149,2,166,68,64,197,201,136,47,119,154,39,255,205,237,222,192,112,42,144,148,229,203,55,92,77,193,24,69,120,94,12,199,235,198,34,240,10,220,156,218,1,252,51,27,37,123,234,114,50,239,207,79,200,159,66,212,150,133,247,105,139,17,127,49,227,28,165,46,5,29,172,91,19,6,213,36,211,40,132,65,216,182,189,74,18,108,60,242,152,141,100,248,96,111,219,63,117,57,11,56,113,115,147],[169,178,40,241,223,39,67,81,166,7,130,183,4,16,157,150,76,124,216,206,47,44,116,189,25,57,59,236,55,37,87,26,173,238,28,144,66,224,253,64,165,8,125,93,187,199,149,162,30,246,11,139,167,24,65,3,252,161,60,108,115,19,36,242,110,103,158,118,185,21,156,13,31,73,104,121,129,213,188,160,239,133,23,117,78,198,192,35,191,68,147,159,72,151,186,140,105,52,85,190,250,101,98,231,43,86,58,88,136,9,148,90,211,109,141,75,119,5,53,249,195,137,83,6,221,202,51,77,135,89,96,91,50,172,61,237,128,84,232,152,12,220,145,197,122,79,15,219,97,112,200,41,164,42,196,182,74,49,38,142,106,207,204,245,18,248,217,1,234,201,29,168,209,80,175,244,127,114,228,131,69,210,63,243,32,227,134,95,181,94,174,22,218,154,100,0,184,180,155,171,179,255,82,54,225,170,46,153,48,230,14,143,176,107,34,229,123,247,214,215,240,71,254,102,138,92,205,194,45,251,146,70,33,99,10,113,235,27,132,233,193,62,203,222,17,212,126,2,177,226,56,120,111,208,163,20],[204,207,139,148,96,53,182,192,135,231,227,202,133,107,64,77,33,25,103,57,158,226,127,80,83,179,48,190,220,130,104,118,23,234,38,2,237,99,98,201,166,212,112,24,131,11,199,203,19,105,42,13,208,124,178,249,10,0,253,169,32,1,47,230,63,188,15,31,109,152,41,88,213,145,111,101,151,211,90,241,156,142,51,85,181,176,197,117,17,194,123,143,36,191,209,159,46,195,9,62,244,132,44,108,218,255,206,229,149,74,137,84,66,8,116,89,56,184,81,164,4,91,40,73,82,67,157,6,27,55,114,76,16,138,5,87,45,70,193,59,18,224,217,242,72,174,128,172,215,119,216,115,93,245,247,165,61,160,198,30,122,49,110,102,167,35,95,233,254,205,79,250,54,223,106,177,222,232,58,100,196,246,236,170,146,52,71,153,26,214,161,235,34,221,252,183,29,144,120,94,134,20,210,175,78,154,162,69,187,68,200,150,173,43,60,251,65,238,113,21,225,243,180,121,92,28,7,37,75,125,248,12,141,186,240,163,239,168,3,140,22,136,189,97,50,126,228,14,86,147,171,155,129,185,219,39],[155,3,205,11,187,74,108,145,88,102,225,150,216,90,162,127,31,117,75,20,77,251,71,64,221,217,200,89,249,198,146,91,254,182,246,24,197,210,167,1,6,61,45,199,43,204,124,179,54,245,41,151,177,176,218,243,237,116,7,192,113,188,153,139,173,219,159,244,5,147,95,222,55,241,163,239,114,21,86,181,25,118,66,194,213,141,220,183,8,105,201,135,37,12,84,44,175,231,126,196,148,0,174,202,28,212,158,10,215,228,229,207,99,214,33,69,138,111,193,206,190,68,67,106,4,123,57,122,100,250,112,131,42,195,178,79,96,136,166,82,73,125,97,52,128,34,144,87,233,35,203,53,98,80,26,168,248,36,226,143,46,16,191,236,121,72,13,235,164,152,2,85,14,133,230,48,78,172,30,94,63,18,17,93,227,129,223,107,51,137,170,140,253,240,130,238,70,101,110,132,49,32,161,9,23,103,234,58,247,169,156,119,154,157,109,242,60,186,40,224,56,115,65,22,27,232,47,149,81,165,120,208,142,39,92,180,252,59,104,15,134,184,50,160,19,62,189,171,185,38,76,209,255,211,29,83],[162,202,142,51,169,220,8,42,194,201,136,61,177,32,72,249,96,235,43,122,44,16,216,243,189,78,238,197,11,112,183,234,209,75,227,29,15,200,46,84,161,147,180,125,31,213,226,64,208,247,179,255,109,92,164,49,9,123,152,229,54,106,82,193,251,66,149,103,190,34,166,115,83,188,50,95,175,90,207,129,132,160,236,37,141,237,178,248,99,70,27,128,85,225,108,121,7,59,210,65,60,58,107,217,91,48,214,67,88,143,135,62,174,219,192,4,98,230,2,168,56,127,198,151,73,117,171,159,41,111,176,173,150,74,203,167,211,63,94,102,18,5,69,172,133,131,36,30,33,35,252,181,113,124,224,145,110,239,187,76,71,254,40,105,223,17,22,218,0,79,205,246,241,87,215,240,158,55,191,228,138,139,80,23,114,19,13,170,182,24,195,206,245,47,26,196,57,77,148,100,28,154,231,68,153,146,38,157,14,81,86,3,10,144,140,137,53,242,39,232,199,185,134,186,233,21,130,244,101,184,155,52,156,12,165,126,104,45,163,6,20,222,204,120,25,118,116,93,89,97,119,1,212,253,221,250],[108,150,36,247,16,236,84,244,7,34,177,110,224,132,122,105,114,76,21,233,210,80,243,134,54,180,15,222,119,154,205,250,104,229,172,24,68,234,200,167,78,64,171,249,204,112,182,211,85,232,151,160,126,95,27,51,141,61,55,190,128,113,156,242,33,56,149,245,196,50,70,26,230,20,73,183,9,253,209,220,63,23,96,115,219,88,107,239,214,251,59,252,193,111,17,37,123,25,203,116,14,125,163,142,39,48,41,240,121,152,187,218,77,1,62,212,248,135,184,71,155,13,241,131,178,162,238,194,197,237,227,103,69,53,11,170,28,147,83,138,2,8,38,29,52,228,168,145,129,42,106,30,189,94,99,201,231,181,137,74,72,35,157,140,79,92,19,175,40,143,217,225,173,75,133,199,22,10,65,186,117,97,100,179,161,144,32,82,254,206,67,192,188,93,102,195,208,158,45,223,213,118,66,101,98,169,207,146,86,0,57,164,60,58,246,215,148,31,221,130,44,226,18,216,49,6,159,47,5,235,81,176,120,43,165,136,89,46,198,139,174,185,153,4,202,166,12,90,191,255,91,109,3,124,87,127],[63,67,174,140,233,176,23,122,231,44,30,27,130,45,246,125,2,41,86,42,21,102,132,113,139,81,206,75,56,221,220,178,185,190,254,24,137,187,200,165,20,250,89,87,161,164,105,111,158,96,57,210,4,50,229,134,13,70,235,43,224,186,5,145,106,223,152,22,249,109,94,40,85,66,62,104,115,222,19,188,11,234,225,131,68,227,83,64,80,166,114,99,195,162,34,120,209,15,184,28,61,0,72,124,100,9,17,236,173,208,198,101,171,194,60,135,232,218,108,79,217,73,71,33,252,35,138,25,201,215,14,93,237,207,12,156,143,82,117,213,199,226,116,175,37,192,203,6,121,7,177,47,92,230,77,253,38,142,202,107,239,216,8,1,52,197,144,32,69,51,119,39,196,133,214,78,59,149,84,240,242,103,182,160,167,76,129,31,36,180,95,243,58,168,241,98,245,128,147,204,193,159,151,112,163,150,88,238,228,55,54,65,170,148,74,97,53,183,251,189,181,248,18,172,126,90,169,110,10,136,157,211,91,205,154,219,48,155,118,244,153,212,26,247,16,127,146,141,255,191,3,123,49,46,179,29],[110,35,209,73,31,169,26,60,48,61,159,138,202,71,199,124,107,200,163,221,94,37,175,177,127,215,247,27,45,146,38,10,59,42,139,28,46,53,228,21,135,25,211,224,222,119,232,132,54,69,76,70,173,141,16,63,101,237,144,181,0,93,170,49,158,145,165,72,164,11,52,206,242,162,205,213,223,58,116,129,240,226,192,182,98,142,9,230,112,210,152,66,172,24,244,87,225,97,214,194,86,153,34,219,50,17,255,88,185,253,217,89,207,212,43,248,136,118,134,227,171,109,220,7,92,234,82,68,84,83,90,186,166,252,19,100,155,233,6,67,140,245,111,96,36,65,123,126,5,178,3,203,121,179,106,150,137,243,249,104,62,8,180,99,120,191,57,188,80,216,238,40,189,197,15,47,20,201,77,122,157,108,2,113,75,151,114,30,148,44,174,74,14,183,18,130,236,254,176,64,231,156,41,128,78,195,81,79,168,239,12,184,125,235,160,229,208,33,241,149,204,187,13,251,167,32,85,1,115,246,133,193,103,196,29,147,55,218,105,4,56,102,117,23,95,131,39,190,91,22,143,51,154,198,161,250],[176,77,123,129,137,46,241,59,98,211,15,37,83,200,2,107,49,17,204,21,237,4,38,150,243,128,177,156,248,135,121,232,47,167,235,9,170,96,253,69,186,33,146,85,40,63,180,48,185,45,14,151,228,160,230,148,174,103,144,80,31,117,168,178,149,61,196,29,67,106,157,205,16,249,92,68,27,7,152,78,236,214,24,163,18,210,84,162,213,188,244,51,203,1,179,219,138,87,13,175,192,250,119,70,26,130,166,221,171,118,231,52,89,81,227,154,115,34,131,245,251,189,10,71,142,90,254,55,229,182,238,158,5,20,159,194,44,58,134,197,225,108,202,207,132,143,57,42,155,79,97,216,208,25,198,183,169,93,141,255,32,133,172,242,122,165,191,0,43,217,126,111,147,100,82,53,124,173,101,22,94,181,233,193,140,8,190,54,145,127,112,35,113,252,11,206,19,240,209,120,109,86,114,88,187,104,75,212,91,39,116,184,95,239,161,60,76,105,50,125,72,164,220,3,41,66,224,246,153,28,247,139,215,56,234,12,6,73,36,222,74,110,199,218,136,23,195,201,226,65,62,64,99,30,223,102],[163,244,153,195,23,199,235,91,3,32,99,115,107,21,12,255,71,187,119,150,130,254,210,89,80,34,234,106,124,154,158,250,230,140,51,2,133,231,251,219,39,206,54,162,64,212,46,81,156,65,164,139,6,20,68,243,175,111,108,109,159,233,114,90,13,131,26,225,1,184,192,171,58,143,218,67,55,144,79,224,63,237,217,134,172,43,209,49,72,135,241,167,132,87,50,249,214,70,112,122,45,208,7,97,170,104,178,8,165,180,196,29,76,116,240,151,10,201,28,247,194,95,11,204,86,152,118,82,179,129,73,183,69,127,232,220,94,110,146,142,177,168,121,239,174,246,24,160,203,197,0,125,185,181,77,222,84,189,92,41,200,30,141,59,191,128,101,136,193,4,248,126,44,226,147,33,57,202,198,16,148,62,137,138,5,161,155,242,75,19,35,228,85,173,78,52,188,211,61,238,186,96,205,98,149,83,215,9,123,102,38,169,27,223,31,182,117,105,53,17,40,120,56,100,22,103,252,245,145,88,213,236,176,66,207,48,18,93,15,25,47,113,74,216,190,60,36,37,253,42,157,221,229,166,227,14]];

const INV_TABLES = TABLES_OFFICIAL.map(tbl => {
  const inv = new Uint8Array(256);
  for (let c = 0; c < 256; c++) inv[tbl[c]] = c;
  return inv;
});

const td = new TextDecoder('utf-8');
const te = new TextEncoder();

export const API_INIT_URL = 'https://azt-testbank-api.azota.vn/api/FrontExam/InitData';
export const API_APP_INIT_URL = 'https://azt-student-app-api.azota.vn/api/FrontExam/InitData';
export const API_SAVE_RESULT_ENCRYPT_URL = 'https://azt-testbank-api.azota.vn/api/FrontExamResult/SaveResultEncrypt';
export const API_GET_RESULT_URL = 'https://azt-testbank-api.azota.vn/api/FrontExamResult/GetObj';
export const API_COMMUNITY_URL = 'https://azt-community-api.azota.vn';
const APP_UA = 'Mozilla/5.0 (Linux; Android 14; sdk_gphone64_x86_64 Build/UE1A.230829.050; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/113.0.5672.136 Mobile Safari/537.36';
const WEB_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
export const HASH_ID_RE = /^[a-zA-Z0-9]{4,16}$/;

export function b64ToBytes(b64) {
  const clean = String(b64 || '').replace(/\s+/g, '');
  if (!clean) return new Uint8Array(0);
  const bin = atob(clean);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}

export function bytesToB64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

export function genDevice(n = 20) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const rnd = crypto.getRandomValues(new Uint8Array(n));
  let out = '';
  for (let i = 0; i < n; i++) out += chars[rnd[i] % chars.length];
  return out;
}

function tryDecodeWithTable(cipherBody, tbl) {
  const plain = new Uint8Array(cipherBody.length);
  for (let i = 0; i < cipherBody.length; i++) plain[i] = tbl[cipherBody[i]];
  const raw = td.decode(plain);
  for (const cut of [0, 1, 2, 3]) {
    try {
      const body = cut ? raw.slice(0, raw.length - cut) : raw;
      const obj = JSON.parse(body);
      if (obj && typeof obj === 'object') return obj;
    } catch (_) { }
  }
  return null;
}

/** Giải mã chuỗi base64 cipher từ Azota InitData → { obj, fIndex } */
export function decodeEnvelope(b64Content) {
  const cipher = b64ToBytes(b64Content);
  if (cipher.length < 16) throw new Error('Dữ liệu quá ngắn, không phải gói tin Azota hợp lệ.');
  const last = cipher[cipher.length - 1];
  const body = cipher.subarray(0, cipher.length - 1);

  if (last >= 0 && last <= 9) {
    const obj = tryDecodeWithTable(body, TABLES_OFFICIAL[last]);
    if (obj) return { obj, fIndex: last };
  }
  for (let f = 0; f < 10; f++) {
    const obj = tryDecodeWithTable(body, TABLES_OFFICIAL[f]);
    if (obj) return { obj, fIndex: f };
  }
  for (let f = 0; f < 10; f++) {
    const obj = tryDecodeWithTable(cipher, TABLES_OFFICIAL[f]);
    if (obj) return { obj, fIndex: f };
  }
  throw new Error('Không thể giải mã dữ liệu đề thi.');
}

/** Mã hóa payload gửi lên Azota (thay thế byte nghịch đảo + nối byte fIndex + base64) */
export function encodeAzotaPayload(dataDict, fIndex = null) {
  let fi = (fIndex !== null && fIndex !== undefined && fIndex >= 0 && fIndex <= 9) ? (fIndex | 0) : (Math.floor(Math.random() * 10));
  const inv = INV_TABLES[fi];
  const plain = te.encode(JSON.stringify(dataDict));
  const out = new Uint8Array(plain.length + 1);
  for (let i = 0; i < plain.length; i++) out[i] = inv[plain[i]];
  out[plain.length] = fi;
  return {
    content: bytesToB64(out),
    typeHash: Math.floor(Math.random() * 256),
    keyHash: 'U5gleH2CsWW'
  };
}

/* ---------------- HTML entities + MathML -> LaTeX ---------------- */
const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0',
  ndash: '–', mdash: '—', minus: '−', times: '×', divide: '÷', plusmn: '±',
  deg: '°', le: '≤', ge: '≥', ne: '≠', asymp: '≈', infin: '∞',
  pi: 'π', alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', Delta: 'Δ',
  theta: 'θ', lambda: 'λ', mu: 'μ', sigma: 'σ', omega: 'ω', Omega: 'Ω',
  rarr: '→', larr: '←', harr: '↔', rArr: '⇒', hArr: '⇔', cdot: '·'
};

export function unescapeHtml(s) {
  return String(s || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, g) => {
    if (g[0] === '#') {
      const cp = (g[1] === 'x' || g[1] === 'X') ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, g) ? NAMED_ENTITIES[g] : m;
  });
}

function parseXmlTree(xml) {
  const root = { tag: '#root', text: '', children: [] };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<\/?([a-zA-Z_][\w:.-]*)(?:\s[^>]*)?\/?>|([^<]+)/g;
  let m;
  while ((m = re.exec(xml)) !== null) {
    const tok = m[0];
    if (tok.startsWith('<!--')) continue;
    if (m[2] !== undefined) {
      const top = stack[stack.length - 1];
      if (top.children.length) {
        const lastChild = top.children[top.children.length - 1];
        lastChild.tail = (lastChild.tail || '') + m[2];
      } else {
        top.text += m[2];
      }
    } else if (tok.startsWith('</')) {
      const name = m[1].split(':').pop();
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].tag === name) { stack.length = i; break; }
      }
    } else {
      const name = m[1].split(':').pop();
      const selfClose = tok.endsWith('/>');
      const node = { tag: name, text: '', tail: '', children: [] };
      stack[stack.length - 1].children.push(node);
      if (!selfClose) stack.push(node);
    }
  }
  return root.children[0] || null;
}

function renderXmlNode(node) {
  if (!node) return '';
  const tag = node.tag;
  const text = (node.text || '').trim();
  const tail = (node.tail || '').trim();
  const ch = node.children || [];
  let inner = '';

  if (tag === 'mi' || tag === 'mn') {
    inner = text;
  } else if (tag === 'mtext') {
    inner = text ? '\\text{' + text + '}' : '';
  } else if (tag === 'mo') {
    if (text.includes('\ufffd') || text === '?') inner = '^';
    else if (text === '−') inner = '-';
    else if (text === '⋅' || text === '·') inner = '\\cdot ';
    else if (text === '×') inner = '\\times ';
    else inner = text;
  } else if (tag === 'mfrac') {
    if (ch.length >= 2) inner = '\\frac{' + renderXmlNode(ch[0]) + '}{' + renderXmlNode(ch[1]) + '}';
    else inner = ch.map(renderXmlNode).join('');
  } else if (tag === 'mover') {
    if (ch.length >= 2) {
      const base = renderXmlNode(ch[0]), acc = renderXmlNode(ch[1]);
      if (acc.includes('→') || acc === '\\rightarrow') inner = '\\vec{' + base + '}';
      else if (['-', '¯', '–', '\\bar'].includes(acc)) inner = '\\bar{' + base + '}';
      else inner = base + '^{' + acc + '}';
    } else inner = text;
  } else if (tag === 'msup') {
    inner = ch.length >= 2 ? renderXmlNode(ch[0]) + '^{' + renderXmlNode(ch[1]) + '}' : text;
  } else if (tag === 'msub') {
    inner = ch.length >= 2 ? renderXmlNode(ch[0]) + '_{' + renderXmlNode(ch[1]) + '}' : text;
  } else if (tag === 'msubsup') {
    inner = ch.length >= 3 ? renderXmlNode(ch[0]) + '_{' + renderXmlNode(ch[1]) + '}^{' + renderXmlNode(ch[2]) + '}' : ch.map(renderXmlNode).join('');
  } else if (tag === 'msqrt') {
    inner = '\\sqrt{' + ch.map(renderXmlNode).join('') + '}';
  } else if (tag === 'mroot') {
    inner = ch.length >= 2 ? '\\sqrt[' + renderXmlNode(ch[1]) + ']{' + renderXmlNode(ch[0]) + '}' : ch.map(renderXmlNode).join('');
  } else if (tag === 'mrow' || tag === 'math' || tag === 'mstyle') {
    inner = ch.map(renderXmlNode).join('');
  } else {
    inner = text + ch.map(renderXmlNode).join('');
  }

  return tail ? inner + ' ' + tail : inner;
}

function innerFallback(s) {
  return unescapeHtml(
    String(s || '')
      .replace(/<mi>([\s\S]*?)<\/mi>/gi, '$1')
      .replace(/<mn>([\s\S]*?)<\/mn>/gi, '$1')
      .replace(/<mo>([\s\S]*?)<\/mo>/gi, (_, x) => (x.includes('\ufffd') || x === '?' ? '^' : x.trim()))
      .replace(/<\/?mrow>/gi, '')
      .replace(/<[^>]+>/g, '')
  ).trim();
}

export function mathmlToLatex(mathml) {
  if (!mathml) return '';
  let s = unescapeHtml(mathml);
  try {
    const cleanXml = s.replace(/\s+xmlns="[^"]*"/gi, '').replace(/<\?xml[^>]*\?>/gi, '');
    const root = parseXmlTree(cleanXml);
    if (root && root.tag === 'math') {
      let res = renderXmlNode(root).replace(/\s+/g, ' ').trim();
      res = res.replace(/\(\s+/g, '(').replace(/\s+\)/g, ')');
      if (res) return res;
    }
  } catch (_) { }

  s = s.replace(/<mfrac>\s*(?:<mrow>)?([\s\S]*?)(?:<\/mrow>)?\s*(?:<mrow>)?([\s\S]*?)(?:<\/mrow>)?\s*<\/mfrac>/gi, (_, a, b) => '\\frac{' + innerFallback(a) + '}{' + innerFallback(b) + '}');
  s = s.replace(/<mover[^>]*>\s*<mi>([\s\S]*?)<\/mi>\s*<mo[^>]*>→?<\/mo>\s*<\/mover>/gi, '\\vec{$1}');
  s = s.replace(/<msup>\s*<mi>([\s\S]*?)<\/mi>\s*<mn>([\s\S]*?)<\/mn>\s*<\/msup>/gi, '$1^{$2}');
  s = s.replace(/<msub>\s*<mi>([\s\S]*?)<\/mi>\s*<mn>([\s\S]*?)<\/mn>\s*<\/msub>/gi, '$1_{$2}');
  s = s.replace(/<msqrt>([\s\S]*?)<\/msqrt>/gi, '\\sqrt{$1}');
  s = s.replace(/<\/?(?:mrow|mtext|math[^>]*)>/gi, '');
  s = s.replace(/<mi>([\s\S]*?)<\/mi>/gi, '$1').replace(/<mn>([\s\S]*?)<\/mn>/gi, '$1');
  s = s.replace(/<mo>([\s\S]*?)<\/mo>/gi, (_, x) => (x.includes('\ufffd') || x === '?' ? '^' : x.trim()));
  s = unescapeHtml(s.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
  return s;
}

export function cleanHtml(str) {
  if (!str) return '';
  let s = String(str);
  s = s.replace(/<math[\s\S]*?<\/math>/gi, m => {
    const latex = mathmlToLatex(m);
    return latex ? '\\(' + latex + '\\)' : '';
  });
  s = s.replace(/<span[^>]*data-azt-math-raw[^>]*>/gi, '').replace(/<\/span>/gi, '');
  s = unescapeHtml(s);
  s = s.replace(/\[[!?]info:\d+\]/gi, '');
  s = s.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p\s*>/gi, '\n');
  s = s.replace(/<[^>]+>/g, '');
  return s.split('\n').map(ln => ln.replace(/[ \t]+/g, ' ').trim()).filter(Boolean).join('\n').trim();
}

const NEG_TRAP_RE = /(?:phương án|phát biểu|mệnh đề|câu|kết luận|ý|biểu thức|nhận định|trường hợp|hiện tượng)\s*(?:nào)?\s*(?:sau đây)?\s*(?:là\s*)?(?:không đúng|sai|chưa đúng|chưa chính xác|không thể|không thể xảy ra|vô lý)|\b(?:không đúng|sai|chưa chính xác|không thể xảy ra)\s*(?:là|khi)|\bngoại trừ\b/i;
const SAI_SO_RE = /^(?:bỏ qua\s+)?sai số\b/i;

export function extractQuestions(obj) {
  const out = [];
  let curGroup = '';
  const qList = Array.isArray(obj && obj.questionObjs) ? obj.questionObjs : [];
  for (let i = 0; i < qList.length; i++) {
    const q = qList[i] || {};
    const gi = q.groupInfo || {};
    const g = cleanHtml(gi.groupContent || '');
    if (g) curGroup = g;
    const opts = [];
    for (const a of (q.answers || [])) {
      const label = a.alpha || a.key || '';
      const text = cleanHtml(a.content || '');
      if (text || label) opts.push({ label, text });
    }
    const order = { A: 0, B: 1, C: 2, D: 3 };
    if (opts.length && opts.every(o => Object.prototype.hasOwnProperty.call(order, o.label))) {
      opts.sort((a, b) => order[a.label] - order[b.label]);
    }
    const qContent = cleanHtml(q.content || '');
    const hasNegativeTrap = NEG_TRAP_RE.test(qContent) && !SAI_SO_RE.test(qContent);
    out.push({
      n: i + 1,
      group: curGroup,
      question: qContent,
      options: opts,
      answerType: q.answerType,
      questionId: q.id,
      rawAnswers: q.answers || [],
      hasNegativeTrap
    });
  }
  return out;
}

export function toText(items, examName = '') {
  const lines = [];
  if (examName) { lines.push('# ' + examName, ''); }
  let lastGroup = null;
  for (const it of items) {
    if (it.group && it.group !== lastGroup) {
      lines.push('## ' + it.group, '');
      lastGroup = it.group;
    }
    lines.push(`**Câu ${it.n}.** ${it.question}`);
    for (const o of (it.options || [])) lines.push((o.label ? o.label + '. ' : '') + o.text);
    lines.push('');
  }
  return lines.join('\n').trim() + '\n';
}

/* ---------------- Đóng gói payload nộp bài (mỏ neo nội dung chống đảo đề) ---------------- */
function normalizeTextForMatch(s) {
  if (!s) return '';
  return String(s).replace(/<[^>]+>/g, '').toLowerCase().trim().replace(/[\s.,;:!?'\"()\[\]\-\–_/\\$]+/g, ' ').trim();
}

export function findOptionByContentOrLetter(rawAnswers, answerStr) {
  const s = String(answerStr || '').trim();
  if (!s) return [0, 'A'];
  let letter = '', textPart = '';
  const m = /^([A-D])[\.:\)\s\-]+(.+)$/i.exec(s);
  if (m) { letter = m[1].toUpperCase(); textPart = m[2].trim(); }
  else if (/^[A-D]$/i.test(s)) letter = s.toUpperCase();
  else textPart = s;

  if (Array.isArray(rawAnswers) && rawAnswers.length) {
    if (textPart) {
      const normTarget = normalizeTextForMatch(textPart);
      if (normTarget) {
        for (let idx = 0; idx < rawAnswers.length; idx++) {
          const ans = rawAnswers[idx] || {};
          const optContent = normalizeTextForMatch(ans.content || '');
          if (optContent && optContent === normTarget) {
            return [idx, String(ans.key || ans.alpha || letter || 'A').trim().toUpperCase()];
          }
        }
        let bestIdx = -1, bestOverlap = 0;
        for (let idx = 0; idx < rawAnswers.length; idx++) {
          const ans = rawAnswers[idx] || {};
          const optContent = normalizeTextForMatch(ans.content || '');
          if (optContent && (optContent.includes(normTarget) || normTarget.includes(optContent))) {
            const ov = Math.min(optContent.length, normTarget.length);
            if (ov > bestOverlap) { bestOverlap = ov; bestIdx = idx; }
          }
        }
        if (bestIdx !== -1) {
          const ans = rawAnswers[bestIdx] || {};
          return [bestIdx, String(ans.key || ans.alpha || letter || 'A').trim().toUpperCase()];
        }
      }
    }
    if (letter) {
      for (let idx = 0; idx < rawAnswers.length; idx++) {
        const ans = rawAnswers[idx] || {};
        if (String(ans.alpha || '').trim().toUpperCase() === letter) {
          return [idx, String(ans.key || letter).trim().toUpperCase()];
        }
      }
      for (let idx = 0; idx < rawAnswers.length; idx++) {
        const ans = rawAnswers[idx] || {};
        if (String(ans.key || '').trim().toUpperCase() === letter) {
          return [idx, letter];
        }
      }
    }
  }
  return [{ A: 0, B: 1, C: 2, D: 3 }[letter || 'A'] || 0, letter || 'A'];
}

export function normalizeShortAnswer(s, questionMeta = null) {
  const t = s == null ? '' : String(s).trim();
  if (!t) return '';
  if (/^[0-9](?:[,\s;và\+]+[0-9])+$/i.test(t)) return t.replace(/[,\s;và\+]+/gi, '');
  if (/^-?\d+[,.]\d+$/.test(t)) {
    const cleanNum = t.replace(/\s+/g, '');
    const qText = String((questionMeta && questionMeta.question) || '');
    if (/\d+,\d+/.test(qText) && !/\d+\.\d+/.test(qText)) return cleanNum.replace('.', ',');
    return cleanNum;
  }
  return t;
}

export function buildAnswerContent(answerStr, answerType = 1, questionMeta = null) {
  const s = answerStr == null ? '' : String(answerStr).trim();
  if (!s || ['n/a', 'lỗi', 'none'].includes(s.toLowerCase())) return [];
  const rawAnswers = (questionMeta && questionMeta.rawAnswers) || [];

  const isTf = answerType === 5
    || (![1, 3, 4].includes(answerType) && s.includes(':') && (s.includes('Đ') || s.includes('S')))
    || (![1, 3, 4].includes(answerType) && s.includes(')') && (s.includes('Đ') || s.includes('S')));
  if (isTf) {
    const subMap = { A: 0, B: 1, C: 2, D: 3 };
    const matches = [...s.matchAll(/([a-d])\s*[\.:\)\-\–\=]\s*(Đúng|Sai|[ĐS]|True|False)/gi)];
    const tfItems = [];
    if (matches.length) {
      const seen = new Set();
      for (const m of matches) {
        const labUpper = m[1].toUpperCase();
        if (seen.has(labUpper)) continue;
        seen.add(labUpper);
        const [realIdx] = rawAnswers.length ? findOptionByContentOrLetter(rawAnswers, labUpper) : [subMap[labUpper] ?? tfItems.length, labUpper];
        const vu = m[2].toUpperCase();
        tfItems.push({ index: realIdx, content: labUpper, status: (vu.startsWith('Đ') || vu.startsWith('T')) ? 'T' : 'F', type: 'textarea' });
      }
    } else {
      const tokens = [...s.matchAll(/\b(Đúng|Sai|[ĐS]|True|False)\b/gi)].slice(0, 4);
      const labels = ['A', 'B', 'C', 'D'];
      for (let i = 0; i < tokens.length; i++) {
        const labUpper = labels[i];
        const [realIdx] = rawAnswers.length ? findOptionByContentOrLetter(rawAnswers, labUpper) : [i, labUpper];
        const vu = tokens[i][1].toUpperCase();
        tfItems.push({ index: realIdx, content: labUpper, status: (vu.startsWith('Đ') || vu.startsWith('T')) ? 'T' : 'F', type: 'textarea' });
      }
    }
    if (!tfItems.length && answerType === 5) {
      const numOpts = rawAnswers.length || 4;
      const labels = ['A', 'B', 'C', 'D'];
      for (let i = 0; i < numOpts; i++) {
        const lab = labels[i] || String.fromCharCode(65 + i);
        const [realIdx] = rawAnswers.length ? findOptionByContentOrLetter(rawAnswers, lab) : [i, lab];
        tfItems.push({ index: realIdx, content: lab, status: 'F', type: 'textarea' });
      }
    }
    if (tfItems.length) return tfItems.sort((a, b) => a.index - b.index);
  }

  const isMc = answerType === 1 || answerType === 2
    || (![3, 4, 5].includes(answerType) && /^[A-D](?:[\.:\)\s\-]+|$)/i.test(s))
    || (rawAnswers.length >= 2 && ![3, 4, 5].includes(answerType));
  if (isMc && answerType !== 5 && !(s.includes(':') && (s.includes('Đ') || s.includes('S')))) {
    const [realIdx, letterContent] = findOptionByContentOrLetter(rawAnswers, s);
    return [{ index: realIdx, content: letterContent, type: 'textarea' }];
  }

  if (answerType === 4) {
    const mtf = /([a-d])\s*[\.:\)\-\–\=]\s*(Đúng|Sai|[ĐS]|True|False)/i.exec(s);
    if (mtf) {
      const fv = mtf[2].trim().toUpperCase();
      return [{ index: 0, content: (fv.startsWith('Đ') || fv.startsWith('T')) ? 'Đ' : 'S', type: 'textarea' }];
    }
    return [{ index: 0, content: normalizeShortAnswer(s, questionMeta), type: 'textarea' }];
  }

  return [{ index: 0, content: s, type: 'textarea' }];
}

export function prepareSaveResultPayload({ hashId, examId, studentExamId, examResultId, answersInput, questionsMeta = [], examSeconds = 0, fIndex = null }) {
  const resStr = String(examResultId || '').trim();
  const cleanResultId = /^\d+$/.test(resStr) ? Number(resStr) : resStr;
  const stuStr = String(studentExamId || '0').trim();
  const cleanStudentId = /^\d+$/.test(stuStr) ? Number(stuStr) : 0;
  const cleanExamId = examId ? (Number(examId) || 0) : 0;

  const qIdMap = new Map(), qTypeMap = new Map(), qMetaMap = new Map();
  for (const q of (questionsMeta || [])) {
    const qn = q.n, qid = q.questionId || q.id;
    if (qn != null && qid != null) { qIdMap.set(qn, qid); qIdMap.set(String(qn), qid); }
    if (qn != null && q.answerType != null) { qTypeMap.set(qn, q.answerType); qTypeMap.set(String(qn), q.answerType); }
    if (qn != null) { qMetaMap.set(qn, q); qMetaMap.set(String(qn), q); }
    if (qid != null) { qMetaMap.set(qid, q); qMetaMap.set(String(qid), q); }
  }

  let answersList = [];
  if (Array.isArray(answersInput)) answersList = answersInput;
  else if (answersInput && typeof answersInput === 'object') {
    for (const [k, v] of Object.entries(answersInput)) answersList.push({ n: /^\d+$/.test(k) ? Number(k) : k, answer: v });
  }

  const answersPayload = [];
  for (const item of answersList) {
    const qn = item.n;
    const ansStr = item.answer ?? '';
    const qType = item.answerType || qTypeMap.get(qn) || qTypeMap.get(String(qn)) || 1;
    let qid = item.questionId || qIdMap.get(qn) || qIdMap.get(String(qn)) || item.id;
    if (!qid) continue;
    const qMeta = qMetaMap.get(qn) || qMetaMap.get(String(qn)) || qMetaMap.get(qid) || qMetaMap.get(String(qid)) || null;
    const ac = buildAnswerContent(ansStr, qType, qMeta);
    if (ac.length) {
      const cleanQid = /^\d+$/.test(String(qid)) ? Number(qid) : qid;
      answersPayload.push({ questionId: cleanQid, answerContent: ac });
    }
  }

  const examSec = Number.isFinite(+examSeconds) && +examSeconds > 0 ? Math.floor(+examSeconds) : 0;
  const examMinutes = examSec > 0 ? Math.max(1, Math.round(examSec / 60)) : 40;
  const serverCountdown = examSec > 0 ? Math.max(0, 3600 - examSec) : 2300;

  const trackInfosStr = JSON.stringify({
    autoSubmit: false,
    serverCountDown: serverCountdown,
    examMinutes,
    saveStudentId: cleanStudentId,
    saveDeviceId: genDevice(),
    deviceType: 'Unknown'
  });

  const plainSubmit = {
    answers: answersPayload,
    notes: [],
    files: '[]',
    trackInfos: trackInfosStr,
    resultTrack: '',
    saveTime: 0,
    id: cleanResultId
  };

  const body = encodeAzotaPayload(plainSubmit, fIndex);
  const objHeaderStr = JSON.stringify({ type: 'exam', id: cleanExamId, user: cleanStudentId });
  const objHeaderB64 = bytesToB64(te.encode(objHeaderStr));

  return {
    submit_url: API_SAVE_RESULT_ENCRYPT_URL,
    submit_params: { objHeader: objHeaderStr, hashId },
    submit_body: body,
    obj_header_b64: objHeaderB64,
    get_result_url: API_GET_RESULT_URL,
    get_result_params: { hashId, resultId: String(cleanResultId) },
    exam_minutes: examMinutes,
    total_answered: answersPayload.length
  };
}

/* ---------------- Gọi API Azota (Lớp học / Tham gia thi / InitData) ---------------- */
async function azFetch(url, opts, timeoutMs = 20000) {
  const ctl = new AbortController();
  const tm = setTimeout(() => ctl.abort(), timeoutMs);
  try { return await fetch(url, { ...opts, signal: ctl.signal }); }
  finally { clearTimeout(tm); }
}

export async function getExamClassroomsAndStudents(hashId, token = '') {
  if (!HASH_ID_RE.test(String(hashId || '').trim())) throw new Error('hashId không hợp lệ.');
  const cleanTok = String(token || '').replace(/^Bearer\s+/i, '').trim();
  const headers = {
    'Accept': 'application/json',
    'Content-Type': 'application/json',
    'Referer': 'https://azota.vn/',
    'Origin': 'https://azota.vn',
    'User-Agent': WEB_UA
  };
  if (cleanTok) headers['Authorization'] = 'Bearer ' + cleanTok;

  const r = await azFetch(`${API_COMMUNITY_URL}/api/FrontJoinClassroomByExamHashId/GetClassroomsByExamHashId`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ ExamHashId: hashId.trim() })
  }, 15000);
  const data = await r.json();
  const result = [];
  for (const g of ((data && data.data && data.data.classroomGroupObjs) || [])) {
    for (const c of (g.classroomObjs || [])) {
      const cInfo = { id: c.id, name: c.name, hashId: c.hashId, students: [] };
      if (c.hashId) {
        try {
          const rs = await azFetch(`${API_COMMUNITY_URL}/api/FrontJoinClassroomByClassroomHashId/GetClassroomsByClassroomHashId`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ ClassroomHashId: c.hashId })
          }, 15000);
          const ds = await rs.json();
          for (const sg of ((ds && ds.data && ds.data.classroomGroupObjs) || [])) {
            for (const sc of (sg.classroomObjs || [])) {
              for (const st of (sc.studentObjs || [])) {
                cInfo.students.push({ id: st.id, name: st.fullName || st.name });
              }
            }
          }
        } catch (_) { }
      }
      result.push(cInfo);
    }
  }
  return result;
}

export async function joinExamStudent(hashId, classroomId, studentId, token = '') {
  const h = String(hashId || '').trim();
  if (!HASH_ID_RE.test(h)) throw new Error('hashId không hợp lệ.');
  const cid = Number(classroomId), sid = Number(studentId);
  if (!Number.isInteger(cid) || cid <= 0 || !Number.isInteger(sid) || sid <= 0) throw new Error('classroomId / studentId không hợp lệ.');
  const cleanTok = String(token || '').replace(/^Bearer\s+/i, '').trim();
  const headers = {
    'Accept': 'application/json',
    'Content-Type': 'application/json',
    'Referer': 'https://azota.vn/',
    'Origin': 'https://azota.vn',
    'User-Agent': WEB_UA
  };
  if (cleanTok) headers['Authorization'] = 'Bearer ' + cleanTok;
  const u = `${API_COMMUNITY_URL}/api/FrontJoinClassroomByExamHashId/JoinClassroomByExamHashId?classroomId=${cid}&studentId=${sid}`;
  const r = await azFetch(u, { method: 'POST', headers, body: JSON.stringify({ ExamHashId: h }) }, 15000);
  const txt = await r.text();
  return txt ? JSON.parse(txt) : {};
}

export async function fetchInitData(hashId, token = '', device = '', password = '', isApp = false) {
  const h = String(hashId || '').trim();
  if (!HASH_ID_RE.test(h)) throw new Error('hashId không hợp lệ.');
  const cleanTok = String(token || '').replace(/^Bearer\s+/i, '').trim();
  if (isApp && !cleanTok) throw new Error("Chế độ 'CHỈ LÀM TRÊN APP' cần mã phiên (Bearer Token) học sinh.");
  const dev = device || genDevice();
  const qs = new URLSearchParams({
    hashId: h,
    hasInfo: '0',
    device: dev,
    practice: '0',
    isWebDevice: isApp ? '0' : '1'
  });
  if (password) qs.set('password', String(password).trim());
  else if (isApp) qs.set('password', '');

  const headers = isApp
    ? { 'Accept': 'application/json, text/plain, */*', 'Authorization': 'Bearer ' + cleanTok, 'Origin': 'https://student.azota.vn', 'Referer': 'https://student.azota.vn/', 'User-Agent': APP_UA }
    : { 'Accept': 'application/json', 'AztUrl': `https://azota.vn/vi/test/take-test/0/0/${h}?backto=%2Fde-thi%2F${h}`, 'Referer': 'https://azota.vn/', 'Origin': 'https://azota.vn', 'User-Agent': WEB_UA };
  if (!isApp && cleanTok) headers['Authorization'] = 'Bearer ' + cleanTok;

  const url = (isApp ? API_APP_INIT_URL : API_INIT_URL) + '?' + qs.toString();
  const r = await azFetch(url, { method: 'GET', headers }, 25000);
  if (!r.ok) {
    if (r.status === 401) throw new Error('Bài thi yêu cầu đăng nhập tài khoản học sinh (HTTP 401). Hãy dùng Dấu Trang Nhanh bên Azota để lấy mã phiên.');
    if (r.status === 403) throw new Error('Không có quyền truy cập đề thi này (HTTP 403).');
    throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
  }
  const data = await r.json();
  if (!data || !data.success || !data.data) throw new Error('Server Azota không trả dữ liệu hợp lệ.');
  return data;
}
