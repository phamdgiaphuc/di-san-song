import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  Filter,
  Link2,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { adminFetch } from '../../api/adminApi';
import {
  AlertNotice,
  Button,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  LoadMoreFooter,
  PageHeader,
  Skeleton,
} from '../ui';

const ACTION_LABELS: Record<string, string> = {
  SYSTEM_SEED: 'Khởi tạo dữ liệu mẫu hệ thống',
  SYSTEM_BOOTSTRAP: 'Khởi tạo hệ thống',
  SUPER_ADMIN_BOOTSTRAP: 'Khởi tạo Super Admin',
  USER_REGISTER: 'Đăng ký tài khoản người dùng',
  USER_LOGIN: 'Người dùng đăng nhập',
  USER_LOGOUT: 'Người dùng đăng xuất',
  ADMIN_LOGIN: 'Đăng nhập quản trị',
  ADMIN_LOGOUT: 'Đăng xuất quản trị',
  READ_PII: 'Truy xuất dữ liệu cá nhân',
  VERIFY_PROVIDER: 'Thẩm định làng nghề',
  PROVIDER_VERIFY: 'Thẩm định làng nghề',
  APPROVE: 'Phê duyệt',
  REJECT: 'Từ chối',
  MODERATE_TOUR: 'Kiểm duyệt tour',
  TOUR_MODERATE: 'Kiểm duyệt tour',
  TOUR_REVISION_REVIEW: 'Duyệt bản sửa đổi tour',
  TOUR_DELETE: 'Xóa tour trải nghiệm',
  DELETE_TOUR: 'Xóa tour trải nghiệm',
  CONFIRM_PAYMENT: 'Xác nhận thanh toán',
  ADMIN_CONFIRM_PAYMENT: 'Admin xác nhận thanh toán thủ công',
  AUTO_CLEANUP_UNPAID_BOOKINGS: 'Tự động dọn đơn hết hạn / chưa thanh toán',
  ADMIN_CLEANUP_UNPAID_BOOKINGS: 'Admin dọn đơn hết hạn / chưa thanh toán',
  REFUND_DRY_RUN: 'Kiểm tra trước hoàn tiền',
  REFUND_PREVIEW: 'Kiểm tra trước hoàn tiền',
  REFUND_APPROVE: 'Phê duyệt hoàn tiền',
  REFUND_REJECT: 'Từ chối hoàn tiền',
  REFUND_DECIDE: 'Phê duyệt / từ chối hoàn tiền',
  REFUND_RECONCILE: 'Đối soát hoàn tiền',
  REFUND_RETRY: 'Thử lại hoàn tiền',
  REFUND_POLICY_UPDATE: 'Cập nhật chính sách hoàn tiền',
  REFUND_POLICIES_UPDATE: 'Cập nhật chính sách hoàn tiền',
  CONFIG_UPDATE: 'Cập nhật cấu hình hệ thống',
  UPDATE_CONFIG: 'Cập nhật cấu hình hệ thống',
  USER_ACTION: 'Thao tác tài khoản người dùng',
  RANKING_RECALCULATE: 'Tính lại bảng xếp hạng',
};

const ENTITY_LABELS: Record<string, string> = {
  provider: 'Làng nghề',
  tour: 'Tour trải nghiệm',
  user: 'Người dùng',
  booking: 'Đơn đặt',
  refund: 'Hoàn tiền',
  system_config: 'Cấu hình',
  refund_policy: 'Chính sách hoàn',
  weekly_ranking: 'Xếp hạng tuần',
  auth: 'Xác thực',
};

function getActionLabel(action?: string): string {
  if (!action) return 'Hành động hệ thống';
  return ACTION_LABELS[action] ?? action.replace(/_/g, ' ');
}

function getEntityLabel(entityType?: string): string {
  if (!entityType) return '—';
  return ENTITY_LABELS[entityType] ?? entityType;
}

function formatJson(val: any): string {
  if (val === null || val === undefined) return '—';
  if (typeof val === 'string') {
    try {
      return JSON.stringify(JSON.parse(val), null, 2);
    } catch {
      return val;
    }
  }
  return JSON.stringify(val, null, 2);
}

const AUDIT_PAGE_SIZE = 100;

