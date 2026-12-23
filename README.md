# Chat Hub cho MacBook

**Phát triển cho MacBook bởi rYo - NTP.**

Ứng dụng desktop quản lý nhiều tài khoản Zalo, Telegram, Instagram, WhatsApp và Messenger trong một cửa sổ. Mỗi tài khoản dùng một phiên trình duyệt riêng và đăng nhập trên giao diện web chính thức của nền tảng.

## Tính năng MVP

- Mặc định có 3 Zalo, 1 Telegram và 1 Messenger.
- Tự thêm, xóa và đổi tên tài khoản.
- Mỗi tài khoản giữ phiên đăng nhập riêng trên máy.
- Rail icon gọn 83px bên trái (kéo co giãn 83–220px, nhấp đúp về 83px) (logo thật từng nền tảng, badge chưa đọc, chấm trạng thái ngủ); chuyển nhanh bằng rail hoặc `⌘1`–`⌘9`, chuột phải vào icon để đổi tên/sắp xếp/xóa tài khoản.
- Badge chưa đọc theo từng tài khoản và trên Dock, dựa trên tiêu đề trang web.
- Cho phép thông báo, micro/camera và tải file từ các tên miền chính thức.
- Liên kết ngoài mở bằng trình duyệt mặc định (0.7.6: popup/`target=_blank`/`⌘`+bấm/chuột giữa và `window.open('about:blank')` rồi gán địa chỉ đều mở đúng đích, link qua trang trung gian chuyển hướng của Meta/Zalo được gỡ tới đích cuối; có thể đổi sang mở trong app ở Cài đặt Chung; 0.7.7 thêm lựa chọn mở bằng Google Chrome, Cốc Cốc hoặc Microsoft Edge nếu đã cài trên Mac (chưa cài ghi rõ “Chưa cài” và không chọn được; trình duyệt đã chọn bị gỡ thì tự mở bằng trình duyệt mặc định và báo rõ; mailto/tel vẫn ứng dụng mặc định); popup đăng nhập/xác thực thật và điều hướng nội bộ của dịch vụ ở trong app đúng phiên tài khoản; 0.7.8: link bấm trong tin nhắn kể cả facebook.com chỉ mở đúng một tab trình duyệt đã chọn, không hiện cửa sổ Chat Hub trắng kèm theo).
- Tìm trong trang bằng `⌘F`, phóng/thu nội dung bằng `⌘+`, `⌘-`, `⌘0`.
- Màn hình lỗi có nút thử lại khi mất mạng hoặc trang không tải được.
- Chỉ chạy một tiến trình; dữ liệu danh sách tài khoản có bản sao lưu khôi phục.
- Cài đặt → Lưu trữ (`⌘,`): tổng dung lượng, dữ liệu/bộ đệm từng tài khoản, đo lại, mở thư mục dữ liệu, xóa bộ đệm một/mọi tài khoản, xóa dữ liệu từng tài khoản và ngưỡng tự xóa bộ đệm 500 MB–5 GB.
- Cài đặt Chung: mở khi đăng nhập, biểu tượng thanh menu/Dock, số chưa đọc, phím tắt toàn cục, hỏi trước khi thoát, giao diện sáng/tối, rail icon cố định, thanh địa chỉ và cách mở liên kết.
- Cài đặt Thông báo: hiện/ẩn nội dung và ảnh đại diện, âm báo, logo riêng Zalo/Messenger/Telegram trên thông báo, hộp thông báo lưu cục bộ, thời hạn lưu, xóa toàn bộ và nhãn tin cần trả lời bằng quy tắc cục bộ.
- Cài đặt Tài khoản và dịch vụ: thông báo, nội dung, chặn theo dõi, ẩn quảng cáo và không cho ngủ riêng từng tài khoản.
- Tập trung tạm tắt thông báo; Riêng tư chặn tracker, ẩn quảng cáo thử nghiệm và xuất nhật ký chẩn đoán không chứa nội dung tin.
- Khóa app bằng mật khẩu băm scrypt, Touch ID khi macOS hỗ trợ và tự khóa theo thời gian.
- Tối ưu bộ nhớ: tải dần tài khoản, viewport nền tối đa 800×600, giới hạn bộ đệm đĩa và nút tối ưu ngay. Tài khoản đang bật thông báo luôn được giữ hoạt động nền (không tự ngủ, không giảm nhịp nền) để nhận tin; chỉ tài khoản tắt thông báo mới tự ngủ theo thời gian đã đặt. Bấm “Tối ưu ngay” là ngoại lệ chủ động: tài khoản nền ngủ (trừ “Luôn giữ hoạt động”) và không báo tin cho tới khi mở lại.
- Không dùng API không chính thức, không tự động gửi tin và không lưu mật khẩu trong mã nguồn.

