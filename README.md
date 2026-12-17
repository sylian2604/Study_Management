# Quản lý học tập (SM)

Thư viện quiz HTML, checklist và GPA cá nhân. Bản review có năm môn và một quiz Pipeline mẫu.

## Mở bản local

Chạy trong thư mục dự án:

```sh
node scripts/catalog.mjs
python3 -m http.server 8765 --bind 127.0.0.1 --directory dist
```

Nếu máy dùng Deno, có thể thay lệnh Node bằng `deno run --allow-read=. --allow-write=. scripts/catalog.mjs`. Mở http://127.0.0.1:8765/. Dùng cùng địa chỉ và cổng khi mở lại để giữ dữ liệu cá nhân trong trình duyệt.

## Thêm quiz

Thêm HTML vào `quizzes/<mã-thư-mục-môn>/<nhóm>/`. Danh sách mã thư mục nằm trong `subjects.json`. Ba nhóm là `theo-chuong`, `giua-ky` và `cuoi-ky`.

Quiz có CSS, JavaScript hoặc ảnh đi kèm nên nằm trong thư mục riêng, với trang vào là `index.html` và các liên kết đến tài nguyên dùng đường dẫn tương đối. Thư mục có `index.html` được tính là một quiz. Chạy lại lệnh tạo danh mục khi thêm hoặc đổi tên quiz trên máy. Sau khi push lên main, GitHub Actions tự tạo lại danh mục khi xuất bản. Bật GitHub Actions tại Settings → Pages → Build and deployment để dùng workflow có sẵn.

Checklist, ghi chú, GPA và quiz mở gần nhất được lưu trên trình duyệt. GPA nhận điểm hệ 4 đã quy đổi và tính theo trọng số tín chỉ. Bản web tĩnh dùng thao tác đưa file vào repo để cập nhật thư viện.

## Cách web mở quiz

Chỉ phục vụ và deploy thư mục `dist/`. HTML nguồn được đóng gói thành JSON và chạy trong iframe cách ly, nên quiz không dùng chung dữ liệu trình duyệt với trang chính. Quiz hỗ trợ script, form, hộp thoại `alert`/`confirm` và liên kết `#mục` trong trang, cùng các tài nguyên tương đối như CSS, JavaScript, ảnh raster và font. Quiz cũ phụ thuộc vào localStorage, module cùng nguồn hoặc chuyển sang trang HTML phụ có thể cần chỉnh hoặc đóng gói thành một trang độc lập.

## Mã nguồn

- `index.html` chứa khung điều hướng và tải ứng dụng.
- `style.css` chứa giao diện responsive.
- `app.js` chứa giao diện, điều hướng và xử lý thao tác.
- `study-data.js` đọc, kiểm tra, gộp và sao lưu dữ liệu trên trình duyệt, đồng thời tính GPA.
- `account.js` đăng nhập và đồng bộ thẻ môn, ảnh qua Supabase.
- `subjects.json` khai báo môn. `scripts/catalog.mjs` sinh `catalog.js` từ các quiz HTML.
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

Vào **Tài khoản** để đăng nhập, tạo, sửa hoặc xóa thẻ môn và đặt ảnh. Thẻ môn, ảnh bìa và ảnh nền đồng bộ qua Supabase. Checklist, ghi chú và GPA hiện lưu cục bộ theo tài khoản và thiết bị. Dữ liệu khách nằm ở vùng lưu riêng; sau khi đăng nhập, dùng **Gộp dữ liệu từ chế độ khách** để chép vào tài khoản. Mục **Dữ liệu học tập** cũng có nút tải và nhập bản sao lưu JSON.

Nếu chỉ dùng cho cá nhân, hãy tắt đăng ký người dùng mới trong phần Authentication của Supabase sau khi tạo tài khoản của mình.

## Nâng cấp từ bản dùng tên NEP

1. Chạy lại toàn bộ `supabase/schema.sql` ngay trước khi push. File đổi tên bảng `nep_*` thành `sm_*` tại chỗ và giữ nguyên dữ liệu. Bản web cũ không tải được tài khoản cho đến khi bản mới xuất bản xong.
2. Push lên main. Biến `NEP_SUPABASE_*` trên GitHub không còn được dùng và có thể xóa. Workflow dừng trước khi xuất bản nếu thiếu cấu hình hoặc chưa có bảng `sm_*`, nên trang đang chạy không bị ảnh hưởng.

Dữ liệu trên trình duyệt và phiên đăng nhập tự chuyển sang tên mới ở lần mở đầu tiên. Bucket ảnh giữ tên `nep-images` vì Supabase không đổi tên bucket tại chỗ được.
