import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Eye,
  EyeOff,
  Lock,
  Mail,
  MoreHorizontal,
  Phone,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { adminFetch } from '../../api/adminApi';
import { useAdminAuth } from '../../context/AdminAuthContext';
import {
  AlertNotice,
  Button,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  FilterTabs,
  FormField,
  LoadMoreFooter,
  Modal,
  PageHeader,
  Skeleton,
  StatusPill,
} from '../ui';

type RoleFilter = 'all' | 'customer' | 'provider' | 'super_admin';
type UserAction = 'lock' | 'unlock' | 'delete';

const ROLE_META: Record<string, { label: string; cls: string }> = {
  super_admin: {
    label: 'Quản trị viên',
    cls: 'bg-accent-soft text-accent border border-accent-border/80',
  },
  provider: {
    label: 'Nhà cung cấp',
    cls: 'bg-gold-soft text-gold border border-gold-border/80',
  },
  customer: {
    label: 'Người dùng',
    cls: 'bg-moss-soft text-moss border border-moss-border/80',
  },
};

function getAvatarTone(roles: string[]): string {
  if (roles.includes('super_admin')) return 'bg-accent-soft text-accent border-accent-border/70';
  if (roles.includes('provider')) return 'bg-gold-soft text-gold border-gold-border/70';
  return 'bg-moss-soft text-moss border-moss-border/70';
}

function getInitials(name?: string, email?: string): string {
  const src = (name || email || 'U').trim();
  const parts = src.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase();
  }
  return src.slice(0, 2).toUpperCase();
}

const USERS_PAGE_SIZE = 100;

