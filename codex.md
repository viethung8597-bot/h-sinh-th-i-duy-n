# Quy tắc làm việc với dự án Duyên App

## Nguyên tắc vàng

Chỉ được chỉnh sửa đúng luồng/chức năng đang được yêu cầu. Không tự ý sửa, tối ưu, cắt bớt, đổi cấu trúc, đổi dữ liệu, đổi giao diện hoặc can thiệp vào các luồng khác nếu người dùng chưa yêu cầu rõ.

Hãy hỏi lại tôi trước khi bạn diễn dãi suy luận ý của tôi và thay đổi bất cứ điều gì.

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

## Lỗi không được tái phạm: PIN ghi nhầm vào cột `status`

- Khi sửa luồng đăng nhập/đăng ký PIN, tuyệt đối không dùng `updateUser()` để ghi `pinSalt`, `pinHash`, `pinUpdatedAt`.
- Phải dùng helper ghi PIN riêng (`setExistingUserPinFields`) để tìm/cấp phát cột PIN an toàn.
- Khi kiểm tra cột có validation, không được chỉ kiểm tra dòng 2. Phải kiểm tra đúng dòng user đang ghi, vì Sheet thật có thể báo lỗi kiểu `W92 vi phạm validation` dù dòng 2 không có validation.
- Nếu cột header đang là `pinSalt`/`pinHash` nhưng ô tại dòng user có validation của `status`, phải bỏ qua cột đó và tạo/cập nhật ở cột PIN mới an toàn phía sau.
- Bất kỳ nâng cấp luồng khác như Duyên Box/Store/Hành trình Duyên không được làm thay đổi logic đăng nhập/PIN đã chốt.

## Lỗi không được tái phạm: TopupRequest_log bị đổi schema

- Luồng nạp coin phải giữ bảng `TopupRequest_log` theo schema cũ thật sự: `requestId`, `phone`, `coins`, `bonus`, `price`, `label`, `status`, `createdAt`, `approvedAt`, `approvedBy`, `note`.
- Không tự đổi sang các cột mới như `id`, `userPhone`, `amount` nếu người dùng không yêu cầu rõ.
- Khi app gửi gói nạp có `coins` và `bonus`, server phải ghi `coins` vào cột `coins`, ghi `bonus` vào cột `bonus`; không gộp sang cột `amount`.
- Nếu Sheet đã lỡ phát sinh cột `id`, `userPhone`, `amount`, chỉ được đọc như fallback để cứu dữ liệu cũ đã lỡ ghi; không dùng làm schema chính và không ghi dòng mới vào các cột này.
- Duyệt nạp coin phải cộng đúng một lần, dựa trên `status = Đã duyệt` và `approvedAt` để chống cộng lặp.
- Nâng cấp Duyên Box/Store/luồng khác không được làm thay đổi Topup/Coin nếu không được yêu cầu trực tiếp.
