# Meet Auto Admit

Tiện ích Chrome/Edge giúp tự bấm chấp nhận yêu cầu vào **một phòng Google Meet đã chọn**, ngay lập tức hoặc trong khung giờ đặt trước. Giao diện tiếng Việt, hỗ trợ nút Meet tiếng Việt và tiếng Anh.

## Cách dễ nhất: cho vào thẳng bằng cài đặt Meet

Trong cuộc họp do bạn tổ chức, mở **Quyền kiểm soát của người tổ chức → Quyền truy cập cuộc họp → Mở (Open)**. Tắt **Người tổ chức phải tham gia trước / Host must join before anyone else** nếu tùy chọn này xuất hiện, và tắt **Phòng chờ / Waiting room** nếu đang bật. Khi cấu hình và tài khoản cho phép, người có link vào thẳng mà không cần bạn hoặc extension ngồi duyệt. Các tùy chọn có thể phụ thuộc tài khoản và quản trị viên.

Tài liệu Google: https://support.google.com/meet/answer/9302870?co=GENIE.Platform%3DDesktop&hl=en

## Cài extension

Tải mã nguồn từ **Code → Download ZIP** trên GitHub rồi giải nén, hoặc clone repo về máy. Không cần cài Node.js để dùng extension.

1. Mở Chrome, nhập `chrome://extensions` vào thanh địa chỉ. Với Edge, dùng `edge://extensions`.
2. Bật **Chế độ dành cho nhà phát triển / Developer mode**.
3. Bấm **Tải tiện ích đã giải nén / Load unpacked**.
4. Chọn thư mục mã nguồn đã giải nén có chứa `manifest.json`.
5. Ghim biểu tượng tiện ích lên thanh công cụ để dễ mở. Nếu Meet đã mở trước khi cài extension, tải lại tab Meet một lần.

## Đi lúc 16:00, khách vào lúc 16:25

1. Trước khi đi, đăng nhập tài khoản chủ phòng, mở đúng link và **tham gia cuộc họp**. Bạn tự tắt mic và camera trên Meet nếu muốn.
2. Trong Meet, mở **Tùy chọn khác → Cài đặt → Chung**, tắt **Rời khỏi cuộc gọi không có ai tham gia**. Google hiện có thể hỏi sau 10 phút chỉ có một người và tự kết thúc sau 2 phút nếu không phản hồi; bước này tránh bị thoát trước 16:25.
3. Mở extension, dán link/mã phòng hoặc lấy phòng đang mở. Chọn hẹn giờ **16:25 đúng ngày hôm nay theo giờ máy**, đặt giờ kết thúc mong muốn, rồi bật/lưu lịch.
4. Bật tùy chọn giữ máy thức và tiếp tục ở trong cuộc gọi khi được hỏi. Extension có thể phản hồi lời nhắc nhận diện được ngay trong thời gian chờ bắt đầu.
5. Kiểm tra trạng thái cho biết tab chủ phòng **đã ở trong cuộc gọi** và đúng phòng. Nếu dùng tính năng Phòng chờ, mở bảng **Mọi người / People** để các nút nhận khách hiển thị. Để thử trước khi đi, chọn chạy ngay và nhờ một người xin vào; sau đó lưu lại lịch 16:25 nếu muốn nhận khách đúng giờ.
6. Để máy cắm điện, kết nối mạng, trình duyệt chạy và tab chủ phòng mở. Giữ nắp laptop mở; đóng nắp hoặc tắt máy vẫn có thể làm máy ngủ.

Trước giờ bắt đầu, extension không duyệt khách; đến giờ sẽ bắt đầu xử lý các yêu cầu đang xuất hiện. Nếu muốn ai đến sớm cũng vào được, chọn chạy ngay. Hết giờ hoặc tắt tiện ích sẽ dừng tự bấm; thao tác này không tự kết thúc cuộc họp.

Tài liệu Google về cuộc gọi một người: https://support.google.com/meet/answer/7290456?hl=vi-vn

## Giới hạn cần biết

- Phải dùng tài khoản có quyền duyệt và ở trong cuộc gọi. Extension không tự đăng nhập, tự tham gia cuộc họp hay tạo quyền chủ phòng.
- Extension chỉ bấm các nút nhận diện được trong giao diện Meet; giao diện Google thay đổi có thể cần cập nhật extension. Hãy thử bằng một yêu cầu thật trước buổi họp.
- Bộ đếm là **số lần đã thử bấm nút**, không phải số người được Google xác nhận đã tham gia.
- Trình duyệt đóng, máy ngủ, mất mạng, tab bị đóng hoặc bạn bị Meet đưa ra khỏi phòng thì không có người duyệt. Tùy chọn giữ máy thức chỉ có tác dụng khi trình duyệt đang chạy và hệ điều hành cho phép.
- Tiện ích không vượt chính sách tổ chức, không tự bật mic/camera, không khôi phục phần cuộc họp đã kết thúc.
- Cấu hình lưu trong trình duyệt; không có máy chủ của tiện ích và không gửi danh sách người tham dự ra ngoài.
- Kiểm thử tự động dùng trang Meet mô phỏng. Chưa xác minh trong một cuộc họp thật với tài khoản Google của bạn.

## Kiểm thử cho người phát triển

Chạy `npm ci`, `npx playwright install chromium`, rồi `npm test`. Các phụ thuộc này chỉ phục vụ kiểm thử; không cần cài Node hoặc npm để dùng extension. Bộ kiểm tra Node xác minh lịch, giới hạn phòng, quyền đổi cấu hình, khôi phục trạng thái và giải phóng chế độ giữ máy thức. Bộ Chromium tải extension thật, giao tiếp với service worker thật, kiểm tra popup và thao tác nút trên các trang Meet mô phỏng. Ảnh popup được lưu tại `test-results/popup.png`.
