# Báo cáo Tổng kết: Sửa lỗi, Tách Admin Vite & Xây dựng Backend — Di Sản Sống

**Thư mục dự án:** `C:\Users\ACER\Downloads\di-san-song-2\di-san-song`  
**Ngày hoàn thành bản đầu:** 2026-12-05 — **Cập nhật chuẩn bị deploy serverless:** 2026-12-12 (xem Mục 9–10)

---

## 1. Tổng quan Kiến trúc Đã Triển khai

Dự án đã được tổ chức lại từ bản demo thuần frontend thành hệ thống 3 ứng dụng tách biệt theo đúng định hướng kiến trúc modular monolith (`specs/001-di-san-song/architecture.md`, `state-machines.md`, `schema.sql`):

| Thành phần | Thư mục | Cổng chạy | Vai trò |
|---|---|---:|---|
| **Public API (`api`)** | `backend/src/main_api.py` | `8000` | API cho Khách (User) & Làng nghề (Provider), webhook thanh toán, check-in QR ES256, Passport, BXH tuần, upload ảnh và background scheduler (quét hold 15p, lifecycle suất tour, xử lý hoàn tiền). |
| **Admin API (`admin-api`)** | `backend/src/main_admin.py` | `8001` | Cổng quản trị tách biệt: IP allowlist, MFA TOTP bắt buộc, session đơn 30 phút, duyệt Provider/Tour, xác nhận thanh toán, hoàn tiền Dual-Approval, cấu hình hệ thống, Audit Hash Chain & **Analytics tích hợp**. |
| **Web User + Provider** | `frontend-web/` | `3000` | Ứng dụng Vite + React 19 cho Khách du lịch và Làng nghề, kết nối `api :8000`. |
| **Admin Dashboard (tách riêng)** | `frontend-admin/` | `3001` | Ứng dụng Vite + React 19 độc lập cho Content Manager & Super Admin (tích hợp Analyst), kết nối `admin-api :8001`. |

### Chốt phân quyền Super Admin tích hợp Analyst (Không tách role Analyst riêng)
- Bảng `roles` chỉ gồm **4 role chuẩn**: `customer`, `provider`, `content_manager`, `super_admin` (đã loại bỏ hoàn toàn role `analyst` riêng biệt).
- **`super_admin`** kế thừa toàn bộ quyền quản trị hệ thống, tài chính (xác nhận thanh toán, dry-run & dual-approval hoàn tiền, cấu hình `system_config`, xem & xác minh Audit Hash Chain) **và toàn bộ màn hình/API Analyst** (`/api/v1/admin/analytics/overview`, `/revenue`, `/crafts`, `/providers`, `/export.csv`, `/rankings`).
- **`content_manager`** chỉ truy cập kiểm duyệt Provider, kiểm duyệt Tour và khóa/mở khóa User (bị chặn `403 FORBIDDEN` với các thao tác tài chính, analytics, config, audit, xóa user và reset MFA).

---

## 2. Chi tiết 4 Lỗi Nghiêm trọng Đã Sửa

1. **Lỗi #1 — Khách tự xác nhận thanh toán & tự cấp QR:**
   - **Đã sửa ở Frontend (`frontend-web`):** Gỡ bỏ hoàn toàn hàm `confirmBookingPayment` khỏi `AppContext.tsx`, `TourDetailPage.tsx`, `JourneyPage.tsx`, `PassportPage.tsx` và `ProviderDashboardPage.tsx`. Khi đơn ở trạng thái `pending`, khách chỉ thấy đồng hồ đếm ngược giữ chỗ 15 phút và nút chuyển sang cổng thanh toán giả lập (`/dev/mock-pay`).
   - **Đã sửa ở Backend:** Chỉ có **2 con đường hợp lệ** xác nhận thanh toán: (a) Webhook thanh toán có chữ ký HMAC-SHA256 hợp lệ (`POST /api/v1/payments/webhook`), hoặc (b) **Super Admin** xác nhận thủ công qua `POST /api/v1/admin/bookings/{id}/confirm-payment` trên `admin-api :8001` (bắt buộc `X-MFA-Token` + ghi `audit_logs`).

2. **Lỗi #2 — Lỗ hổng phân quyền check-in & đóng dấu hoàn tất:**
   - **Đã sửa ở Backend (`booking/service.py`):** Cả `POST /api/v1/provider/checkin` và `POST /api/v1/provider/bookings/{id}/complete` đều bắt buộc `Depends(require_provider)` và kiểm tra sở hữu (`booking.provider_id == provider.id`, sai trả về `403 NOT_OWNER`).
   - **Check-in QR ký số & dùng 1 lần:** `getBooking` chỉ ký `checkin_token` bằng thuật toán **ES256 (ECDSA P-256)** khi đơn ở trạng thái `confirmed` (`Cache-Control: no-store`). Khi quét lại mã QR hoặc mã đã check-in, hệ thống trả về `409 TOKEN_REUSED`. Không thể hoàn tất (`complete`) nếu đơn chưa ở trạng thái `checked_in` (`409 BAD_STATE`).

