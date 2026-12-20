// Đăng ký lệnh /shadow cho server Discord của bạn. CHỈ CẦN CHẠY 1 LẦN (chạy lại khi muốn cập nhật danh sách lệnh).
// Cách chạy (cần Node 18+), trong thư mục shadow-game-cf:
//   Windows (PowerShell):
//     $env:DISCORD_APP_ID="..."; $env:DISCORD_BOT_TOKEN="..."; $env:DISCORD_GUILD_ID="..."; node discord/register-commands.mjs
//   Mac / Linux:
//     DISCORD_APP_ID=... DISCORD_BOT_TOKEN=... DISCORD_GUILD_ID=... node discord/register-commands.mjs
// KHÔNG dán token bot vào wrangler.toml hay gửi cho ai — token chỉ dùng ở bước này, trên máy bạn.
import { GC_FF, GC_BOSS, GC_MOB, GC_RAIDB, GC_EL, GC_SFSTAT, GC_EASTAT } from '../discord.js';
import { DURATIONS } from '../roles.js';

const { DISCORD_APP_ID: app, DISCORD_BOT_TOKEN: token, DISCORD_GUILD_ID: guild } = process.env;
if (!app || !token || !guild) { console.error('Thiếu DISCORD_APP_ID / DISCORD_BOT_TOKEN / DISCORD_GUILD_ID (xem hướng dẫn ở đầu file này).'); process.exit(1); }

const ch = o => Object.entries(o).map(([value, [name]]) => ({ name: String(name).slice(0, 100), value }));
const sub = (name, description, options) => ({ type: 1, name, description, options });
const opt = (type, name, description, extra) => Object.assign({ type, name, description, required: true }, extra || {});
const STR = 3, INT = 4, NUM = 10;

