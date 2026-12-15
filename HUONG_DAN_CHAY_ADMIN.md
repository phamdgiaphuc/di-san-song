# Hướng Dẫn Chạy Backend Admin & Tương Tác Với Website — Di Sản Sống

Tài liệu này hướng dẫn cách chạy **Admin Backend (`:8001`)** và **Admin Dashboard (`:3001`)** trên máy tính cá nhân của bạn để quản trị và tương tác trực tiếp với **Frontend Website** (cả bản đã deploy trên Vercel lẫn bản chạy local).

---

## 1. Cách Admin tương tác với Website

```text
[Người dùng / Làng nghề]
        │
        ▼
Frontend Website (Vercel)  ──►  Public API (Vercel: di-san-song.vercel.app)
                                        │
                                        ▼
                             ┌─────────────────────┐
                             │   Neon PostgreSQL   │  ◄── Dùng chung 1 Database
                             └─────────────────────┘
                                        ▲
                                        │
Admin Dashboard (máy bạn)  ──►  Admin API (máy bạn)
  http://localhost:3001           http://127.0.0.1:8001
```

- Vì **Admin API** không được deploy công khai lên Internet (để đảm bảo an toàn, chỉ nhận kết nối từ `127.0.0.1` / `::1`), bạn sẽ chạy Admin ngay trên máy cá nhân.
- Khi `backend/.env` trên máy bạn trỏ tới **cùng `DATABASE_URL` (Neon PostgreSQL)** và dùng **cùng bộ secrets** với dự án Backend trên Vercel:
  - Duyệt hồ sơ **Làng nghề (Provider)** → Làng nghề được phép tạo tour và hiển thị ngay trên Website.
  - Duyệt **Tour** / duyệt **bản chỉnh sửa Tour (Revision)** → Tour xuất hiện/cập nhật ngay trên Website.
  - **Xác nhận thanh toán** cho đơn hàng → Khách hàng lập tức nhận được mã QR Check-in trên Website.
  - Duyệt **Hoàn tiền (Refund)**, cập nhật **Cấu hình hệ thống / Chính sách hoàn tiền**, **Chạy Jobs** hoặc **Tính lại BXH tuần** → Dữ liệu trên Website thay đổi theo thời gian thực.

---

## 2. Yêu cầu công cụ trên máy tính

- **Python 3.11+**
- **Node.js 20+** và **npm 10+**

---

## 3. Chạy Admin kết nối với Website thật (Vercel + Neon Postgres)

### Bước 1: Cài đặt thư viện (chỉ cần làm 1 lần trên máy mới)

Mở PowerShell tại thư mục gốc `di-san-song`:

```powershell
# 1. Cài đặt Backend Python
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt

# 2. Cài đặt Frontend Admin
cd ..\frontend-admin
npm install
```

### Bước 2: Cấu hình `backend/.env`

Tạo file `backend/.env` (có thể copy từ `backend/.env.example`) với **đúng giá trị biến môi trường** đang dùng trên **Vercel API Project**:

```env
APP_ENV=staging
SERVERLESS=false
PAYMENT_GATEWAY=mock

# Chuỗi kết nối Neon PostgreSQL giống với Vercel API Project
DATABASE_URL=postgresql://USER:PASSWORD@HOST/DBNAME?sslmode=require

# Bộ secrets (>= 32 ký tự) giống hệt trên Vercel API Project
JWT_SECRET_KEY=<giá-trị-trên-Vercel>
ADMIN_JWT_SECRET_KEY=<giá-trị-trên-Vercel>
REFUND_PREVIEW_SECRET=<giá-trị-trên-Vercel>
MOCK_GATEWAY_SECRET=<giá-trị-trên-Vercel>
JOBS_SECRET=<giá-trị-trên-Vercel>

# Khóa ký QR ES256 (1 dòng với \n) giống hệt trên Vercel API Project
CHECKIN_SIGNING_PRIVATE_KEY_PEM="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----"

# Chỉ cho phép truy cập Admin từ máy cục bộ
ADMIN_ALLOWED_CIDRS=127.0.0.1/32,::1/128
TRUSTED_PROXY_CIDRS=127.0.0.1/32,::1/128
ADMIN_WEB_URL=http://localhost:3001
```

> **Lưu ý bảo mật:**
> - Không bao giờ commit file `backend/.env` lên Git (đã được chặn trong `.gitignore`).
> - Nếu chưa có bộ secrets, bạn có thể sinh tự động bằng lệnh `.\.venv\Scripts\python.exe -m src.gen_secrets` (lưu tại `backend/.secrets/secrets.env`) rồi dán cùng bộ giá trị đó lên Vercel và `backend/.env`.
> - Không đổi `CHECKIN_SIGNING_PRIVATE_KEY_PEM` sau khi đã phát hành QR, nếu không các mã QR cũ sẽ mất hiệu lực.

### Bước 3: Khởi tạo tài khoản Super Admin đầu tiên (chỉ chạy 1 lần nếu DB mới tinh)

Nếu cơ sở dữ liệu Neon chưa có tài khoản `super_admin` nào, chạy lệnh sau trong thư mục `backend`:

```powershell
cd backend
.\.venv\Scripts\python.exe -m src.cli bootstrap --email admin@disansong.vn --phone 0900000001 --name "Super Admin"
```

Hệ thống sẽ yêu cầu nhập mật khẩu (tối thiểu 12 ký tự) và tự động tạo bảng, dữ liệu danh mục/cấu hình chuẩn cùng tài khoản `super_admin` đầu tiên (không tạo dữ liệu demo).

### Bước 4: Khởi chạy Backend Admin (Terminal 1)