3. **Lỗi #3 — Giữ chỗ 15 phút vĩnh viễn:**
   - **Đã sửa ở Backend (`scheduler/jobs.py` & `booking/service.py`):** Job `sweep_expired_holds` chạy định kỳ mỗi 30 giây (và có thể kích hoạt ngay qua `POST /api/v1/admin/jobs/run` trên Admin) để chuyển các đơn `pending` quá hạn `hold_expires_at` sang `expired` và hoàn trả chỗ về `tour_sessions.booked_count` một cách nguyên tử.
   - **Xử lý thanh toán trễ (Late Payment):** Nếu webhook thanh toán thành công đến sau khi hết hạn 15 phút, hệ thống không xác nhận đơn và không chiếm lại chỗ, mà giữ đơn ở `expired` và tự động tạo bản ghi `Refund(reason='late_payment', status='pending')` chờ Super Admin phê duyệt hoàn tiền.

4. **Lỗi #4 — Lỗi ngày cứng `2026-12-04` & lệch múi giờ UTC:**
   - **Đã sửa ở Backend & Frontend (`common/time_utils.py`, `workflow.ts`):** Toàn bộ thời gian lưu UTC trong DB, ngày/giờ suất học nhập theo giờ Việt Nam được parse chuẩn `+07:00` (`VN_TZ = timezone(timedelta(hours=7))`), mặc định hàm `canUserRescheduleOrCancel` dùng `new Date()` thực tế thay cho `'2026-12-04T10:00:00Z'`.
   - **Loại bỏ ngày cứng trong seed & UI:** Seed session tạo ngày động theo `get_vn_date_str(+1..+14)`, form mở slot của Provider mặc định ngày mai theo giờ Việt Nam.

---

## 3. Các Hạng mục từ `Review.md` Đã Triển khai

### Kiến trúc & Tiêu chuẩn Code
- **Tách 2 file khổng lồ:**
  - `ProviderDashboardPage.tsx` (1.935 dòng) được tách gọn thành 5 tab component độc lập trong `frontend-web/src/components/provider/` (`ProviderOverviewTab.tsx`, `ProviderBookingsTab.tsx`, `ProviderToursTab.tsx`, `ProviderStatementTab.tsx`, `ProviderReviewsTab.tsx`).
  - `AppContext.tsx` (877 dòng) được refactor sạch để gọi REST API (`src/api/client.ts`, `src/api/mappers.ts`) thay cho `localStorage` dataset.
- **Chống bán quá chỗ (Oversell) & Idempotency:** Sử dụng câu lệnh SQL cập nhật có điều kiện nguyên tử (`UPDATE tour_sessions SET booked_count = booked_count + :guests WHERE id = :id AND status = 'open' AND is_locked = 0 AND (capacity - booked_count) >= :guests`), kết hợp `Idempotency-Key` + `request_hash` (`422 IDEMPOTENCY_KEY_REUSED`), giới hạn tối đa 3 đơn chờ thanh toán đồng thời (D27 -> `429 RATE_LIMITED`).
- **Xóa bỏ lưu ảnh base64 trong `localStorage`:** Provider tải ảnh lên endpoint `POST /api/v1/uploads/images`, backend lưu tệp vào `backend/uploads/` và trả về URL `/uploads/<uuid>.<ext>`.
- **Mã đặt chỗ chống trùng:** Đổi sang `DSS-` + 6 ký tự ngẫu nhiên an toàn (`secrets.choice`) kiểm tra trùng lặp và ràng buộc `UNIQUE` trong DB.
- **Dọn dẹp `package.json` & `.gitignore`:** Gỡ bỏ các thư viện thừa (`@google/genai`, `express`, `@types/express`, `dotenv`, `motion`, xung đột `esbuild`), bổ sung script `npm test`, loại bỏ `.aistudio/` khỏi dự án và thêm vào `.gitignore`.
- **Xóa doanh thu ảo tháng 7–11:** Biểu đồ doanh thu ở cả Provider Dashboard và Admin Analytics đều tổng hợp trực tiếp từ các đơn đã thanh toán trong DB.