const command = {
  name: 'shadow',
  description: 'Chỉnh thông số mọi game — quản lí: game 2D/3D · admin: tất cả (xu, tên game, preset)',
  dm_permission: false,
  options: [
    sub('ffboss', 'Đổi máu Boss FF Nhái', [opt(INT, 'boss', 'Boss nào', { choices: Object.entries(GC_FF).map(([v, [n, hp]]) => ({ name: `Boss ${v} — ${n} (mặc định ${hp})`, value: +v })) }), opt(INT, 'hp', 'Máu mới (1 – 1.000.000)', { min_value: 1, max_value: 1000000 })]),
    sub('ffdmg', 'Đổi sát thương mỗi viên đạn của Boss FF Nhái', [opt(INT, 'boss', 'Boss nào', { choices: [{ name: 'Boss 1 — Kẻ Càn Quét (mặc định 17)', value: 1 }, { name: 'Boss 2 — Thiết Giáp (mặc định 27)', value: 2 }, { name: 'Boss 3 — Xạ Thủ Bóng Đêm (mặc định 56)', value: 3 }] }), opt(INT, 'dmg', 'Sát thương mỗi viên (1 – 2000)', { min_value: 1, max_value: 2000 })]),
    sub('ffgap', 'Đổi thời gian nghỉ giữa 2 lần bắn của Boss FF Nhái (giây)', [opt(INT, 'boss', 'Boss nào', { choices: [{ name: 'Boss 1 (mặc định ~1.15 giây)', value: 1 }, { name: 'Boss 2 (mặc định ~1.55 giây)', value: 2 }, { name: 'Boss 3 (mặc định ~1.3 giây)', value: 3 }] }), opt(NUM, 'sec', 'Giây nghỉ trung bình (0.1 – 30) — càng nhỏ bắn càng dày', { min_value: 0.1, max_value: 30 })]),
    sub('fflock', 'Boss 3: chỉnh khóa mục tiêu rồi bắn chết ngay', [opt(NUM, 'time', 'Giây khóa trước khi bắn (mặc định 0.5; 0.1 – 10)', { required: false, min_value: 0.1, max_value: 10 }), opt(NUM, 'cd', 'Giây giữa 2 lần khóa (mặc định 1.6; 0.2 – 60)', { required: false, min_value: 0.2, max_value: 60 })]),
    sub('ffspeed', 'Đổi tốc độ chạy của Boss FF Nhái', [opt(INT, 'boss', 'Boss nào', { choices: [{ name: 'Boss 1 (mặc định 5.0)', value: 1 }, { name: 'Boss 2 (mặc định 4.1)', value: 2 }, { name: 'Boss 3 (mặc định 4.6)', value: 3 }] }), opt(NUM, 'speed', 'Tốc độ (1 – 20)', { min_value: 1, max_value: 20 })]),
    sub('ffskill', 'Nhân sát thương chiêu đặc biệt (lao / giẫm / oanh tạc) của Boss 1 hoặc 2', [opt(INT, 'boss', 'Boss nào', { choices: [{ name: 'Boss 1 — Kẻ Càn Quét (lao tới)', value: 1 }, { name: 'Boss 2 — Thiết Giáp (giẫm đất, oanh tạc)', value: 2 }] }), opt(NUM, 'mult', 'Hệ số nhân (mặc định 1; 0 – 20)', { min_value: 0, max_value: 20 })]),
    sub('log', 'Xem 15 thay đổi thông số gần nhất (ai đổi, đổi gì)', []),
    sub('storyboss', 'Đổi máu boss chương Cốt truyện', [opt(STR, 'boss', 'Boss nào', { choices: Object.entries(GC_BOSS).map(([v, [n, hp]]) => ({ name: `${n} (mặc định ${hp})`, value: v })) }), opt(INT, 'hp', 'Máu mới (10 – 100.000.000)', { min_value: 10, max_value: 100000000 })]),
    sub('storymob', 'Đổi máu một loại quái thường Cốt truyện', [opt(STR, 'mob', 'Quái nào', { choices: Object.entries(GC_MOB).map(([v, [n, hp]]) => ({ name: `${n} (mặc định ${hp})`, value: v })) }), opt(INT, 'hp', 'Máu mới (1 – 10.000.000)', { min_value: 1, max_value: 10000000 })]),
    sub('storyscale', 'Đổi độ khó tăng theo màn (Cốt truyện)', [opt(NUM, 'hp', 'Máu quái tăng mỗi màn (mặc định 0.11)', { required: false, min_value: 0, max_value: 5 }), opt(NUM, 'dmg', 'Sát thương quái tăng mỗi màn (mặc định 0.04)', { required: false, min_value: 0, max_value: 5 })]),
    sub('raidboss', 'Đổi máu boss Raid (máu gốc, chưa nhân theo số người)', [opt(STR, 'boss', 'Boss nào', { choices: Object.entries(GC_RAIDB).map(([v, [n, hp]]) => ({ name: `${n} (mặc định ${hp})`, value: v })) }), opt(INT, 'hp', 'Máu mới (100 – 100.000.000)', { min_value: 100, max_value: 100000000 })]),
    sub('raidrule', 'Đổi một luật Raid', [opt(STR, 'rule', 'Luật nào', { choices: [{ name: 'Nhân sát thương khi Cuồng Nộ (mặc định 1.7)', value: 'enr_x' }, { name: 'Giây phải giữ Ấn (mặc định 3.2)', value: 'hold' }, { name: 'Nhân sát thương boss chịu khi vỡ kết giới (mặc định 1.3)', value: 'vul_x' }] }), opt(NUM, 'value', 'Giá trị mới', { min_value: 0.5, max_value: 60 })]),
    sub('playerhp', 'Đổi máu gốc người chơi theo nguyên tố (Đấu trường 2D)', [opt(STR, 'element', 'Nguyên tố', { choices: Object.entries(GC_EL).map(([v, [n, hp]]) => ({ name: `${n} (mặc định ${hp})`, value: v })) }), opt(INT, 'hp', 'Máu gốc mới (10 – 1.000.000)', { min_value: 10, max_value: 1000000 })]),
    sub('playerstat', 'Đổi chỉ số cộng mỗi điểm kỹ năng (Cốt truyện / Raid)', [opt(STR, 'stat', 'Chỉ số', { choices: [{ name: 'Máu cộng mỗi điểm Máu (mặc định 6)', value: 'hp' }, { name: 'Mana cộng mỗi điểm Mana (mặc định 4)', value: 'mp' }] }), opt(NUM, 'value', 'Giá trị mới (0 – 1000)', { min_value: 0, max_value: 1000 })]),
    sub('title', 'Đổi tên game / tiêu đề trang (gõ reset để về Shadow Game)', [opt(STR, 'text', 'Tên mới, tối đa 40 ký tự', { min_length: 1, max_length: 40 })]),
    sub('lvmax', 'Đổi cấp độ tối đa (Cốt truyện / Raid)', [opt(INT, 'level', 'Cấp tối đa (10–200, mặc định 40)', { min_value: 10, max_value: 200 })]),
    sub('sword', 'Đổi sát thương / tầm kiếm (nhập ít nhất 1 giá trị)', [opt(NUM, 'story', 'Nhân sát thương kiếm Cốt truyện/Raid (mặc định 1)', { required: false, min_value: 0.1, max_value: 100 }), opt(NUM, 'boss', 'Nhân sát thương kiếm lên Boss FF Nhái (mặc định 1)', { required: false, min_value: 0.1, max_value: 100 }), opt(NUM, 'range', 'Tầm chém kiếm FF Nhái, mét (mặc định 2.6)', { required: false, min_value: 1, max_value: 10 })]),
    sub('coinrate', 'Đổi xu thưởng mỗi trận xếp hạng (nhập ít nhất 1 giá trị)', [opt(INT, 'win', 'Xu khi thắng (mặc định 10)', { required: false, min_value: 0, max_value: 1000000 }), opt(INT, 'lose', 'Xu khi thua (mặc định 1)', { required: false, min_value: 0, max_value: 1000000 })]),
    sub('sfstat', 'Stick Fight 2D: đổi chỉ số chung của mọi nhân vật (nhân máu / sát thương / tốc độ / ki / hồi chiêu)', [opt(STR, 'stat', 'Chỉ số', { choices: Object.entries(GC_SFSTAT).map(([v, [n, d]]) => ({ name: `${n} (mặc định ${d})`.slice(0, 100), value: v })) }), opt(NUM, 'value', 'Giá trị mới (hệ số nhân, ví dụ 1.5 = tăng 50%)', { min_value: 0.1, max_value: 10 })]),
    sub('sfmatch', 'Stick Fight 2D: đổi luật trận (giây mỗi hiệp, số hiệp cần thắng) — nhập ít nhất 1 giá trị', [opt(INT, 'timer', 'Giây mỗi hiệp (mặc định 90; 10–600)', { required: false, min_value: 10, max_value: 600 }), opt(INT, 'need', 'Số hiệp cần thắng (mặc định 2; 1–3)', { required: false, min_value: 1, max_value: 3 })]),
    sub('eastat', 'Elemental Arena 3D: đổi máu tối đa / máu hồi / nhân sát thương (áp dụng từ trận kế tiếp)', [opt(STR, 'stat', 'Chỉ số', { choices: Object.entries(GC_EASTAT).map(([v, [n, d]]) => ({ name: `${n} (mặc định ${d})`.slice(0, 100), value: v })) }), opt(NUM, 'value', 'Giá trị mới (máu: 100–100000 · nhân sát thương: 0.1–10)', { min_value: 0.1, max_value: 100000 })]),
    sub('eamatch', 'Elemental Arena 3D: đổi luật trận — nhập ít nhất 1 giá trị (áp dụng từ trận kế tiếp)', [opt(INT, 'kills', 'Số mạng hạ gục để thắng (mặc định 8; 1–50)', { required: false, min_value: 1, max_value: 50 }), opt(INT, 'minutes', 'Phút tối đa mỗi trận (mặc định 8; 1–60)', { required: false, min_value: 1, max_value: 60 }), opt(INT, 'respawn', 'Giây chờ hồi sinh (mặc định 3; 1–60)', { required: false, min_value: 1, max_value: 60 }), opt(NUM, 'prot', 'Giây bất tử sau hồi sinh (mặc định 1.8; 0–15)', { required: false, min_value: 0, max_value: 15 })]),
    sub('preset', 'Bộ số lưu sẵn: áp easy / hard / party hoặc lưu – nạp – xóa bộ số của bạn (chỉ admin)', [opt(STR, 'action', 'Làm gì', { choices: [{ name: 'Xem danh sách', value: 'list' }, { name: 'Áp preset dựng sẵn (easy / hard / party)', value: 'apply' }, { name: 'Lưu số đang chỉnh thành preset', value: 'save' }, { name: 'Nạp preset đã lưu', value: 'load' }, { name: 'Xóa preset đã lưu', value: 'delete' }] }), opt(STR, 'name', 'Tên preset (chữ thường / số / _ / -, tối đa 20)', { required: false, max_length: 20 })]),
    sub('show', 'Xem các thông số đang bị ghi đè', []),
    sub('reset', 'Khôi phục số mặc định', [opt(STR, 'scope', 'Khôi phục phần nào', { choices: [{ name: 'Tất cả', value: 'all' }, { name: 'FF Nhái', value: 'ff' }, { name: 'Cốt truyện', value: 'story' }, { name: 'Raid', value: 'raid' }, { name: 'Người chơi', value: 'player' }, { name: 'Stick Fight', value: 'sf' }, { name: 'Elemental Arena', value: 'ea' }] })])
  ]
};

