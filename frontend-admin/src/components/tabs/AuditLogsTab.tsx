import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { adminFetch } from '../../api/adminApi';

export function AuditLogsTab() {
  const [logs, setLogs] = useState<any[]>([]);
  const [chainResult, setChainResult] = useState<{
    ok: boolean;
    total_checked: number;
    broken_id: number | null;
  } | null>(null);

  const load = useCallback(async () => {
    const res = await adminFetch('/api/v1/admin/audit-logs?limit=100');
    setLogs(res.data || []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleVerifyChain = async () => {
    const res = await adminFetch('/api/v1/admin/audit-logs/verify-chain', {
      method: 'POST',
    });
    setChainResult(res);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display font-bold text-2xl text-ink">
            Nhật ký Audit bất biến
          </h2>
          <p className="text-xs text-ink-muted">
            Mỗi thao tác Admin & đọc dữ liệu PII được băm nối chuỗi SHA-256 (`prev_hash` → `hash`)
            và khóa chống UPDATE/DELETE tại tầng CSDL.
          </p>
        </div>
        <button
          type="button"
          onClick={handleVerifyChain}
          className="px-4 min-h-11 py-2 rounded-lg bg-success-strong text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
        >
          <ShieldCheck className="w-4 h-4" />
          <span>Xác minh Hash Chain</span>
        </button>
      </div>

      {chainResult && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs flex items-center gap-2 ${
            chainResult.ok
              ? 'bg-success-soft border-success-border text-success-strong'
              : 'bg-danger-soft border-danger-border text-danger'
          }`}
        >
          {chainResult.ok ? (
            <>
              <CheckCircle2 className="w-4 h-4" />
              <span>
                Chuỗi Hash Chain toàn vẹn 100%! Đã kiểm tra {chainResult.total_checked} bản ghi.
              </span>
            </>
          ) : (
            <>
              <ShieldAlert className="w-4 h-4" />
              <span>Phát hiện sai lệch chuỗi tại bản ghi ID #{chainResult.broken_id}!</span>
            </>
          )}
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-border-warm bg-surface">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="bg-cream border-b border-border-warm text-ink-muted">
              <th className="py-3 px-3">ID</th>
              <th className="py-3 px-3">Hành động</th>
              <th className="py-3 px-3">Đối tượng</th>
              <th className="py-3 px-3">Actor</th>
              <th className="py-3 px-3">Hash (SHA-256)</th>
              <th className="py-3 px-3">Thời gian</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-parchment">
            {logs.map((row) => (
              <tr key={row.id}>
                <td className="py-2.5 px-3 font-mono">#{row.id}</td>
                <td className="py-2.5 px-3 font-mono font-semibold text-accent">
                  {row.action}
                  {row.is_pii_read && (
                    <span className="ml-1.5 px-1.5 py-0.5 rounded bg-warning-soft text-warning text-[10px]">
                      PII
                    </span>
                  )}
                </td>
                <td className="py-2.5 px-3 font-mono">
                  {row.entity_type} {row.entity_id ? `(${row.entity_id.slice(0, 12)})` : ''}
                </td>
                <td className="py-2.5 px-3 font-mono text-[11px] text-ink-muted">
                  {row.actor_id || 'system'}
                </td>
                <td className="py-2.5 px-3 font-mono text-[11px] text-ink-muted">
                  {row.hash.slice(0, 16)}…
                </td>
                <td className="py-2.5 px-3 font-mono text-[11px]">
                  {new Date(row.created_at).toLocaleString('vi-VN')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
