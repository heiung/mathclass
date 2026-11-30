# Hệ thống Quản lý Học tập & Luyện đề — Trung tâm bồi dưỡng Toán

Không gian học tập số và phòng luyện thi chuyên sâu môn Toán dành cho học sinh THCS & THPT (Khối 6 đến Khối 12), tích hợp sẵn **chế độ Demo tương tác ngay trên trình duyệt** bằng `localStorage`.

> **Trải nghiệm bản Demo trực tuyến:**  
> Bấm **"Trải nghiệm bản Demo"** trên màn hình đăng nhập để dùng thử đầy đủ góc nhìn Quản trị viên, Giáo viên, Học sinh và Phụ huynh mà không cần cấu hình máy chủ. Mọi thay đổi được lưu trong `localStorage` và có thể khôi phục bất kỳ lúc nào qua nút **"Đặt lại dữ liệu Demo"** trong phần Cài đặt.
>
> * **Repo Private (miễn phí):** Kết nối repository với **Cloudflare Pages** hoặc **Netlify** (`Build command`: `npm run build`, `Output directory`: `dist`, đã tích hợp sẵn `public/_redirects`).
> * **Repo Public / GitHub Pro:** Chạy thủ công workflow `Deploy GitHub Pages Demo` trong tab **Actions** (khi đã bật **Settings → Pages → Source: GitHub Actions**) để xuất bản tại `https://heiung.github.io/mathclass/`.

---

## Tính năng chính

* **Trang giới thiệu & Cổng học tập (SPA):** Lộ trình Khối 6–12, quy trình học tập, cấu trúc luyện thi và tài liệu pháp lý.
* **Quản lý lớp học theo buổi:** Lịch học định kỳ, tài liệu bài giảng PDF (trình xem tích hợp & đóng dấu bản quyền), bài tập về nhà và chấm nhận xét tự luận.
* **Điểm danh & Sổ liên lạc phụ huynh:** Điểm danh theo buổi học, theo dõi chuyên cần, điểm bài tập và kết quả luyện đề của học sinh liên kết.
* **Thông báo & Diễn đàn Toán học:** Bảng tin lớp học, theo dõi trạng thái đã xem và diễn đàn thảo luận hỗ trợ soạn thảo công thức LaTeX ($\text{KaTeX}$ / $\text{MathLive}$).
* **Phòng luyện đề chuẩn hóa (THPTQG · HSA · TSA):** Hỗ trợ 3 dạng đề (Trắc nghiệm 4 lựa chọn, Đúng/Sai nhiều ý, Trả lời ngắn), chấm điểm tự động và lưu lịch sử làm bài.
* **Quản trị & Tuyển sinh:** Quản lý năm học, lớp học, phân công giáo viên/trợ giảng, liên kết phụ huynh – học sinh và xét duyệt hồ sơ đăng ký.
* **Chế độ Demo độc lập (`localStorage`):** Tự động kích hoạt khi chưa cấu hình biến môi trường backend thật, với bộ dữ liệu giả lập động theo tháng/năm hiện tại.

---

## Cấu trúc thư mục

```text
├── src/
│   ├── app/                 # Điểm vào SPA, cấu hình môi trường, xác thực & phân quyền hiển thị
│   ├── components/          # Thành phần UI dùng chung (Menu, Select, OTP, MathField, Watermark)
│   ├── features/            # Các phân hệ chức năng (overview, attendance, notices, forum, lessons, assignments, practice, admin, operations, account)
│   ├── lib/                 # Kho dữ liệu Demo (demo-store.mjs) và xử lý subpath (base-path.mjs)
│   └── styles/              # Stylesheet (app.css, landing.css, scrollbars.css)
├── public/                  # Trang HTML tĩnh, logo, ảnh bìa phòng luyện, fonts, mẫu Word đề thi
├── worker/                  # Backend API chạy trên Cloudflare Pages Functions / Worker
├── server/                  # Miền nghiệp vụ dùng chung & bộ mẫu email thông báo
├── shared/                  # Logic dùng chung giữa Frontend & Backend (lịch học, chấm bài, parser đề Word)
├── supabase/migrations/     # Các tệp SQL khởi tạo & di chuyển cơ sở dữ liệu PostgreSQL/Supabase
├── integrations/            # Kịch bản Google Apps Script gửi OTP & email tự động
├── scripts/                 # Kịch bản đóng gói (build.mjs), kiểm tra tĩnh (check.mjs), preview cục bộ (preview.mjs)
├── docs/                    # Tài liệu hướng dẫn cài đặt & kiến trúc hệ thống
├── tests/                   # Bộ kiểm thử đơn vị, tích hợp SQL và giao diện Playwright
└── .github/workflows/       # GitHub Actions CI & tự động triển khai GitHub Pages (Node 24)
```

