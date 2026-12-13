import React from 'react';
import { Compass } from 'lucide-react';

export function NotFoundPage({ onNavigate }: { onNavigate: (to: string) => void }) {
  return (
    <div className="max-w-xl mx-auto px-4 sm:px-6 py-20 text-center">
      <div className="w-14 h-14 mx-auto rounded-2xl bg-[#F9EBE4] text-[#AD421E] flex items-center justify-center">
        <Compass className="w-7 h-7" />
      </div>
      <p className="mt-4 font-mono text-xs font-semibold tracking-widest text-[#AD421E] uppercase">
        Lỗi 404
      </p>
      <h1 className="mt-2 font-display font-bold text-3xl text-[#2C221A]">
        Không tìm thấy trang bạn yêu cầu
      </h1>
      <p className="mt-3 text-sm text-[#6C5E52] leading-relaxed">
        Đường dẫn có thể đã thay đổi hoặc bạn không có quyền truy cập vào khu vực này.
      </p>
      <div className="mt-6 flex items-center justify-center gap-3">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="px-5 py-2.5 rounded-lg bg-[#AD421E] hover:bg-[#913415] text-[#FFFDF8] text-sm font-medium cursor-pointer"
        >
          Về trang chủ
        </button>
        <button
          type="button"
          onClick={() => onNavigate('/tours')}
          className="px-5 py-2.5 rounded-lg border border-[#DDD1BE] bg-[#FFFDF8] text-[#2C221A] text-sm font-medium cursor-pointer"
        >
          Khám phá trải nghiệm
        </button>
      </div>
    </div>
  );
}
