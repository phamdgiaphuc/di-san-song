import React, { useEffect, useState } from 'react';
import { LogOut, Store } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { getBrandIdentityForRole } from '../utils/workflow';

export function SiteHeader({
  currentPath,
  onNavigate,
}: {
  currentPath: string;
  onNavigate: (to: string) => void;
}) {
  const { currentUser, currentProvider, logout } = useApp();
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  const isProvider = currentUser?.role === 'provider';
  const isVisitor = currentUser?.role === 'customer';
  const brand = getBrandIdentityForRole(currentUser?.role);

  const navLinkClass = (active: boolean) =>
    `whitespace-nowrap shrink-0 text-sm font-medium transition-colors py-1.5 border-b-2 ${
      active
        ? 'text-[#2C221A] border-[#AD421E]'
        : 'text-[#6C5E52] border-transparent hover:text-[#2C221A]'
    }`;

  return (
    <header
      className={`sticky top-0 z-40 bg-[#FBF7EE]/90 backdrop-blur-md border-b transition-shadow duration-300 ${
        scrolled ? 'border-[#E4DAC9] shadow-[var(--shadow-soft)]' : 'border-transparent'
      }`}
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
        {/* Zone 1: Brand Wordmark with Role Subtitle ("dành cho User" / "dành cho Provider") */}
        <a
          href={brand.homePath}
          onClick={(e) => {
            e.preventDefault();
            onNavigate(brand.homePath);
          }}
          className="flex items-center gap-2.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#AD421E] rounded"
        >
          <span
            className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#C2552B] to-[#913415] text-[#FFFDF8] flex items-center justify-center shrink-0 shadow-sm"
            aria-hidden="true"
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4 fill-none stroke-current" strokeWidth="2">
              <path d="M7 10c0-3 2-5 5-5s5 2 5 5c0 4-2 7-2 9H9c0-2-2-5-2-9Z" />
              <path d="M9 19h6" />
            </svg>
          </span>
          <span className="flex flex-col leading-none">
            <span className="font-display font-bold text-lg text-[#2C221A] tracking-tight">
              {brand.title}
            </span>
            <span
              className={`text-[11px] font-medium tracking-wide mt-0.5 ${
                isProvider ? 'text-[#AD421E]' : 'text-[#6C5E52]'
              }`}
            >
              {brand.subtitle}
            </span>
          </span>
        </a>

        {/* Zone 2: Role-Separated Navigation Tags */}
        <nav
          key={isProvider ? 'desktop-nav-provider' : 'desktop-nav-user'}
          aria-label="Điều hướng chính"
          className="hidden md:flex items-center gap-5 lg:gap-6"
        >
          {isProvider ? (
            <>
              <a
                key="nav-provider-home"
                href="/provider"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('/provider');
                }}
                aria-current={currentPath.startsWith('/provider') ? 'page' : undefined}
                className={`whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 text-sm font-semibold px-3 py-1.5 rounded-lg transition-colors ${
                  currentPath.startsWith('/provider')
                    ? 'bg-[#AD421E] text-[#FFFDF8]'
                    : 'bg-[#F9EBE4] text-[#AD421E] hover:bg-[#F2DCD0]'
                }`}
              >
                <Store className="w-3.5 h-3.5 shrink-0" />
                <span>Provider</span>
              </a>
              {currentProvider && (
                <a
                  key="nav-provider-public"
                  href={`/providers/${currentProvider.id}`}
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate(`/providers/${currentProvider.id}`);
                  }}
                  aria-current={
                    currentPath.startsWith(`/providers/${currentProvider.id}`)
                      ? 'page'
                      : undefined
                  }
                  className={navLinkClass(
                    currentPath.startsWith(`/providers/${currentProvider.id}`)
                  )}
                >
                  Trang làng nghề
                </a>
              )}
              <a
                key="nav-provider-leaderboard"
                href="/leaderboard"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('/leaderboard');
                }}
                aria-current={
                  currentPath.startsWith('/leaderboard') ? 'page' : undefined
                }
                className={navLinkClass(currentPath.startsWith('/leaderboard'))}
              >
                Bảng xếp hạng
              </a>
            </>
          ) : (
            <>
              <a
                key="nav-user-tours"
                href="/tours"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('/tours');
                }}
                aria-current={currentPath.startsWith('/tours') ? 'page' : undefined}
                className={navLinkClass(currentPath.startsWith('/tours'))}
              >
                Trải nghiệm
              </a>
              <a
                key="nav-user-leaderboard"
                href="/leaderboard"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('/leaderboard');
                }}
                aria-current={
                  currentPath.startsWith('/leaderboard') ||
                  currentPath.startsWith('/providers/')
                    ? 'page'
                    : undefined
                }
                className={navLinkClass(
                  currentPath.startsWith('/leaderboard') ||
                    currentPath.startsWith('/providers/')
                )}
              >
                Bảng xếp hạng
              </a>
              {isVisitor && (
                <a
                  key="nav-user-journey"
                  href="/journey"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/journey');
                  }}
                  aria-current={currentPath.startsWith('/journey') ? 'page' : undefined}
                  className={navLinkClass(currentPath.startsWith('/journey'))}
                >
                  Hành trình
                </a>
              )}
              {isVisitor && (
                <a
                  key="nav-user-passport"
                  href="/passport"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/passport');
                  }}
                  aria-current={currentPath.startsWith('/passport') ? 'page' : undefined}
                  className={navLinkClass(currentPath.startsWith('/passport'))}
                >
                  Hộ chiếu Di sản
                </a>
              )}
            </>
          )}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center gap-3 shrink-0">
          {currentUser ? (
            <div className="flex items-center gap-3">
              <span className="hidden sm:inline-flex items-center gap-2 text-xs font-medium text-[#2C221A] truncate max-w-[200px]">
                <span
                  className="w-7 h-7 rounded-full bg-[#F9EBE4] text-[#AD421E] inline-flex items-center justify-center text-xs font-semibold shrink-0"
                  aria-hidden="true"
                >
                  {currentUser.name.trim().charAt(0).toUpperCase()}
                </span>
                <span className="truncate">{currentUser.name}</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  logout();
                  onNavigate('/');
                }}
                aria-label="Đăng xuất"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#DDD1BE] bg-[#FFFDF8] text-xs font-medium text-[#2C221A] hover:border-[#AD421E] transition-colors whitespace-nowrap shrink-0 min-h-[40px] cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Đăng xuất</span>
              </button>
            </div>
          ) : (
            <a
              href="/auth"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/auth');
              }}
              className="inline-flex items-center justify-center px-5 py-2 rounded-lg bg-[#AD421E] hover:bg-[#913415] text-[#FFFDF8] text-sm font-medium shadow-sm hover:shadow transition-all whitespace-nowrap shrink-0 min-h-[40px]"
            >
              Đăng nhập
            </a>
          )}
        </div>
      </div>

      {/* Mobile compact secondary nav */}
      <nav
        key={isProvider ? 'mobile-nav-provider' : 'mobile-nav-user'}
        aria-label="Điều hướng di động"
        className="md:hidden border-t border-[#E4DAC9] bg-[#FBF7EE] px-4 py-2 flex items-center gap-5 overflow-x-auto"
      >
        {isProvider ? (
          <>
            <a
              href="/provider"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/provider');
              }}
              className="whitespace-nowrap shrink-0 text-xs font-semibold text-[#AD421E]"
            >
              Provider
            </a>
            {currentProvider && (
              <a
                href={`/providers/${currentProvider.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate(`/providers/${currentProvider.id}`);
                }}
                className="whitespace-nowrap shrink-0 text-xs font-medium text-[#2C221A]"
              >
                Trang làng nghề
              </a>
            )}
            <a
              href="/leaderboard"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/leaderboard');
              }}
              className="whitespace-nowrap shrink-0 text-xs font-medium text-[#2C221A]"
            >
              Bảng xếp hạng
            </a>
          </>
        ) : (
          <>
            <a
              href="/tours"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/tours');
              }}
              className="whitespace-nowrap shrink-0 text-xs font-medium text-[#2C221A]"
            >
              Trải nghiệm
            </a>
            <a
              href="/leaderboard"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/leaderboard');
              }}
              className="whitespace-nowrap shrink-0 text-xs font-medium text-[#2C221A]"
            >
              Bảng xếp hạng
            </a>
            {isVisitor && (
              <a
                href="/journey"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('/journey');
                }}
                className="whitespace-nowrap shrink-0 text-xs font-semibold text-[#AD421E]"
              >
                Hành trình
              </a>
            )}
            {isVisitor && (
              <a
                href="/passport"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('/passport');
                }}
                className="whitespace-nowrap shrink-0 text-xs font-medium text-[#2C221A]"
              >
                Hộ chiếu Di sản
              </a>
            )}
          </>
        )}
      </nav>
    </header>
  );
}

