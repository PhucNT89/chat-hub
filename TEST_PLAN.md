# Ma trận kiểm thử Chat Hub

## Khởi động và cửa sổ
- [x] Mở app lần đầu, đủ 3 Zalo + 1 Telegram + 1 Messenger.
- [x] Đóng/mở lại cửa sổ, nội dung tài khoản vẫn hiển thị.
- [x] Khởi động lại app, danh sách và tài khoản đang chọn được giữ.
- [x] Chỉ một tiến trình app hoạt động; mở lần hai đưa cửa sổ cũ lên trước.
- [x] Thu/phóng cửa sổ, vùng chat bắt đầu ngay sau rail icon 83px (kéo hẹp hết cỡ vẫn 83px, nhấp đúp reset 83px, cài đặt cũ 64px tự nâng 83px).

## Tài khoản
- [x] Thêm từng loại Zalo, Telegram, Messenger.
- [x] Tên trống tự sinh; tên dài bị giới hạn 40 ký tự.
- [x] Đổi tên bằng nhấp đúp; hủy đổi tên không làm thay đổi dữ liệu.
- [x] Xóa tài khoản thường, tài khoản đang chọn và hủy xóa.
- [x] Không cho xóa tài khoản cuối cùng.
- [x] Xóa tài khoản làm sạch phiên cục bộ của riêng tài khoản đó.
- [x] Nhiều tài khoản vẫn cuộn và chuyển được.

## Phiên đăng nhập và điều hướng
- [x] Cookie/localStorage của hai Zalo tách biệt.
- [x] Phiên dữ liệu còn sau khi khởi động lại.
- [x] Ba trang web chính thức tải được và không báo trình duyệt không hỗ trợ.
- [x] Liên kết ngoài mở trình duyệt mặc định, không chiếm vùng chat.
- [x] Cửa sổ đăng nhập phụ dùng cùng phiên tài khoản.
- [x] Tải lại, trang chính, quay lại/tiến tới hoạt động.
- [x] Lỗi mạng hiển thị màn hình thử lại thay vì trắng trang.

## Badge, thông báo và tiện ích
- [x] Tiêu đề có số chưa đọc cập nhật badge từng tài khoản và tổng.
- [x] Badge về 0 khi tiêu đề hết số chưa đọc.
- [x] Quyền thông báo được cấp cho tên miền chính thức.
- [x] Quyền micro/camera được xử lý cho tên miền chính thức.
- [x] Tải file lưu vào Downloads, trùng tên không ghi đè.
- [x] Phím tắt chuyển tài khoản, tải lại, quay lại/tiến tới.
- [x] Menu chuột phải có mở/sao chép liên kết và chỉnh sửa văn bản.
- [x] Tìm trong trang và phóng/thu nội dung hoạt động.

## Đóng gói macOS
- [x] File zip chứa Chat Hub.app arm64.
- [x] Info.plist đúng tên, bundle ID và phiên bản.
- [x] Mã nguồn trong app.asar là bản mới nhất.
- [x] SHA-256 của file bàn giao được ghi nhận.

## Cài đặt Lưu trữ
- [x] Tổng dung lượng tách dữ liệu và bộ đệm.
- [x] Dung lượng từng tài khoản và dữ liệu Chat Hub.
- [x] Đo lại và hiện nơi lưu dữ liệu.
- [x] Xóa bộ đệm một tài khoản và mọi tài khoản.
- [x] Xóa dữ liệu một tài khoản làm sạch phiên đăng nhập.
- [x] Lưu ngưỡng tự xóa bộ đệm.
- [x] Đóng Cài đặt khôi phục vùng chat.

## Chung, Thông báo, Riêng tư và hiệu năng
- [x] Thanh địa chỉ, rail icon cố định, hộp thông báo trượt, menu chuột phải tài khoản và giao diện tối.
- [x] Thông báo web vào hộp thông báo cục bộ.
- [x] Cài đặt riêng theo tài khoản.
- [x] Tập trung tạm tắt thông báo.
- [x] Lưu cài đặt chặn theo dõi.
- [x] Khóa app bằng mật khẩu, sai mật khẩu không mở được.
- [x] Tối ưu bộ nhớ cho ngủ tài khoản nền và tự thức khi mở.
- [x] Tài khoản bật thông báo không tự ngủ dù lâu không mở, kể cả chế độ Tiết kiệm bộ nhớ; chỉ tài khoản tắt thông báo mới tự ngủ (regression mất thông báo Messenger 0.7.2).
- [x] Tiêu đề Messenger dạng “(1) Chats | Messenger” vẫn cập nhật badge và thông báo dự phòng.
- [x] Hiện bộ nhớ và số tiến trình đang dùng.
- [x] Thông báo và hộp thông báo hiện logo riêng theo nền tảng.