Mở **PowerShell #1** tại `di-san-song\backend`:

```powershell
.\.venv\Scripts\python.exe -m uvicorn src.main_admin:app --host 127.0.0.1 --port 8001 --reload
```

Kiểm tra nhanh bằng cách mở trình duyệt vào `http://127.0.0.1:8001/health` — kết quả trả về:
```json
{"status":"ok","service":"admin-api","port":8001}
```

### Bước 5: Khởi chạy Frontend Admin (Terminal 2)

Mở **PowerShell #2** tại `di-san-song\frontend-admin`:

```powershell
npm run dev
```

Mở trình duyệt truy cập: **http://localhost:3001**

> `frontend-admin` đã được cấu hình sẵn Vite proxy (`/api` → `http://127.0.0.1:8001`), nên bạn không cần cấu hình thêm URL API.

### Bước 6: Đăng nhập và vận hành

1. Đăng nhập bằng tài khoản `super_admin` (hoặc `content_manager`) đã tạo trên Neon DB.
2. Thực hiện các thao tác quản trị (duyệt Làng nghề, duyệt Tour, xác nhận thanh toán, xử lý hoàn tiền, xem Audit Log, chạy Scheduler Jobs, tính lại BXH tuần).
3. Tải lại (F5) trang Website trên Vercel để thấy thay đổi ngay lập tức.

> **Cơ chế bảo mật cần biết:**
> - **Một phiên duy nhất (Single Active Session):** Đăng nhập ở trình duyệt/tab mới sẽ tự động thu hồi phiên cũ của cùng tài khoản.
> - **Hoàn tiền lớn (Dual-Approval):** Các khoản hoàn tiền vượt ngưỡng `refund_large_threshold_vnd` (mặc định `1.000.000 đ`) yêu cầu chạy `Dry-Run` và được **2 tài khoản Super Admin khác nhau** duyệt.

---

## 4. Chạy toàn bộ ở chế độ Local Dev (Không đụng vào DB thật)

Nếu bạn muốn thử nghiệm hoàn toàn trên máy tính bằng SQLite cục bộ và dữ liệu mẫu:

1. Tạm đổi tên `backend/.env` (ví dụ thành `backend/.env.prod.bak`) hoặc đặt `APP_ENV=dev` và `DATABASE_URL=sqlite:///./disansong.db`.
2. Khởi chạy **4 cửa sổ PowerShell** tương ứng:

| Terminal | Thư mục | Lệnh chạy | Địa chỉ |
|---|---|---|---|
| **1. Public API** | `backend` | `.\.venv\Scripts\python.exe -m uvicorn src.main_api:app --host 127.0.0.1 --port 8000 --reload` | `http://127.0.0.1:8000/health` |
| **2. Admin API** | `backend` | `.\.venv\Scripts\python.exe -m uvicorn src.main_admin:app --host 127.0.0.1 --port 8001 --reload` | `http://127.0.0.1:8001/health` |
| **3. Frontend Web** | `frontend-web` | `npm run dev` | `http://localhost:3000` |
| **4. Frontend Admin** | `frontend-admin` | `npm run dev` | `http://localhost:3001` |

Khi `APP_ENV=dev`, dữ liệu mẫu tự động được nạp lần đầu với các tài khoản Admin mặc định:
- **Super Admin 1 (kiêm Analyst):** `superadmin1@disansong.vn` / `Admin@123456`
- **Super Admin 2 (kiêm Analyst):** `superadmin2@disansong.vn` / `Admin@123456`
- **Content Manager:** `content@disansong.vn` / `Content@123456`

---

## 5. Xử lý sự cố thường gặp

| Lỗi gặp phải | Nguyên nhân | Cách khắc phục |
|---|---|---|
| `Unsafe secrets for APP_ENV=staging` khi bật Admin API | Thiếu 1 trong 4 secret, secret `< 32` ký tự, hoặc thiếu `CHECKIN_SIGNING_PRIVATE_KEY_PEM` trong `backend/.env`. | Kiểm tra lại đủ các biến trong `backend/.env` so với `backend/.env.example` và Vercel. |
| `403 FORBIDDEN — Địa chỉ IP không nằm trong danh sách cho phép Admin` | Kết nối không đến từ `127.0.0.1` / `::1`. | Truy cập bằng `http://localhost:3001` trên chính máy chạy Admin API, hoặc kiểm tra `ADMIN_ALLOWED_CIDRS`. |
| Frontend Admin báo lỗi mạng / `500` / `ECONNREFUSED` | Backend Admin (`:8001`) chưa chạy hoặc bị tắt. | Kiểm tra Terminal 1 xem `uvicorn src.main_admin:app --host 127.0.0.1 --port 8001` có đang chạy và vào `http://127.0.0.1:8001/health`. |
| Đăng nhập báo sai tài khoản dù đã bấm nút tài khoản mẫu | Đang kết nối vào **Neon DB thật** (không có tài khoản demo `superadmin1@disansong.vn`). | Nhập đúng email/mật khẩu Super Admin bạn đã tạo bằng lệnh `python -m src.cli bootstrap`. |
| Đang dùng bị đăng xuất đột ngột | Tài khoản Admin vừa được đăng nhập ở nơi khác (Single Active Session). | Đăng nhập lại trên trình duyệt hiện tại. |
| Thay đổi trên Admin không hiện trên Website Vercel | `DATABASE_URL` trong `backend/.env` đang trỏ vào SQLite local thay vì Neon DB của Vercel. | Kiểm tra `DATABASE_URL` trong `backend/.env` phải trùng với Neon DB mà Vercel API đang sử dụng. |
