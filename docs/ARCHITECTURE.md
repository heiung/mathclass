# Kiến trúc Hệ thống — Trung tâm bồi dưỡng năng khiếu

## 1. Tổng quan các lớp

```text
Trình duyệt (SPA Vanilla ES Modules)
  ├── Chế độ Demo (mặc định khi thiếu env thật)
  │     └── src/lib/demo-store.mjs  ──▶  localStorage (mc_demo_state_v1, mc_demo_session_v1)
  └── Chế độ Production (khi có VITE_API_BASE & VITE_FIREBASE_API_KEY)
        ├── Firebase Authentication (Bearer ID Token)
        └── Cloudflare Pages Worker (worker/index.mjs)
              ├── Xác thực OTP 2FA & Session (server/domain/auth-flow.cjs)
              ├── Cơ sở dữ liệu PostgreSQL (Supabase)
              ├── Học liệu & Video (Google Drive / YouTube API)
              └── Gửi email thông báo & OTP (Google Apps Script)
```

## 2. Tổ chức mã nguồn Frontend (`src/`)

* **`src/app/`**: Điểm khởi chạy `app.js`, cấu hình đọc biến build-time `config.js`, lớp giao vận HTTPS `api-transport.mjs`, quản lý phiên `auth-state.mjs`, phân tách góc nhìn theo vai trò `role-view.mjs` và bảo vệ giao diện `devtools-guard.mjs`.
* **`src/components/`**: Thành phần dùng chung (`action-menu.mjs`, `context-menu.mjs`, `custom-select.mjs`, `otp-code-input.mjs`, `avatar-crop.mjs`, `document-watermark.mjs`, `math-variation-table.mjs`, `visual-math-field.mjs`).
* **`src/features/`**: Các phân hệ nghiệp vụ độc lập:
  * `overview/` — Bảng tổng quan lịch học, bài tập sắp đến hạn, thống kê lớp.
  * `attendance/` — Điểm danh theo buổi học và thống kê chuyên cần.
  * `notices/` — Thông báo lớp/toàn trung tâm và theo dõi lượt đã đọc.
  * `forum/` — Diễn đàn hỏi đáp tích hợp công thức Toán học LaTeX.
  * `lessons/` — Quản lý buổi học, trình xem PDF/Video bài giảng.
  * `assignments/` — Giao bài tập, nộp bài và chấm nhận xét.
  * `practice/` — Phòng luyện đề THPTQG, HSA, TSA, bộ chấm điểm `practice-engine.js` và trình nhập đề Word.
  * `admin/`, `operations/`, `account/` — Quản trị thành viên, giám sát vận hành và hồ sơ cá nhân.
* **`src/lib/`**: `base-path.mjs` (chuẩn hóa đường dẫn gốc cho GitHub Pages) và `demo-store.mjs` (kho dữ liệu giả lập `localStorage`).

## 3. Quy trình Build & Subpath Routing

* `scripts/build.mjs` dùng `esbuild` đóng gói `src/app/app.js` và `src/app/devtools-guard-entry.mjs` vào `dist/`.
* Khi đặt `VITE_BASE_PATH=/mathclass/`, toàn bộ đường dẫn tài nguyên tĩnh trong HTML, CSS (`@font-face`), router (`history.pushState` / `replaceState`), ảnh bìa phòng luyện, mẫu Word và PDF.js worker đều tự động gắn tiền tố `/mathclass/`.
* `dist/404.html` được sao chép từ `dist/app.html` để GitHub Pages hỗ trợ truy cập trực tiếp mọi tuyến đường SPA.
