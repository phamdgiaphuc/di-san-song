import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Lock, Search, Trash2, Unlock } from 'lucide-react';
import { adminFetch } from '../../api/adminApi';
import { useAdminAuth } from '../../context/AdminAuthContext';
import { AlertNotice, EmptyState, PageHeader, StatusPill } from '../ui';

const ROLE_LABELS: Record<string, { label: string; cls: string }> = {
  super_admin: { label: 'Super Admin', cls: 'bg-accent-soft text-accent border border-accent-border' },
  provider: { label: 'Làng nghề (Provider)', cls: 'bg-gold-soft text-gold border border-gold-border' },
  customer: { label: 'Du khách (User)', cls: 'bg-surface-muted text-ink-body border border-border-warm' },
};

export function UsersManagementTab() {
  const { adminUser, confirmAction } = useAdminAuth();
  const [users, setUsers] = useState<any[]>([]);
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await adminFetch('/api/v1/admin/users');
      setUsers(res.data || []);
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Không tải được danh sách người dùng.' });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    return users.filter((u) => {
      if (roleFilter !== 'all' && !(u.roles || []).includes(roleFilter)) return false;
      const q = search.trim().toLowerCase();
      if (!q) return true;
      return (
        (u.full_name || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.phone || '').toLowerCase().includes(q)
      );
    });
  }, [users, roleFilter, search]);

  const handleAction = async (u: any, action: 'lock' | 'unlock' | 'delete') => {
    if (busyId) return;
    const actionLabel =
      action === 'lock' ? 'Khóa' : action === 'unlock' ? 'Mở khóa' : 'Xóa vĩnh viễn';
    if (!(await confirmAction(`${actionLabel} tài khoản ${u.email}`))) return;
    setBusyId(u.id);
    setMsg(null);
    try {
      await adminFetch(`/api/v1/admin/users/${u.id}/action`, {
        method: 'POST',
        body: JSON.stringify({ action, reason: `Admin action: ${action}` }),
      });
      setMsg({
        ok: true,
        text: `Đã thực hiện "${actionLabel}" trên tài khoản ${u.email}.`,
      });
      await load();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Thao tác thất bại.' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Định danh & Phân quyền"
        title="Quản lý Tài khoản người dùng"
        description="Quản lý danh sách tài khoản du khách, làng nghề và quản trị viên; khóa, mở khóa hoặc xóa tài khoản vi phạm."
      />

      {msg && <AlertNotice ok={msg.ok} text={msg.text} onClose={() => setMsg(null)} />}

      <div className="rounded-2xl border border-border-warm bg-surface p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-[var(--shadow-soft)]">
        <div className="flex flex-wrap gap-1.5">
          {[
            ['all', 'Tất cả'],
            ['customer', 'Du khách'],
            ['provider', 'Làng nghề'],
            ['super_admin', 'Super Admin'],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setRoleFilter(id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                roleFilter === id
                  ? 'bg-accent text-white'
                  : 'bg-surface-muted text-ink-muted hover:text-ink'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-64">
          <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm họ tên, email, SĐT..."
            className="w-full h-10 pl-9 pr-3 rounded-xl bg-canvas border border-border text-xs text-ink"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="Không tìm thấy tài khoản nào"
          hint="Thử chọn nhóm vai trò khác hoặc xóa từ khóa tìm kiếm."
        />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-border-warm bg-surface shadow-[var(--shadow-soft)]">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-cream border-b border-border-warm text-ink-muted">
                <th className="py-3.5 px-4">Người dùng</th>
                <th className="py-3.5 px-4">Liên hệ</th>
                <th className="py-3.5 px-4">Vai trò</th>
                <th className="py-3.5 px-4">Trạng thái</th>
                <th className="py-3.5 px-4 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-warm/70">
              {filtered.map((u) => (
                <tr key={u.id}>
                  <td className="py-3.5 px-4">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="w-8 h-8 rounded-lg bg-accent-soft text-accent font-bold text-xs flex items-center justify-center shrink-0"
                        aria-hidden="true"
                      >
                        {(u.full_name || 'U').trim().charAt(0).toUpperCase()}
                      </span>
                      <span className="font-semibold text-ink">{u.full_name}</span>
                    </div>
                  </td>
                  <td className="py-3.5 px-4 font-mono">
                    <p className="text-ink">{u.email}</p>
                    <p className="text-[11px] text-ink-muted mt-0.5">{u.phone || '—'}</p>
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="flex flex-wrap gap-1">
                      {(u.roles || []).map((r: string) => {
                        const meta = ROLE_LABELS[r];
                        return (
                          <span
                            key={r}
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                              meta?.cls || 'bg-surface-muted text-ink'
                            }`}
                          >
                            {meta?.label || r}
                          </span>
                        );
                      })}
                    </div>
                  </td>
                  <td className="py-3.5 px-4">
                    <StatusPill status={u.status} />
                  </td>
                  <td className="py-3.5 px-4 text-right">
                    {u.id === adminUser?.id ? (
                      <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-surface-muted text-[11px] font-medium text-ink-muted">
                        Tài khoản hiện tại
                      </span>
                    ) : u.status === 'deleted' ? (
                      <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-danger-soft text-[11px] font-semibold text-danger">
                        Đã xóa vĩnh viễn
                      </span>
                    ) : (
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        {u.status === 'active' ? (
                          <button
                            type="button"
                            disabled={busyId === u.id}
                            onClick={() => handleAction(u, 'lock')}
                            className="px-3 min-h-9 py-1 rounded-xl border border-border bg-canvas hover:border-accent disabled:opacity-50 text-xs font-medium text-ink inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Lock className="w-3 h-3" /> Khóa
                          </button>
                        ) : u.status === 'locked' ? (
                          <button
                            type="button"
                            disabled={busyId === u.id}
                            onClick={() => handleAction(u, 'unlock')}
                            className="px-3 min-h-9 py-1 rounded-xl border border-success-border bg-success-soft disabled:opacity-50 text-success-strong text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Unlock className="w-3 h-3" /> Mở khóa
                          </button>
                        ) : null}
                        <button
                          type="button"
                          disabled={busyId === u.id}
                          onClick={() => handleAction(u, 'delete')}
                          className="px-3 min-h-9 py-1 rounded-xl border border-danger-border bg-danger-soft disabled:opacity-50 text-danger text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" /> Xóa
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
