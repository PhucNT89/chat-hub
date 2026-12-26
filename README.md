# Chat Hub cho macOS và Windows

**Phát triển bởi rYo - NTP** (macOS từ 0.1.0; Windows 10/11 x64 từ 0.8.0).

Ứng dụng desktop quản lý nhiều tài khoản Zalo, Telegram, Instagram, WhatsApp, Messenger, Muse AI và ChatGPT trong một cửa sổ. Mỗi tài khoản dùng một phiên trình duyệt riêng và đăng nhập trên giao diện web chính thức của nền tảng.

## Tính năng MVP

- Mặc định có 3 Zalo, 1 Telegram và 1 Messenger. Muse AI (`muse.ai`) và ChatGPT (`chatgpt.com`) có trong **Thêm tài khoản**, không tự ép vào danh sách hiện có khi cài đè.
- Tự thêm, xóa, đổi tên và kéo thả/sắp xếp tài khoản; mỗi tài khoản AI dùng partition/phiên riêng như các nền tảng khác.
- Mỗi tài khoản giữ phiên đăng nhập riêng trên máy.
- Rail icon gọn 83px bên trái (kéo co giãn 83–220px, nhấp đúp về 83px) (logo thật từng nền tảng, badge chưa đọc, chấm trạng thái ngủ); chuyển nhanh bằng rail hoặc `⌘1`–`⌘9` (Windows: `Ctrl+1`–`Ctrl+9`), chuột phải vào icon để đổi tên/sắp xếp/xóa tài khoản.
- Badge chưa đọc theo từng tài khoản và trên Dock/thanh tác vụ Windows (overlay số chưa đọc), dựa trên tiêu đề trang web.
- Cho phép thông báo, micro/camera và tải file từ các tên miền chính thức.
- Liên kết ngoài mở bằng trình duyệt mặc định (0.7.6: popup/`target=_blank`/`⌘`+bấm/chuột giữa và `window.open('about:blank')` rồi gán địa chỉ đều mở đúng đích, link qua trang trung gian chuyển hướng của Meta/Zalo được gỡ tới đích cuối; có thể đổi sang mở trong app ở Cài đặt Chung; 0.7.7 thêm lựa chọn mở bằng Google Chrome, Cốc Cốc hoặc Microsoft Edge nếu đã cài trên máy (Windows phát hiện qua thư mục chuẩn Program Files/LocalAppData và registry App Paths/StartMenuInternet) (chưa cài ghi rõ “Chưa cài” và không chọn được; trình duyệt đã chọn bị gỡ thì tự mở bằng trình duyệt mặc định và báo rõ; mailto/tel vẫn ứng dụng mặc định); popup đăng nhập/xác thực thật và điều hướng nội bộ của dịch vụ ở trong app đúng phiên tài khoản; 0.7.8: link bấm trong tin nhắn kể cả facebook.com chỉ mở đúng một tab trình duyệt đã chọn, không hiện cửa sổ Chat Hub trắng kèm theo).
- Tìm trong trang bằng `⌘F`/`Ctrl+F`, phóng/thu nội dung bằng `⌘`/`Ctrl` + `+`, `-`, `0`.
- Màn hình lỗi có nút thử lại khi mất mạng hoặc trang không tải được.
- Chỉ chạy một tiến trình; dữ liệu danh sách tài khoản có bản sao lưu khôi phục.
- Cài đặt → Lưu trữ (`⌘,`/`Ctrl+,`): tổng dung lượng, dữ liệu/bộ đệm từng tài khoản, đo lại, mở thư mục dữ liệu, xóa bộ đệm một/mọi tài khoản, xóa dữ liệu từng tài khoản và ngưỡng tự xóa bộ đệm 500 MB–5 GB.
- Cài đặt Chung: mở khi đăng nhập/mở cùng Windows, biểu tượng thanh menu/khay hệ thống và Dock/thanh tác vụ, số chưa đọc, phím tắt toàn cục, hỏi trước khi thoát, giao diện sáng/tối, rail icon cố định, thanh địa chỉ và cách mở liên kết.
- Cài đặt Thông báo: hiện/ẩn nội dung và ảnh đại diện, âm báo, logo riêng từng nền tảng chat trên thông báo, hộp thông báo lưu cục bộ, thời hạn lưu, xóa toàn bộ và nhãn tin cần trả lời bằng quy tắc cục bộ. Muse AI/ChatGPT không dùng badge/thông báo tin chưa đọc để tránh báo giả từ tiêu đề hội thoại và không bị giữ sống nền chỉ vì cài đặt thông báo.
- Hộp thông báo là popover native nổi phủ trên Zalo/Messenger/Cài đặt; mở/đóng không đẩy hoặc thu hẹp vùng web. Giữ danh sách, Đánh dấu đã đọc, đóng bằng X/Esc/chuông, cập nhật trực tiếp, bấm mục mở đúng tài khoản/hội thoại và badge `99+`. Tiêu đề/preview dài được ellipsis/wrap trong ô, chấm chưa đọc và nhãn Cần trả lời luôn nằm trong hàng.
- Chuột phải vào ảnh trong Zalo/Messenger và các webview khác có **Sao chép hình ảnh** thật vào clipboard để dán sang ứng dụng khác, tách riêng với **Sao chép địa chỉ ảnh**. Ảnh http/https tải qua phiên đúng partition tài khoản, blob/data đọc trong trang; PNG/JPEG/WebP/GIF được chuyển thành bitmap clipboard (GIF động chỉ khung đầu), giới hạn 25 MB/15 giây và báo lỗi rõ thay vì âm thầm copy URL.
- Cài đặt Tài khoản và dịch vụ: thông báo, nội dung, chặn theo dõi, ẩn quảng cáo và không cho ngủ riêng từng tài khoản.
- Tập trung tạm tắt thông báo; Riêng tư chặn tracker, ẩn quảng cáo thử nghiệm và xuất nhật ký chẩn đoán không chứa nội dung tin.
- Khóa app bằng mật khẩu băm scrypt, Touch ID khi macOS hỗ trợ (Windows dùng mật khẩu) và tự khóa theo thời gian.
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

