# Quản lý học tập (SM)

Thư viện quiz HTML, checklist và GPA cá nhân. Bạn tự tạo thư mục (ví dụ “Học kỳ 261”) và các môn học bên trong. Bản review có năm bộ quiz để gắn vào môn và một quiz Pipeline mẫu.

## Mở bản local

Chạy trong thư mục dự án:

```sh
node scripts/catalog.mjs
python3 -m http.server 8765 --bind 127.0.0.1 --directory dist
```

Nếu máy dùng Deno, có thể thay lệnh Node bằng `deno run --allow-read=. --allow-write=. scripts/catalog.mjs`. Mở http://127.0.0.1:8765/. Dùng cùng địa chỉ và cổng khi mở lại để giữ dữ liệu cá nhân trong trình duyệt.

## Thư mục và môn học

Vào **Môn học** để tạo, đổi tên, xóa thư mục và môn. Thư mục có một cấp. Để chuyển môn sang thư mục khác, mở môn, chọn **Sửa hoặc di chuyển**. Xóa thư mục không xóa môn bên trong; các môn đó chuyển về **Chưa xếp thư mục**. Khi chưa đăng nhập, thư mục và môn lưu trong trình duyệt. Khi đăng nhập, chúng đồng bộ qua Supabase.

Mỗi môn có thể gắn một bộ quiz khai báo trong `subjects.json`. Checklist và ghi chú của năm môn có sẵn trước đây được chuyển sang môn mới khi bạn chọn **Khôi phục thành môn học** hoặc tạo môn gắn bộ quiz tương ứng.

## Thêm quiz

Thêm HTML vào `quizzes/<mã-thư-mục-môn>/<nhóm>/`. Danh sách mã thư mục nằm trong `subjects.json`. Ba nhóm là `theo-chuong`, `giua-ky` và `cuoi-ky`.

Quiz có CSS, JavaScript hoặc ảnh đi kèm nên nằm trong thư mục riêng, với trang vào là `index.html` và các liên kết đến tài nguyên dùng đường dẫn tương đối. Thư mục có `index.html` được tính là một quiz. Chạy lại lệnh tạo danh mục khi thêm hoặc đổi tên quiz trên máy. Sau khi push lên main, GitHub Actions tự tạo lại danh mục khi xuất bản. Bật GitHub Actions tại Settings → Pages → Build and deployment để dùng workflow có sẵn.

Khi chưa đăng nhập, checklist, ghi chú và GPA chỉ lưu trên trình duyệt. Khi đăng nhập, chúng đồng bộ qua Supabase. GPA nhận điểm hệ 4 đã quy đổi và tính theo trọng số tín chỉ. Bản web tĩnh dùng thao tác đưa file vào repo để cập nhật thư viện.

## Cách web mở quiz

Chỉ phục vụ và deploy thư mục `dist/`. HTML nguồn được đóng gói thành JSON và chạy trong iframe cách ly, nên quiz không dùng chung dữ liệu trình duyệt với trang chính. Quiz hỗ trợ script, form, hộp thoại `alert`/`confirm` và liên kết `#mục` trong trang, cùng các tài nguyên tương đối như CSS, JavaScript, ảnh raster và font. Quiz cũ phụ thuộc vào localStorage, module cùng nguồn hoặc chuyển sang trang HTML phụ có thể cần chỉnh hoặc đóng gói thành một trang độc lập.

## Mã nguồn

- `index.html` chứa khung điều hướng và tải ứng dụng.
- `style.css` chứa giao diện responsive, gồm bảng màu sáng và tối ở đầu file. `fonts/` chứa font Be Vietnam Pro (giấy phép SIL OFL).
- `app.js` chứa giao diện, điều hướng và xử lý thao tác.
- `study-data.js` đọc, kiểm tra, gộp và sao lưu dữ liệu trên trình duyệt, đồng thời tính GPA.
- `account.js` đăng nhập và đồng bộ thư mục, môn học, ảnh qua Supabase.
- `study-sync.js` đồng bộ điểm, ghi chú và checklist giữa các thiết bị.
- `library.js` quản lý thư mục, môn học và các trang của chúng.
- `subjects.json` khai báo bộ quiz. `scripts/catalog.mjs` sinh `catalog.js` từ các quiz HTML.
- `quizzes/` chứa các quiz và tài nguyên đi kèm.
- `.github/workflows/pages.yml` chứa quy trình xuất bản.

## Tài khoản và giao diện riêng

