import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Eye, Search, ShieldAlert, ShieldCheck } from 'lucide-react';
import { adminFetch } from '../../api/adminApi';
import { AlertNotice, EmptyState, PageHeader } from '../ui';

export function AuditLogsTab() {
  const [logs, setLogs] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [onlyPii, setOnlyPii] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [chainResult, setChainResult] = useState<{
    ok: boolean;
    total_checked: number;
    broken_id: number | null;
  } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await adminFetch('/api/v1/admin/audit-logs?limit=100');
      setLogs(res.data || []);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Không tải được nhật ký audit.');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleVerifyChain = async () => {
    setVerifying(true);
    setErrMsg(null);
    try {
      const res = await adminFetch('/api/v1/admin/audit-logs/verify-chain', {
        method: 'POST',
      });
      setChainResult(res);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Kiểm định chuỗi băm thất bại.');
    } finally {
      setVerifying(false);
    }
  };

  const filtered = useMemo(() => {
    return logs.filter((row) => {
      if (onlyPii && !row.is_pii_read) return false;
      const q = search.trim().toLowerCase();
      if (!q) return true;
      return (
        (row.action || '').toLowerCase().includes(q) ||
        (row.entity_type || '').toLowerCase().includes(q) ||
        (row.actor_id || '').toLowerCase().includes(q) ||
        (row.hash || '').toLowerCase().includes(q)
      );
    });
  }, [logs, search, onlyPii]);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="An toàn thông tin · WORM Ledger"
        title="Nhật ký Audit nối chuỗi SHA-256"
        description="Mọi hành động quản trị và truy xuất PII đều nối băm (prev_hash → hash) và bị chặn UPDATE/DELETE bởi trigger tầng CSDL."
        actions={
          <button
            type="button"
            disabled={verifying}
            onClick={handleVerifyChain}
            className="px-4 min-h-10 py-2 rounded-xl bg-success-strong hover:bg-success-hover disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-2xs cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>{verifying ? 'Đang kiểm định chuỗi...' : 'Xác minh toàn vẹn Hash Chain'}</span>
          </button>
        }
      />

      {errMsg && <AlertNotice ok={false} text={errMsg} onClose={() => setErrMsg(null)} />}

      {chainResult && (
        <div
          role="status"
          className={`px-5 py-4 rounded-2xl border text-xs sm:text-sm font-semibold flex items-center gap-3 ${
            chainResult.ok
              ? 'bg-success-soft border-success-border text-success-strong'
              : 'bg-danger-soft border-danger-border text-danger'
          }`}
        >
          {chainResult.ok ? (
            <>
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              <div>
                <p>Chuỗi băm WORM SHA-256 toàn vẹn 100%!</p>
                <p className="text-xs font-normal opacity-90 mt-0.5">
                  Đã kiểm tra liên kết mật mã trên toàn bộ {chainResult.total_checked} bản ghi nối tiếp.
                </p>
              </div>
            </>
          ) : (
            <>
              <ShieldAlert className="w-5 h-5 shrink-0" />
              <span>
                CẢNH BÁO: Phát hiện đứt gãy chuỗi băm tại bản ghi ID #{chainResult.broken_id}!
              </span>
            </>
          )}
        </div>
      )}

      {/* Search & PII Filter */}
      <div className="rounded-2xl border border-border-warm bg-surface p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-[var(--shadow-soft)]">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo action, entity, actor hoặc mã hash..."
            className="w-full h-10 pl-9 pr-3 rounded-xl bg-canvas border border-border text-xs text-ink"
          />
        </div>

        <button
          type="button"
          onClick={() => setOnlyPii((v) => !v)}
          aria-pressed={onlyPii}
          className={`h-10 px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
            onlyPii
              ? 'border-warning-border bg-warning-soft text-warning-strong'
              : 'border-border bg-canvas text-ink-body hover:border-accent'
          }`}
        >
          <Eye className="w-3.5 h-3.5" />
          <span>Chỉ hiện truy cập PII</span>
        </button>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="Không có bản ghi Audit nào khớp bộ lọc"
          hint="Thử tắt bộ lọc PII hoặc xóa từ khóa tìm kiếm."
        />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-border-warm bg-surface shadow-[var(--shadow-soft)]">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-cream border-b border-border-warm text-ink-muted">
                <th className="py-3.5 px-3.5">Seq</th>
                <th className="py-3.5 px-3.5">Hành động</th>
                <th className="py-3.5 px-3.5">Đối tượng</th>
                <th className="py-3.5 px-3.5">Actor</th>
                <th className="py-3.5 px-3.5">Chữ ký chuỗi (SHA-256)</th>
                <th className="py-3.5 px-3.5 text-right">Thời gian</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-warm/70">
              {filtered.map((row) => (
                <tr key={row.id}>
                  <td className="py-3 px-3.5 font-mono font-bold text-ink">#{row.id}</td>
                  <td className="py-3 px-3.5 font-mono font-semibold text-accent">
                    {row.action}
                    {row.is_pii_read && (
                      <span className="ml-1.5 px-1.5 py-0.5 rounded bg-warning-soft border border-warning-border text-warning-strong text-[10px] font-bold">
                        PII
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-3.5 font-mono text-ink-body">
                    {row.entity_type}{' '}
                    {row.entity_id ? (
                      <span className="text-ink-muted">({row.entity_id.slice(0, 12)})</span>
                    ) : (
                      ''
                    )}
                  </td>
                  <td className="py-3 px-3.5 font-mono text-[11px] text-ink-muted">
                    {row.actor_id || 'system'}
                  </td>
                  <td className="py-3 px-3.5">
                    <span
                      title={row.hash}
                      className="px-2 py-0.5 rounded bg-surface-muted font-mono text-[11px] text-ink-body"
                    >
                      {row.hash.slice(0, 16)}…
                    </span>
                  </td>
                  <td className="py-3 px-3.5 text-right font-mono text-[11px] text-ink-muted whitespace-nowrap">
                    {new Date(row.created_at).toLocaleString('vi-VN')}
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
