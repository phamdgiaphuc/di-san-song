import React, { useCallback, useEffect, useState } from 'react';
import { Lock, Trash2, Unlock } from 'lucide-react';
import { adminFetch } from '../../api/adminApi';
import { useAdminAuth } from '../../context/AdminAuthContext';
import { StatusPill } from '../ui';

export function UsersManagementTab() {
  const { isSuperAdmin, confirmAction } = useAdminAuth();
  const [users, setUsers] = useState<any[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const res = await adminFetch('/api/v1/admin/users');
    setUsers(res.data || []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleAction = async (
    u: any,
    action: 'lock' | 'unlock' | 'delete'
  ) => {
    if (!(await confirmAction(`Thực hiện "${action}" trên tài khoản ${u.email}`))) return;
    setMsg(null);
    try {
      await adminFetch(`/api/v1/admin/users/${u.id}/action`, {
        method: 'POST',
        body: JSON.stringify({ action, reason: `Admin action: ${action}` }),
      });
      setMsg({
        ok: true,
        text: `Đã thực hiện ${action} cho ${u.email}.`,
      });
      await load();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Thao tác thất bại.' });
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display font-bold text-2xl text-ink">
          Quản lý tài khoản
        </h2>
        <p className="mt-1 text-sm text-ink-muted">
          Content Manager có thể khóa/mở tài khoản. Chỉ Super Admin được xóa tài khoản.
        </p>
      </div>

      {msg && (
        <div
          className={`px-4 py-2.5 rounded-lg text-xs border break-all ${
            msg.ok
              ? 'bg-success-soft border-success-border text-success-strong'
              : 'bg-danger-soft border-danger-border text-danger'
          }`}
        >
          {msg.text}
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-border-warm bg-surface">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="bg-cream border-b border-border-warm text-ink-muted">
              <th className="py-3 px-4">Họ tên</th>
              <th className="py-3 px-4">Email / SĐT</th>
              <th className="py-3 px-4">Vai trò</th>
              <th className="py-3 px-4">Trạng thái</th>
              <th className="py-3 px-4 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-parchment">
            {users.map((u) => (
              <tr key={u.id}>
                <td className="py-3 px-4 font-medium text-ink">{u.full_name}</td>
                <td className="py-3 px-4 font-mono">
                  <p>{u.email}</p>
                  <p className="text-[11px] text-ink-muted">{u.phone || '—'}</p>
                </td>
                <td className="py-3 px-4 font-mono">{(u.roles || []).join(', ')}</td>
                <td className="py-3 px-4">
                  <StatusPill status={u.status} />
                </td>
                <td className="py-3 px-4 text-right">
                  <div className="inline-flex flex-wrap justify-end gap-1.5">
                    {u.status === 'active' ? (
                      <button
                        type="button"
                        onClick={() => handleAction(u, 'lock')}
                        className="px-2.5 min-h-11 py-1 rounded border border-border text-xs inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Lock className="w-3 h-3" /> Khóa
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleAction(u, 'unlock')}
                        className="px-2.5 min-h-11 py-1 rounded border border-success-border bg-success-soft text-success-strong text-xs inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Unlock className="w-3 h-3" /> Mở khóa
                      </button>
                    )}
                    {isSuperAdmin && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleAction(u, 'delete')}
                          className="px-2.5 min-h-11 py-1 rounded border border-danger-border bg-danger-soft text-danger text-xs inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" /> Xóa
                        </button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