## Windows 10/11 x64 (0.9.1)

- Hai file: `Chat-Hub-0.9.1-win-x64-Setup.exe` (cài đặt NSIS theo người dùng, tạo lối tắt Desktop/Start Menu) và `Chat-Hub-0.9.1-win-x64-Portable.exe` (chạy trực tiếp không cài).
- Cửa sổ khung chuẩn Windows (minimize/maximize/close), icon khay hệ thống màu kèm menu và số chưa đọc trong tooltip, overlay số chưa đọc trên thanh tác vụ, thông báo toast Windows đúng logo nền tảng (bấm mở đúng tài khoản/hội thoại), bấm X thu xuống khay hệ thống khi icon khay đang bật để tiếp tục nhận thông báo (thoát hẳn bằng menu khay → Thoát).
- Dữ liệu tại `%APPDATA%\Chat Hub` (phiên đăng nhập từng tài khoản trong `Partitions\`); gỡ cài đặt không tự xóa dữ liệu này.
- Luồng đăng nhập/xác thực của mọi nền tảng (kể cả QR Zalo, kể cả thêm Zalo thứ 2 khi Zalo đầu đã đăng nhập, build muse-auth-fix-1, giữ cơ chế QR-fix-4 và sửa cửa sổ trắng link-fix-1) luôn ở trong app đúng phiên tài khoản, không bật trình duyệt ngoài: trong login-mode mọi điều hướng/popup/redirect tự động (kể cả host đồng bộ phiên lạ như jr.zaloapp.com sau checksession) luôn ở app, chỉ link nội dung rõ ràng bấm thật hoặc link ngoài bấm đúng href mới mở trình duyệt đã chọn một tab. Cài đặt › Giới thiệu hiện build tag và nút “Sao chép log quyết định link” (host/path/action/reason/loginMode, không query/token/nội dung) để gửi chẩn đoán khi còn lỗi.
- Chọn trình duyệt mở liên kết như macOS: Trình duyệt mặc định / Google Chrome / Cốc Cốc / Microsoft Edge / Trong Chat Hub; chưa cài hiện “Chưa cài” và không chọn được; trình duyệt đã chọn bị gỡ thì tự quay về mặc định; mailto/tel mở ứng dụng mặc định.
- **Chưa ký số (unsigned)** vì chưa có chứng chỉ code signing: Windows SmartScreen có thể cảnh báo “Windows protected your PC” ở lần chạy đầu — bấm **More info → Run anyway** nếu tin tưởng nguồn file. Không giả mạo chữ ký số.
- Đóng gói từ mã nguồn (Windows hoặc Linux): `npm run dist:win` tạo NSIS + portable x64 trong `release/`. Trên Linux không chạy được Wine, đặt shim trích uninstaller thuần JS lên đầu PATH: `PATH="$PWD/tools/wine-shim:$PATH" npm run dist:win` (chỉ thay bước Wine ghi uninstaller phục vụ ký số; bản này không ký số).

## Lưu ý

- Zalo cá nhân không có API chính thức cho ứng dụng bên thứ ba; Chat Hub nhúng Zalo Web chính thức thay vì giả lập giao thức.
- Badge phụ thuộc vào cách từng nền tảng hiển thị số chưa đọc trong tiêu đề trang. Thông báo hệ thống phụ thuộc vào quyền thông báo của macOS/Windows và cách trang web gửi thông báo.
- Gọi thoại/video phụ thuộc vào khả năng hỗ trợ của bản web từng nền tảng.
- Xóa một tài khoản trong Chat Hub sẽ xóa phiên đăng nhập cục bộ của tài khoản đó, không xóa tài khoản gốc.

## Bản quyền và miễn trừ trách nhiệm

© 2026 rYo - NTP. Bảo lưu mọi quyền. Xem [LICENSE](LICENSE) và [DISCLAIMER.md](DISCLAIMER.md).

Chat Hub là ứng dụng không chính thức, không liên kết hoặc được xác nhận bởi Zalo, Telegram, Instagram, WhatsApp, Messenger, Meta (Muse) hay OpenAI. Ứng dụng được cung cấp “nguyên trạng”, không bảo đảm không có lỗi hoặc luôn tương thích. Người dùng tự chịu trách nhiệm về tài khoản, dữ liệu, phiên đăng nhập và việc tuân thủ điều khoản của từng dịch vụ. rYo - NTP không chịu trách nhiệm đối với mất dữ liệu, khóa tài khoản, gián đoạn dịch vụ hoặc thiệt hại phát sinh từ việc sử dụng ứng dụng, trong phạm vi pháp luật cho phép.

- Từ 0.7.1, file icon trong bundle mang tên kèm version (bản 0.9.1: `ChatHubIcon-0.9.1.icns` cho macOS, `ChatHubIcon-0.9.1.ico` 7 kích thước 16–256px cho Windows, icon nền tảng `*-0.9.1.png` gồm Muse AI/ChatGPT) để macOS không giữ icon cũ trong Trung tâm thông báo; mỗi lần đổi icon phải tăng version hoặc đổi tên file icon. Hook `scripts/after-pack.cjs` tự đổi `Contents/Resources/icon.icns` do electron-builder chuẩn hóa thành đúng `CFBundleIconFile` trước khi ký, tránh Finder hiện placeholder khi tên file trong bundle lệch `Info.plist`.
- Giới hạn đã biết: thông báo do service worker của trang web tự gửi trong scope riêng không đi qua cầu nối preload được; Chat Hub bù bằng cách giữ tài khoản bật thông báo sống nền ở trạng thái visible trong container native bị cắt hoàn toàn ngoài cửa sổ (800x600, absolute x=-832) nên không hiện/không nhận click, nhận diện số chưa đọc trong tiêu đề trang, kiểm tra tiêu đề định kỳ và quét danh sách cuộc trò chuyện chưa đọc theo sự kiện (tiêu đề/badge thay đổi hoặc danh sách Messenger thay đổi, debounce dưới 1 giây; chu kỳ an toàn 30 giây) để tạo thông báo dự phòng (kể cả khi cửa sổ mất focus hoặc tổng số chưa đọc không tăng), với cổng chốt theo đợt chưa đọc để một tin qua nhiều nguồn chỉ báo một lần và trạng thái chưa đọc còn tồn tại không lặp thông báo; chỉ báo tiếp khi số chưa đọc tăng, nội dung xem trước thật đổi hoặc đã đọc rồi chưa đọc lại. Cài đặt › Thông báo có dòng chẩn đoán trạng thái nhận tin nền, không chứa nội dung tin.

- Link trong tin nhắn qua trang trung gian nền tảng (vd `redirect.zalo.me`) không hiện cửa sổ Chat Hub trắng kèm trình duyệt: cửa sổ con chưa được duyệt auth/chức năng/setting-app luôn ẩn suốt chuỗi trung gian, đích cuối mở đúng một tab trình duyệt đã chọn rồi đóng cửa sổ ẩn (link-fix-1).

- 0.8.6 muse-link-fix-1: Muse AI dùng `https://muse.ai/`; tài khoản Muse AI tạo nhầm ở 0.8.5 tự migrate platform/id sang Muse, giữ thứ tự/tên tùy chỉnh/settings và partition cũ để không mất phiên. Link Facebook `share/...`/`reel/...` bấm từ Messenger mở đúng một tab trình duyệt đã chọn kể cả login-mode chưa thoát hoặc redirect trong cửa sổ con, không cửa sổ trắng; auth vẫn trong app đúng partition.

- 0.8.7 muse-auth-fix-1: sửa đăng nhập Muse AI nhập mã 6 số bị kẹt “Đang xác nhận...” do bootstrap `auth.meta.com/hatch/session/bootstrap/` bị đẩy ra trình duyệt sau khi login-mode thoát sớm. Chuỗi `auth.muse.ai/aymh` → Facebook/Instagram `/aymh/redirect-cycle` → `auth.meta.com` → `muse.ai` và bootstrap ở trong app đúng partition kể cả loginMode vừa tắt; DOM còn mã/xác nhận giữ login-mode. ChatGPT auth/bootstrap/callback và popup Google/Apple/Microsoft cũng ở app đúng partition; link chia sẻ/nội dung bấm thật và Messenger share/reel vẫn ra trình duyệt đã chọn.

- 0.8.9 settings-view-fix-1: sửa view nền phủ Settings khi tắt/bật lại thông báo trong Cài đặt › Tài khoản và dịch vụ (Telegram phủ trái Settings; Zalo 4895 lộ cột trắng hẹp phủ rail/traffic lights dù log bounds x=-832). Settings/dialog/khóa mở thì mọi account view native hidden + offscreen, không reattach/sắp lớp account view, wake nền hoãn tới đóng overlay rồi khôi phục visible để nhận thông báo; ép/verify bounds+visibility sau attach.

- 0.9.0 copy-image-1: thêm Sao chép hình ảnh thật trong menu chuột phải ảnh mọi webview (tối thiểu Zalo/Messenger), giữ Sao chép địa chỉ ảnh riêng; sửa Hộp thông báo text dài tràn ô (việc 24) bằng min-width:0, ellipsis/wrap và chấm chưa đọc trong hàng.
- Chat Hub 0.9.1: sửa Telegram lộ cột trái sau Settings > Tài khoản và dịch vụ tắt/bật Nhận thông báo + Hiện nội dung cho Telegram/Zalo 4895 rồi bấm Quay lại, dù log bounds/visible đúng. View nền chuyển vào container native bị cắt x=-832, chỉ active gắn contentView, đổi parent luôn ẩn trước khi di chuyển, không remove/add toàn bộ view để xếp lớp, child native lạ bị gỡ và log UI ghi parent/container/unknown.