Web vẫn chạy ở chế độ hiện tại khi chưa có cấu hình Supabase. Để bật đăng nhập:

1. Tạo hoặc chọn project Supabase. Chạy toàn bộ `supabase/schema.sql` trong SQL Editor của project để tạo bảng, bucket ảnh riêng tư và quyền theo người dùng.
2. Bật Google trong Authentication → Providers. Trong Google Cloud, tạo OAuth client loại Web application và đăng ký callback Supabase mà dashboard hiển thị. Nhập Client ID và Client Secret vào Supabase. Trong Supabase Authentication → URL Configuration, đặt Site URL là `https://sylian2604.github.io/Study_Management/`; cho phép URL này và `http://127.0.0.1:8765/` làm redirect khi thử trên Mac.
3. URL và khóa publishable của project hiện tại nằm trong `.github/workflows/pages.yml`. Để dùng project Supabase khác, sửa hai giá trị đó, hoặc vào Settings → Secrets and variables → Actions → Variables của repo và tạo `SM_SUPABASE_URL` (ví dụ `https://<project-ref>.supabase.co`) và `SM_SUPABASE_PUBLISHABLE_KEY` (khóa bắt đầu bằng `sb_publishable_`). Chạy lại workflow Publish Quản lý học tập. Chỉ đưa khóa publishable vào GitHub Pages. Google Client Secret và khóa Supabase secret chỉ dùng phía dịch vụ.
4. Để thử local, đặt hai biến môi trường trên trước khi build. Với Deno dùng lệnh:

   ```sh
   deno run --allow-read=. --allow-write=. --allow-env=SM_SUPABASE_URL,SM_SUPABASE_PUBLISHABLE_KEY scripts/catalog.mjs
   ```

Vào **Tài khoản** để đăng nhập và đặt ảnh nền. Thư mục, môn học, ảnh bìa và ảnh nền đồng bộ qua Supabase. Checklist, ghi chú, điểm và GPA mục tiêu cũng đồng bộ theo tài khoản; trình duyệt giữ một bản để dùng khi mất mạng. Dữ liệu khách nằm ở vùng lưu riêng; sau khi đăng nhập, dùng **Gộp dữ liệu từ chế độ khách** để chép vào tài khoản. Mục **Dữ liệu học tập** cũng có nút tải và nhập bản sao lưu JSON.

Nếu chỉ dùng cho cá nhân, hãy tắt đăng ký người dùng mới trong phần Authentication của Supabase sau khi tạo tài khoản của mình.

## Nâng cấp

Mỗi khi `supabase/schema.sql` thay đổi, chạy lại toàn bộ file trong SQL Editor trước khi push. Chạy nhiều lần không mất dữ liệu.

### Từ bản dùng tên NEP

1. Chạy lại toàn bộ `supabase/schema.sql` ngay trước khi push. File đổi tên bảng `nep_*` thành `sm_*` tại chỗ và giữ nguyên dữ liệu. Bản web cũ không tải được tài khoản cho đến khi bản mới xuất bản xong.
2. Push lên main. Biến `NEP_SUPABASE_*` trên GitHub không còn được dùng và có thể xóa. Workflow dừng trước khi xuất bản nếu thiếu cấu hình hoặc chưa có bảng `sm_*`, nên trang đang chạy không bị ảnh hưởng.

Dữ liệu trên trình duyệt và phiên đăng nhập tự chuyển sang tên mới ở lần mở đầu tiên. Bucket ảnh giữ tên `nep-images` vì Supabase không đổi tên bucket tại chỗ được.

## Demo Your_Space

Giao diện dùng tiếng Anh. Vào **Account → Cover heading** để nhập tiêu đề bìa và bấm **Save heading**. Để trống tiêu đề rồi lưu nếu muốn chỉ hiện ảnh. Tiêu đề lưu trong trình duyệt và đi kèm bản sao lưu.

