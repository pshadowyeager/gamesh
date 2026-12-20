// Worker nhỏ chuyển tiếp yêu cầu tới Gemini, chạy ở vùng Mỹ (xem wrangler.toml) để tránh lỗi "User location is not supported".
// Chỉ nhận yêu cầu có đúng khóa x-proxy-key (secret PROXY_KEY) và chỉ cho gọi :generateContent.
export default {
  async fetch(req, env) {
    if (req.method !== 'POST') return new Response('POST only', { status: 405 });
    if (!env.PROXY_KEY || req.headers.get('x-proxy-key') !== env.PROXY_KEY) return new Response('unauthorized', { status: 401 });
    const u = new URL(req.url);
    if (!/^\/v1beta\/models\/[A-Za-z0-9._-]+:generateContent$/.test(u.pathname)) return new Response('not found', { status: 404 });
    const body = await req.text();                                   // đọc hết nội dung trước rồi mới gửi (tránh treo khi chuyển luồng)
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 280000);
    try {
      const r = await fetch('https://generativelanguage.googleapis.com' + u.pathname, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': req.headers.get('x-goog-api-key') || '' },
        body, signal: ctl.signal
      });
      const t = await r.text();
      return new Response(t, { status: r.status, headers: { 'content-type': 'application/json', 'x-proxy-colo': String((req.cf && req.cf.colo) || '') } });
    } catch (e) {
      return new Response(JSON.stringify({ error: { message: 'proxy: ' + (e && e.name) + ' ' + String(e && e.message || '').slice(0, 100) } }), { status: 504, headers: { 'content-type': 'application/json' } });
    } finally { clearTimeout(tm); }
  }
};