### Tuân thủ PRD & Bảo mật
- **Đủ 8 trạng thái đơn:** `pending`, `confirmed`, `checked_in`, `completed`, `cancelled`, `expired`, `no_show`, `refunded` + trạng thái thanh toán suy dẫn `payment_status` (`unpaid`, `paid`, `refund_pending`, `refunded`).
- **Hoàn tiền theo bậc PRD:** `≥ 48h` hoàn 100%, `24–48h` hoàn 50%, `< 24h` hoàn 0% (cấu hình trong bảng `refund_policies`).
- **Quy trình Hoàn tiền Dry-Run & Dual-Approval:** Hoàn tiền vượt ngưỡng `refund_large_threshold_vnd` (mặc định `1.000.000 đ`, hoặc fail-closed nếu chưa cấu hình) bắt buộc chạy `dry-run` (ký HMAC `preview_token`) và cần **2 Super Admin khác nhau** phê duyệt (`SAME_APPROVER` chặn tự duyệt 2 lần).
- **Cấu hình động (`system_config`):** Tỷ lệ chiết khấu mặc định (`default_commission_rate = 10%`), thời gian giữ chỗ (`15` phút), ngưỡng hoàn tiền lớn lưu trong `system_config` có đánh số phiên bản.
- **Mã QR thật quét được:** `QrCodeSvg` sử dụng thư viện `qrcode` dựng ma trận chuẩn ISO/IEC 18004 từ token ký số ES256.
- **Bảo mật mật khẩu & CCCD:** Băm mật khẩu bằng `bcrypt`, xóa `src/data/seed.ts` chứa mật khẩu plaintext khỏi frontend, gỡ bỏ tra cứu hộ chiếu theo CCCD trong `localStorage`. Hộ chiếu chỉ cấp 1 con dấu (`UNIQUE(booking_id)`) cho chính chủ đơn khi tour hoàn tất (không cho tặng dấu qua SĐT bất kỳ).
- **Bảng xếp hạng tuần & Chống gian lận:** Tính đúng công thức PRD (`0.4 * Social + 0.6 * Experience`), Provider mới khởi tạo ở trạng thái `pending` với điểm `0/0` (bỏ cấp mặc định 85/88), có cờ `anti_cheat_flags`.
- **Hoàn thiện UX & Validation:** Thêm trang `NotFoundPage` (404), `RoleGuard` bảo vệ route, báo lỗi rõ ràng khi nhập giá tour `<= 0` (bỏ tự gán `200.000`), và kích hoạt mã ưu đãi `DISAN10` / `DISAN15` trừ tiền thật theo số dấu trong Hộ chiếu Di sản.
- **Audit Log WORM + Hash Chain:** Bảng `audit_logs` khóa `UPDATE`/`DELETE` bằng trigger DB và nối chuỗi SHA-256 (`prev_hash` → `hash`), kiểm tra toàn vẹn qua `POST /api/v1/admin/audit-logs/verify-chain`.

---

## 4. Danh sách Tất cả Công cụ & Thư viện Cần Cài đặt

### 4.1. Công cụ Hệ thống (System Runtimes)
| Công cụ | Phiên bản yêu cầu / Đã kiểm thử | Mục đích |
|---|---|---|
| **Python** | `3.11+` (đã kiểm thử trên `3.13.14`) | Chạy Backend FastAPI, SQLAlchemy, scheduler và `pytest` |
| **Node.js & npm** | `Node 20+ / npm 10+` (đã kiểm thử `Node v26.12.1`, `npm 11.20.0`) | Chạy `frontend-web` và `frontend-admin` (Vite + TypeScript) |
| **Docker & Docker Compose** *(Tùy chọn)* | `Docker 24+` | Chỉ cần nếu muốn chạy PostgreSQL 15, Redis 7, RabbitMQ, MinIO theo `docker-compose.yml` (demo mặc định dùng SQLite có sẵn, không cần Docker) |

### 4.2. Thư viện Backend Python (`backend/requirements.txt`)
Cài đặt trong virtualenv `backend\.venv`:
- `fastapi>=0.115.0` (đã cài `0.165.1`) — Web framework cho `api` và `admin-api`
- `uvicorn[standard]>=0.32.0` (đã cài `0.55.0`) — ASGI server
- `sqlalchemy>=2.0.36` (đã cài `2.1.10`) — ORM & atomic conditional SQL updates
- `pydantic>=2.9.0` (đã cài `2.14.4`) & `pydantic-settings>=2.6.0` (đã cài `2.16.4`) — Schema validation & cấu hình `.env`
- `email-validator>=2.2.0` (đã cài `2.4.0`) — Kiểm tra định dạng email
- `bcrypt>=4.2.0` (đã cài `5.1.0`) — Băm mật khẩu an toàn
- `PyJWT>=2.9.0` (đã cài `2.15.1`) — Ký & xác thực JWT (HS256 cho session, ES256 cho mã QR check-in)
- `cryptography>=43.0.0` (đã cài `51.0.1`) — Sinh cặp khóa ECDSA P-256 (ES256)
- `pyotp>=2.9.0` (đã cài `2.12.4`) — Sinh & xác thực mã MFA TOTP 6 chữ số cho Admin
- `python-multipart>=0.0.12` (đã cài `0.0.34`) — Upload tệp ảnh tour
- `httpx>=0.27.0` (đã cài `0.29.0`) — Client phục vụ kiểm thử API
- `pytest>=8.3.0` (đã cài `9.2.0`) — Bộ kiểm thử tự động backend

