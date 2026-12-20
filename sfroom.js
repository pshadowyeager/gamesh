/* =====================================================================================================
   STICK FIGHT ONLINE — PHÒNG CHƠI (Durable Object "SFRoom")
   • Mỗi phòng 1 mã (vd K7M2Q), tối đa 4 người, mỗi người 1 máy tính.
   • Chế độ:  duel = 1v1 (2 người) · team = 2v2 (4 người, ghế 1-2 đấu ghế 3-4) · ffa = 1v1v1v1 (4 người, mỗi người 1 phe)
   • Mô hình mạng: CHỦ PHÒNG chạy mô phỏng trận đấu, những người còn lại gửi phím bấm (I…) lên chủ phòng,
     chủ phòng gửi ảnh chụp trạng thái (S…) cho mọi người. Máy chủ này chỉ làm "trạm chuyển tiếp" + quản lý phòng,
     nên rất nhẹ và không cần chạy lại engine game ở máy chủ.
   • Gói tin nóng (hot path) dùng tiền tố ký tự để KHÔNG phải parse JSON ở máy chủ:
        "I{json}"  người chơi → máy chủ → chủ phòng  (máy chủ chèn số ghế:  "I<ghế>|{json}")
        "S{json}"  chủ phòng → máy chủ → mọi người còn lại
   • XEM TRẬN: admin / quản lí vào phòng bằng kết nối KHÁN GIẢ (?sp=1, không chiếm ghế) — nhận mọi gói như người chơi nhưng không gửi được phím.
   • CHẾ ĐỘ BOSS (chỉ admin khán giả): con trỏ admin ('C…') được phát cho mọi người; hành động ('B…') chuyển tới chủ phòng để áp vào trận;
     chủ phòng báo thay đổi danh sách chiến binh (thêm bot / xóa / đổi tên) bằng tin 'rost' — máy chủ lưu lại để khán giả vào muộn xem đúng.
   • Nhân vật (spec) do người chơi gửi lên đều bị lọc bằng SFSPEC.clean (cùng bộ lọc với Gemini) trước khi phát cho người khác.
   ===================================================================================================== */
import SFSPEC from './public/sf/spec.js';