const others = [
  { name: 'link', description: 'Liên kết Discord với tài khoản web (lấy mã ở web → Tài khoản → Liên kết Discord)', dm_permission: false, options: [opt(STR, 'code', 'Mã 8 ký tự nhận được trên web', { min_length: 4, max_length: 16 })] },
  { name: 'unlink', description: 'Hủy liên kết Discord với tài khoản web', dm_permission: false },
  { name: 'me', description: 'Xem tài khoản web của bạn (cấp độ, hạng, kỹ năng…)', dm_permission: false },
  { name: 'online', description: 'Xem ai đang online trong game', dm_permission: false },
  { name: 'top', description: 'Bảng xếp hạng top 10 (Đấu trường 2D / FF Nhái)', dm_permission: false, options: [opt(STR, 'game', 'Game nào', { required: false, choices: [{ name: 'Đấu trường 2D', value: 'a' }, { name: 'FF Nhái', value: 'f' }] })] },
  { name: 'announce', description: 'Đăng / tắt thông báo hiện khi người chơi mở web (chỉ admin)', dm_permission: false, options: [opt(STR, 'text', 'Nội dung thông báo', { required: false, max_length: 1500 }), opt(STR, 'title', 'Tiêu đề (tuỳ chọn)', { required: false, max_length: 80 }), opt(5, 'off', 'Đặt true để TẮT thông báo đang hiện', { required: false })] },
  { name: 'ask', description: 'Hỏi trợ lý AI Shadow (Gemini) — hoặc tag bot ở bất kỳ kênh nào để hỏi', dm_permission: false, options: [opt(STR, 'question', 'Câu hỏi của bạn', { min_length: 2, max_length: 1500 })] },
  { name: 'bank', description: 'Ngân hàng xu: xem số dư, chuyển xu cho người đã liên kết Discord', dm_permission: false, options: [
    sub('balance', 'Xem số xu của bạn', []),
    sub('send', 'Chuyển xu cho một người đã liên kết Discord', [opt(6, 'user', 'Người nhận (phải đã /link với tài khoản web)'), opt(INT, 'amount', 'Số xu muốn chuyển (1 – 1.000.000.000)', { min_value: 1, max_value: 1000000000 })]),
    sub('history', 'Xem 10 giao dịch xu gần nhất của bạn', [])
  ] },
  { name: 'coin', description: 'Chỉnh xu của một người chơi: đặt / cộng / trừ (chỉ admin)', dm_permission: false, options: [opt(STR, 'player', 'Tên hiển thị, tên đăng nhập hoặc ID tài khoản', { min_length: 2, max_length: 40 }), opt(STR, 'mode', 'Cách chỉnh', { choices: [{ name: 'Đặt thành…', value: 'set' }, { name: 'Cộng thêm…', value: 'add' }, { name: 'Trừ bớt…', value: 'take' }] }), opt(INT, 'amount', 'Số xu (0 – 1.000.000.000)', { min_value: 0, max_value: 1000000000 })] },
  { name: 'watch', description: 'Xem trận đang diễn ra của một người (game, phòng, người chơi, tình trạng) — quản lí trở lên', dm_permission: false, options: [opt(STR, 'player', 'Tên người chơi', { min_length: 2, max_length: 40 })] },
  { name: 'relink', description: 'Xem lại quyền của bạn (chủ web / admin / quản lí / member). Chủ web: sửa quyền người khác', dm_permission: false, options: [
    opt(6, 'user', 'Chỉ chủ web: người cần kiểm tra / sửa quyền', { required: false }),
    opt(STR, 'action', 'Chỉ chủ web: làm gì với người đó', { required: false, choices: [{ name: 'Kiểm tra quyền (mặc định)', value: 'check' }, { name: 'Đưa về quyền gốc (bỏ role đã trao)', value: 'reset' }, { name: 'Hủy liên kết + bỏ role (họ phải /link lại)', value: 'unlink' }] })] },
  { name: 'role', description: 'Quản lí role Discord của game: trao / thu hồi admin & quản lí (chủ web), xem danh sách (admin)', dm_permission: false, options: [
    sub('grant', 'Chủ web: trao role admin hoặc quản lí cho một người (có thể kèm thời hạn)', [opt(6, 'user', 'Người nhận role'), opt(STR, 'role', 'Role', { choices: [{ name: '🛡️ admin — chỉnh MỌI chỉ số + xu + tài khoản', value: 'admin' }, { name: '🛠️ quản lí — chỉnh game 2D + 3D + xem trận', value: 'manager' }] }), opt(STR, 'duration', 'Thời hạn (bỏ trống = vô hạn)', { required: false, choices: Object.entries(DURATIONS).map(([v, [, n]]) => ({ name: n, value: v })) })]),
    sub('revoke', 'Chủ web: thu hồi role đã trao', [opt(6, 'user', 'Người bị thu hồi')]),
    sub('list', 'Admin: xem ai đang có role (và hết hạn khi nào)', []),
    sub('log', 'Admin: xem 15 thay đổi quyền gần nhất', [])
  ] },
  { name: 'gemini', description: 'Khóa API Gemini trong máy chủ: admin xem danh sách (đã che khóa), chủ web thêm / xóa / thử', dm_permission: false, options: [
    sub('list', 'Admin: xem mọi khóa Gemini đã thêm trong máy chủ (khóa được che)', []),
    sub('add', 'Chủ web: thêm khóa Gemini mới (nhập trong hộp thoại riêng tư)', []),
    sub('remove', 'Chủ web: xóa một khóa khỏi kho', [opt(STR, 'id', 'Mã khóa (xem ở /gemini list)', { min_length: 3, max_length: 12 })]),
    sub('test', 'Chủ web: thử khóa còn dùng được không (bỏ trống = thử tất cả)', [opt(STR, 'id', 'Mã khóa', { required: false, min_length: 3, max_length: 12 })])
  ] },
  { name: 'find', description: 'Tìm một người chơi để xem / chỉnh chỉ số / xóa tài khoản (chỉ admin)', dm_permission: false, options: [opt(STR, 'name', 'Tên hiển thị, tên đăng nhập hoặc ID tài khoản', { min_length: 2, max_length: 40 })] }
];
const r = await fetch(`https://discord.com/api/v10/applications/${app}/guilds/${guild}/commands`, {
  method: 'PUT', headers: { 'content-type': 'application/json', authorization: `Bot ${token}` }, body: JSON.stringify([command, ...others])
});
const txt = await r.text();
if (r.ok) console.log('✅ Đã đăng ký lệnh /shadow /link /relink /unlink /me /online /top /announce /find /ask /bank /coin /watch /role /gemini cho server', guild); else { console.error('❌ Discord báo lỗi', r.status, txt); process.exit(1); }
