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
- [x] Tài khoản nền bật thông báo ở trạng thái visible nhưng bị vùng chat đang xem che, không che Cài đặt/hộp thoại/panel (regression thông báo Messenger 0.7.3).
- [x] Messenger là tài khoản đang chọn nhưng cửa sổ mất focus vẫn tạo thông báo; đang focus và đang xem thì không báo.
- [x] Số chưa đọc không tăng nhưng nội dung xem trước thay đổi vẫn báo qua quét DOM, không báo tin cũ lúc seed và không báo trùng.
- [x] Một tin đến qua cả web Notification, fallback tiêu đề và quét DOM chỉ tạo một thông báo; body khác preview do cắt ngắn/tiền tố người gửi vẫn chống trùng (regression thông báo thừa/chậm 0.7.4).
- [x] Hàng chưa đọc biến mất khỏi DOM rồi xuất hiện lại không báo lại; Messenger báo theo sự kiện dưới vài giây thay vì chờ chu kỳ quét.
- [x] Một tin Messenger chung chung lặp kích hoạt mỗi vài giây (tiêu đề nhấp nháy, quét DOM, MutationObserver, web Notification bắn lại) trong mô phỏng 10 phút chỉ tạo một thông báo; đọc xong chưa đọc lại mới báo tiếp (regression vòng lặp thông báo 0.7.5).
- [x] Cầu dao giới hạn thông báo theo tài khoản trong cửa sổ ngắn; chẩn đoán hiện nguồn báo gần nhất, số chặn trùng và số cầu dao chặn, không chứa nội dung tin.
- [x] Preview thật đến muộn hơn 30 giây sau thông báo chung chung chỉ bổ sung lặng lẽ vào mục cũ, message ID học được không báo lại (kiểm thử độc lập Múp, 0.7.5 đóng gói lại).
- [x] Alias name-only/thread ID hợp nhất một trạng thái mọi thứ tự; hai hội thoại trùng tên khác ID không hợp nhất; watermark theo từng hội thoại, đọc một phần không chặn oan.
- [x] Hàng chưa đọc biến mất khỏi DOM/DOM tạm trống/tải lại không xóa chốt; chỉ đã đọc ổn định hoặc unread chính hội thoại về 0 mới xóa.
- [x] Cầu dao 8/30 giây xếp hàng thử lại, tin hợp lệ không mất, alias cùng hội thoại không lách cầu dao.
- [x] Preview đổi do tự trả lời/reaction/sửa/thu hồi/link preview/cắt ngắn/nhãn đính kèm không báo mới; unread có sẵn lúc khởi động seed lặng lẽ.
- [x] Hiện bộ nhớ và số tiến trình đang dùng.
- [x] Thông báo và hộp thông báo hiện logo riêng theo nền tảng.

## Liên kết ngoài (0.7.6)
- [x] `window.open` link ngoài trả cửa sổ con thật (không null) nên trang không báo lỗi quyền popup; trình duyệt mặc định mở đúng một lần và không còn cửa sổ con sót.
- [x] Link `target=_blank`, `window.open('about:blank')` rồi gán `location` link ngoài, và link qua wrapper chuyển hướng (`l.facebook.com/l.php?u=`, tham số `redirect`) đều mở thẳng đích cuối đúng một lần.
- [x] Link nội bộ nền tảng và popup đăng nhập `accounts.google.com` mở cửa sổ con trong app đúng partition phiên tài khoản; setting mở link trong app hiện link ngoài trong app.
- [x] Scheme `javascript:`/`file:` bị chặn, không mở ra trình duyệt; kích hoạt trùng trong 600ms chỉ mở một lần, bấm lại sau cửa sổ dedupe mở tiếp.

## Chọn trình duyệt mở liên kết (0.7.7)
- Cài đặt Chung > Mở liên kết bằng: Trình duyệt mặc định, Google Chrome, Cốc Cốc, Microsoft Edge, Trong Chat Hub. Chưa cài ghi “— Chưa cài” và không chọn được.
- Chọn từng trình duyệt đã cài, bấm link ngoài trong nhóm/`target=_blank`/`window.open`/Cmd+bấm/chuột giữa/menu chuột phải/thanh địa chỉ: mở đúng trình duyệt đó, đúng một tab, không lỗi popup.
- Đóng/mở lại Chat Hub lựa chọn vẫn giữ; cài đặt cũ browser/app không mất.
- Gỡ trình duyệt đã chọn rồi bấm link: tự mở trình duyệt mặc định, có thông báo rõ, không mất link.
- Link nội bộ/popup đăng nhập trong app; mailto/tel ứng dụng mặc định; scheme nguy hiểm bị chặn như 0.7.6.
- URL mã hóa dấu cách/ký tự đặc biệt, link chuyển hướng/rút gọn mở tới đích.