### 4.3. Thư viện Frontend Web (`frontend-web/package.json`)
- **Dependencies:** `react@^19.0.0`, `react-dom@^19.0.0`, `lucide-react@^0.475.0`, `qrcode@^1.5.4`
- **DevDependencies:** `vite@^6.2.0`, `@vitejs/plugin-react@^4.3.4`, `tailwindcss@^4.0.14`, `@tailwindcss/vite@^4.0.14`, `typescript@^5.7.3`, `@types/node@^22.14.0`, `@types/qrcode@^1.5.5`, `@types/react@^19.0.10`, `@types/react-dom@^19.0.4`, `tsx@^4.19.3`

### 4.4. Thư viện Frontend Admin (`frontend-admin/package.json`)
- **Dependencies:** `react@^19.0.0`, `react-dom@^19.0.0`, `lucide-react@^0.475.0`
- **DevDependencies:** `vite@^6.2.0`, `@vitejs/plugin-react@^4.3.4`, `tailwindcss@^4.0.14`, `@tailwindcss/vite@^4.0.14`, `typescript@^5.7.3`, `@types/node@^22.14.0`, `@types/react@^19.0.10`, `@types/react-dom@^19.0.4`

---

## 5. Hướng dẫn Cài đặt & Chạy Demo Sản phẩm

### Bước 1: Cài đặt & Khởi tạo Backend
Mở PowerShell tại `<repo>\di-san-song\backend`:
```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m src.seed
```

### Bước 2: Chạy 2 tiến trình Backend (2 cửa sổ terminal riêng)
**Terminal 1 — Public API (cổng 8000):**
```powershell
cd <repo>\di-san-song\backend
.\.venv\Scripts\python.exe -m uvicorn src.main_api:app --host 127.0.0.1 --port 8000 --reload
```

**Terminal 2 — Admin API (cổng 8001):**
```powershell
cd <repo>\di-san-song\backend
.\.venv\Scripts\python.exe -m uvicorn src.main_admin:app --host 127.0.0.1 --port 8001 --reload
```

### Bước 3: Chạy Frontend User + Provider (cổng 3000)
**Terminal 3:**
```powershell
cd <repo>\di-san-song\frontend-web
npm install
npm run dev
```
Truy cập: **http://localhost:3000**

### Bước 4: Chạy Frontend Admin tách riêng (cổng 3001)
**Terminal 4:**
```powershell
cd <repo>\di-san-song\frontend-admin
npm install
npm run dev
```
Truy cập: **http://localhost:3001**

*(Tùy chọn hạ tầng Docker: chạy `docker compose up -d` tại thư mục gốc nếu muốn khởi động PostgreSQL 15, Redis 7, RabbitMQ, MinIO.)*

---

## 6. Tài khoản Demo Đã Khởi tạo

> **Chỉ dùng cho môi trường local/dev.** Mật khẩu và TOTP secret của các tài khoản demo nằm trong `backend/src/seed.py` (không ghi lại ở đây). **Không bao giờ** chạy `python -m src.seed` lên DB công khai hay lâu dài; dùng `python -m src.cli bootstrap` để tạo super_admin thật (xem Mục 8, bước 1).

| Vai trò | Tài khoản / SĐT / Email | Ghi chú |
|---|---|---|
| **Khách hàng 1 (User)** | `0901234567` (`minhanh@example.vn`) | Đã có 3 dấu (3 nghề) → Mở khóa sẵn mã `DISAN10` |
| **Khách hàng 2 (User)** | `0977112233` (`thuha@example.vn`) | Có 1 đơn đang chờ thanh toán (`DSS-831044`) |
| **Provider 1 (Đã duyệt)** | `0987654321` (`xuonggomhung@example.vn`) | Xưởng gốm Hùng — Bát Tràng |
| **Provider 2 (Đã duyệt)** | `0912345678` (`vanphuc@example.vn`) | Khung cửi Vạn Phúc |
| **Provider 3 (Chờ duyệt)** | `0955112233` (`denlonghoian@example.vn`) | Xưởng Đèn Lồng Phố Cổ — trạng thái `pending` để Admin duyệt |
| **Super Admin 1 (kiêm Analyst)** | `superadmin1@disansong.vn` | Có nút lấy TOTP Dev trên UI (chỉ khi `APP_ENV` ≠ `production`) |
| **Super Admin 2 (kiêm Analyst)** | `superadmin2@disansong.vn` | Dùng duyệt bước 2/2 Dual-Approval |
| **Content Manager** | `content@disansong.vn` | Chỉ kiểm duyệt Provider/Tour, khóa/mở khóa User |

---

## 7. Kết quả Kiểm thử Đã Chạy & Xác nhận

