# Báo cáo fix ảnh sản phẩm nháy liên tục v3.4.4

## Nguyên nhân

Ở bản v3.4.3, ảnh sản phẩm có cơ chế thử nhiều dạng link Drive. Nhưng component hiển thị ảnh bị reset khi app render lại. App có banner tự đổi và các luồng sync nền, nên ảnh bị quay về link đầu tiên rồi thử lại link dự phòng, gây cảm giác nháy liên tục.

Đây là lỗi hiển thị ở app, không phải ảnh bị upload/cập nhật lại liên tục lên Sheet.

## Đã sửa

- Component ảnh được giữ ổn định, không bị reset theo mỗi lần app render.
- App nhớ link Drive nào đã tải thành công để lần render sau dùng thẳng link đó.
- Bỏ cơ chế state reset ảnh cũ gây nháy.
- Tăng version lên `3.4.4` để tránh trình duyệt giữ cache bản cũ.

## File production

- `outputs/duyen-GD1-v3_4_4-PRODUCTION.js`
- `outputs/duyenapp-v3_4_4-PRODUCTION.html`

## Kiểm thử

- `FULL DATA FLOW HARNESS: PASS`
