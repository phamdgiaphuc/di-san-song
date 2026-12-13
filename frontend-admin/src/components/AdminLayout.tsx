import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  BookOpenCheck,
  Clock,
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

type AdminTabId =
  | 'analytics'
  | 'bookings'
  | 'refunds'
  | 'providers'
  | 'tours'
  | 'users'
  | 'config'
  | 'audit';

function SessionCountdown({ expiresAt }: { expiresAt: string | null }) {
  const [secs, setSecs] = useState(1800);
  useEffect(() => {
    if (!expiresAt) return;
    const update = () => {
      setSecs(Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000)));
    };
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [expiresAt]);
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  const tone =
    secs <= 60
      ? 'bg-[#FBE4E1] border-[#F2C4BE] text-[#9B2C20]'
      : secs <= 300
        ? 'bg-[#FBEFD5] border-[#EBD3A0] text-[#8A5A0B]'
        : 'bg-[#F7F0E3] border-[#E4DAC9] text-[#6C5E52]';
  return (
    <div
      className={`hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-lg border ${tone}`}
      role="timer"
      aria-label="Thời gian còn lại của phiên"
    >
      <Clock className="w-3.5 h-3.5" aria-hidden="true" />
      <span className="text-xs">{secs <= 300 ? 'Sắp hết phiên:' : 'Phiên còn:'}</span>
      <span className="font-mono text-xs font-semibold tabular-nums">
        {String(m).padStart(2, '0')}:{String(s).padStart(2, '0')}
      </span>
    </div>
  );
}

export function AdminLayout() {
  const { adminUser, isSuperAdmin, expiresAt, logout } = useAdminAuth();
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
    { id: 'refunds', label: 'Hoàn tiền', icon: RotateCcw, superAdminOnly: true },
    { id: 'providers', label: 'Duyệt Làng nghề', icon: Store },
    { id: 'tours', label: 'Kiểm duyệt Tour', icon: BookOpenCheck },
    { id: 'users', label: 'Tài khoản', icon: Users },
    { id: 'config', label: 'Cấu hình hệ thống', icon: Settings, superAdminOnly: true },
    { id: 'audit', label: 'Nhật ký Audit', icon: FileCheck2, superAdminOnly: true },
  ];

  const visibleNav = navItems.filter((item) => !item.superAdminOnly || isSuperAdmin);
  const groups: Array<{ title: string; ids: AdminTabId[] }> = [
    { title: 'Vận hành', ids: ['analytics', 'bookings', 'refunds'] },
    { title: 'Kiểm duyệt', ids: ['providers', 'tours', 'users'] },
    { title: 'Hệ thống', ids: ['config', 'audit'] },
  ];
  const initial = adminUser.fullName.trim().charAt(0).toUpperCase();

  return (
    <div className="min-h-screen flex flex-col bg-[#FBF7EE] paper-grain">
      <header className="sticky top-0 z-30 bg-[#FFFDF8]/90 backdrop-blur-md border-b border-[#E4DAC9]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#3A2D23] to-[#2C221A] flex items-center justify-center shrink-0 shadow-sm">
              <ShieldCheck className="w-5 h-5 text-[#F59E0B]" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="font-display font-bold text-lg text-[#2C221A] leading-none truncate">
                Di Sản Sống · Admin
              </p>
              <p className="text-[11px] font-medium text-[#AD421E] mt-1 truncate">
                {isSuperAdmin ? 'Super Admin (tích hợp Analyst)' : 'Content Manager'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 sm:gap-4 shrink-0">
            <SessionCountdown expiresAt={expiresAt} />
            <span className="hidden md:inline-flex items-center gap-2 text-xs font-medium text-[#2C221A]">
              <span
                className="w-8 h-8 rounded-full bg-[#F9EBE4] text-[#AD421E] inline-flex items-center justify-center text-xs font-semibold"
                aria-hidden="true"
              >
                {initial}
              </span>
              {adminUser.fullName}
            </span>
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#DDD1BE] bg-[#FFFDF8] hover:border-[#AD421E] hover:text-[#AD421E] text-xs font-medium transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Đăng xuất</span>
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6">
        <aside className="lg:col-span-3 min-w-0">
          <nav
            aria-label="Điều hướng quản trị"
            className="rounded-2xl bg-[#2C221A] p-2.5 lg:p-3 shadow-[var(--shadow-soft)] lg:sticky lg:top-22 flex lg:block gap-1 overflow-x-auto"
          >
            {groups.map((g) => {
              const items = visibleNav.filter((i) => g.ids.includes(i.id));
              if (items.length === 0) return null;
              return (
                <div key={g.title} className="flex lg:block gap-1 lg:mb-3 last:mb-0 shrink-0">
                  <p className="hidden lg:block px-3 pt-1 pb-1.5 text-[10px] font-semibold tracking-[0.14em] uppercase text-[#A89A8A]">
                    {g.title}
                  </p>
                  {items.map((item) => {
                    const Icon = item.icon;
                    const active = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setActiveTab(item.id)}
                        aria-current={active ? 'page' : undefined}
                        className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-medium text-left whitespace-nowrap transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#AD421E] text-white shadow-sm'
                            : 'text-[#E4D8C8] hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </nav>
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