1. **Backend `pytest -q`:** **79/79 PASSED** tại đợt kiểm chứng 2026-12-12 (75 test cũ + 4 test deploy serverless mới; bản báo cáo 2026-12-05 ghi 11/11 tại thời điểm đó). Phạm vi bao phủ: sửa 4 lỗi nghiêm trọng, chống oversell, idempotency, webhook signature, single admin session, dual-approval refund, audit hash chain + trigger chống sửa/xóa, phân quyền 4 role không có `analyst` riêng, cấu hình serverless fail-closed và endpoint jobs.
2. **`frontend-web`** *(số liệu dưới đây là của đợt 2026-12-05; đợt 2026-12-12 chưa chạy lại được lint/test/build frontend vì môi trường không cho thực thi binary từ `node_modules` — đợt này không sửa source frontend, chỉ thêm `vercel.json`)*:
   - `npm test` (unit test `business.test.ts`): **5/5 PASSED**.
   - `npm run lint` (`tsc --noEmit`): **0 errors**.
   - `npm run build` (`vite build`): **Thành công**.
3. **`frontend-admin`:**
   - `npm run lint` (`tsc --noEmit`): **0 errors**.
   - `npm run build` (`vite build`): **Thành công**.
4. **Live HTTP Smoke Test (`api :8000` & `admin-api :8001`):** Cả 2 tiến trình khởi chạy ổn định, trả về HTTP 200 cho `/health`, `/api/v1/tours`, `/api/v1/admin/login` (kèm TOTP), `/api/v1/admin/analytics/overview` và `/api/v1/admin/audit-logs/verify-chain`.

---

## 8. Deploy Vercel (Web + API) + Neon Postgres + Admin local

Hai Vercel projects từ một repo, Admin chỉ chạy trên máy của bạn.

1. **Neon:** tạo project, lấy **direct** connection string. Khởi tạo dữ liệu một lần từ máy bạn:
   `DATABASE_URL="<neon direct url>" APP_ENV=dev python -m src.seed` (dữ liệu demo, mật khẩu công khai — chỉ dùng cho branch/demo) hoặc sạch hơn `python -m src.cli bootstrap ...` ở `APP_ENV=staging` (tạo super_admin đầu tiên, không dữ liệu demo).
2. **API project** (Root Directory `backend`, entrypoint `backend/api/index.py`): đặt env `SERVERLESS=true`, `APP_ENV=staging`, `DATABASE_URL` = chuỗi Neon **pooled** (host chứa `-pooler`), 4 secret riêng ≥32 ký tự (`JWT_SECRET_KEY`, `ADMIN_JWT_SECRET_KEY`, `REFUND_PREVIEW_SECRET`, `MOCK_GATEWAY_SECRET`), `CHECKIN_SIGNING_PRIVATE_KEY_PEM`, `JOBS_SECRET`, `PUBLIC_WEB_URL` = URL Web project, `BLOB_READ_WRITE_TOKEN` (tự sinh khi gắn Blob store vào API project).
3. **Web project** (Root Directory `frontend-web`): sửa domain API thật vào hai rewrite đầu trong `frontend-web/vercel.json` thay `REPLACE-WITH-API-PROJECT-DOMAIN.vercel.app` để browser cùng origin (không cần CORS).
4. **Scheduler:** Vercel Hobby cron tối đa 1 lần/ngày, nên ping `POST https://<api-domain>/internal/run-jobs` kèm header `X-Jobs-Secret: <JOBS_SECRET>` mỗi 1–5 phút từ một pinger ngoài (cron-job.org, GitHub Actions schedule…). Chưa ping thì hold hết hạn không được nhả, refund/thông báo không xử lý.
5. **Admin (chỉ máy bạn):** `backend/.env` dùng cùng `DATABASE_URL`, `APP_ENV=staging` và cùng secrets/PEM như API project; chạy `uvicorn src.main_admin:app --port 8001` và `frontend-admin` ở cổng 3001.

---

## 9. Đợt chuẩn bị deploy serverless (2026-12-12): Đã làm gì & Kết quả

Trước đợt này, quy trình deploy ở Mục 8 mô tả một trạng thái **chưa tồn tại trong code** (deploy ngay sẽ lỗi). Đợt công việc này bổ sung phần code/cấu hình còn thiếu, giữ nguyên kiến trúc 2 Vercel projects + Neon pooled + Admin local + pinger scheduler.

### 9.1 Những gì đã làm

