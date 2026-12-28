import React from 'react';
import { Heart, Leaf, Users } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { getBrandIdentityForRole } from '../utils/workflow';
import { LotusLogoIcon, RiverBoatMotif, TempleCloudMotif } from './HeritageVisuals';

export function SiteFooter({ onNavigate }: { onNavigate: (to: string) => void }) {
  const { currentUser, currentProvider } = useApp();
  const isVisitor = currentUser?.role === 'customer';
  const isProvider = currentUser?.role === 'provider';
  const brand = getBrandIdentityForRole(currentUser?.role);

  const featuredCrafts = ['Gốm', 'Dệt', 'Nón lá', 'Tò he', 'Sơn mài', 'Mây tre đan'];

  const pillars = [
    {
      icon: Leaf,
      title: 'Khám phá di sản Việt Nam',
      sub: 'Hàng chục làng nghề thủ công được gìn giữ và xác thực trực tiếp.',
    },
    {
      icon: Users,
      title: 'Trải nghiệm văn hóa độc đáo',
      sub: 'Gặp gỡ nghệ nhân, tự tay nhào đất, dệt lụa và nhận vé QR ký số ES256.',
    },
    {
      icon: Heart,
      title: 'Kết nối cộng đồng bền vững',
      sub: 'Lan tỏa giá trị thủ công truyền thống qua Hộ chiếu Di sản & bảng xếp hạng tuần.',
    },
  ];

  return (
    <footer className="border-t border-border-warm bg-cream mt-20 overflow-hidden">
      {/* 3 Moss-Green Heritage Value Pillars (ref-2.png) */}
      <div className="border-b border-border-warm/80 bg-surface/70">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-7 grid grid-cols-1 md:grid-cols-3 gap-6">
          {pillars.map(({ icon: Icon, title, sub }) => (
            <div key={title} className="flex items-center gap-3.5">
              <span className="w-12 h-12 rounded-full bg-moss text-white flex items-center justify-center shrink-0 shadow-[var(--shadow-soft)] ring-4 ring-moss-soft">
                <Icon className="w-5 h-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 leading-snug">
                <p className="font-display font-bold text-base text-ink">{title}</p>
                <p className="text-xs text-ink-muted mt-0.5 leading-relaxed">{sub}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Main Editorial Colophon + River Boat Motif (ref-2.png) */}
      <div className="relative">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 grid grid-cols-1 md:grid-cols-12 gap-10 relative z-10">
          <div className="md:col-span-5">
            <div className="flex items-center gap-3">
              <span className="text-accent shrink-0" aria-hidden="true">
                <LotusLogoIcon className="w-10 h-8" />
              </span>
              <div className="flex flex-col leading-none">
                <span className="font-display font-bold text-xl text-accent">
                  {brand.title}
                </span>
                <span
                  className={`text-[11px] font-medium mt-1 ${
                    isProvider ? 'text-moss font-semibold' : 'text-ink-muted'
                  }`}
                >
                  {isProvider ? brand.subtitle : 'Khám phá • Trải nghiệm • Kết nối'}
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
                  className="px-2.5 py-1 rounded-lg border border-border-warm bg-surface hover:border-moss hover:text-moss text-xs text-ink-body transition-colors cursor-pointer"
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

        {/* Subtle river & boat motif anchored at bottom-right (ref-2.png) */}
        <div className="pointer-events-none hidden md:block absolute right-0 bottom-0 text-moss opacity-85">
          <RiverBoatMotif className="w-72 h-24" />
        </div>
      </div>

      {/* Burgundy Heritage Temple & Cloud Banner (ref-1.png) */}
      <div className="relative bg-gradient-to-r from-[#5D181B] via-[#742125] to-[#8F292D] text-white overflow-hidden">
        <div className="pointer-events-none absolute inset-0 text-gold-bright opacity-90">
          <TempleCloudMotif className="w-full h-full" />
        </div>
        <div className="relative max-w-6xl mx-auto px-4 sm:px-6 pt-6 sm:pt-7 pb-24 lg:pb-7 flex flex-col sm:flex-row items-center justify-between gap-4 text-center sm:text-left">
          <div className="flex items-center gap-3">
            <span className="text-[#F5E1C8]" aria-hidden="true">
              <LotusLogoIcon className="w-9 h-7" />
            </span>
            <div className="leading-none">
              <p className="font-display font-bold text-lg text-[#FFFDF9]">Di Sản Sống</p>
              <p className="text-[10px] text-[#F1D8BE] tracking-wider mt-1">
                Khám phá • Trải nghiệm • Kết nối
              </p>
            </div>
          </div>

          <p className="font-display italic font-semibold text-base sm:text-xl text-[#FDF3E3] tracking-wide">
            Kết nối quá khứ – Kiến tạo tương lai
          </p>

          <div className="text-[11px] text-[#EED9C4] space-y-0.5 sm:text-right">
            <p>© {new Date().getFullYear()} Di Sản Sống</p>
            <p className="font-mono text-[10px] opacity-85">Múi giờ chuẩn: UTC+7</p>
          </div>
        </div>
      </div>
    </footer>
  );
}