## Chạy từ mã nguồn

Yêu cầu Node.js 20+.

```bash
npm install
npm run restore-assets
npm start
npm test
npm run test:e2e
```

## Đóng gói cho Mac Apple Silicon

```bash
npm run pack:mac
```

Bản đóng gói nằm trong thư mục `release/`. Bản MVP chưa ký số/notarize nên lần đầu mở trên macOS có thể cần nhấp chuột phải vào ứng dụng rồi chọn **Open**, hoặc cho phép trong **System Settings → Privacy & Security**.

## Lưu ý

- Zalo cá nhân không có API chính thức cho ứng dụng bên thứ ba; Chat Hub nhúng Zalo Web chính thức thay vì giả lập giao thức.
- Badge phụ thuộc vào cách từng nền tảng hiển thị số chưa đọc trong tiêu đề trang. Thông báo hệ thống phụ thuộc vào quyền thông báo của macOS và cách trang web gửi thông báo.
- Gọi thoại/video phụ thuộc vào khả năng hỗ trợ của bản web từng nền tảng.
- Xóa một tài khoản trong Chat Hub sẽ xóa phiên đăng nhập cục bộ của tài khoản đó, không xóa tài khoản gốc.

## Bản quyền và miễn trừ trách nhiệm

© 2026 rYo - NTP. Bảo lưu mọi quyền. Xem [LICENSE](LICENSE) và [DISCLAIMER.md](DISCLAIMER.md).

Chat Hub là ứng dụng không chính thức, không liên kết hoặc được xác nhận bởi Zalo, Telegram, Instagram, WhatsApp, Messenger hay Meta. Ứng dụng được cung cấp “nguyên trạng”, không bảo đảm không có lỗi hoặc luôn tương thích. Người dùng tự chịu trách nhiệm về tài khoản, dữ liệu, phiên đăng nhập và việc tuân thủ điều khoản của từng dịch vụ. rYo - NTP không chịu trách nhiệm đối với mất dữ liệu, khóa tài khoản, gián đoạn dịch vụ hoặc thiệt hại phát sinh từ việc sử dụng ứng dụng, trong phạm vi pháp luật cho phép.

- Từ 0.7.1, file icon trong bundle mang tên kèm version (bản 0.7.8: `ChatHubIcon-0.7.8.icns`, icon nền tảng `*-0.7.8.png`) để macOS không giữ icon cũ trong Trung tâm thông báo; mỗi lần đổi icon phải tăng version hoặc đổi tên file icon.
- Giới hạn đã biết: thông báo do service worker của trang web tự gửi trong scope riêng không đi qua cầu nối preload được; Chat Hub bù bằng cách giữ tài khoản bật thông báo sống nền ở trạng thái visible nhưng bị vùng chat đang xem che, nhận diện số chưa đọc trong tiêu đề trang, kiểm tra tiêu đề định kỳ và quét danh sách cuộc trò chuyện chưa đọc theo sự kiện (tiêu đề/badge thay đổi hoặc danh sách Messenger thay đổi, debounce dưới 1 giây; chu kỳ an toàn 30 giây) để tạo thông báo dự phòng (kể cả khi cửa sổ mất focus hoặc tổng số chưa đọc không tăng), với cổng chốt theo đợt chưa đọc để một tin qua nhiều nguồn chỉ báo một lần và trạng thái chưa đọc còn tồn tại không lặp thông báo; chỉ báo tiếp khi số chưa đọc tăng, nội dung xem trước thật đổi hoặc đã đọc rồi chưa đọc lại. Cài đặt › Thông báo có dòng chẩn đoán trạng thái nhận tin nền, không chứa nội dung tin.