## Link trong tin nhắn chỉ mở trình duyệt đã chọn (0.7.8)
- [x] Chọn Google Chrome/Cốc Cốc/Microsoft Edge/trình duyệt mặc định, bấm link facebook.com trong tin nhắn Messenger (target=_blank, bấm thường, Cmd+bấm, chuột giữa): chỉ một tab trình duyệt đã chọn, không cửa sổ Chat Hub.
- [x] Bấm link ngoài từ Zalo (window.open, trang tự gọi focus): chỉ một tab trình duyệt đã chọn, cửa sổ con ẩn không bao giờ visible/opacity>0 trong suốt vòng đời, không cửa sổ trắng kèm theo.
- [x] Popup đăng nhập/xác thực thật (Facebook OAuth, Google) ở trong app đúng session; điều hướng nội bộ thật Messenger/Zalo không bị đẩy ra trình duyệt.
- [x] Luồng QR Zalo `id.zalo.me/account?continue=chat.zalo.me` ở trong app đúng session mọi ngữ cảnh (main/popup/child/address-bar) và mọi lựa chọn trình duyệt; redirect sau đăng nhập về `chat.zalo.me` ở lại app; link nội dung Zalo/Facebook trong tin nhắn vẫn ra trình duyệt (0.8.2 sửa lỗi).
- [x] Mở trình duyệt thất bại hẳn: báo rõ bằng thông báo, không hiện cửa sổ Chat Hub trắng dự phòng.
- [x] QR-fix-3 đúng kịch bản máy thật: 1 Zalo đã đăng nhập (đã thoát login-mode) + thêm Zalo thứ 2 bắt đầu login-mode riêng theo accountId, QR trên `chat.zalo.me` chờ quá 60 giây không bị ép thoát login-mode, mọi bước trung gian/auth ở app đúng partition, không Chrome; link nội dung rõ ràng Zalo/Facebook sau đăng nhập vẫn một tab trình duyệt đã chọn. Unit 107/107, E2E 191/191.
- [x] QR-fix-4 đúng log máy thật 0.8.2: chat.zalo.me → id.zalo.me/account → /account/checksession → redirect jr.zaloapp.com/jr/syncsession → host sync lạ → chat.zalo.me trong login-mode đều ở app đúng partition, không Chrome; redirect tự động từ trang auth ở app kể cả login-mode lỡ tắt; sau đăng nhập link Zalo/Facebook một tab trình duyệt đã chọn. Unit 108/108, E2E 193/193.
- [ ] Máy thật Win/Mac: thêm Zalo thứ 2 quét QR + xác nhận điện thoại vào chat trong Chat Hub, tài khoản đầu giữ phiên, đóng/mở giữ cả hai; nếu còn lỗi bấm Cài đặt › Giới thiệu › Sao chép log quyết định link gửi kèm.

## Windows 10/11 x64 (0.8.4)
Kiểm thử tự động (Linux, mô phỏng platform win32 + stub; chưa phải máy Windows thật):
- [x] Unit logic platform: Ctrl thay ⌘, User-Agent Windows NT 10.0 Win64, khung cửa sổ chuẩn (frame, không traffic lights), dữ liệu `%APPDATA%\Chat Hub`, `ms-settings:notifications`, overlay taskbar 0/1/9+ vẽ đúng bitmap.
- [x] Unit trình duyệt Windows: đường dẫn chuẩn Program Files/Program Files (x86)/LocalAppData cho Chrome/Cốc Cốc/Edge; registry App Paths/StartMenuInternet; `browser.exe` ngoài thư mục CocCoc bị loại; mở link spawn thẳng exe, URL tham số riêng không shell, lỗi/trình duyệt bị gỡ báo rõ để quay về mặc định.
- [x] Icon `ChatHubIcon-0.8.4.ico` 7 kích thước 16–256px; target NSIS + portable x64; publisher/copyright rYo - NTP; icon khay hệ thống PNG màu 32x32.
- [x] E2E mô phỏng Windows: rail 83px đệm trên 14px, nhãn Ctrl, User-Agent Windows, toàn bộ regression link/thông báo/phiên/Cài đặt của 0.7.8 vẫn đạt.
Cần kiểm tra trên máy Windows thật (chưa xác minh):
- [ ] Cài `Chat-Hub-0.8.4-win-x64-Setup.exe` và chạy portable; SmartScreen cảnh báo unsigned → More info → Run anyway; lối tắt Desktop/Start Menu, icon đúng.
- [ ] Đăng nhập Zalo/Telegram/Messenger/Instagram/WhatsApp thật, phiên giữ sau khởi động lại, dữ liệu ở `%APPDATA%\Chat Hub`.
- [ ] Toast Windows đúng logo nền tảng, bấm mở đúng tài khoản/hội thoại; overlay số chưa đọc trên thanh tác vụ; icon khay hệ thống + menu + tooltip số chưa đọc; bấm X thu xuống khay, thoát hẳn từ menu khay.
- [ ] Chọn Chrome/Cốc Cốc/Edge đã cài thật mở link trong tin nhắn đúng một tab không cửa sổ trắng; trình duyệt chưa cài hiện “Chưa cài”; gỡ trình duyệt đã chọn quay về mặc định; mailto/tel mặc định.
- [ ] Mở cùng Windows, Ctrl+1–9/Ctrl+,/Ctrl+F, khóa app mật khẩu, tải file vào Downloads.
- [x] link-fix-1 đúng log máy thật 0.8.3: about:blank → redirect.zalo.me/v3/verifyv2/pc → github.com chỉ một tab Chrome, cửa sổ con không bao giờ visible/opacity>0, không trang trắng; wrapper l.facebook.com tương tự. Regression QR Zalo thứ 2 login-mode jr sync/push, auth popup hiện đúng session.