export function AuditLogsTab() {
  const [logs, setLogs] = useState<any[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [knownActions, setKnownActions] = useState<string[]>([]);
  const [actionFilter, setActionFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [onlyPii, setOnlyPii] = useState(false);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [copiedHash, setCopiedHash] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [chainResult, setChainResult] = useState<{
    ok: boolean;
    total_checked: number;
    broken_id: number | null;
  } | null>(null);

  const loadPage = useCallback(
    async (offset: number, append: boolean) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        setError(null);
      }
      try {
        const qs = new URLSearchParams({
          limit: String(AUDIT_PAGE_SIZE),
          offset: String(offset),
        });
        if (actionFilter !== 'all') qs.set('action', actionFilter);
        const res = await adminFetch(`/api/v1/admin/audit-logs?${qs.toString()}`);
        const rows: any[] = res.data || [];
        let mergedRows = rows;
        if (append) {
          setLogs((prev) => {
            const seen = new Set(prev.map((r) => r.id));
            const next = [...prev, ...rows.filter((r) => !seen.has(r.id))];
            mergedRows = next;
            return next;
          });
        } else {
          setLogs(rows);
        }
        setTotal(typeof res.total === 'number' ? res.total : mergedRows.length);
        if (actionFilter === 'all') {
          setKnownActions((prev) => {
            const unique = new Set<string>(append ? prev : []);
            for (const r of rows) {
              if (r.action) unique.add(r.action);
            }
            return Array.from(unique).sort();
          });
        }
      } catch (err) {
        if (!append) {
          setError(err instanceof Error ? err.message : 'Không tải được nhật ký kiểm toán.');
        } else {
          setErrMsg(err instanceof Error ? err.message : 'Không tải thêm được nhật ký kiểm toán.');
        }
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [actionFilter]
  );

  const load = useCallback(() => loadPage(0, false), [loadPage]);
  const loadMore = useCallback(() => loadPage(logs.length, true), [loadPage, logs.length]);

  useEffect(() => {
    void load();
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

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedHash(text);
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedHash((prev) => (prev === text ? null : prev));
      }, 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((row) => {
      if (onlyPii && !row.is_pii_read) return false;
      if (!q) return true;
      return (
        (row.action || '').toLowerCase().includes(q) ||
        getActionLabel(row.action).toLowerCase().includes(q) ||
        (row.entity_type || '').toLowerCase().includes(q) ||
        (row.entity_id || '').toLowerCase().includes(q) ||
        (row.actor_id || '').toLowerCase().includes(q) ||
        (row.hash || '').toLowerCase().includes(q)
      );
    });
  }, [logs, search, onlyPii]);

  const toggleExpand = (id: number) => {
    setExpandedId((prev) => (prev === id ? null : id));
  };

  const renderInspector = (row: any) => (
    <div className="bg-surface-muted/40 border-t border-border p-4 space-y-3 text-xs">
      {/* Hash Chain */}
      <div className="rounded-xl bg-surface border border-border p-3 space-y-2">
        <p className="text-[10px] font-bold uppercase tracking-wider text-ink-muted inline-flex items-center gap-1.5">
          <Link2 className="w-3.5 h-3.5 text-moss" aria-hidden="true" />
          Mã liên kết toàn vẹn nhật ký
        </p>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
          <div className="space-y-1 min-w-0">
            <span className="text-[10px] font-semibold text-ink-muted">Mã trước đó</span>
            <div className="flex items-center gap-2 rounded-lg bg-canvas border border-border px-2.5 py-1.5">
              <code className="font-mono text-[11px] text-ink-body break-all flex-1">
                {row.prev_hash || 'GENESIS'}
              </code>
              {row.prev_hash && (
                <button
                  type="button"
                  onClick={() => void handleCopy(row.prev_hash)}
                  aria-label="Sao chép mã trước đó"
                  className={`shrink-0 inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[10px] font-semibold transition-colors cursor-pointer ${
                    copiedHash === row.prev_hash
                      ? 'text-success-strong bg-success-soft'
                      : 'text-ink-muted hover:text-ink hover:bg-surface-muted'
                  }`}
                >
                  {copiedHash === row.prev_hash ? (
                    <>
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Đã chép</span>
                    </>
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </button>
              )}
            </div>
          </div>

          <div className="space-y-1 min-w-0">
            <span className="text-[10px] font-semibold text-ink-muted">
              hash {copiedHash === row.hash ? '(Đã sao chép)' : ''}
            </span>
            <div className="flex items-center gap-2 rounded-lg bg-canvas border border-moss-border/70 px-2.5 py-1.5">
              <code className="font-mono text-[11px] text-ink break-all flex-1">
                {row.hash || '—'}
              </code>
              {row.hash && (
                <button
                  type="button"
                  onClick={() => void handleCopy(row.hash)}
                  aria-label="Sao chép hash"
                  className={`shrink-0 inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[10px] font-semibold transition-colors cursor-pointer ${
                    copiedHash === row.hash
                      ? 'text-success-strong bg-success-soft'
                      : 'text-moss hover:text-moss-hover hover:bg-surface-muted'
                  }`}
                >
                  {copiedHash === row.hash ? (
                    <>
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Đã chép</span>
                    </>
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-[11px] text-ink-muted pt-1">
          <span className="inline-flex items-center gap-1.5">
            Actor ID: <code className="font-mono text-ink">{row.actor_id || 'system'}</code>
            {row.actor_id && (
              <button
                type="button"
                onClick={() => void handleCopy(row.actor_id)}
                aria-label="Sao chép Actor ID"
                className="inline-flex items-center rounded-md p-0.5 text-ink-muted hover:text-ink hover:bg-surface-muted cursor-pointer"
              >
                {copiedHash === row.actor_id ? (
                  <Check className="w-3 h-3 text-success-strong" aria-hidden="true" />
                ) : (
                  <Copy className="w-3 h-3" aria-hidden="true" />
                )}
              </button>
            )}
          </span>
          <span>
            IP: <code className="font-mono text-ink tabular-nums">{row.ip_address || '—'}</code>
          </span>
          <span className="inline-flex items-center gap-1.5">
            Entity ID: <code className="font-mono text-ink">{row.entity_id || '—'}</code>
            {row.entity_id && (
              <button
                type="button"
                onClick={() => void handleCopy(row.entity_id)}
                aria-label="Sao chép Entity ID"
                className="inline-flex items-center rounded-md p-0.5 text-ink-muted hover:text-ink hover:bg-surface-muted cursor-pointer"
              >
                {copiedHash === row.entity_id ? (
                  <Check className="w-3 h-3 text-success-strong" aria-hidden="true" />
                ) : (
                  <Copy className="w-3 h-3" aria-hidden="true" />
                )}
              </button>
            )}
          </span>
        </div>
      </div>

      {/* old_value / new_value JSON Diff */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="rounded-xl bg-surface-elevated border border-border border-l-2 border-l-danger p-3 space-y-2 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-danger-soft border border-danger-border text-danger text-[10px] font-bold uppercase tracking-wider">
              Trước
            </span>
            <p className="text-[10px] font-bold uppercase tracking-wider text-danger">
              Giá trị trước (old_value)
            </p>
          </div>
          <pre className="font-mono text-[11px] text-ink-body bg-canvas border border-border rounded-lg p-2.5 overflow-x-auto max-h-48 whitespace-pre-wrap break-words">
            {formatJson(row.old_value)}
          </pre>
        </div>

        <div className="rounded-xl bg-surface-elevated border border-border border-l-2 border-l-moss p-3 space-y-2 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-success-soft border border-success-border text-success-strong text-[10px] font-bold uppercase tracking-wider">
              Sau
            </span>
            <p className="text-[10px] font-bold uppercase tracking-wider text-success-strong">
              Giá trị sau (new_value)
            </p>
          </div>
          <pre className="font-mono text-[11px] text-ink bg-canvas border border-border rounded-lg p-2.5 overflow-x-auto max-h-48 whitespace-pre-wrap break-words">
            {formatJson(row.new_value)}
          </pre>
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-5 tab-enter">
      <PageHeader
        eyebrow="An toàn thông tin · Nhật ký bất biến"
        title="Nhật ký kiểm toán"
        description="Mọi hành động quản trị và truy xuất dữ liệu cá nhân đều được ghi nhận vĩnh viễn để ngăn chặn chỉnh sửa hoặc xóa lịch sử."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void load()}
              disabled={loading}
              leftIcon={
                <RefreshCw
                  className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
              }
            >
              Làm mới
            </Button>
            <Button
              variant="moss"
              size="sm"
              disabled={verifying}
              loading={verifying}
              onClick={() => void handleVerifyChain()}
              leftIcon={<ShieldCheck className="w-4 h-4" aria-hidden="true" />}
            >
              {verifying ? 'Đang xác thực...' : 'Kiểm tra tính toàn vẹn nhật ký'}
            </Button>
          </div>
        }
      />

      {errMsg && <AlertNotice ok={false} text={errMsg} onClose={() => setErrMsg(null)} />}

      {chainResult && (
        <div
          role="status"
          className={`px-5 py-4 rounded-2xl border text-xs sm:text-sm font-semibold flex items-start sm:items-center gap-3 shadow-[var(--shadow-soft)] ${
            chainResult.ok
              ? 'bg-success-soft border-success-border text-success-strong'
              : 'bg-danger-soft border-danger-border text-danger'
          }`}
        >
          {chainResult.ok ? (
            <>
              <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
              <div>
                <p>Nhật ký kiểm toán toàn vẹn 100%!</p>
                <p className="text-xs font-normal opacity-90 mt-0.5 tabular-nums">
                  Đã kiểm định liên tiếp trên {chainResult.total_checked} bản ghi lịch sử.
                </p>
              </div>
            </>
          ) : (
            <>
              <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
              <div>
                <p>
                  CẢNH BÁO: Phát hiện sai lệch tính toàn vẹn tại bản ghi{' '}
                  <span className="font-mono tabular-nums">#{chainResult.broken_id}</span>!
                </p>
                <p className="text-xs font-normal opacity-90 mt-0.5 tabular-nums">
                  Đã quét {chainResult.total_checked} bản ghi trước khi dừng.
                </p>
              </div>
            </>
          )}
        </div>
      )}

      {/* Search, Action Filter & PII Toggle */}
      <Card padding="sm" className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search
            className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm hành động, đối tượng, người thực hiện..."
            aria-label="Tìm kiếm nhật ký kiểm toán"
            className="w-full h-10 pl-9 pr-9 rounded-xl bg-canvas border border-border text-xs text-ink placeholder:text-ink-muted focus:bg-surface"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Xóa từ khóa tìm kiếm"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-muted cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto min-w-0">
          <label className="relative inline-flex items-center w-full sm:w-auto min-w-0 max-w-full">
            <Filter
              className="w-3.5 h-3.5 text-ink-muted absolute left-3 pointer-events-none"
              aria-hidden="true"
            />
            <select
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              aria-label="Lọc theo loại hành động"
              className="h-10 w-full sm:w-auto max-w-full min-w-0 pl-8 pr-8 rounded-xl bg-canvas border border-border text-xs font-medium text-ink cursor-pointer truncate"
            >
              <option value="all">Tất cả hành động</option>
              {knownActions.map((act) => (
                <option key={act} value={act}>
                  {getActionLabel(act)} ({act})
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={() => setOnlyPii((v) => !v)}
            aria-pressed={onlyPii}
            className={`h-10 px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
              onlyPii
                ? 'border-warning-border bg-warning-soft text-warning-strong'
                : 'border-border bg-canvas text-ink-body hover:border-border-strong'
            }`}
          >
            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Chỉ xem dữ liệu cá nhân</span>
          </button>
        </div>
      </Card>

      {loading && logs.length === 0 ? (
        <div className="space-y-2.5">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-14 w-full rounded-2xl" />
          ))}
        </div>
      ) : error ? (
        <ErrorState
          title="Không tải được nhật ký kiểm toán"
          message={error}
          onRetry={() => void load()}
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="Không có bản ghi kiểm toán nào khớp bộ lọc"
          hint="Thử chọn loại hành động khác, tắt bộ lọc dữ liệu cá nhân hoặc xóa từ khóa tìm kiếm."
        />
      ) : (
        <>
          {/* Desktop DataTable (lg+) */}
          <div className="hidden lg:block">
            <DataTable
              maxHeightClass="max-h-[560px]"
              ariaLabel="Bảng nhật ký kiểm toán"
              headers={[
                { key: 'seq', label: 'STT' },
                { key: 'action', label: 'Hành động' },
                { key: 'entity', label: 'Đối tượng' },
                { key: 'actor', label: 'Tác nhân' },
                { key: 'time', label: 'Thời gian', align: 'right' },
                { key: 'expand', label: 'Chi tiết', align: 'center' },
              ]}
            >
              {filtered.map((row) => {
                const isOpen = expandedId === row.id;
                const isSystem = !row.actor_id || row.actor_id === 'system';

                return (
                  <React.Fragment key={row.id}>
                    <tr
                      className={`cursor-pointer ${isOpen ? 'bg-cream/55' : ''}`}
                      onClick={() => toggleExpand(row.id)}
                    >
                      <td className="py-3 px-4 font-mono font-bold text-ink tabular-nums">
                        #{row.id}
                      </td>

                      <td className="py-3 px-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-ink">
                            {getActionLabel(row.action)}
                          </span>
                          {row.is_pii_read && (
                            <span className="px-1.5 py-0.5 rounded-full bg-warning-soft border border-warning-border text-warning-strong text-[10px] font-bold">
                              Dữ liệu cá nhân
                            </span>
                          )}
                        </div>
                        <p className="font-mono text-[11px] text-accent mt-0.5">{row.action}</p>
                      </td>

                      <td className="py-3 px-4 text-xs">
                        <p className="font-medium text-ink-body">
                          {getEntityLabel(row.entity_type)}
                        </p>
                        {row.entity_id && (
                          <p className="font-mono text-[11px] text-ink-muted">
                            {String(row.entity_id).slice(0, 14)}
                          </p>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        <span
                          title={row.actor_id || 'system'}
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                            isSystem
                              ? 'bg-neutral-soft text-neutral border-border'
                              : 'bg-moss-soft text-moss border-moss-border/80'
                          }`}
                        >
                          {isSystem ? 'System' : 'Admin'}
                        </span>
                      </td>

                      <td className="py-3 px-4 text-right font-mono text-[11px] text-ink-muted whitespace-nowrap tabular-nums">
                        {new Date(row.created_at).toLocaleString('vi-VN')}
                      </td>

                      <td className="py-3 px-4 text-center">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleExpand(row.id);
                          }}
                          aria-expanded={isOpen}
                          aria-label={`${isOpen ? 'Thu gọn' : 'Mở rộng'} chi tiết bản ghi #${row.id}`}
                          className="w-8 h-8 rounded-lg hover:bg-surface-muted text-ink-muted hover:text-ink inline-flex items-center justify-center cursor-pointer"
                        >
                          {isOpen ? (
                            <ChevronUp className="w-4 h-4" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="w-4 h-4" aria-hidden="true" />
                          )}
                        </button>
                      </td>
                    </tr>

                    {isOpen && (
                      <tr>
                        <td colSpan={6} className="p-0">
                          {renderInspector(row)}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </DataTable>
          </div>

          {/* Mobile / Tablet Cards (< lg) */}
          <div className="lg:hidden space-y-3">
            {filtered.map((row) => {
              const isOpen = expandedId === row.id;
              const isSystem = !row.actor_id || row.actor_id === 'system';

              return (
                <Card key={row.id} padding="none" className="overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleExpand(row.id)}
                    aria-expanded={isOpen}
                    className="w-full p-4 text-left space-y-2 hover:bg-surface-muted/40 transition-colors cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono font-bold text-xs text-ink-muted tabular-nums">
                            #{row.id}
                          </span>
                          <span className="font-semibold text-sm text-ink">
                            {getActionLabel(row.action)}
                          </span>
                          {row.is_pii_read && (
                            <span className="px-1.5 py-0.5 rounded-full bg-warning-soft border border-warning-border text-warning-strong text-[10px] font-bold">
                              Dữ liệu cá nhân
                            </span>
                          )}
                        </div>
                        <p className="font-mono text-[11px] text-accent mt-0.5">{row.action}</p>
                      </div>
                      <span className="shrink-0 text-ink-muted">
                        {isOpen ? (
                          <ChevronUp className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="w-4 h-4" aria-hidden="true" />
                        )}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full font-semibold border ${
                            isSystem
                              ? 'bg-neutral-soft text-neutral border-border'
                              : 'bg-moss-soft text-moss border-moss-border/80'
                          }`}
                        >
                          {isSystem ? 'System' : 'Admin'}
                        </span>
                        <span>{getEntityLabel(row.entity_type)}</span>
                      </div>
                      <span className="font-mono tabular-nums">
                        {new Date(row.created_at).toLocaleString('vi-VN')}
                      </span>
                    </div>
                  </button>

                  {isOpen && renderInspector(row)}
                </Card>
              );
            })}
          </div>
          <LoadMoreFooter
            loaded={logs.length}
            total={total}
            loadingMore={loadingMore}
            onLoadMore={() => void loadMore()}
            itemLabel="nhật ký"
          />
        </>
      )}
    </div>
  );
}