| # | Hạng mục | File thay đổi |
|---|---|---|
| 1 | Cấu hình serverless vào `Settings`: thêm `SERVERLESS`, `JOBS_SECRET`, `BLOB_READ_WRITE_TOKEN`; ở staging/production bật SERVERLESS mà `JOBS_SECRET` < 32 ký tự thì khởi động fail (fail-closed như các secret khác) | `backend/src/common/config.py` |
| 2 | Tắt các cơ chế chỉ hợp lệ khi chạy lâu dài khi `SERVERLESS=true`: vòng lặp scheduler trong tiến trình, `init_db()` + seed tự động khi cold start, thư mục/mount `/uploads` bằng đĩa | `backend/src/main_api.py` |
| 3 | Thêm endpoint `POST /internal/run-jobs` cho pinger bên ngoài: chưa cấu hình `JOBS_SECRET` → **503**, sai/thiếu header `X-Jobs-Secret` → **401**, đúng → chạy `run_all_jobs` (tái sử dụng nguyên logic scheduler cũ); khóa advisory theo giao dịch trên Postgres chống pinger chồng nhau; lỗi scheduler được log thay vì nuốt im lặng | `backend/src/main_api.py` (dùng lại `backend/src/scheduler/jobs.py`) |
| 4 | Postgres thật: thêm driver `psycopg[binary]`; engine tự nhận URL Neon dạng `postgresql://`/`postgres://` và ép dialect psycopg3; `pool_pre_ping` + `pool_recycle=300` + pool nhỏ cho kết nối pooled qua PgBouncer; cài trigger append-only DB-level cho `audit_logs` trên PostgreSQL (trước đây chỉ có trên SQLite) | `backend/requirements.txt`, `backend/src/common/db.py` |
| 5 | Upload ảnh khi serverless lưu qua Vercel Blob REST API (dùng `httpx` đã có sẵn, token từ `BLOB_READ_WRITE_TOKEN`, trả URL tuyệt đối); chạy local không đổi (vẫn ghi đĩa `UPLOADS_DIR`) | `backend/src/tour/router.py` |
| 6 | File deploy còn thiếu: entrypoint Python cho Vercel, cấu hình hàm API (`maxDuration: 60`, rewrite mọi đường dẫn vào hàm), và rewrite same-origin cho Web (`/api`, `/uploads` → API project, còn lại → SPA fallback `/index.html`) | `backend/api/index.py`, `backend/vercel.json`, `frontend-web/vercel.json` |
| 7 | Test tự động mới cho cấu hình serverless + endpoint jobs (503/401/200) | `backend/tests/test_serverless_deploy.py` |
| 8 | Đồng bộ tài liệu: `.env.example` thêm khối biến serverless; REPORT.md sửa đường dẫn máy cũ, cập nhật số liệu test, thêm Mục 8–10 | `backend/.env.example`, `REPORT.md` |

### 9.2 Kết quả đạt được (đã kiểm chứng)

- **Backend: 79/79 test passed** (`pytest -q`, gồm 4 test mới ở mục 7) — không regression so với 75 test trước đợt.
- **Config fail-closed hoạt động:** test xác nhận `APP_ENV=staging` + `SERVERLESS=true` thiếu `JOBS_SECRET` bị từ chối; `/internal/run-jobs` trả đúng 503 khi chưa cấu hình, 401 khi sai secret, 200 khi đúng.
- **Entrypoint Vercel import sạch:** `import api.index` từ `backend/` thành công; cả hai file `vercel.json` hợp lệ cú pháp.
- **/health** có thêm trường `serverless` để xác nhận nhanh môi trường đang chạy.

### 9.3 Chưa kiểm chứng được trong đợt này (giới hạn đã biết)

- `vercel build`/deploy thật và Neon thật: chưa có tài khoản/token Vercel–Neon trong môi trường làm việc.
- Upload Blob thật: đường REST của Vercel Blob chưa được thử với token thật — cần smoke test sau khi gắn Blob store (Mục 10, bước D3).
- `psycopg` mới khai báo trong `requirements.txt`, chưa cài vào `.venv` local (chỉ cần khi chạy với Postgres thật).
- Lint/test/build frontend chưa chạy lại (xem ghi chú ở Mục 7); đợt này không sửa source frontend nên rủi ro thấp, nhưng cần chạy lại trước khi deploy.

---

## 10. Bước tiếp theo để deploy thành một website hoàn chỉnh

### Giai đoạn A — Tạo tài khoản & hạ tầng (làm một lần bằng tay)

- [ ] A1. Tạo Neon project; lưu cả **direct** connection string (cho seed) và **pooled** string (host chứa `-pooler`, cho runtime).
- [ ] A2. Tạo tài khoản Vercel; tạo **2 projects cùng repo**: API (Root Directory `backend`) và Web (Root Directory `frontend-web`).
- [ ] A3. Gắn Blob store vào API project để nhận `BLOB_READ_WRITE_TOKEN`.

### Giai đoạn B — Cấu hình biến môi trường

- [ ] B1. API project: `SERVERLESS=true`, `APP_ENV=staging`, `DATABASE_URL` = pooled string, 4 secret riêng ≥32 ký tự (`JWT_SECRET_KEY`, `ADMIN_JWT_SECRET_KEY`, `REFUND_PREVIEW_SECRET`, `MOCK_GATEWAY_SECRET`), `JOBS_SECRET`, `CHECKIN_SIGNING_PRIVATE_KEY_PEM` (khóa EC P-256 PKCS8 — sinh một lần và giữ cố định, đổi khóa sẽ làm mất hiệu lực QR/token đã phát), `PUBLIC_WEB_URL` = URL của Web project.
- [ ] B2. `backend/.env` trên máy bạn (cho Admin local): cùng `APP_ENV=staging`, cùng toàn bộ secret/PEM như trên; `DATABASE_URL` có thể dùng pooled string.
- [ ] B3. Lấy domain thật của API project, thay `REPLACE-WITH-API-PROJECT-DOMAIN.vercel.app` trong `frontend-web/vercel.json` (2 rewrite đầu).

