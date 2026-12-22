# Di Sản Sống — Frontend Web (Customer & Provider)

Ứng dụng web công khai cho du khách khám phá làng nghề, đặt suất trải nghiệm, nhận mã QR check-in ES256, tích lũy Hộ chiếu Di sản và bảng điều khiển vận hành cho Làng nghề (Provider).

## Yêu cầu

- Node.js >= 20
- Backend Public API chạy tại `http://127.0.0.1:8000` (`uvicorn src.main_api:app --port 8000`)

## Lệnh phát triển

```bash
npm install
npm run dev      # Chạy tại http://localhost:3000 (proxy /api & /uploads -> :8000)
npm run lint     # Kiểm tra kiểu TypeScript (tsc --noEmit)
npm test         # Chạy bộ unit test nghiệp vụ & API client
npm run build    # Build production ra dist/
```

## Triển khai Vercel

- Đặt **Root Directory** là `frontend-web`.
- Các yêu cầu `/api/*` và `/uploads/*` được rewrite qua [vercel.json](./vercel.json) tới dự án Backend API (cập nhật domain đích trong `vercel.json` nếu đổi tên miền backend).
- Không cần cấu hình khóa bí mật trên client.

