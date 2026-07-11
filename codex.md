# Quy tắc làm việc với dự án Duyên App

## Nguyên tắc vàng

Chỉ được chỉnh sửa đúng luồng/chức năng đang được yêu cầu. Không tự ý sửa, tối ưu, cắt bớt, đổi cấu trúc, đổi dữ liệu, đổi giao diện hoặc can thiệp vào các luồng khác nếu người dùng chưa yêu cầu rõ.

## Cách làm bắt buộc

1. Trước khi sửa, phải xác định rõ phạm vi luồng được yêu cầu.
2. Nếu phát hiện lỗi ở luồng khác, chỉ được ghi chú lại hoặc hỏi người dùng, không tự sửa.
3. Khi sửa một luồng, phải tránh thay đổi các hàm/shared state có thể ảnh hưởng luồng khác, trừ khi bắt buộc và phải nói rõ.
4. Không xóa, rút gọn, thay schema, đổi tên cột hoặc bỏ bớt dữ liệu lưu Sheet nếu không được yêu cầu.
5. Với Google Sheet/App Script, ưu tiên cập nhật đúng ô/dòng hiện có; không tạo dòng mới nếu yêu cầu chỉ là cập nhật trạng thái.
6. Sau mỗi lần sửa, phải ghi rõ:
   - Đã sửa luồng nào.
   - Không đụng vào luồng nào.
   - File production mới nằm ở đâu.
   - Test nào đã chạy.

## Quy tắc riêng cho Duyên App

- Luồng Duyên Store/Đối tác/Orders chỉ sửa khi yêu cầu liên quan trực tiếp.
- Luồng Hành trình Duyên/Nối Duyên chỉ sửa khi yêu cầu liên quan trực tiếp.
- Luồng đăng nhập/đăng ký PIN chỉ sửa khi yêu cầu liên quan trực tiếp.
- Luồng Coin/Topup/Transaction chỉ sửa khi yêu cầu liên quan trực tiếp.
- Luồng Tử Vi/Ngày yêu/Giới thiệu chỉ sửa khi yêu cầu liên quan trực tiếp.

Nếu một thay đổi có nguy cơ ảnh hưởng nhiều luồng, phải dừng lại và báo người dùng trước khi làm.

