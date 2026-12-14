# Nếp Học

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

Chỉ phục vụ và deploy thư mục `dist/`. HTML nguồn được đóng gói thành JSON và chạy trong iframe cách ly, nên quiz không dùng chung dữ liệu trình duyệt với Nếp Học. Quiz hỗ trợ script và form, cùng các tài nguyên tương đối như CSS, JavaScript, ảnh raster và font. Quiz cũ phụ thuộc vào localStorage, module cùng nguồn hoặc chuyển sang trang HTML phụ có thể cần chỉnh hoặc đóng gói thành một trang độc lập.

## Mã nguồn

- `index.html` chứa khung điều hướng và tải ứng dụng.
- `style.css` chứa giao diện responsive.
- `app.js` chứa giao diện, điều hướng và xử lý thao tác.
- `study-data.js` đọc và kiểm tra dữ liệu lưu trên trình duyệt, đồng thời tính GPA.
- `subjects.json` khai báo môn. `scripts/catalog.mjs` sinh `catalog.js` từ các quiz HTML.
- `quizzes/` chứa các quiz và tài nguyên đi kèm.
- `.github/workflows/pages.yml` chứa quy trình xuất bản.

## Tài khoản và giao diện riêng

Web vẫn chạy ở chế độ hiện tại khi chưa có cấu hình Supabase. Để bật đăng nhập:

1. Tạo hoặc chọn project Supabase. Chạy toàn bộ `supabase/schema.sql` trong SQL Editor của project để tạo bảng, bucket ảnh riêng tư và quyền theo người dùng.
2. Bật Google trong Authentication → Providers. Trong Google Cloud, tạo OAuth client loại Web application và đăng ký callback Supabase mà dashboard hiển thị. Nhập Client ID và Client Secret vào Supabase. Trong Supabase Authentication → URL Configuration, đặt Site URL là `https://sylian2604.github.io/Study_Management/`; cho phép URL này và `http://127.0.0.1:8765/` làm redirect khi thử trên Mac.
3. Trong repo GitHub, vào Settings → Secrets and variables → Actions → Variables. Tạo `NEP_SUPABASE_URL` (ví dụ `https://<project-ref>.supabase.co`) và `NEP_SUPABASE_PUBLISHABLE_KEY` (khóa bắt đầu bằng `sb_publishable_`). Chạy lại workflow Publish Nếp Học. Chỉ đưa khóa publishable vào GitHub Pages. Google Client Secret và khóa Supabase secret chỉ dùng phía dịch vụ.
4. Để thử local, đặt hai biến môi trường trên trước khi build. Với Deno dùng lệnh:

   ```sh
   deno run --allow-read=. --allow-write=. --allow-env=NEP_SUPABASE_URL,NEP_SUPABASE_PUBLISHABLE_KEY scripts/catalog.mjs
   ```

Vào **Tài khoản** để đăng nhập, tạo hoặc sửa thẻ môn và đặt ảnh. Thẻ môn, ảnh bìa và ảnh nền đồng bộ qua Supabase. Checklist, ghi chú và GPA hiện lưu cục bộ theo tài khoản và thiết bị. Dữ liệu khách cũ vẫn nằm ở vùng lưu cục bộ dành cho khách.
