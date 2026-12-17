import React from 'react';
import { QrCode, ShieldCheck, Stamp, Timer } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { getBrandIdentityForRole } from '../utils/workflow';
import { BrandSealIcon } from './HeritageVisuals';

export function SiteFooter({ onNavigate }: { onNavigate: (to: string) => void }) {
  const { currentUser, currentProvider } = useApp();
  const isVisitor = currentUser?.role === 'customer';
  const isProvider = currentUser?.role === 'provider';
  const brand = getBrandIdentityForRole(currentUser?.role);

  const featuredCrafts = ['Gốm', 'Dệt', 'Nón lá', 'Tò he', 'Sơn mài', 'Mây tre đan'];

  return (
    <footer className="border-t border-border-warm bg-cream mt-20">
      {/* Top Heritage Assurance Ribbon */}
      <div className="border-b border-border-warm/80 bg-surface/60">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 grid grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          {[
            { icon: Timer, title: 'Giữ chỗ nguyên tử 15 phút', sub: 'Chống bán quá chỗ tự động' },
            { icon: ShieldCheck, title: 'Thanh toán đối soát chuẩn', sub: 'Webhook HMAC-SHA256' },
            { icon: QrCode, title: 'Vé QR ký số ES256', sub: 'Xác thực 1 lần tại xưởng' },
            { icon: Stamp, title: 'Ấn triện Hộ chiếu Di sản', sub: 'Mở khóa ưu đãi DISAN10/15' },
          ].map(({ icon: Icon, title, sub }) => (
            <div key={title} className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-lg bg-accent-soft text-accent flex items-center justify-center shrink-0">
                <Icon className="w-4 h-4" aria-hidden="true" />
              </span>
              <div className="min-w-0 leading-tight">
                <p className="font-semibold text-ink truncate">{title}</p>
                <p className="text-[11px] text-ink-muted truncate mt-0.5">{sub}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Main Editorial Colophon */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 grid grid-cols-1 md:grid-cols-12 gap-10">
        <div className="md:col-span-5">
          <div className="flex items-center gap-3">
            <span
              className="w-9 h-9 rounded-xl bg-gradient-to-br from-accent to-accent-hover text-white flex items-center justify-center shrink-0 shadow-xs"
              aria-hidden="true"
            >
              <BrandSealIcon className="w-4 h-4" />
            </span>
            <div className="flex flex-col leading-none">
              <span className="font-display font-bold text-lg text-ink">
                {brand.title}
              </span>
              <span
                className={`text-[11px] font-medium mt-1 ${
                  isProvider ? 'text-accent font-semibold' : 'text-ink-muted'
                }`}
              >
                {brand.subtitle}
              </span>
            </div>
          </div>
          <p className="mt-4 text-sm text-ink-muted leading-relaxed max-w-md">
            {isProvider
              ? 'Không gian vận hành số dành riêng cho nghệ nhân & làng nghề truyền thống: chủ động lịch mở xưởng, quét QR điểm danh tại chỗ, theo dõi tiến độ nung/sơn thành phẩm và sao kê minh bạch.'
              : 'Nền tảng kết nối du khách trực tiếp với các nghệ nhân làng nghề Việt Nam. Tự tay nhào đất, dệt tơ, chằm nón và lưu giữ hành trình văn hóa qua từng con dấu Hộ chiếu Di sản.'}
          </p>
        </div>

        <div className="md:col-span-2">
          <h3 className="text-xs font-bold tracking-[0.12em] uppercase text-ink mb-3.5">
            Hành trình
          </h3>
          <ul className="space-y-2.5 text-sm text-ink-muted">
            {!isProvider && (
              <li>
                <a
                  href="/tours"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/tours');
                  }}
                  className="hover:text-accent transition-colors"
                >
                  Khám phá trải nghiệm
                </a>
              </li>
            )}
            <li>
              <a
                href="/leaderboard"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('/leaderboard');
                }}
                className="hover:text-accent transition-colors"
              >
                Bảng xếp hạng tuần
              </a>
            </li>
            {isProvider && currentProvider && (
              <li>
                <a
                  href={`/providers/${currentProvider.id}`}
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate(`/providers/${currentProvider.id}`);
                  }}
                  className="hover:text-accent transition-colors"
                >
                  Hồ sơ xưởng công khai
                </a>
              </li>
            )}
            {isVisitor && (
              <>
                <li>
                  <a
                    href="/journey"
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate('/journey');
                    }}
                    className="hover:text-accent transition-colors"
                  >
                    Đơn đặt & Vé QR
                  </a>
                </li>
                <li>
                  <a
                    href="/passport"
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate('/passport');
                    }}
                    className="hover:text-accent transition-colors"
                  >
                    Hộ chiếu Di sản
                  </a>
                </li>
              </>
            )}
          </ul>
        </div>

        <div className="md:col-span-3">
          <h3 className="text-xs font-bold tracking-[0.12em] uppercase text-ink mb-3.5">
            Nghề thủ công tiêu biểu
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {featuredCrafts.map((craft) => (
              <button
                key={craft}
                type="button"
                onClick={() =>
                  onNavigate(
                    isProvider
                      ? '/leaderboard'
                      : `/tours?craft=${encodeURIComponent(craft)}`
                  )
                }
                className="px-2.5 py-1 rounded-lg border border-border-warm bg-surface hover:border-accent hover:text-accent text-xs text-ink-muted transition-colors cursor-pointer"
              >
                {craft}
              </button>
            ))}
          </div>
        </div>

        <div className="md:col-span-2">
          <h3 className="text-xs font-bold tracking-[0.12em] uppercase text-ink mb-3.5">
            {isProvider ? 'Vận hành' : isVisitor ? 'Dành cho Nghệ nhân' : 'Cổng tài khoản'}
          </h3>
          <ul className="space-y-2.5 text-sm text-ink-muted">
            {isProvider ? (
              <li>
                <a
                  href="/provider"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/provider');
                  }}
                  className="hover:text-accent transition-colors"
                >
                  Bảng điều khiển xưởng
                </a>
              </li>
            ) : isVisitor ? (
              <>
                <li>
                  <a
                    href="/auth?role=provider"
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate('/auth?role=provider');
                    }}
                    className="hover:text-accent transition-colors"
                  >
                    Đăng nhập Làng nghề
                  </a>
                </li>
                <li>
                  <a
                    href="/auth?tab=signup&role=provider"
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate('/auth?tab=signup&role=provider');
                    }}
                    className="hover:text-accent transition-colors"
                  >
                    Đăng ký đối tác mới
                  </a>
                </li>
              </>
            ) : (
              <>
                <li>
                  <a
                    href="/auth?role=customer"
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate('/auth?role=customer');
                    }}
                    className="hover:text-accent transition-colors"
                  >
                    Đăng nhập Du khách
                  </a>
                </li>
                <li>
                  <a
                    href="/auth?tab=signup&role=customer"
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate('/auth?tab=signup&role=customer');
                    }}
                    className="hover:text-accent transition-colors"
                  >
                    Đăng ký Du khách
                  </a>
                </li>
                <li>
                  <a
                    href="/auth?role=provider"
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate('/auth?role=provider');
                    }}
                    className="hover:text-accent transition-colors"
                  >
                    Đăng nhập Làng nghề
                  </a>
                </li>
                <li>
                  <a
                    href="/auth?tab=signup&role=provider"
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate('/auth?tab=signup&role=provider');
                    }}
                    className="hover:text-accent transition-colors"
                  >
                    Đăng ký đối tác mới
                  </a>
                </li>
              </>
            )}
          </ul>
        </div>
      </div>

      <div className="border-t border-border-warm">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-ink-muted">
          <span>© {new Date().getFullYear()} Di Sản Sống · Gìn giữ & tiếp lửa nghề thủ công Việt Nam.</span>
          <span className="font-mono text-[11px]">Múi giờ vận hành chuẩn: Việt Nam (UTC+7)</span>
        </div>
      </div>
    </footer>
  );
}