export function UsersManagementTab() {
  const { adminUser, confirmAction } = useAdminAuth();
  const [users, setUsers] = useState<any[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Action modal triggered via `•••` button
  const [actionTarget, setActionTarget] = useState<any | null>(null);
  const [selectedAction, setSelectedAction] = useState<UserAction>('lock');
  const [reasonNote, setReasonNote] = useState('');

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
          include_deleted: includeDeleted ? 'true' : 'false',
          limit: String(USERS_PAGE_SIZE),
          offset: String(offset),
        });
        const res = await adminFetch(`/api/v1/admin/users?${qs.toString()}`);
        const rows: any[] = res.data || [];
        if (append) {
          setUsers((prev) => {
            const seen = new Set(prev.map((u) => u.id));
            return [...prev, ...rows.filter((u) => !seen.has(u.id))];
          });
        } else {
          setUsers(rows);
        }
        setTotal(typeof res.total === 'number' ? res.total : rows.length);
      } catch (err) {
        const text = err instanceof Error ? err.message : 'Không tải được danh sách người dùng.';
        if (!append) setError(text);
        else setMsg({ ok: false, text });
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [includeDeleted]
  );

  const load = useCallback(() => loadPage(0, false), [loadPage]);
  const loadMore = useCallback(() => loadPage(users.length, true), [loadPage, users.length]);

  useEffect(() => {
    void load();
  }, [load]);

  const counts = useMemo(
    () => ({
      all: users.length,
      customer: users.filter((u) => (u.roles || []).includes('customer')).length,
      provider: users.filter((u) => (u.roles || []).includes('provider')).length,
      super_admin: users.filter((u) => (u.roles || []).includes('super_admin')).length,
    }),
    [users]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && !(u.roles || []).includes(roleFilter)) return false;
      if (!q) return true;
      return (
        (u.full_name || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.phone || '').toLowerCase().includes(q)
      );
    });
  }, [users, roleFilter, search]);

  const openActionModal = (u: any) => {
    setActionTarget(u);
    setSelectedAction(u.status === 'locked' ? 'unlock' : 'lock');
    setReasonNote('');
  };

  const closeActionModal = () => {
    if (busyId) return;
    setActionTarget(null);
    setReasonNote('');
  };

  const handleSubmitAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actionTarget || busyId) return;
    const actionLabel =
      selectedAction === 'lock'
        ? 'Khóa tài khoản'
        : selectedAction === 'unlock'
          ? 'Mở khóa tài khoản'
          : 'Xóa vĩnh viễn tài khoản';
    if (!(await confirmAction(`${actionLabel} "${actionTarget.email}"`))) return;

    setBusyId(actionTarget.id);
    setMsg(null);
    try {
      const res = await adminFetch(`/api/v1/admin/users/${actionTarget.id}/action`, {
        method: 'POST',
        body: JSON.stringify({
          action: selectedAction,
          reason: reasonNote.trim() || `Admin action: ${selectedAction}`,
        }),
      });
      const cancelled = Number(res?.cancelled_bookings || 0);
      setMsg({
        ok: true,
        text:
          cancelled > 0
            ? `Đã thực hiện "${actionLabel}" cho tài khoản ${actionTarget.email} (tự động hủy & tạo hoàn tiền cho ${cancelled} đơn liên quan).`
            : `Đã thực hiện "${actionLabel}" cho tài khoản ${actionTarget.email}.`,
      });
      setActionTarget(null);
      setReasonNote('');
      await load();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Thao tác thất bại.' });
    } finally {
      setBusyId(null);
    }
  };

  const tabItems: Array<{ id: RoleFilter; label: string; count: number }> = [
    { id: 'all', label: 'Tất cả', count: counts.all },
    { id: 'customer', label: 'Người dùng', count: counts.customer },
    { id: 'provider', label: 'Nhà cung cấp', count: counts.provider },
    { id: 'super_admin', label: 'Quản trị viên', count: counts.super_admin },
  ];

  return (
    <div className="space-y-5 tab-enter">
      <PageHeader
        eyebrow="Định danh & Phân quyền"
        title="Quản lý người dùng"
        description="Theo dõi tài khoản người dùng, nhà cung cấp làng nghề và quản trị viên; khóa, mở khóa hoặc xóa tài khoản kèm lý do lưu vào Audit Log."
        actions={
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
        }
      />

      {msg && <AlertNotice ok={msg.ok} text={msg.text} onClose={() => setMsg(null)} />}

      {/* Filter, Search & Deleted Toggle */}
      <Card padding="sm" className="space-y-3">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <FilterTabs
            items={tabItems}
            value={roleFilter}
            onChange={setRoleFilter}
            variant="moss"
            ariaLabel="Lọc theo vai trò người dùng"
          />

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 shrink-0">
            <div className="relative flex-1 sm:w-64">
              <Search
                className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm họ tên, email, SĐT..."
                aria-label="Tìm kiếm người dùng"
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

            <button
              type="button"
              role="switch"
              aria-checked={includeDeleted}
              onClick={() => setIncludeDeleted((v) => !v)}
              className={`h-10 px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                includeDeleted
                  ? 'bg-danger-soft border-danger-border text-danger'
                  : 'bg-canvas border-border text-ink-body hover:border-border-strong'
              }`}
            >
              {includeDeleted ? (
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>Hiện tài khoản đã xóa</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted pt-1 border-t border-border-warm/60">
          <span>
            Hiển thị <strong className="font-mono tabular-nums text-ink">{filtered.length}</strong>{' '}
            / <strong className="font-mono tabular-nums text-ink">{users.length}</strong> tài khoản
          </span>
          <span className="inline-flex items-center gap-1 text-moss font-medium">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            Truy vấn danh sách tự động ghi Audit READ_PII
          </span>
        </div>
      </Card>

      {loading && users.length === 0 ? (
        <div className="space-y-3">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-16 w-full rounded-2xl" />
          ))}
        </div>
      ) : error ? (
        <ErrorState
          title="Không tải được danh sách người dùng"
          message={error}
          onRetry={() => void load()}
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="Không tìm thấy tài khoản nào"
          hint="Thử chọn nhóm vai trò khác, bật hiện tài khoản đã xóa hoặc xóa từ khóa tìm kiếm."
        />
      ) : (
        <>
          {/* Desktop / Tablet DataTable */}
          <div className="hidden md:block">
            <DataTable
              maxHeightClass="max-h-[560px]"
              ariaLabel="Danh sách tài khoản người dùng"
              headers={[
                { key: 'name', label: 'Người dùng' },
                { key: 'contact', label: 'Email / Điện thoại' },
                { key: 'role', label: 'Vai trò' },
                { key: 'status', label: 'Trạng thái' },
                { key: 'actions', label: 'Tác vụ', align: 'right' },
              ]}
            >
              {filtered.map((u) => {
                const roles: string[] = u.roles || [];
                const isSelf = u.id === adminUser?.id;
                const isDeleted = u.status === 'deleted';

                return (
                  <tr key={u.id}>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`w-9 h-9 rounded-full border font-display font-bold text-xs flex items-center justify-center shrink-0 ${getAvatarTone(
                            roles
                          )}`}
                          aria-hidden="true"
                        >
                          {getInitials(u.full_name, u.email)}
                        </span>
                        <div className="min-w-0">
                          <p className="font-semibold text-ink truncate">
                            {u.full_name || 'Chưa cập nhật'}
                          </p>
                          <p className="text-[11px] font-mono text-ink-muted tabular-nums">
                            {u.created_at
                              ? `Tham gia ${new Date(u.created_at).toLocaleDateString('vi-VN')}`
                              : ''}
                          </p>
                        </div>
                      </div>
                    </td>

                    <td className="py-3.5 px-4 font-mono text-xs">
                      <p className="text-ink break-all">{u.email}</p>
                      <p className="text-[11px] text-ink-muted tabular-nums mt-0.5">
                        {u.phone || '—'}
                      </p>
                    </td>

                    <td className="py-3.5 px-4">
                      <div className="flex flex-wrap gap-1">
                        {roles.map((r) => {
                          const meta = ROLE_META[r];
                          return (
                            <span
                              key={r}
                              className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${
                                meta?.cls || 'bg-surface-muted text-ink border border-border-warm'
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
                      {isSelf ? (
                        <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-surface-muted text-[11px] font-medium text-ink-muted whitespace-nowrap">
                          Tài khoản hiện tại
                        </span>
                      ) : isDeleted ? (
                        <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-danger-soft text-[11px] font-semibold text-danger whitespace-nowrap">
                          Đã xóa
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openActionModal(u)}
                          disabled={busyId === u.id}
                          aria-label={`Tác vụ cho ${u.full_name || u.email}`}
                          title="Quản lý tài khoản (Khóa / Mở khóa / Xóa)"
                          className="w-9 h-9 rounded-xl border border-border bg-surface hover:border-border-strong hover:bg-surface-muted text-ink-body hover:text-ink inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </DataTable>
          </div>

          {/* Mobile Responsive Cards (< md) */}
          <div className="md:hidden space-y-3">
            {filtered.map((u) => {
              const roles: string[] = u.roles || [];
              const isSelf = u.id === adminUser?.id;
              const isDeleted = u.status === 'deleted';

              return (
                <Card key={u.id} padding="sm" className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-10 h-10 rounded-full border font-display font-bold text-xs flex items-center justify-center shrink-0 ${getAvatarTone(
                          roles
                        )}`}
                        aria-hidden="true"
                      >
                        {getInitials(u.full_name, u.email)}
                      </span>
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-ink truncate">
                          {u.full_name || 'Chưa cập nhật'}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <StatusPill status={u.status} />
                          {roles.map((r) => {
                            const meta = ROLE_META[r];
                            return (
                              <span
                                key={r}
                                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                  meta?.cls || 'bg-surface-muted text-ink'
                                }`}
                              >
                                {meta?.label || r}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {!isSelf && !isDeleted && (
                      <button
                        type="button"
                        onClick={() => openActionModal(u)}
                        aria-label={`Tác vụ cho ${u.full_name || u.email}`}
                        className="w-9 h-9 rounded-xl border border-border bg-canvas text-ink-body inline-flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  <div className="space-y-1 text-xs font-mono text-ink-muted pt-2 border-t border-border-warm/60">
                    <p className="flex items-center gap-1.5 break-all">
                      <Mail className="w-3.5 h-3.5 shrink-0 text-accent" aria-hidden="true" />
                      <span className="text-ink">{u.email}</span>
                    </p>
                    <p className="flex items-center gap-1.5 tabular-nums">
                      <Phone className="w-3.5 h-3.5 shrink-0 text-moss" aria-hidden="true" />
                      <span>{u.phone || 'Chưa cập nhật SĐT'}</span>
                    </p>
                  </div>

                  {isSelf && (
                    <p className="text-[11px] font-medium text-ink-muted">Tài khoản hiện tại</p>
                  )}
                </Card>
              );
            })}
          </div>
          <LoadMoreFooter
            loaded={users.length}
            total={total}
            loadingMore={loadingMore}
            onLoadMore={() => void loadMore()}
            itemLabel="tài khoản"
          />
        </>
      )}

      {/* User Action Modal (`•••`) */}
      <Modal
        open={Boolean(actionTarget)}
        onClose={closeActionModal}
        title="Thao tác tài khoản"
        description={
          actionTarget ? `${actionTarget.full_name || ''} · ${actionTarget.email}` : undefined
        }
        size="sm"
        footer={
          actionTarget && (
            <>
              <Button variant="outline" size="sm" disabled={Boolean(busyId)} onClick={closeActionModal}>
                Hủy
              </Button>
              <Button
                type="submit"
                form="user-action-form"
                variant={selectedAction === 'delete' ? 'crimson' : selectedAction === 'unlock' ? 'moss' : 'danger'}
                size="sm"
                loading={busyId === actionTarget.id}
                disabled={Boolean(busyId)}
              >
                {selectedAction === 'lock'
                  ? 'Xác nhận khóa'
                  : selectedAction === 'unlock'
                    ? 'Xác nhận mở khóa'
                    : 'Xóa vĩnh viễn'}
              </Button>
            </>
          )
        }
      >
        {actionTarget && (
          <form id="user-action-form" onSubmit={handleSubmitAction} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 gap-2">
              {actionTarget.status === 'active' && (
                <button
                  type="button"
                  onClick={() => setSelectedAction('lock')}
                  className={`p-3 rounded-xl border text-left flex items-start gap-3 transition-colors cursor-pointer ${
                    selectedAction === 'lock'
                      ? 'border-warning-border bg-warning-soft text-warning-strong'
                      : 'border-border-warm bg-canvas text-ink-body hover:border-border-strong'
                  }`}
                >
                  <Lock className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="font-semibold">Khóa tài khoản</p>
                    <p className="text-[11px] opacity-85 mt-0.5">
                      {(actionTarget.roles || []).includes('provider')
                        ? 'Chặn đăng nhập, tự hủy & tạo yêu cầu hoàn tiền 100% toàn bộ đơn tương lai; có thể mở khóa lại sau.'
                        : 'Tạm chặn đăng nhập; có thể mở khóa lại sau.'}
                    </p>
                  </div>
                </button>
              )}

              {actionTarget.status === 'locked' && (
                <button
                  type="button"
                  onClick={() => setSelectedAction('unlock')}
                  className={`p-3 rounded-xl border text-left flex items-start gap-3 transition-colors cursor-pointer ${
                    selectedAction === 'unlock'
                      ? 'border-success-border bg-success-soft text-success-strong'
                      : 'border-border-warm bg-canvas text-ink-body hover:border-border-strong'
                  }`}
                >
                  <Unlock className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="font-semibold">Mở khóa tài khoản</p>
                    <p className="text-[11px] opacity-85 mt-0.5">
                      Khôi phục quyền đăng nhập và đặt trải nghiệm.
                    </p>
                  </div>
                </button>
              )}

              <button
                type="button"
                onClick={() => setSelectedAction('delete')}
                className={`p-3 rounded-xl border text-left flex items-start gap-3 transition-colors cursor-pointer ${
                  selectedAction === 'delete'
                    ? 'border-danger-border bg-danger-soft text-danger'
                    : 'border-border-warm bg-canvas text-ink-body hover:border-border-strong'
                }`}
              >
                <Trash2 className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-semibold">Xóa vĩnh viễn tài khoản</p>
                  <p className="text-[11px] opacity-85 mt-0.5">
                    Ẩn dữ liệu khỏi hệ thống và ghi nhận xóa mềm vĩnh viễn.
                  </p>
                </div>
              </button>
            </div>

            {selectedAction === 'lock' && (actionTarget.roles || []).includes('provider') && (
              <div className="rounded-xl border border-warning-border bg-warning-soft/75 p-3 flex items-start gap-2 text-warning-strong">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <p className="leading-relaxed">
                  Khóa tài khoản làng nghề sẽ tự động hủy toàn bộ đơn giữ chỗ và đơn đã xác nhận
                  tương lai của xưởng, đồng thời tạo lệnh hoàn tiền 100% chờ Super Admin duyệt.
                </p>
              </div>
            )}

            {selectedAction === 'delete' && (
              <div className="rounded-xl border border-danger-border bg-danger-soft/75 p-3 flex items-start gap-2 text-danger">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <p className="leading-relaxed">
                  Hãy cân nhắc khóa tài khoản trước khi xóa vĩnh viễn. Hành động này sẽ ghi vào
                  nhật ký kiểm toán WORM.
                </p>
              </div>
            )}

            <FormField
              label="Lý do thực hiện (ghi vào Audit Log)"
              htmlFor="user-action-reason"
              hint="Để trống sẽ dùng ghi chú mặc định của hệ thống."
            >
              <textarea
                id="user-action-reason"
                rows={3}
                value={reasonNote}
                onChange={(e) => setReasonNote(e.target.value)}
                placeholder="VD: Vi phạm quy định cộng đồng / yêu cầu từ chủ tài khoản..."
                className="w-full p-3 rounded-xl bg-canvas border border-border text-xs text-ink placeholder:text-ink-muted resize-none"
              />
            </FormField>
          </form>
        )}
      </Modal>
    </div>
  );
}