### Giai đoạn C — Khởi tạo dữ liệu

- [ ] C1. Từ máy bạn, bằng **direct** URL: demo công khai → `DATABASE_URL="<direct>" APP_ENV=dev python -m src.seed`; dữ liệu thật → `APP_ENV=staging python -m src.cli bootstrap ...` (tạo super_admin đầu tiên). Không seed tài khoản demo lên DB sẽ mở công khai lâu dài.
- [ ] C2. Cài dependency mới trong venv local khi cần test với Postgres: `pip install -r requirements.txt` (để có `psycopg`).

### Giai đoạn D — Deploy & kích hoạt

- [ ] D1. Deploy API project trước; kiểm tra `GET https://<api-domain>/health` trả `serverless: true`.
- [ ] D2. Deploy Web project; mở URL Web, kiểm tra đăng nhập và danh sách tour tải được (đi qua rewrite same-origin, không lỗi CORS).
- [ ] D3. Provider đăng nhập thử và tải ảnh tour: xác nhận ảnh hiển thị từ URL Blob (kiểm chứng đường REST đã ghi ở Mục 9.3).
- [ ] D4. Tạo pinger (cron-job.org / GitHub Actions schedule / Cloudflare Worker cron): `POST https://<api-domain>/internal/run-jobs`, header `X-Jobs-Secret: <JOBS_SECRET>`, mỗi 1–5 phút. Thử ping một lần và xem response.
- [ ] D5. Chạy Admin local (`uvicorn src.main_admin:app --port 8001` + `frontend-admin` cổng 3001), đăng nhập MFA, duyệt thử một provider/tour.

### Giai đoạn E — Smoke test đầu-cuối trên bản deploy

- [ ] E1. Khách: đăng ký → đặt tour (giữ chỗ 15 phút) → mock-pay → nhận QR → Provider check-in → hoàn tất → đóng dấu Passport.
- [ ] E2. Để một đơn `pending` quá 15 phút, ping `/internal/run-jobs`, xác nhận đơn chuyển `expired` và chỗ được nhả; thanh toán trễ tạo refund `late_payment` chờ duyệt.
- [ ] E3. Refresh trực tiếp các URL sâu (`/tours/<id>`, `/passport`) không bị 404 (SPA fallback).

### Giai đoạn F — Hoàn thiện để thành website production thật (sau demo công khai)

- [ ] F1. **Thanh toán thật:** tích hợp MoMo/ZaloPay/VNPay — hiện chỉ có mock; `APP_ENV=production` đã chủ động cấm mock.
- [ ] F2. **Tên miền riêng** cho Web (và API nếu muốn), cập nhật `PUBLIC_WEB_URL` + rewrite trong `frontend-web/vercel.json`.
- [ ] F3. **Giám sát jobs:** cảnh báo khi pinger chết (hold không nhả/refund không xử lý) — tối thiểu theo dõi log/response của `/internal/run-jobs`.
- [ ] F4. **Xoay secret** đã từng xuất hiện trong tài liệu/log; bật xác thực mạnh cho tài khoản Neon/Vercel; cân nhắc IP allowlist của Neon.
- [ ] F5. **Migration schema** (Alembic): hiện `create_all` không sửa được bảng khi đổi cấu trúc.
- [ ] F6. **CI** chạy test/lint/build mỗi lần push; chạy lại lint/test/build frontend (phần chưa kiểm chứng ở Mục 9.3).
- [ ] F7. Sao lưu Neon định kỳ; kiểm tra giới hạn gói (Hobby: thời gian hàm, cron) trước khi nâng cấp.

**Định nghĩa "hoàn chỉnh" theo từng mức:** hoàn thành Giai đoạn A–E là có **website demo công khai chạy thật** (mock payment). Muốn nhận tiền thật phải thêm F1 và đổi `APP_ENV=production`.

---

## 11. Đợt bổ sung 2026-12-13: Postgres thật, secret, smoke test, CI

### 11.1 Đã làm & kết quả (đã chạy thật)

