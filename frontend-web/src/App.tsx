import React, { Suspense, lazy, useEffect, useState } from 'react';
import { AlertCircle, ShieldAlert, X } from 'lucide-react';
import { AppProvider, useApp } from './context/AppContext';
import { SiteHeader } from './components/SiteHeader';
import { SiteFooter } from './components/SiteFooter';
import { SkeletonState } from './components/ui/DesignSystem';
import { LucianBackToTop } from './components/lucian/LucianBackToTop';
import { HomePage } from './pages/HomePage';
import {
  CRAFT_CATEGORIES,
  type CraftCategory,
  type UserRole,
} from './types/domain';

const ToursPage = lazy(() =>
  import('./pages/ToursPage').then((m) => ({ default: m.ToursPage }))
);
const TourDetailPage = lazy(() =>
  import('./pages/TourDetailPage').then((m) => ({ default: m.TourDetailPage }))
);
const LeaderboardPage = lazy(() =>
  import('./pages/LeaderboardPage').then((m) => ({ default: m.LeaderboardPage }))
);
const ProviderPublicPage = lazy(() =>
  import('./pages/ProviderPublicPage').then((m) => ({ default: m.ProviderPublicPage }))
);
const PassportPage = lazy(() =>
  import('./pages/PassportPage').then((m) => ({ default: m.PassportPage }))
);
const JourneyPage = lazy(() =>
  import('./pages/JourneyPage').then((m) => ({ default: m.JourneyPage }))
);
const AuthPage = lazy(() =>
  import('./pages/AuthPage').then((m) => ({ default: m.AuthPage }))
);
const ProviderDashboardPage = lazy(() =>
  import('./pages/ProviderDashboardPage').then((m) => ({ default: m.ProviderDashboardPage }))
);
const MockPayPage = lazy(() =>
  import('./pages/MockPayPage').then((m) => ({ default: m.MockPayPage }))
);
const NotFoundPage = lazy(() =>
  import('./pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage }))
);
const ChatWidget = lazy(() =>
  import('./components/ai/ChatWidget').then((m) => ({ default: m.ChatWidget }))
);

function PageFallback() {
  return <SkeletonState variant="page" count={3} />;
}

function getPageTitle(pathname: string): string {
  if (pathname === '/' || pathname === '') {
    return 'Di Sản Sống — Trải nghiệm làng nghề & Hộ chiếu Di sản Việt Nam';
  }
  if (pathname === '/tours') return 'Trải nghiệm làng nghề | Di Sản Sống';
  if (pathname.startsWith('/tours/')) return 'Chi tiết trải nghiệm | Di Sản Sống';
  if (pathname === '/leaderboard') return 'Bảng xếp hạng làng nghề | Di Sản Sống';
  if (pathname.startsWith('/providers/')) return 'Hồ sơ làng nghề | Di Sản Sống';
  if (pathname === '/journey') return 'Hành trình & Vé QR | Di Sản Sống';
  if (pathname === '/passport') return 'Hộ chiếu Di sản | Di Sản Sống';
  if (pathname === '/provider') return 'Kênh Làng nghề | Di Sản Sống';
  if (pathname === '/auth') return 'Đăng nhập & Đăng ký | Di Sản Sống';
  if (pathname === '/dev/mock-pay') return 'Thanh toán xác thực | Di Sản Sống';
  return 'Không tìm thấy trang | Di Sản Sống';
}

function RoleGuard({
  allowedRoles,
  onNavigate,
  redirectTo,
  children,
}: {
  allowedRoles: UserRole[];
  onNavigate: (to: string) => void;
  redirectTo: string;
  children: React.ReactNode;
}) {
  const { currentUser, authLoading } = useApp();
  if (authLoading) {
    return <SkeletonState variant="page" count={3} />;
  }
  if (!currentUser) {
    return (
      <AuthPage
        initialTab="login"
        initialRole={allowedRoles.includes('provider') ? 'provider' : 'customer'}
        redirectTo={redirectTo}
        onNavigate={onNavigate}
      />
    );
  }
  if (!allowedRoles.includes(currentUser.role)) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16">
        <div className="rounded-3xl border border-border-warm bg-surface p-8 text-center shadow-[var(--shadow-card)]">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-warning-soft text-warning-strong flex items-center justify-center">
            <ShieldAlert className="w-6 h-6" aria-hidden="true" />
          </div>
          <h1 className="mt-4 font-display text-2xl font-bold text-ink">
            Khu vực dành cho vai trò khác
          </h1>
          <p className="mt-2 text-sm text-ink-muted leading-relaxed">
            Trang này yêu cầu tài khoản{' '}
            <strong className="text-ink">
              {allowedRoles.includes('provider') ? 'Nghệ nhân / Làng nghề' : 'Du khách'}
            </strong>
            .
          </p>
          <button
            type="button"
            onClick={() => onNavigate(currentUser.role === 'provider' ? '/provider' : '/')}
            className="mt-6 px-5 py-2.5 rounded-xl bg-accent hover:bg-accent-hover text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            Về không gian chính của bạn
          </button>
        </div>
      </div>
    );
  }
  return <>{children}</>;
}

