import React, { useEffect, useState } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { SiteHeader } from './components/SiteHeader';
import { SiteFooter } from './components/SiteFooter';
import { HomePage } from './pages/HomePage';
import { ToursPage } from './pages/ToursPage';
import { TourDetailPage } from './pages/TourDetailPage';
import { LeaderboardPage } from './pages/LeaderboardPage';
import { ProviderPublicPage } from './pages/ProviderPublicPage';
import { PassportPage } from './pages/PassportPage';
import { JourneyPage } from './pages/JourneyPage';
import { AuthPage } from './pages/AuthPage';
import { ProviderDashboardPage } from './pages/ProviderDashboardPage';
import { MockPayPage } from './pages/MockPayPage';
import { NotFoundPage } from './pages/NotFoundPage';
import {
  CRAFT_CATEGORIES,
  type CraftCategory,
  type UserRole,
} from './types/domain';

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
  const { currentUser, loading } = useApp();
  if (loading) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-16 text-center text-sm text-[#6C5E52]">
        Đang tải dữ liệu phiên...
      </div>
    );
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
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <h1 className="font-display text-2xl font-bold text-[#2C221A]">
          Không đúng vai trò truy cập
        </h1>
        <p className="mt-2 text-sm text-[#6C5E52]">
          Trang này chỉ dành cho vai trò {allowedRoles.join(' / ')}.
        </p>
        <button
          type="button"
          onClick={() => onNavigate(currentUser.role === 'provider' ? '/provider' : '/')}
          className="mt-5 px-5 py-2.5 rounded-lg bg-[#AD421E] text-[#FFFDF8] text-sm font-medium cursor-pointer"
        >
          Về trang chính của bạn
        </button>
      </div>
    );
  }
  return <>{children}</>;
}

function AppRouter() {
  const { refreshAll } = useApp();
  const [locationStr, setLocationStr] = useState(
    () => window.location.pathname + window.location.search
  );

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
    refreshAll();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const url = new URL(locationStr, 'http://localhost');
  const pathname = url.pathname;
  const searchParams = url.searchParams;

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
    content = <TourDetailPage tourId={tourId} onNavigate={navigate} />;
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
    <div className="min-h-screen flex flex-col bg-[#FBF7EE] text-[#2C221A] paper-grain">
      <SiteHeader currentPath={pathname} onNavigate={navigate} />
      <main key={pathname} className="flex-1 page-enter">
        {content}
      </main>
      <SiteFooter onNavigate={navigate} />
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
