import React, { useState } from 'react';
import {
  BarChart3,
  BookOpenCheck,
  ChevronRight,
  CreditCard,
  FileCheck2,
  LogOut,
  RotateCcw,
  Settings,
  ShieldCheck,
  Store,
  Users,
} from 'lucide-react';
import { useAdminAuth } from '../context/AdminAuthContext';
import { AnalyticsOverviewTab } from './tabs/AnalyticsOverviewTab';
import { AuditLogsTab } from './tabs/AuditLogsTab';
import { BookingsManagementTab } from './tabs/BookingsManagementTab';
import { ProvidersModerationTab } from './tabs/ProvidersModerationTab';
import { RefundsManagementTab } from './tabs/RefundsManagementTab';
import { SystemConfigTab } from './tabs/SystemConfigTab';
import { ToursModerationTab } from './tabs/ToursModerationTab';
import { UsersManagementTab } from './tabs/UsersManagementTab';
import { AdminThemeToggle } from './ui';

type AdminTabId =
  | 'analytics'
  | 'bookings'
  | 'refunds'
  | 'providers'
  | 'tours'
  | 'users'
  | 'config'
  | 'audit';

export function AdminLayout() {
  const { adminUser, isSuperAdmin, logout } = useAdminAuth();
  const [activeTab, setActiveTab] = useState<AdminTabId>(() =>
    isSuperAdmin ? 'analytics' : 'providers'
  );

  if (!adminUser) return null;

  const navItems: Array<{
    id: AdminTabId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    superAdminOnly?: boolean;
  }> = [
    { id: 'analytics', label: 'Tổng quan & Phân tích', icon: BarChart3, superAdminOnly: true },
    { id: 'bookings', label: 'Đơn đặt & Thanh toán', icon: CreditCard, superAdminOnly: true },
    { id: 'refunds', label: 'Phê duyệt Hoàn tiền', icon: RotateCcw, superAdminOnly: true },
    { id: 'providers', label: 'Hồ sơ Làng nghề', icon: Store },
    { id: 'tours', label: 'Kiểm duyệt Tour', icon: BookOpenCheck },
    { id: 'users', label: 'Tài khoản người dùng', icon: Users },
    { id: 'config', label: 'Cấu hình hệ thống', icon: Settings, superAdminOnly: true },
    { id: 'audit', label: 'Nhật ký WORM Audit', icon: FileCheck2, superAdminOnly: true },
  ];

  const visibleNav = navItems.filter((item) => !item.superAdminOnly || isSuperAdmin);
  const activeNavObj = visibleNav.find((i) => i.id === activeTab);

  const groups: Array<{ title: string; ids: AdminTabId[] }> = [
    { title: 'Điều hành & Tài chính', ids: ['analytics', 'bookings', 'refunds'] },
    { title: 'Kiểm duyệt nội dung', ids: ['providers', 'tours', 'users'] },
    { title: 'Cấu hình & Bảo mật', ids: ['config', 'audit'] },
  ];
  const initial = adminUser.fullName.trim().charAt(0).toUpperCase();

  return (
    <div className="min-h-screen flex flex-col bg-canvas paper-grain">
      {/* Top Command Header */}
      <header className="sticky top-0 z-30 bg-surface/92 backdrop-blur-md border-b border-border-warm shadow-[var(--shadow-soft)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-night border border-[#D49B35]/35 flex items-center justify-center shrink-0 shadow-xs">
              <ShieldCheck className="w-5 h-5 text-[#F0C66F]" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex items-center gap-2">
              <div>
                <p className="font-display font-bold text-lg text-ink leading-none truncate">
                  Di Sản Sống · Admin
                </p>
                <p className="text-[11px] font-semibold text-accent mt-1 truncate">
                  {isSuperAdmin ? 'Super Admin · Analyst' : 'Content Manager'}
                </p>
              </div>
              {activeNavObj && (
                <div className="hidden md:flex items-center gap-1.5 pl-3 ml-2 border-l border-border-warm text-xs text-ink-muted">
                  <ChevronRight className="w-3.5 h-3.5 opacity-60" />
                  <span className="font-semibold text-ink">{activeNavObj.label}</span>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <AdminThemeToggle />

            <div className="hidden md:flex items-center gap-2.5 pl-1.5 pr-3 py-1 rounded-xl border border-border-warm bg-canvas">
              <span
                className="w-7 h-7 rounded-lg bg-accent-soft text-accent inline-flex items-center justify-center text-xs font-bold"
                aria-hidden="true"
              >
                {initial}
              </span>
              <div className="leading-tight">
                <p className="text-xs font-semibold text-ink max-w-[180px] truncate">
                  {adminUser.fullName}
                </p>
                <p className="font-mono text-[10px] text-ink-muted max-w-[180px] truncate">
                  {adminUser.email}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-1.5 px-3.5 min-h-10 py-2 rounded-xl border border-border bg-surface hover:border-accent hover:text-accent text-xs font-semibold text-ink transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Đăng xuất</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="lg:col-span-3 min-w-0 lg:sticky lg:top-22 space-y-3">
          <nav
            aria-label="Điều hướng quản trị"
            className="rounded-3xl bg-night border border-white/10 p-3 shadow-[var(--shadow-card)] flex lg:block gap-1.5 overflow-x-auto"
          >
            {groups.map((g) => {
              const items = visibleNav.filter((i) => g.ids.includes(i.id));
              if (items.length === 0) return null;
              return (
                <div key={g.title} className="flex lg:block gap-1 lg:mb-4 last:mb-0 shrink-0">
                  <p className="hidden lg:block px-3 pt-1 pb-1.5 text-[10px] font-bold tracking-[0.15em] uppercase text-[#A89A8A]">
                    {g.title}
                  </p>
                  <div className="flex lg:flex-col gap-1">
                    {items.map((item) => {
                      const Icon = item.icon;
                      const active = activeTab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setActiveTab(item.id)}
                          aria-current={active ? 'page' : undefined}
                          className={`w-full flex items-center gap-2.5 px-3.5 min-h-11 py-2.5 rounded-xl text-xs font-semibold text-left whitespace-nowrap transition-all cursor-pointer ${
                            active
                              ? 'bg-accent text-white shadow-sm'
                              : 'text-night-text hover:bg-white/10 hover:text-white'
                          }`}
                        >
                          <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </nav>

          <div className="hidden lg:block rounded-2xl border border-border-warm bg-surface p-4 text-[11px] text-ink-muted space-y-1 shadow-[var(--shadow-soft)]">
            <p className="font-mono font-bold text-ink">Endpoint: admin-api :8001</p>
            <p>Phiên đơn bảo mật · Tự động ghi nhận chuỗi băm Audit SHA-256.</p>
          </div>
        </aside>

        <main key={activeTab} className="lg:col-span-9 min-w-0 tab-enter">
          {activeTab === 'analytics' && isSuperAdmin && <AnalyticsOverviewTab />}
          {activeTab === 'bookings' && isSuperAdmin && <BookingsManagementTab />}
          {activeTab === 'refunds' && isSuperAdmin && <RefundsManagementTab />}
          {activeTab === 'providers' && <ProvidersModerationTab />}
          {activeTab === 'tours' && <ToursModerationTab />}
          {activeTab === 'users' && <UsersManagementTab />}
          {activeTab === 'config' && isSuperAdmin && <SystemConfigTab />}
          {activeTab === 'audit' && isSuperAdmin && <AuditLogsTab />}
        </main>
      </div>
    </div>
  );
}
