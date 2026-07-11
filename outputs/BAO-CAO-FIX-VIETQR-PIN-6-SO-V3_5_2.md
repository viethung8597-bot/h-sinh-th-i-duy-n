# Báo cáo fix v3.5.2 — VietQR Hành trình Duyên + PIN 6 số

## Phạm vi đã sửa

Chỉ sửa 2 luồng được yêu cầu:

1. Hành trình Duyên — phần thanh toán số tiền còn lại sau khi 2 bên đồng ý.
2. Đăng nhập/đăng ký mật khẩu PIN.

## Đã cập nhật

### 1. VietQR thật cho phí còn lại Hành trình Duyên

- Thay ô QR giả bằng ảnh VietQR thật từ `img.vietqr.io`.
- QR dùng đúng:
  - Số tiền: phí còn lại theo gói (`feeInfo.fee`).
  - Tài khoản ngân hàng: `cfgBank`.
  - Nội dung chuyển khoản: `HENGAP + 4 số cuối SĐT + mã ghép`.

### 2. PIN từ 4 số lên 6 số

- Tạo tài khoản mới: bắt buộc mật khẩu 6 số.
- Tài khoản cũ chưa có PIN: khi tạo mật khẩu mới cũng bắt buộc 6 số.
- Admin đặt PIN mới: bắt buộc 6 số.
- Đăng nhập vẫn cho phép PIN 4 số cũ để không khóa các tài khoản đã tạo trước đây.

## Luồng không chỉnh

Không chỉnh Duyên Store, Đối tác, Orders, Coin/Topup, Tử vi, Ngày yêu, hoặc schema sheet ngoài các cột PIN hiện có.

## File production

- `outputs/duyenapp-v3_5_2-PRODUCTION.html`
- `outputs/duyen-GD1-v3_5_2-PRODUCTION.js`

## Test đã chạy

`node work\rebuild-v3_4\test-harness-v3_4.js`

Kết quả: `FULL DATA FLOW HARNESS: PASS`
