# Mẫu ảnh – định dạng `job.json`

Lệnh: `node render/render.js job.json out.png` → ảnh PNG 1080×1080, in ra JSON `{ok, font_scale, warnings}`.

## Trường chung

| Trường | Bắt buộc | Ý nghĩa |
|---|---|---|
| `template` | ✅ | `don-hang` · `cau-hoi` · `bia` · `danh-sach` · `anh-that` |
| `title` | ✅ | Tiêu đề. `*chữ*` = chữ nghiêng serif màu đỏ (chỉ nhấn 1 - 3 từ). `\n` = xuống dòng |
| `tag` | | Nhãn nhỏ phía trên tiêu đề (viết hoa tự động) |
| `subtitle` | | Dòng phụ dưới tiêu đề |
| `items` | | Danh sách ý (xem từng mẫu) |
| `photo` | | Đường dẫn ảnh thật (jpg/png) |
| `logo_light` / `logo_dark` | | Đường dẫn logo cho nền sáng / nền navy. Không có thì dùng chữ "TM" tạm |
| `hotline` | | Mặc định `0988 523 586` |
| `cta` | | Mặc định `INBOX NGAY`; `""` để ẩn nút |
| `footer_right` | | Chữ góc phải chân ảnh |

Chữ dài quá khung thì tự thu nhỏ còn tối thiểu 62%. Vẫn tràn thì `ok:false`, khi đó phải rút gọn.

## Từng mẫu

| Mẫu | Dùng cho | `items` | Ảnh |
|---|---|---|---|
| `don-hang` | Đơn hàng mới | 3 - 5 dòng có dấu tick (giới tính/tuổi, yêu cầu, ca làm, xuất cảnh). Thêm `note`: "Số lượng: 20 người" | Khung nghiêng có ghim đỏ |
| `cau-hoi` | Hỏi đáp, FAQ | 2 - 4 câu hỏi ngắn | Không |
| `bia` | Thông điệp thương hiệu, quy trình | 0 - 4 bước (1 - 2 từ mỗi bước) | Không (nền navy) |
| `danh-sach` | Mẹo, checklist, cuộc sống Đài Loan | 3 - 5 ý ngắn | Không |
| `anh-that` | Khoảnh khắc thật, sự kiện, Đài Loan | Không | Ảnh tràn nền, chữ ở dưới |

## Ví dụ
Xem thư mục `examples/` (tệp `.json` và ảnh `.png` tương ứng).
