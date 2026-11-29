# Tường Minh – Hệ thống đăng bài Facebook tự động

Claude viết bài và tạo ảnh → anh duyệt trên Telegram → tự đăng lên Fanpage. 100% cloud, 0đ.

```
Apps Script (Google, chạy mỗi phút)  ──gọi API──►  Claude routine (Anthropic cloud)
  • lịch đăng theo Config                           • đọc Sheet, viết bài theo giọng văn
  • bot Telegram: duyệt / sửa / lệnh /bai            • tạo ảnh theo mẫu thương hiệu (render/)
  • đăng Facebook Graph API                         • tải ảnh lên Drive, ghi vào Sheet
              ▲                                                │
              └────────────── Google Sheet (bảng điều khiển) ◄─┘
```

- Cài đặt: [docs/HUONG-DAN.md](docs/HUONG-DAN.md)
- Quy trình của Claude: [CLAUDE.md](CLAUDE.md)
- Mẫu ảnh: [docs/MAU-ANH.md](docs/MAU-ANH.md) · Quy chuẩn hình ảnh: [docs/BRAND-ANH.md](docs/BRAND-ANH.md)
- Apps Script: [apps-script/Code.gs](apps-script/Code.gs)
