TẠO SKIN 3D CỬA HÀNG (model có xương VRM + chuyển động riêng)
==============================================================
Đã dùng cho: John Smith (skin Ác Quỷ, xp=1)  và  Moona (skin Gái Anime, xp=2).
Yêu cầu: Python 3 + numpy + Pillow (pip install numpy pillow) · Node 18+ · npm i fbx2gltf gltf-validator (chỉ cần khi nhận file .fbx)

1) FBX → GLB:   npx fbx2gltf --binary --input mesh.fbx --output john      (FBX có texture rời thì bước 2 nhúng texture vào)
2) Gắn xương + VRMC_vrm (xương sạch: không xoay, không scale; đúng chuẩn VRM 1.0):
     model ĐÃ CÓ XƯƠNG (John):  python3 tools/skin-vrm/make_john.py        (sửa đường dẫn texture/ánh xạ xương ở đầu file nếu đổi model)
     model TĨNH chưa có xương (Moona): python3 tools/skin-vrm/make_moona.py moona.glb public/models/moona.glb   [--outline giữ lớp viền]
       → tự đặt 20 xương người theo số đo hình học, trọng số Gaussian theo khoảng cách tới xương; tóc dính đầu, phụ kiện theo từng mảnh.
       Model khác dáng: sửa bảng `spec` (vị trí khớp, mét) ở đầu make_moona.py cho khớp (xem ảnh xem trước bằng glbview.py).
3) Chuyển động riêng:   node tools/tao-chuyen-dong.mjs public/models/<id>.glb --style <hsin|john|moona> --out public/models/<id>.motion.json --name "<Tên>" --gun
4) Hiệu chỉnh chân khớp lưới thật:   node tools/can-chan-theo-luoi.mjs <id> public/models/<id>.motion.json
5) Khai báo: thêm 1 dòng vào SHOPMDL trong public/fp3d_model.js, ánh xạ skin.f.xp → id ở public/fp3d_skin.js + public/skins.js, id món ở worker.js (XP_ID) + public/shop.js.
6) Kiểm thử:   node test/shop-model.test.mjs     (chạy thật code game trong Node: đi/chạy/nhảy/trúng đạn/chết, chân không lún, tay cầm súng)
