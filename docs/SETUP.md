# Hướng dẫn Cài đặt & Kết nối Hạ tầng

Tài liệu này hướng dẫn cấu hình hệ thống **Trung tâm bồi dưỡng năng khiếu** từ mã nguồn sạch.

## 1. Chạy ngay ở chế độ Demo (Không cần Backend)

Mặc định khi `VITE_API_BASE` và `VITE_FIREBASE_API_KEY` để trống, ứng dụng tự động bật `isDemoMode = true` và sử dụng `src/lib/demo-store.mjs` trên `localStorage`.

```sh
npm ci
npm run build
npm run preview
```

## 2. Cấu hình môi trường Production riêng

### Bước 1: Tạo tệp biến môi trường
* Sao chép `.env.example` thành `.env`.
* Sao chép `.dev.vars.example` thành `.dev.vars` (nếu chạy Worker cục bộ).

### Bước 2: Khởi tạo cơ sở dữ liệu Supabase
* Tạo project mới trên Supabase.
* Chạy tuần tự các tệp trong thư mục `supabase/migrations/` (từ `202611010001_auth.sql` đến `202611280036_practice_proctoring_and_history.sql`).
* Lưu ý: Không commit khóa `service_role` (`SUPABASE_SECRET`) lên Git.

### Bước 3: Cấu hình Firebase Authentication & Hosting
* Tạo project trên Firebase Console và điền Project ID vào `.firebaserc`.
* Bật phương thức đăng nhập Google và Email/Password.
* Lấy thông số Web SDK điền vào `VITE_FIREBASE_*` trong `.env`.

### Bước 4: Triển khai API Worker (Cloudflare Pages)
* Cấu hình các secret trên Cloudflare Pages: `ALLOWED_ORIGIN`, `API_PUBLIC_ORIGIN`, `FIREBASE_PROJECT_ID`, `FIREBASE_API_KEY`, `SUPABASE_URL`, `SUPABASE_SECRET`, `ADMIN_EMAIL`, `MAIL_ENDPOINT`, `MAIL_SECRET`.
* Chạy `npm run build` để tạo `.deploy/api/_worker.js`, sau đó deploy thư mục `.deploy/api/`.

### Bước 5: Triển khai GitHub Pages Demo
* Trên GitHub repository, vào **Settings → Pages → Build and deployment → Source** và chọn **GitHub Actions**.
* Mỗi lần đẩy mã lên nhánh `main`, workflow `.github/workflows/pages.yml` sẽ tự động build với `VITE_BASE_PATH=/<repo-name>/` và xuất bản thư mục `dist/`.
