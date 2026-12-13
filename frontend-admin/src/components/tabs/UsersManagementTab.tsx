import React, { useCallback, useEffect, useState } from 'react';
import { KeyRound, Lock, Trash2, Unlock } from 'lucide-react';
import { adminFetch } from '../../api/adminApi';
import { useAdminAuth } from '../../context/AdminAuthContext';
import { StatusPill } from '../ui';

export function UsersManagementTab() {
  const { isSuperAdmin, requestMfaCode } = useAdminAuth();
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
    action: 'lock' | 'unlock' | 'delete' | 'reset_mfa'
  ) => {
    const mfa = await requestMfaCode(`Thực hiện "${action}" trên tài khoản ${u.email}`);
    if (!mfa) return;
    setMsg(null);
    try {
      const res = await adminFetch(`/api/v1/admin/users/${u.id}/action`, {
        method: 'POST',
        mfaToken: mfa,
        body: JSON.stringify({ action, reason: `Admin action: ${action}` }),
      });
      setMsg({
        ok: true,
        text: res.otpauth_uri
          ? `Đã reset MFA cho ${u.email}. URI mới: ${res.otpauth_uri}`
          : `Đã thực hiện ${action} cho ${u.email}.`,
      });
      await load();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Thao tác thất bại.' });
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display font-bold text-2xl text-[#2C221A]">
          Quản lý tài khoản
        </h2>
        <p className="mt-1 text-sm text-[#6C5E52]">
          Content Manager có thể khóa/mở tài khoản. Chỉ Super Admin được xóa tài khoản và đặt lại MFA.
        </p>
      </div>

      {msg && (
        <div
          className={`px-4 py-2.5 rounded-lg text-xs border break-all ${
            msg.ok
              ? 'bg-[#DCFCE7] border-[#BBF7D0] text-[#166534]'
              : 'bg-[#FEE2E2] border-[#FCA5A5] text-[#991B1B]'
          }`}
        >
          {msg.text}
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-[#E4DAC9] bg-[#FFFDF8]">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="bg-[#F7F0E3] border-b border-[#E4DAC9] text-[#6C5E52]">
              <th className="py-3 px-4">Họ tên</th>
              <th className="py-3 px-4">Email / SĐT</th>
              <th className="py-3 px-4">Vai trò</th>
              <th className="py-3 px-4">Trạng thái</th>
              <th className="py-3 px-4 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EFE6D6]">
            {users.map((u) => (
              <tr key={u.id}>
                <td className="py-3 px-4 font-medium text-[#2C221A]">{u.full_name}</td>
                <td className="py-3 px-4 font-mono">
                  <p>{u.email}</p>
                  <p className="text-[11px] text-[#6C5E52]">{u.phone || '—'}</p>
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
                        className="px-2.5 py-1 rounded border border-[#DDD1BE] text-xs inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Lock className="w-3 h-3" /> Khóa
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleAction(u, 'unlock')}
                        className="px-2.5 py-1 rounded border border-[#86EFAC] bg-[#DCFCE7] text-[#166534] text-xs inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Unlock className="w-3 h-3" /> Mở khóa
                      </button>
                    )}
                    {isSuperAdmin && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleAction(u, 'reset_mfa')}
                          className="px-2.5 py-1 rounded border border-[#DDD1BE] text-xs inline-flex items-center gap-1 cursor-pointer"
                        >
                          <KeyRound className="w-3 h-3" /> Reset MFA
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAction(u, 'delete')}
                          className="px-2.5 py-1 rounded border border-[#FCA5A5] bg-[#FEF2F2] text-[#991B1B] text-xs inline-flex items-center gap-1 cursor-pointer"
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