---

## Cài đặt & Chạy cục bộ (Chế độ Demo)

Yêu cầu **Node.js >= 22** (khuyên dùng Node 24).

```sh
# 1. Cài đặt các gói phụ thuộc
npm ci

# 2. Đóng gói mã nguồn vào thư mục dist/
npm run build

# 3. Chạy máy chủ xem trước cục bộ (mặc định http://127.0.0.1:4173/)
npm run preview
```

Để thử bản đóng gói theo đường dẫn con giống GitHub Pages (`/mathclass/`):

```sh
# Linux / macOS
VITE_BASE_PATH=/mathclass/ npm run build
VITE_BASE_PATH=/mathclass/ PORT=4173 npm run preview

# Windows PowerShell
$env:VITE_BASE_PATH="/mathclass/"; npm run build
$env:VITE_BASE_PATH="/mathclass/"; $env:PORT="4173"; npm run preview
```

---

## Tự kết nối Backend riêng (Production)

Khi muốn triển khai hệ thống thực tế với dữ liệu riêng của bạn:

1. Sao chép `.env.example` thành `.env` (cho frontend/scripts) và `.dev.vars.example` thành `.dev.vars` (cho Cloudflare Worker).
2. Điền đầy đủ thông số kết nối Firebase Web SDK (`VITE_FIREBASE_*`), URL API (`VITE_API_BASE`), Supabase (`SUPABASE_URL`, `SUPABASE_SECRET`), Google Apps Script (`MAIL_ENDPOINT`, `MAIL_SECRET`) và email quản trị (`ADMIN_EMAIL`).
3. Xem hướng dẫn chi tiết từng bước tại [docs/SETUP.md](docs/SETUP.md) và tổng quan kiến trúc tại [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## Danh sách lệnh (`npm scripts`)

| Lệnh | Mô tả |
| :--- | :--- |
| `npm run check` | Kiểm tra cú pháp toàn bộ tệp JS/MJS/CJS, JSON và GitHub Actions workflows |
| `npm run build` | Đóng gói frontend vào `dist/` (tạo kèm `404.html`, `.nojekyll`) và API worker vào `.deploy/api/` |
| `npm test` | Tự động chạy `build` và toàn bộ kiểm thử tự động trong `tests/` |
| `npm run preview` | Chạy máy chủ HTTP cục bộ phục vụ thư mục `dist/` với SPA fallback |
| `npm run qa:roles` | Chạy kiểm thử phân quyền & giao diện đa vai trò bằng Playwright |

---

## Kiểm thử

```sh
# Cài đặt trình duyệt Chromium cho Playwright (chỉ cần chạy lần đầu)
npx playwright install chromium

# Chạy kiểm tra tĩnh & toàn bộ test suite
npm run check
npm test
```

---

## Bản quyền

Copyright (c) 2026 **HeiuNG**. All Rights Reserved.  
Xem chi tiết tại tệp [LICENSE](LICENSE). Tên gọi **Trung tâm bồi dưỡng Toán** trong giao diện và dữ liệu mẫu chỉ phục vụ mục đích minh họa công khai.
