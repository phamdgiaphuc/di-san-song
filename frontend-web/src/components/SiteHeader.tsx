import React, { useEffect, useRef, useState } from 'react';
import {
  Compass,
  LogIn,
  LogOut,
  Stamp,
  Store,
  Ticket,
  Trophy,
  type LucideIcon,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { getBrandIdentityForRole } from '../utils/workflow';
import { LotusLogoIcon, ThemeToggleButton } from './HeritageVisuals';

interface MobileNavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  badge?: number;
  badgeTone?: 'crimson' | 'gold';
  tone?: 'crimson' | 'moss';
}

export function SiteHeader({
  currentPath,
  onNavigate,
}: {
  currentPath: string;
  onNavigate: (to: string) => void;
}) {
  const { currentUser, currentProvider, data, logout } = useApp();
  const [scrolled, setScrolled] = useState(false);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;
    if (typeof IntersectionObserver === 'undefined') {
      const onScroll = () => setScrolled(window.scrollY > 8);
      onScroll();
      window.addEventListener('scroll', onScroll, { passive: true });
      return () => window.removeEventListener('scroll', onScroll);
    }
    const io = new IntersectionObserver(
      ([entry]) => setScrolled(!entry.isIntersecting),
      { threshold: 0 }
    );
    io.observe(sentinel);
    return () => io.disconnect();
  }, []);

  const isProvider = currentUser?.role === 'provider';
  const isVisitor = currentUser?.role === 'customer';
  const brand = getBrandIdentityForRole(currentUser?.role);

  const activeBookingsCount = isVisitor
    ? data.bookings.filter((b) => b.status === 'pending' || b.status === 'confirmed').length
    : 0;
  const totalStamps = isVisitor ? data.passport?.totalStamps || 0 : 0;

  const desktopLinkClass = (active: boolean, tone: 'crimson' | 'moss' = 'crimson') =>
    `relative inline-flex items-center gap-1.5 px-2.5 py-2 text-[13px] transition-colors duration-200 whitespace-nowrap shrink-0 ${
      active
        ? tone === 'moss'
          ? 'text-moss font-semibold after:absolute after:-bottom-0.5 after:left-2.5 after:right-2.5 after:h-px after:bg-moss'
          : 'text-accent font-semibold after:absolute after:-bottom-0.5 after:left-2.5 after:right-2.5 after:h-px after:bg-accent'
        : 'text-ink-body font-medium hover:text-accent'
    }`;

  const providerHomeActive = currentPath === '/provider';
  const providerPublicActive =
    Boolean(currentProvider) &&
    currentPath.startsWith(`/providers/${currentProvider?.id}`);

  const mobileNavItems: MobileNavItem[] = isProvider
    ? [
        {
          href: '/provider',
          label: 'Tổng quan xưởng',
          icon: Store,
          active: providerHomeActive,
          tone: 'moss',
        },
        ...(currentProvider
          ? [
              {
                href: `/providers/${currentProvider.id}`,
                label: 'Trang công khai',
                icon: Compass,
                active: providerPublicActive,
                tone: 'moss' as const,
              },
            ]
          : []),
        {
          href: '/tours',
          label: 'Khám phá',
          icon: Compass,
          active: currentPath.startsWith('/tours'),
          tone: 'moss',
        },
      ]
    : [
        {
          href: '/tours',
          label: 'Khám phá',
          icon: Compass,
          active: currentPath.startsWith('/tours'),
        },
        {
          href: '/journey',
          label: 'Hành trình',
          icon: Ticket,
          active: currentPath.startsWith('/journey'),
          badge: activeBookingsCount,
          badgeTone: 'crimson',
        },
        {
          href: '/passport',
          label: 'Hộ chiếu',
          icon: Stamp,
          active: currentPath.startsWith('/passport'),
          badge: totalStamps,
          badgeTone: 'gold',
        },
        {
          href: '/leaderboard',
          label: 'Xếp hạng',
          icon: Trophy,
          active:
            currentPath.startsWith('/leaderboard') || currentPath.startsWith('/providers/'),
        },
        ...(!currentUser
          ? [
              {
                href: '/auth?tab=login',
                label: 'Đăng nhập',
                icon: LogIn,
                active: currentPath.startsWith('/auth'),
              },
            ]
          : []),
      ];

  return (
    <>
      <div
        ref={sentinelRef}
        aria-hidden="true"
        className="h-px w-full pointer-events-none"
      />
      <header
        className={`sticky top-0 z-40 transition-colors duration-200 border-b border-border ${
          scrolled
            ? 'bg-surface/95 backdrop-blur-md shadow-[var(--shadow-soft)]'
            : 'bg-canvas/90 backdrop-blur-sm'
        }`}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 sm:h-[72px] flex items-center justify-between gap-2 sm:gap-3">
          {/* Zone 1: Lotus Brand Lockup & Role Identity */}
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
                    {isProvider ? 'Làng nghề' : 'Du khách'}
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
                  aria-current={providerHomeActive ? 'page' : undefined}
                  className={`relative whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 text-[13px] px-2.5 py-2 transition-colors duration-200 ${
                    providerHomeActive
                      ? 'text-moss font-semibold after:absolute after:-bottom-0.5 after:left-2.5 after:right-2.5 after:h-px after:bg-moss'
                      : 'text-moss font-medium hover:text-moss-hover'
                  }`}
                >
                  <Store className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Quản lý xưởng</span>
                </a>
                {currentProvider && (
                  <a
                    href={`/providers/${currentProvider.id}`}
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate(`/providers/${currentProvider.id}`);
                    }}
                    aria-current={providerPublicActive ? 'page' : undefined}
                    className={desktopLinkClass(providerPublicActive)}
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
                  <Trophy className="w-3.5 h-3.5 opacity-80" aria-hidden="true" />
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
                  <Compass className="w-3.5 h-3.5 opacity-80" aria-hidden="true" />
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
                  <Trophy className="w-3.5 h-3.5 opacity-80" aria-hidden="true" />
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
                    <Ticket className="w-3.5 h-3.5 opacity-80" aria-hidden="true" />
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
                    <Stamp className="w-3.5 h-3.5 opacity-80" aria-hidden="true" />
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
                      {isProvider ? 'Nghệ nhân · Làng nghề' : 'Du khách'}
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
                  <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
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
                  className="hidden sm:inline-flex items-center justify-center px-3 sm:px-4 py-2 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-semibold shadow-2xs transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
                >
                  Đăng ký
                </a>
              </div>
            )}
          </div>
        </div>
        <div className="ra-scroll-progress" aria-hidden="true" />
      </header>

      {/* Fixed Mobile Bottom Navigation Bar */}
      <nav
        key={isProvider ? 'mobile-bottom-nav-provider' : 'mobile-bottom-nav-user'}
        aria-label="Điều hướng nhanh di động"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-border bg-surface/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)] shadow-[var(--shadow-soft)]"
      >
        <div className="max-w-xl mx-auto flex items-stretch justify-around px-1">
          {mobileNavItems.map((item) => {
            const Icon = item.icon;
            const tone = item.tone || 'crimson';
            const activeText = tone === 'moss' ? 'text-moss' : 'text-accent';
            const activeIconWrap =
              tone === 'moss'
                ? 'bg-moss-soft text-moss border-moss-border/60'
                : 'bg-accent-soft text-accent border-accent-border/60';
            const activeIndicator = tone === 'moss' ? 'bg-moss' : 'bg-accent';
            const badgeCls =
              item.badgeTone === 'gold'
                ? 'bg-gold-soft text-gold border border-gold-border'
                : 'bg-accent text-white border border-white/20';

            return (
              <a
                key={item.href}
                href={item.href}
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate(item.href);
                }}
                aria-current={item.active ? 'page' : undefined}
                className={`relative flex-1 min-w-0 min-h-[54px] flex flex-col items-center justify-center gap-1 px-1 py-1.5 text-[10px] font-semibold transition-colors ${
                  item.active ? activeText : 'text-ink-muted hover:text-ink'
                }`}
              >
                {item.active && (
                  <span
                    className={`absolute top-0 left-1/2 -translate-x-1/2 h-[2.5px] w-7 rounded-b-full ${activeIndicator}`}
                    aria-hidden="true"
                  />
                )}
                <span
                  className={`relative inline-flex items-center justify-center w-8 h-8 rounded-xl border transition-colors ${
                    item.active
                      ? activeIconWrap
                      : 'border-transparent bg-transparent text-ink-muted'
                  }`}
                >
                  <Icon className="w-[18px] h-[18px]" aria-hidden="true" />
                  {typeof item.badge === 'number' && item.badge > 0 && (
                    <span
                      className={`absolute -top-1.5 -right-2 min-w-[17px] h-[17px] px-1 rounded-full font-mono text-[9px] leading-none font-bold inline-flex items-center justify-center tabular-nums shadow-2xs ${badgeCls}`}
                    >
                      {item.badge > 99 ? '99+' : item.badge}
                    </span>
                  )}
                </span>
                <span className="truncate max-w-full leading-none">{item.label}</span>
              </a>
            );
          })}
        </div>
      </nav>
    </>
  );
}