| # | Hạng mục | Kết quả |
|---|---|---|
| 1 | **Test trên Postgres 16 thật** (UTF8): `TEST_DATABASE_URL=postgresql://... python -m pytest -q` | **85 passed** (SQLite: 82 passed, 3 skipped vì là test chỉ dành cho Postgres). Thêm `tests/test_postgres_only.py` (advisory lock `/internal/run-jobs` trả `skipped` khi có run khác đang giữ khóa; trigger `audit_logs` chặn UPDATE/DELETE). Không đặt biến → vẫn chạy SQLite như cũ. |
| 2 | **Dọn secret khỏi REPORT** | Mục 6 không còn mật khẩu/TOTP secret (chúng chỉ nằm trong `backend/src/seed.py`, chỉ dùng dev). |
| 3 | **Sinh secret:** `cd backend && python -m src.gen_secrets` | Ghi `backend/.secrets/secrets.env` (quyền 600, đã thêm vào `.gitignore`), không in giá trị ra màn hình, từ chối ghi đè. Gồm 4 secret + `JOBS_SECRET` (64 ký tự, đều khác nhau) + khóa EC P-256. Dùng **cùng giá trị** cho Vercel API project và `backend/.env` của Admin. `Settings` nay tự đổi `\n` (chữ) thành xuống dòng thật trong PEM nên dán PEM một dòng vào env UI vẫn chạy (có test). |
| 4 | **Smoke test E1–E3:** `backend/scripts/smoke_e2e.py` | Đã chạy với API ở `APP_ENV=staging` + `SERVERLESS=true` + Postgres + secret sinh tự động: **E1 + E2 pass toàn bộ** (đặt chỗ, idempotency, webhook ký sai bị chặn, QR ký số, check-in, QR dùng lại bị 409, hoàn tất, dấu Passport, hold hết hạn qua `/internal/run-jobs`, thanh toán trễ → `refund_pending`). **E3** (`--web`, rewrite SPA/`/api` của Vercel) chỉ kiểm chứng được sau khi deploy. |
| 5 | **CI + pinger** (`.github/workflows/`) | `ci.yml`: pytest trên SQLite và Postgres, lint/test/build cho 2 frontend (frontend đã chạy lại cục bộ: lint 0 lỗi, build OK, test 5/5). `run-jobs.yml`: ping `/internal/run-jobs` mỗi 5 phút (cần repo secrets `API_URL`, `JOBS_SECRET`; workflow chưa chạy thật vì repo chưa lên GitHub). |

Cách chạy smoke test: `API_URL=... MOCK_GATEWAY_SECRET=... JOBS_SECRET=... PROVIDER_PHONE=... PROVIDER_PASSWORD=... TOUR_ID=<tour đã duyệt của provider đó> python scripts/smoke_e2e.py --wait-hold [--web https://<web>]`. Script tạo dữ liệu thật (1 khách, 2 suất, 2 đơn) nên chỉ chạy trên dữ liệu demo/staging. Thời gian chờ thực tế: ~2 phút (suất bắt đầu sau 2 phút) + phần còn lại của hold 15 phút nếu chưa đổi cấu hình.

### 11.2 Lỗi tìm thấy khi chạy thật và đã sửa

**Webhook giả chữ ký chặn webhook thật** (`backend/src/booking/service.py`): webhook sai chữ ký vẫn ghi bản ghi cùng khóa dedupe `(gateway, transaction_code, event_type)`; webhook hợp lệ đến sau bị coi là `duplicate` nên đơn không bao giờ được xác nhận (gateway retry cũng bị bỏ qua → khách trả tiền mà không có đơn, không có refund). Thêm trường `transaction_code`/`event_type` dài quá cột trên Postgres còn gây lỗi 500 thay vì 401 (SQLite không kiểm tra độ dài nên test cũ không thấy). Đã sửa (bản ghi từ chối dùng khóa riêng `REJECTED-<uuid>`, payload gốc vẫn giữ để điều tra) + `tests/test_webhook_poisoning.py` (đã xác nhận fail trước khi sửa, pass sau khi sửa, trên cả SQLite và Postgres).

### 11.3 Cần bạn quyết định trước khi deploy (chưa sửa)

**Thanh toán mock không hoàn tất được trên `APP_ENV=staging`.** Router `/api/v1/dev/mock-gateway/*` chỉ được gắn khi `APP_ENV == "dev"` (`main_api.py`), nhưng trang `/dev/mock-pay` của frontend gọi chính các route này, nên trên bản deploy staging khách bấm "thanh toán" sẽ nhận 404. Smoke test không bị ảnh hưởng vì nó đi đường hợp lệ (webhook ký HMAC). Hai hướng:
- (a) Gắn router mock cho `staging` — demo công khai chạy được, **nhưng bất kỳ ai biết `order_ref` đều đánh dấu đơn đã trả tiền được (route không cần đăng nhập)**; chỉ chấp nhận được nếu bạn coi đây là demo không có tiền thật và không có dữ liệu thật.
- (b) Giữ nguyên, demo công khai không có nút thanh toán (chỉ Super Admin xác nhận tay qua `confirm-payment`).

### 11.4 Còn lại / chưa kiểm chứng

Vercel/Neon thật, upload Vercel Blob thật (D3), E3 trên bản deploy, workflow GitHub chưa chạy thật, F1 (thanh toán thật), F5 (Alembic), F7 (sao lưu). Lưu ý nhỏ: `AdminLoginPage.tsx` điền sẵn mật khẩu demo của Super Admin vào ô đăng nhập (vô hại nếu không seed demo lên DB công khai, nhưng nên bỏ trước khi public).
