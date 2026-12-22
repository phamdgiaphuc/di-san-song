import React, { useEffect, useState } from 'react';
import { Compass, LogOut, Stamp, Store, Ticket, Trophy } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { getBrandIdentityForRole } from '../utils/workflow';
import { LotusLogoIcon, ThemeToggleButton } from './HeritageVisuals';

export function SiteHeader({
  currentPath,
  onNavigate,
}: {
  currentPath: string;
  onNavigate: (to: string) => void;
}) {
  const { currentUser, currentProvider, data, logout } = useApp();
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

  const activeBookingsCount = isVisitor
    ? data.bookings.filter((b) => b.status === 'pending' || b.status === 'confirmed').length
    : 0;
  const totalStamps = isVisitor ? data.passport?.totalStamps || 0 : 0;

  const desktopLinkClass = (active: boolean) =>
    `relative inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[13px] font-medium transition-all duration-200 whitespace-nowrap shrink-0 ${
      active
        ? 'bg-accent-soft text-accent font-semibold shadow-2xs'
        : 'text-ink-body hover:text-accent hover:bg-cream/80'
    }`;

  const mobileLinkClass = (active: boolean) =>
    `whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 px-3 rounded-xl text-xs transition-colors ${
      active
        ? 'font-semibold text-accent bg-accent-soft border border-accent-border/60'
        : 'font-medium text-ink-muted hover:text-ink'
    }`;

  return (
    <header
      className={`sticky top-0 z-40 transition-all duration-300 border-b ${
        scrolled
          ? 'bg-surface/95 backdrop-blur-md border-border-warm shadow-[var(--shadow-soft)]'
          : 'bg-canvas/90 backdrop-blur-sm border-border-warm/70'
      }`}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 sm:h-[72px] flex items-center justify-between gap-2 sm:gap-3">
        {/* Zone 1: Lotus Brand Lockup & Role Identity (ref-2.png) */}
        <a
          href={brand.homePath}
          onClick={(e) => {
            e.preventDefault();
            onNavigate(brand.homePath);
          }}
          className="group flex items-center gap-1.5 sm:gap-2.5 whitespace-nowrap shrink-0"
        >
          <span
            className="text-accent transition-transform duration-300 group-hover:scale-105 shrink-0 flex items-center justify-center"
            aria-hidden="true"
          >
            <LotusLogoIcon className="w-8 h-6 sm:w-10 sm:h-8" />
          </span>
          <span className="flex flex-col leading-none">
            <span className="flex items-center gap-2">
              <span className="font-display font-bold text-[15px] sm:text-[20px] text-accent tracking-tight">
                {brand.title}
              </span>
              {currentUser && (
                <span
                  className={`hidden 2xl:inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                    isProvider
                      ? 'bg-moss-soft text-moss border-moss-border'
                      : 'bg-accent-soft text-accent border-accent-border'
                  }`}
                >
                  {isProvider ? 'Provider' : 'Du khách'}
                </span>
              )}
            </span>
            <span
              className={`hidden 2xl:block max-w-[190px] truncate text-[10px] font-medium tracking-wide mt-0.5 ${
                isProvider ? 'text-moss font-semibold' : 'text-ink-muted'
              }`}
            >
              {isProvider ? brand.subtitle : 'Khám phá • Trải nghiệm • Kết nối'}
            </span>
          </span>
        </a>

        {/* Zone 2: Desktop Role-Separated Navigation */}
        <nav
          key={isProvider ? 'desktop-nav-provider' : 'desktop-nav-user'}
          aria-label="Điều hướng chính"
          className="hidden lg:flex items-center gap-1 min-w-0"
        >
          {isProvider ? (
            <>
              <a
                href="/provider"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('/provider');
                }}
                aria-current={currentPath === '/provider' ? 'page' : undefined}
                className={`whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 text-[13px] font-semibold px-2.5 py-1.5 rounded-xl transition-colors ${
                  currentPath === '/provider'
                    ? 'bg-moss text-white shadow-xs'
                    : 'bg-moss-soft text-moss hover:bg-moss/15'
                }`}
              >
                <Store className="w-3.5 h-3.5 shrink-0" />
                <span>Provider</span>
              </a>
              {currentProvider && (
                <a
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
                  className={desktopLinkClass(
                    currentPath.startsWith(`/providers/${currentProvider.id}`)
                  )}
                >
                  <span>Trang làng nghề</span>
                </a>
              )}
              <a
                href="/leaderboard"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('/leaderboard');
                }}
                aria-current={currentPath.startsWith('/leaderboard') ? 'page' : undefined}
                className={desktopLinkClass(currentPath.startsWith('/leaderboard'))}
              >
                <Trophy className="w-3.5 h-3.5 opacity-80" />
                <span>Bảng xếp hạng</span>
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
                aria-current={currentPath.startsWith('/tours') ? 'page' : undefined}
                className={desktopLinkClass(currentPath.startsWith('/tours'))}
              >
                <Compass className="w-3.5 h-3.5 opacity-80" />
                <span>Trải nghiệm</span>
              </a>
              <a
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
                className={desktopLinkClass(
                  currentPath.startsWith('/leaderboard') ||
                    currentPath.startsWith('/providers/')
                )}
              >
                <Trophy className="w-3.5 h-3.5 opacity-80" />
                <span>Bảng xếp hạng</span>
              </a>
              {isVisitor && (
                <a
                  href="/journey"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/journey');
                  }}
                  aria-current={currentPath.startsWith('/journey') ? 'page' : undefined}
                  className={desktopLinkClass(currentPath.startsWith('/journey'))}
                >
                  <Ticket className="w-3.5 h-3.5 opacity-80" />
                  <span>Hành trình</span>
                  {activeBookingsCount > 0 && (
                    <span className="ml-0.5 px-1.5 py-0.5 rounded-full bg-accent text-white font-mono text-[10px] leading-none font-bold tabular-nums">
                      {activeBookingsCount}
                    </span>
                  )}
                </a>
              )}
              {isVisitor && (
                <a
                  href="/passport"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/passport');
                  }}
                  aria-current={currentPath.startsWith('/passport') ? 'page' : undefined}
                  className={desktopLinkClass(currentPath.startsWith('/passport'))}
                >
                  <Stamp className="w-3.5 h-3.5 opacity-80" />
                  <span>Hộ chiếu Di sản</span>
                  {totalStamps > 0 && (
                    <span className="ml-0.5 px-1.5 py-0.5 rounded-full bg-gold-soft text-gold border border-gold-border font-mono text-[10px] leading-none font-bold tabular-nums">
                      {totalStamps}
                    </span>
                  )}
                </a>
              )}
            </>
          )}
        </nav>

        {/* Zone 3: Theme Toggle & Account Action */}
        <div className="flex items-center gap-2 shrink-0">
          <ThemeToggleButton compact />

          {currentUser ? (
            <div className="flex items-center gap-2 shrink-0">
              <div className="hidden sm:flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-xl border border-border-warm bg-surface max-w-[144px] xl:max-w-[168px]">
                <span
                  className={`w-7 h-7 rounded-lg inline-flex items-center justify-center text-xs font-bold shrink-0 ${
                    isProvider
                      ? 'bg-moss-soft text-moss'
                      : 'bg-accent-soft text-accent'
                  }`}
                  aria-hidden="true"
                >
                  {currentUser.name.trim().charAt(0).toUpperCase()}
                </span>
                <div className="min-w-0 leading-tight">
                  <p className="text-xs font-semibold text-ink max-w-[96px] xl:max-w-[120px] truncate">
                    {currentUser.name}
                  </p>
                  <p className="text-[10px] text-ink-muted max-w-[96px] xl:max-w-[120px] truncate">
                    {isProvider ? 'Nghệ nhân · Provider' : 'Du khách · User'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  logout();
                  onNavigate('/');
                }}
                aria-label="Đăng xuất"
                className="inline-flex items-center justify-center gap-1.5 px-2.5 xl:px-3 py-2 rounded-xl border border-border bg-surface text-xs font-medium text-ink hover:border-accent hover:text-accent transition-colors whitespace-nowrap shrink-0 min-h-[40px] cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden xl:inline">Đăng xuất</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <a
                href="/auth?tab=login"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('/auth?tab=login');
                }}
                className="inline-flex items-center justify-center px-2.5 sm:px-3.5 py-2 rounded-xl border border-border bg-surface text-xs font-semibold text-ink hover:border-accent hover:text-accent transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
              >
                Đăng nhập
              </a>
              <a
                href="/auth?tab=signup"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('/auth?tab=signup');
                }}
                className="inline-flex items-center justify-center px-3 sm:px-4 py-2 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-semibold shadow-2xs transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
              >
                Đăng ký
              </a>
            </div>
          )}
        </div>
      </div>

      {/* Mobile Secondary Navigation with Accurate Active States */}
      <nav
        key={isProvider ? 'mobile-nav-provider' : 'mobile-nav-user'}
        aria-label="Điều hướng di động"
        className="mobile-nav lg:hidden border-t border-border-warm bg-surface/92 px-3 py-1 flex items-center gap-1.5 overflow-x-auto heritage-scroll-x no-scrollbar"
      >
        {isProvider ? (
          <>
            <a
              href="/provider"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/provider');
              }}
              className={mobileLinkClass(currentPath === '/provider')}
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
                className={mobileLinkClass(
                  currentPath.startsWith(`/providers/${currentProvider.id}`)
                )}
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
              className={mobileLinkClass(currentPath.startsWith('/leaderboard'))}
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
              className={mobileLinkClass(currentPath.startsWith('/tours'))}
            >
              Trải nghiệm
            </a>
            <a
              href="/leaderboard"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/leaderboard');
              }}
              className={mobileLinkClass(
                currentPath.startsWith('/leaderboard') ||
                  currentPath.startsWith('/providers/')
              )}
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
                className={mobileLinkClass(currentPath.startsWith('/journey'))}
              >
                <span>Hành trình</span>
                {activeBookingsCount > 0 && (
                  <span className="px-1.5 rounded-full bg-accent text-white font-mono text-[10px]">
                    {activeBookingsCount}
                  </span>
                )}
              </a>
            )}
            {isVisitor && (
              <a
                href="/passport"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('/passport');
                }}
                className={mobileLinkClass(currentPath.startsWith('/passport'))}
              >
                <span>Hộ chiếu Di sản</span>
                {totalStamps > 0 && (
                  <span className="px-1.5 rounded-full bg-gold-soft text-gold font-mono text-[10px]">
                    {totalStamps}
                  </span>
                )}
              </a>
            )}
          </>
        )}
      </nav>
    </header>
  );
}