const MODES = { duel: 2, team: 4, ffa: 4 }, MAX_SPEC = 8;            // số người cần để bắt đầu
const MAX_SEATS = 4, MAX_RAW_SNAP = 80000, MAX_RAW_IN = 700, MAX_RAW_OTHER = 14000;
const json = o => JSON.stringify(o);
const randId = (n = 6) => { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map(x => 'abcdefghijklmnopqrstuvwxyz0123456789'[x % 36]).join(''); };
function cleanName(s, d) { s = String(s == null ? '' : s).replace(/[<>&"'`\\\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16); return s || d; }

// xác minh phiên đăng nhập của web (dùng chung tài khoản). Không có/ sai phiên → vào với tư cách KHÁCH.
const _wc = new Map();
async function who(env, tok) {
  tok = String(tok || ''); if (!tok || !env.HUB) return null;
  const c = _wc.get(tok); if (c && c.t > Date.now()) return c.v;
  let v = null; try { const r = await env.HUB.get(env.HUB.idFromName('lobby')).fetch('https://hub/api/_elwho?tok=' + encodeURIComponent(tok)); if (r.ok) v = await r.json(); } catch (e) { }
  if (_wc.size > 500) _wc.clear(); _wc.set(tok, { v, t: Date.now() + (v ? 60000 : 5000) }); return v;      // { id, n, adm }
}

export class SFRoom {
  constructor(state, env) {
    this.state = state; this.env = env; this.code = ''; this.cfg = null; this.rost = []; this.boss = null;
    this.conns = [];                       // [{ ws, id, uid, name, seat, spec, ready, host, msgN, msgT }]
    this.mode = 'duel'; this.phase = 'lobby'; this.created = false; this.playSeats = [];
  }

  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/__info') return this.info();                                  // chỉ Hub gọi nội bộ (đường dẫn này không đi qua /ws/sfroom/ nên bên ngoài không tới được)
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected websocket', { status: 426 });
    const w = await who(this.env, url.searchParams.get('token')), wantSp = url.searchParams.get('sp') === '1';
    const wantCreate = url.searchParams.get('c') === '1';
    const pair = new WebSocketPair(), [client, server] = Object.values(pair);
    server.accept();
    const fail = (msg) => { try { server.send(json({ t: 'err', msg })); server.close(1000, 'x'); } catch (e) { } return new Response(null, { status: 101, webSocket: client }); };
    const pc = (url.pathname.split('/')[3] || '').toUpperCase(); if (/^[A-Z0-9]{4,8}$/.test(pc)) this.code = pc;
    const np = this.conns.filter(x => !x.sv).length;
    if (wantSp) {                                                                    // KHÁN GIẢ: chỉ admin / quản lí
      if (!(w && (w.adm || w.mg))) return fail('Chỉ admin hoặc quản lí mới xem được trận của người khác.');
      if (!np) return fail('Phòng không tồn tại hoặc đã đóng.');
      if (this.conns.length - np >= MAX_SPEC) return fail('Phòng đã có quá nhiều khán giả.');
    } else {
      if (!np && !wantCreate) return fail('Phòng không tồn tại hoặc đã đóng. Kiểm tra lại mã phòng.');
      if (np >= MAX_SEATS) return fail('Phòng đã đầy (tối đa 4 người).');
      if (this.phase === 'play') return fail('Phòng đang trong trận. Hãy thử lại sau khi trận kết thúc.');
    }
    const id = w ? 'u' + w.id : 'g' + randId(6);
    if (w && this.conns.some(c => c.id === id)) { const old = this.conns.find(c => c.id === id); try { old.ws.close(1000, 'replaced'); } catch (e) { } this.drop(old, true); }      // 1 tài khoản = 1 kết nối
    const name = w ? cleanName(w.n, 'Người chơi') : cleanName(url.searchParams.get('name'), 'Khách ' + randId(3).toUpperCase());
    const seat = wantSp ? -1 : [0, 1, 2, 3].find(i => !this.conns.some(c => c.seat === i));
    const c = { ws: server, id, name, seat, spec: null, ready: false, host: false, msgN: 0, msgT: 0, adm: !!(w && w.adm), sv: wantSp, boss: false };
    if (!np && !wantSp) { c.host = true; this.created = true; this.mode = 'duel'; this.phase = 'lobby'; }
    this.conns.push(c);
    server.addEventListener('message', ev => this.onMsg(c, ev.data));
    server.addEventListener('close', () => this.drop(c));
    server.addEventListener('error', () => this.drop(c));
    this.send(c, { t: 'hello', you: c.seat, host: c.host, name: c.name, sv: c.sv ? 1 : 0, adm: c.adm ? 1 : 0 });
    this.pushRoom();
    if (c.sv) {                                                                      // khán giả vào giữa trận: gửi cấu hình trận + các thay đổi danh sách chiến binh + trạng thái boss
      if (this.phase === 'play' && this.cfg) { this.send(c, { t: 'start', cfg: this.cfg, you: -1 }); for (const r of this.rost) this.send(c, r); }
      if (this.boss) this.send(c, { t: 'boss', on: 1, name: this.boss.name });
    } else this.reg();
    return new Response(null, { status: 101, webSocket: client });
  }

  send(c, o) { try { if (c.ws.readyState === 1) c.ws.send(typeof o === 'string' ? o : json(o)); } catch (e) { } }
  bcast(o, except) { const s = json(o); for (const c of this.conns) if (c !== except) this.send(c, s); }
  hostConn() { return this.conns.find(c => c.host) || null; }
  need() { return MODES[this.mode] || 2; }

  pushRoom() {
    const seats = [0, 1, 2, 3].map(i => { const c = this.conns.find(x => x.seat === i); return c ? { name: c.name, spec: c.spec, ready: c.ready, host: c.host, id: c.id } : null; });
    this.bcast({ t: 'room', mode: this.mode, phase: this.phase, need: this.need(), seats, sp: this.conns.filter(x => x.sv).length });
  }

  onMsg(c, raw) {
    if (typeof raw !== 'string') return;
    const now = Date.now(); if (now - c.msgT > 1000) { c.msgT = now; c.msgN = 0; } if (++c.msgN > 220) return;      // chống spam
    const k = raw.charCodeAt(0);
    // ---- gói nóng ----
    if (k === 67 /* C: con trỏ boss → mọi người */) {
      if (!c.boss || raw.length > 120) return; for (const o of this.conns) if (o !== c) this.send(o, raw); return;
    }
    if (k === 66 /* B: hành động boss → chủ phòng */) {
      if (!c.boss || this.phase !== 'play' || raw.length > 9000) return; const h = this.hostConn(); if (h) this.send(h, raw); return;
    }
    if (c.sv && k === 73) return;
    if (k === 73 /* I */) {                                                           // phím bấm → chủ phòng
      if (this.phase !== 'play' || raw.length > MAX_RAW_IN || c.host) return; const h = this.hostConn(); if (h) this.send(h, 'I' + c.seat + '|' + raw.slice(1)); return;
    }
    if (k === 83 /* S */) {                                                           // ảnh chụp trạng thái: chủ phòng → mọi người khác
      if (!c.host || this.phase !== 'play' || raw.length > MAX_RAW_SNAP) return; for (const o of this.conns) if (o !== c) this.send(o, raw); return;
    }
    if (raw.length > MAX_RAW_OTHER) return; let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (c.sv && m.t !== 'ping' && m.t !== 'leave' && m.t !== 'boss') return;                 // khán giả: không được làm gì khác
    switch (m.t) {
      case 'ping': this.send(c, { t: 'pong', ts: +m.ts || 0 }); break;
      case 'boss': {                                                                    // bật / tắt chế độ BOSS — chỉ ADMIN đang xem
        if (!c.sv || !c.adm) { this.send(c, { t: 'err', msg: 'Chỉ admin mới bật được chế độ Boss.', soft: 1 }); return; }
        const on = !!m.on; if (on && this.boss && this.boss.c !== c) { this.send(c, { t: 'err', msg: 'Đã có admin khác đang làm Boss trong phòng này.', soft: 1 }); return; }
        c.boss = on; this.boss = on ? { c, name: c.name } : null; this.bcast({ t: 'boss', on: on ? 1 : 0, name: c.name }, c); this.send(c, { t: 'boss', on: on ? 1 : 0, name: c.name, me: 1 }); break;
      }
      case 'rost': {                                                                    // chủ phòng báo: thêm bot / xóa / đổi tên chiến binh
        if (!c.host || this.phase !== 'play') return; const add = Array.isArray(m.add) ? m.add.slice(0, 6).map(a => ({ seat: a.seat | 0, name: cleanName(a.name, 'Bot'), team: a.team | 0, spec: SFSPEC.clean(a.spec) })).filter(a => a.spec) : [];
        const o = { t: 'rost', add, rm: (Array.isArray(m.rm) ? m.rm : []).slice(0, 8).map(x => x | 0), rn: (Array.isArray(m.rn) ? m.rn : []).slice(0, 8).map(a => ({ seat: a.seat | 0, name: cleanName(a.name, '?') })) };
        this.rost.push(o); if (this.rost.length > 60) this.rost.shift(); this.bcast(o, c); break;
      }
      case 'pick': if (this.phase !== 'lobby') return; { const sp = SFSPEC.clean(m.spec); if (sp && sp.special && !c.adm) { this.send(c, { t: 'err', msg: 'Nhân vật này chỉ dành cho admin.', soft: 1 }); return; } if (sp) { c.spec = sp; if (!c.host) c.ready = false; this.pushRoom(); } } break;
      case 'ready': if (this.phase !== 'lobby' || c.host) return; if (!c.spec) { this.send(c, { t: 'err', msg: 'Hãy chọn nhân vật trước.', soft: 1 }); return; } c.ready = !!m.v; this.pushRoom(); break;
      case 'mode': if (!c.host || this.phase !== 'lobby' || !MODES[m.m]) return; this.mode = m.m; for (const o of this.conns) if (!o.host) o.ready = false; this.pushRoom(); break;
      case 'seat': {                                                                    // đổi ghế (chỉ sang ghế trống)
        if (this.phase !== 'lobby') return; const i = m.i | 0; if (i < 0 || i >= MAX_SEATS || this.conns.some(o => o.seat === i)) return;
        c.seat = i; if (!c.host) c.ready = false; this.pushRoom(); break;
      }
      case 'kick': { if (!c.host || this.phase !== 'lobby') return; const t = this.conns.find(o => o.seat === (m.i | 0) && o !== c); if (t) { this.send(t, { t: 'kicked' }); try { t.ws.close(1000, 'kicked'); } catch (e) { } this.drop(t); } break; }
      case 'start': this.start(c); break;
      case 'end': {                                                                      // chủ phòng báo trận đã kết thúc → về phòng chờ
        if (!c.host || this.phase !== 'play') return; this.phase = 'lobby'; this.cfg = null; this.rost = []; for (const o of this.conns) if (!o.host) o.ready = false;
        this.bcast({ t: 'end', res: m.res && typeof m.res === 'object' ? m.res : null }); this.pushRoom(); break;
      }
      case 'leave': try { c.ws.close(1000, 'leave'); } catch (e) { } this.drop(c); break;
    }
  }

  start(c) {
    if (!c.host || this.phase !== 'lobby') return; const need = this.need();
    const seated = [...Array(need).keys()].map(i => this.conns.find(o => o.seat === i));
    if (seated.some(o => !o)) { this.send(c, { t: 'err', msg: `Chế độ này cần đủ ${need} người chơi (ghế 1-${need}).`, soft: 1 }); return; }
    if (seated.some(o => !o.spec)) { this.send(c, { t: 'err', msg: 'Có người chưa chọn nhân vật.', soft: 1 }); return; }
    if (seated.some(o => !o.host && !o.ready)) { this.send(c, { t: 'err', msg: 'Còn người chưa bấm SẴN SÀNG.', soft: 1 }); return; }
    this.phase = 'play'; this.playSeats = seated.map(o => o.seat); this.rost = [];
    const players = seated.map(o => ({ seat: o.seat, name: o.name, spec: o.spec, team: this.mode === 'team' ? (o.seat < 2 ? 0 : 1) : o.seat }));
    const cfg = { mode: this.mode, players, host: c.seat }; this.cfg = cfg;
    for (const o of this.conns) this.send(o, { t: 'start', cfg, you: o.seat });
    this.pushRoom(); this.reg();
  }

  drop(c, silent) {
    const i = this.conns.indexOf(c); if (i < 0) return; this.conns.splice(i, 1);
    if (silent) return;
    if (c.sv) { if (c.boss) { this.boss = null; this.bcast({ t: 'boss', on: 0, name: c.name }); } this.pushRoom(); return; }
    if (!this.conns.some(x => !x.sv)) {                                               // chỉ còn khán giả → đóng phòng
      for (const o of this.conns.slice()) { try { o.ws.close(1000, 'room closed'); } catch (e) { } } this.conns.length = 0; this.phase = 'lobby'; this.created = false; this.mode = 'duel'; this.cfg = null; this.rost = []; this.boss = null; return;
    }
    if (!this.conns.length) { this.phase = 'lobby'; this.created = false; this.mode = 'duel'; return; }      // phòng trống → đóng
    if (c.host) {
      if (this.phase === 'play') {                                                      // chủ phòng thoát giữa trận → hủy trận
        this.phase = 'lobby'; this.bcast({ t: 'abort', why: 'Chủ phòng đã thoát — trận bị hủy.' });
      }
      const nh = this.conns.filter(x => !x.sv).sort((a, b) => a.seat - b.seat)[0]; nh.host = true; nh.ready = false;
      this.bcast({ t: 'host', seat: nh.seat });
    } else if (this.phase === 'play') {
      const h = this.hostConn(); if (h) this.send(h, { t: 'left', seat: c.seat, name: c.name });
    }
    for (const o of this.conns) if (o.id) this.send(o, { t: 'you', you: o.seat, host: o.host });
    this.pushRoom(); this.reg();
  }

  // thông tin phòng cho danh sách "Xem trận" (admin / quản lí) — chỉ trả JSON, không cần WebSocket
  info() {
    const pl = this.conns.filter(c => !c.sv);
    return Response.json({ code: this.code, live: pl.length > 0, phase: this.phase, mode: this.mode, players: pl.map(c => c.name), spectators: this.conns.length - pl.length, boss: this.boss ? this.boss.name : '' }, { headers: { 'cache-control': 'no-store' } });
  }
  // báo cho Hub biết phòng này đang hoạt động (để liệt kê). Lỗi bỏ qua.
  reg() { try { if (this.code && this.env.HUB && this.conns.some(c => !c.sv)) this.env.HUB.get(this.env.HUB.idFromName('lobby')).fetch('https://hub/api/_sfreg?c=' + this.code).catch(() => { }); } catch (e) { } }
}