function AppRouter() {
  const { refreshAll, error, currentUser, aiStatus } = useApp();
  const [locationStr, setLocationStr] = useState(
    () => window.location.pathname + window.location.search
  );
  const [errorDismissed, setErrorDismissed] = useState(false);

  useEffect(() => {
    setErrorDismissed(false);
  }, [error]);

  useEffect(() => {
    const onPopState = () => {
      setLocationStr(window.location.pathname + window.location.search);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = (to: string) => {
    if (to === locationStr) return;
    window.history.pushState({}, '', to);
    setLocationStr(to);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const url = new URL(locationStr, window.location.origin);
  const pathname = url.pathname;
  const searchParams = url.searchParams;

  useEffect(() => {
    document.title = getPageTitle(pathname);
  }, [pathname]);

  let content: React.ReactNode;

  if (pathname === '/' || pathname === '') {
    content = <HomePage onNavigate={navigate} />;
  } else if (pathname === '/tours') {
    const rawCraft = searchParams.get('craft');
    const initialCraft: 'Tất cả' | CraftCategory = CRAFT_CATEGORIES.includes(
      rawCraft as CraftCategory
    )
      ? (rawCraft as CraftCategory)
      : 'Tất cả';
    content = (
      <ToursPage
        initialQuery={searchParams.get('q') || ''}
        initialCraft={initialCraft}
        onNavigate={navigate}
      />
    );
  } else if (pathname.startsWith('/tours/')) {
    const tourId = pathname.replace('/tours/', '');
    content = (
      <TourDetailPage
        tourId={tourId}
        initialSlotId={searchParams.get('slot') || undefined}
        onNavigate={navigate}
      />
    );
  } else if (pathname === '/leaderboard') {
    content = <LeaderboardPage onNavigate={navigate} />;
  } else if (pathname.startsWith('/providers/')) {
    const provId = pathname.replace('/providers/', '');
    content = <ProviderPublicPage providerId={provId} onNavigate={navigate} />;
  } else if (pathname === '/journey') {
    content = (
      <RoleGuard allowedRoles={['customer']} onNavigate={navigate} redirectTo="/journey">
        <JourneyPage onNavigate={navigate} />
      </RoleGuard>
    );
  } else if (pathname === '/passport') {
    content = (
      <RoleGuard allowedRoles={['customer']} onNavigate={navigate} redirectTo="/passport">
        <PassportPage onNavigate={navigate} />
      </RoleGuard>
    );
  } else if (pathname === '/dev/mock-pay') {
    const orderRef = searchParams.get('order_ref') || '';
    content = <MockPayPage orderRef={orderRef} onNavigate={navigate} />;
  } else if (pathname === '/auth') {
    const tabParam = searchParams.get('tab') === 'signup' ? 'signup' : 'login';
    const roleParam: UserRole =
      searchParams.get('role') === 'provider' ? 'provider' : 'customer';
    const redirectParam = searchParams.get('redirect') || undefined;
    content = (
      <AuthPage
        key={`${tabParam}-${roleParam}-${redirectParam || ''}`}
        initialTab={tabParam}
        initialRole={roleParam}
        redirectTo={redirectParam}
        onNavigate={navigate}
      />
    );
  } else if (pathname === '/provider') {
    content = (
      <RoleGuard allowedRoles={['provider']} onNavigate={navigate} redirectTo="/provider">
        <ProviderDashboardPage onNavigate={navigate} />
      </RoleGuard>
    );
  } else {
    content = <NotFoundPage onNavigate={navigate} />;
  }

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink paper-grain">
      <a href="#main-content" className="skip-link">
        Chuyển đến nội dung chính
      </a>
      <SiteHeader currentPath={pathname} onNavigate={navigate} />
      {error && !errorDismissed && (
        <div role="alert" className="border-b border-danger-border bg-danger-soft text-danger">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-1.5 flex items-center gap-2.5 text-xs sm:text-sm">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <p className="flex-1 py-1.5 font-medium">{error}</p>
            <button
              type="button"
              onClick={() => refreshAll()}
              className="min-h-9 px-3 rounded-lg bg-danger/10 hover:bg-danger/20 font-semibold whitespace-nowrap cursor-pointer transition-colors"
            >
              Thử lại
            </button>
            <button
              type="button"
              aria-label="Đóng thông báo lỗi"
              onClick={() => setErrorDismissed(true)}
              className="w-9 h-9 inline-flex items-center justify-center shrink-0 rounded-lg hover:bg-danger/10 cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
      <main id="main-content" tabIndex={-1} key={pathname} className="flex-1 page-enter focus:outline-none">
        <Suspense fallback={<PageFallback />}>{content}</Suspense>
      </main>
      <SiteFooter onNavigate={navigate} />
      {pathname !== '/auth' && (
        <LucianBackToTop
          bottomOffsetClass={
            aiStatus.enabled && currentUser?.role === 'customer'
              ? 'bottom-24 right-4 lg:bottom-24 lg:right-6'
              : 'bottom-20 right-4 lg:bottom-6 lg:right-6'
          }
        />
      )}
      {aiStatus.enabled && currentUser?.role === 'customer' && (
        <Suspense fallback={null}>
          <ChatWidget onNavigate={navigate} />
        </Suspense>
      )}
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <AppRouter />
    </AppProvider>
  );
}