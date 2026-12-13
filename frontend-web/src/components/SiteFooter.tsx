import React from 'react';
import { useApp } from '../context/AppContext';
import { getBrandIdentityForRole } from '../utils/workflow';

export function SiteFooter({ onNavigate }: { onNavigate: (to: string) => void }) {
  const { currentUser, currentProvider } = useApp();
  const isVisitor = currentUser?.role === 'customer';
  const isProvider = currentUser?.role === 'provider';
  const brand = getBrandIdentityForRole(currentUser?.role);

  return (
    <footer className="border-t border-[#E4DAC9] bg-[#F7F0E3] mt-20">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 grid grid-cols-1 md:grid-cols-3 gap-8">
        <div>
          <div className="flex items-center gap-2.5">
            <span
              className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#C2552B] to-[#913415] text-[#FFFDF8] flex items-center justify-center shrink-0"
              aria-hidden="true"
            >
              <svg viewBox="0 0 24 24" className="w-4 h-4 fill-none stroke-current" strokeWidth="2">
                <path d="M7 10c0-3 2-5 5-5s5 2 5 5c0 4-2 7-2 9H9c0-2-2-5-2-9Z" />
                <path d="M9 19h6" />
              </svg>
            </span>
            <div className="flex flex-col leading-none">
              <span className="font-display font-bold text-base text-[#2C221A]">
                {brand.title}
              </span>
              <span
                className={`text-[11px] font-medium mt-0.5 ${
                  isProvider ? 'text-[#AD421E]' : 'text-[#6C5E52]'
                }`}
              >
                {brand.subtitle}
              </span>
            </div>
          </div>
          <p className="mt-3 text-sm text-[#6C5E52] leading-relaxed max-w-sm">
            {isProvider
              ? 'Cổng vận hành dành cho làng nghề: quản lý suất trải nghiệm, quét QR check-in, cập nhật thành phẩm và đối soát doanh thu.'
              : 'Đặt suất trải nghiệm tại làng nghề, thanh toán bằng chuyển khoản, check-in bằng mã QR và sưu tầm con dấu trong Hộ chiếu Di sản.'}
          </p>
        </div>

        <div>
          <h3 className="font-sans text-sm font-semibold text-[#2C221A] mb-3">
            Khám phá
          </h3>
          <ul className="space-y-2 text-sm text-[#6C5E52]">
            {!isProvider && (
              <li>
                <a
                  href="/tours"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/tours');
                  }}
                  className="hover:text-[#2C221A] transition-colors"
                >
                  Tất cả trải nghiệm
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
                className="hover:text-[#2C221A] transition-colors"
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
                  className="hover:text-[#2C221A] transition-colors"
                >
                  Trang làng nghề công khai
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
                    className="hover:text-[#2C221A] transition-colors"
                  >
                    Hành trình trải nghiệm
                  </a>
                </li>
                <li>
                  <a
                    href="/passport"
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate('/passport');
                    }}
                    className="hover:text-[#2C221A] transition-colors"
                  >
                    Hộ chiếu Di sản
                  </a>
                </li>
              </>
            )}
          </ul>
        </div>

        <div>
          <h3 className="font-sans text-sm font-semibold text-[#2C221A] mb-3">
            {isProvider ? 'Quản lý Provider' : 'Dành cho Làng nghề'}
          </h3>
          <ul className="space-y-2 text-sm text-[#6C5E52]">
            {isProvider ? (
              <li>
                <a
                  href="/provider"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/provider');
                  }}
                  className="hover:text-[#2C221A] transition-colors"
                >
                  Bảng điều khiển Provider
                </a>
              </li>
            ) : (
              <>
                <li>
                  <a
                    href="/auth?role=provider"
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate('/auth?role=provider');
                    }}
                    className="hover:text-[#2C221A] transition-colors"
                  >
                    Đăng nhập Provider
                  </a>
                </li>
                <li>
                  <a
                    href="/auth?tab=signup&role=provider"
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate('/auth?tab=signup&role=provider');
                    }}
                    className="hover:text-[#2C221A] transition-colors"
                  >
                    Đăng ký tài khoản Làng nghề
                  </a>
                </li>
              </>
            )}
          </ul>
        </div>
      </div>
      <div className="border-t border-[#E4DAC9]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#6C5E52]">
          <span>© {new Date().getFullYear()} Di Sản Sống. Gìn giữ nghề truyền thống Việt Nam.</span>
          <span>Bản demo · dữ liệu và thanh toán mang tính minh họa</span>
        </div>
      </div>
    </footer>
  );
}

