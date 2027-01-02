import React, { useEffect, useId, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpenText,
  ChevronDown,
  Pencil,
  PenLine,
  Trash2,
} from 'lucide-react';
import type { Provider } from '../../types/domain';
import { Button } from '../ui/DesignSystem';

export interface VillageIntroSectionProps {
  providerId: string;
  description?: string;
  isOwnProvider: boolean;
  canEdit: boolean;
  onSave: (
    description: string
  ) => Promise<{ ok: true; provider: Provider } | { ok: false; error: string }>;
  onFeedback?: (msg: { tone: 'success' | 'info' | 'error'; text: string }) => void;
}

export function VillageIntroSection({
  providerId,
  description,
  isOwnProvider,
  canEdit,
  onSave,
  onFeedback,
}: VillageIntroSectionProps) {
  const savedIntro = (description ?? '').trim();
  const hasIntro = savedIntro.length > 0;

  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(savedIntro);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const textareaId = useId();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLParagraphElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [isOverflowing, setIsOverflowing] = useState(false);
  const [canScrollDown, setCanScrollDown] = useState(false);

  useEffect(() => {
    setIsEditing(false);
    setConfirmingDelete(false);
    setErrorMsg(null);
    setDraft(savedIntro);
  }, [providerId]);

  useEffect(() => {
    if (!isEditing) {
      setDraft(savedIntro);
    }
  }, [savedIntro, isEditing]);

  useEffect(() => {
    if (isEditing) {
      textareaRef.current?.focus();
    }
  }, [isEditing]);

  useEffect(() => {
    if (isEditing || !hasIntro) {
      setIsOverflowing(false);
      setCanScrollDown(false);
      return;
    }
    const el = scrollRef.current;
    if (!el) return;

    const updateScrollState = () => {
      const overflow = el.scrollHeight > el.clientHeight + 2;
      const moreBelow = overflow && el.scrollTop + el.clientHeight < el.scrollHeight - 4;
      setIsOverflowing((prev) => (prev === overflow ? prev : overflow));
      setCanScrollDown((prev) => (prev === moreBelow ? prev : moreBelow));
    };

    updateScrollState();
    el.addEventListener('scroll', updateScrollState, { passive: true });

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(updateScrollState);
      ro.observe(el);
      if (contentRef.current) {
        ro.observe(contentRef.current);
      }
    }
    window.addEventListener('resize', updateScrollState, { passive: true });

    return () => {
      el.removeEventListener('scroll', updateScrollState);
      ro?.disconnect();
      window.removeEventListener('resize', updateScrollState);
    };
  }, [savedIntro, isEditing, hasIntro]);

  // State 1: Non-owner & no custom introduction -> preserve default layout
  if (!isOwnProvider && !hasIntro) {
    return null;
  }

  const openEditor = () => {
    if (!canEdit) return;
    setDraft(savedIntro);
    setErrorMsg(null);
    setConfirmingDelete(false);
    setIsEditing(true);
  };

  const closeEditor = () => {
    if (saving) return;
    setDraft(savedIntro);
    setErrorMsg(null);
    setConfirmingDelete(false);
    setIsEditing(false);
  };

  const trimmedDraft = draft.trim();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !canEdit) return;
    if (trimmedDraft.length === 0) {
      setErrorMsg('Vui lòng nhập nội dung giới thiệu làng nghề trước khi đăng.');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await onSave(draft);
      if ('error' in res) {
        setErrorMsg(res.error);
        return;
      }
      setIsEditing(false);
      setConfirmingDelete(false);
      onFeedback?.({
        tone: 'success',
        text: hasIntro
          ? 'Đã cập nhật nội dung giới thiệu làng nghề.'
          : 'Đã đăng nội dung giới thiệu làng nghề.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (saving || !canEdit) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await onSave('');
      if ('error' in res) {
        setErrorMsg(res.error);
        return;
      }
      setDraft('');
      setConfirmingDelete(false);
      setIsEditing(false);
      onFeedback?.({
        tone: 'success',
        text: 'Đã xóa nội dung giới thiệu làng nghề.',
      });
    } finally {
      setSaving(false);
    }
  };

  // State 4: Own Provider & editing
  if (isOwnProvider && isEditing) {
    return (
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-accent-border/70 bg-surface p-4 sm:p-5 space-y-3.5 shadow-[var(--shadow-soft)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor={textareaId}
            className="inline-flex items-center gap-2 text-sm font-semibold text-ink"
          >
            <PenLine className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
            <span>Giới thiệu Làng nghề đến mọi người</span>
          </label>
          <span className="text-[11px] font-mono text-ink-muted tabular-nums">
            {draft.length.toLocaleString('vi-VN')} ký tự · Không giới hạn
          </span>
        </div>

        <textarea
          ref={textareaRef}
          id={textareaId}
          rows={6}
          value={draft}
          disabled={saving}
          onChange={(e) => {
            setDraft(e.target.value);
            if (errorMsg) setErrorMsg(null);
          }}
          placeholder="Kể câu chuyện làng nghề của bạn: lịch sử hình thành, kỹ thuật chế tác thủ công, bí quyết gia truyền và những trải nghiệm đặc sắc đang chờ đón du khách..."
          className="village-intro-textarea rounded-xl border border-border bg-canvas/60 px-3.5 py-3 text-sm sm:text-base text-ink-body placeholder:text-ink-muted/70 leading-relaxed disabled:opacity-60"
        />

        {errorMsg && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-danger-border bg-danger-soft/70 px-3.5 py-2.5 text-xs sm:text-sm text-danger"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            {hasIntro && !confirmingDelete && (
              <Button
                variant="ghost"
                size="sm"
                disabled={saving}
                leftIcon={<Trash2 className="w-3.5 h-3.5 text-danger" aria-hidden="true" />}
                className="text-danger hover:bg-danger-soft/60 hover:text-danger"
                onClick={() => setConfirmingDelete(true)}
              >
                Xóa giới thiệu
              </Button>
            )}
            {hasIntro && confirmingDelete && (
              <div className="inline-flex flex-wrap items-center gap-2 rounded-xl bg-danger-soft/50 border border-danger-border/80 px-3 py-1.5">
                <span className="text-xs font-medium text-ink">
                  Xóa nội dung giới thiệu?
                </span>
                <Button
                  variant="danger"
                  size="sm"
                  loading={saving}
                  disabled={saving}
                  onClick={handleConfirmDelete}
                >
                  Xác nhận xóa
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={saving}
                  onClick={() => setConfirmingDelete(false)}
                >
                  Giữ lại
                </Button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 ml-auto">
            <Button
              variant="outline"
              size="sm"
              disabled={saving}
              onClick={closeEditor}
            >
              Hủy
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={saving}
              disabled={saving || (hasIntro && trimmedDraft === savedIntro)}
            >
              {hasIntro ? 'Lưu chỉnh sửa' : 'Đăng giới thiệu'}
            </Button>
          </div>
        </div>
      </form>
    );
  }

  // State 3a: Own Provider, not editing, no saved intro yet -> clickable prompt
  if (isOwnProvider && !hasIntro) {
    return (
      <button
        type="button"
        disabled={!canEdit}
        onClick={openEditor}
        className="w-full text-left rounded-2xl border border-dashed border-border-strong bg-cream/65 hover:border-accent/65 hover:bg-cream transition-colors p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
      >
        <div className="flex items-start gap-3 min-w-0">
          <span
            className="w-9 h-9 rounded-xl bg-accent-soft text-accent border border-accent-border/70 inline-flex items-center justify-center shrink-0 mt-0.5"
            aria-hidden="true"
          >
            <PenLine className="w-4 h-4" />
          </span>
          <div className="min-w-0 space-y-0.5">
            <p className="text-sm sm:text-base font-semibold text-ink">
              Giới thiệu Làng nghề đến mọi người
            </p>
            <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
              {canEdit
                ? 'Chia sẻ câu chuyện lịch sử, kỹ nghệ truyền thống và nét đặc trưng của xưởng đến du khách. Không giới hạn ký tự.'
                : 'Hồ sơ làng nghề đã bị từ chối nên không thể chỉnh sửa nội dung giới thiệu.'}
            </p>
          </div>
        </div>
        {canEdit && (
          <span className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-accent-border bg-accent-soft text-accent text-xs font-semibold whitespace-nowrap shrink-0 self-start sm:self-center">
            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Viết giới thiệu</span>
          </span>
        )}
      </button>
    );
  }

  // State 2 & State 3b: Display saved introduction in scrollable editorial card
  const heading = isOwnProvider
    ? 'Giới thiệu Làng nghề đến mọi người'
    : 'Giới thiệu Làng nghề';

  return (
    <section
      aria-label={heading}
      className="rounded-2xl border border-border-warm bg-surface/80 p-4 sm:p-5 space-y-3 shadow-[var(--shadow-soft)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2 text-sm font-semibold text-ink">
          <BookOpenText className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
          <h3>{heading}</h3>
        </div>
        {isOwnProvider && canEdit && (
          <Button
            variant="outline"
            size="sm"
            leftIcon={<Pencil className="w-3.5 h-3.5" aria-hidden="true" />}
            onClick={openEditor}
          >
            Chỉnh sửa
          </Button>
        )}
      </div>

      <div
        ref={scrollRef}
        role="region"
        aria-label={heading}
        tabIndex={isOverflowing ? 0 : undefined}
        className="village-intro-scroll max-h-[300px] sm:max-h-[360px] pr-2"
      >
        <p
          ref={contentRef}
          className="text-sm sm:text-base text-ink-body leading-relaxed whitespace-pre-wrap break-words"
        >
          {savedIntro}
        </p>
      </div>

      {canScrollDown && (
        <p className="inline-flex items-center gap-1 text-[11px] font-medium text-ink-muted pt-0.5">
          <ChevronDown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Cuộn trong khung để xem toàn bộ nội dung</span>
        </p>
      )}
    </section>
  );
}