Tổng quan có ảnh bìa, danh sách Việc hôm nay, bộ hẹn giờ và lối mở tài liệu. Bộ hẹn giờ nhận phút và giây, có thể tạm dừng và tiếp tục. Chọn Dùng Pomodoro bên dưới để chuyển sang phiên 25 phút tập trung và 5 phút nghỉ. Trong Tài liệu theo học kỳ, tạo hoặc chọn thư mục trước, rồi chọn môn hoặc tạo môn mới trong thư mục đó. Các môn chưa xếp vẫn mở được từ nhóm Chưa xếp thư mục. Thêm việc ngay trong ô Việc hôm nay. Các mục thuộc ngày hiển thị và vẫn nằm trong danh sách sau khi tick. Bấm Xóa để bỏ một mục khỏi danh sách. Mở một môn để tạo đầu việc, gắn link hoặc nhập roadmap. Thẻ mới xuất hiện ngay trên lịch. Tuần hiện tại được đánh dấu; ngày dự định làm và ngày đến hạn hiển thị thành hai mốc. Tick hoàn thành chuyển việc vào mục Completed và kết thúc lịch nhắc; bỏ tick để mở lại. Mục tiêu dài hạn có thể ghi riêng; một sự kiện cần được tạo từ trang Lịch học để hiện trên lịch.

Roadmap nhận CSV có trường `title,week,note` hoặc JSON là danh sách, ví dụ `[{"title":"Đọc chương 1","week":1,"note":"Làm quiz sau khi đọc"}]`. Thêm lại cùng mục trong cùng môn không tạo bản trùng. Điểm đã quy đổi hệ 4, được tính theo tín chỉ; chọn môn đã tạo để lần nhập điểm cải thiện cập nhật cùng dòng. Đường dự kiến dùng điểm kỳ vọng ở những môn có nhập và dùng điểm thực ở các môn còn lại.

Quiz cá nhân được chọn ở trang môn. Web lưu bản HTML độc lập trong IndexedDB của trình duyệt đó và mở trong iframe cách ly. Các tài nguyên ngoài tệp không được tải trong chế độ này. Bản sao lưu cá nhân kèm quiz đã lưu và ảnh tài khoản. File nguồn HTML gốc cũng có thể dùng để nhập lại. Bản build vẫn hỗ trợ bộ quiz mẫu hiện có. Thư mục, môn, ảnh, lịch, link, roadmap, điểm, ghi chú và checklist của người đã đăng nhập nằm trên Supabase. Pomodoro, tiêu đề bìa và quiz cá nhân lưu trong trình duyệt.

### Bật email và Web Push trên bản triển khai

Bản chạy khách có thể tạo và thử luồng lịch nhưng không gửi thông báo. Để gửi ngoài lúc mở web, thiết lập theo thứ tự:

1. Chạy `supabase/schema.sql` cho dự án được dùng bởi trang. Lấy UUID của tài khoản demo từ Supabase Auth. Các policy chỉ cho tài khoản truy cập hàng do mình sở hữu.
2. Trong Supabase Edge Function Secrets, đặt `SM_REMINDER_OWNER_ID`, `SM_REMINDER_TO`, `SM_REMINDER_FROM`, `RESEND_API_KEY`, `SM_REMINDER_CRON_SECRET`, `SM_VAPID_CONTACT`, `SM_VAPID_PUBLIC_KEY` và `SM_VAPID_PRIVATE_KEY`. Resend cần địa chỉ gửi thuộc miền đã xác minh. `SM_VAPID_CONTACT` là URI liên hệ dạng `mailto:`. Tạo cặp VAPID bằng CLI của thư viện web-push. Chỉ đưa **khóa công khai** VAPID vào GitHub Actions Variables với tên `SM_VAPID_PUBLIC_KEY`.
3. Deploy Edge Function `send-reminders` từ thư mục `supabase/functions`. Hàm chỉ nhận POST với token riêng dành cho Cron. Tạo tác vụ Supabase Cron mỗi 5 phút gọi hàm với header `Authorization: Bearer …`. Lưu token trong Vault và đọc token từ Vault khi gọi hàm. Hàm chỉ gửi trong hai khung giờ 09:00 và 19:00 giờ Việt Nam, cho những việc chưa xong có hạn hôm nay, trong ba ngày kế tiếp hoặc đã quá hạn tối đa ba ngày. Trong mỗi khung, hệ thống thử lại lỗi gửi trong vòng 20 phút và lưu kết quả theo kênh để hạn chế gửi trùng.
4. Xuất bản lại Pages để nạp khóa công khai. Truy cập bằng HTTPS, đăng nhập, mở **Tài khoản → Bật thông báo** và cấp quyền cho trình duyệt. Email lấy từ cấu hình phía máy chủ, Web Push cần bật riêng trên từng trình duyệt.

Tham khảo [Supabase Cron](https://supabase.com/docs/guides/cron), [Resend Send Email](https://resend.com/docs/api-reference/emails/send-email) và [Web Push](https://developer.mozilla.org/en-US/docs/Web/API/PushManager/subscribe).
