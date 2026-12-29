import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  Compass,
  Copy,
  Sparkles,
  Stamp,
  Tag,
} from 'lucide-react';
import { aiRecommendations } from '../api/client';
import { useApp } from '../context/AppContext';
import { CRAFT_CATEGORIES } from '../types/domain';
import { formatVND } from '../utils/business';
import { CraftGlyph, HeritageStampSeal, LotusLogoIcon } from '../components/HeritageVisuals';
import { HorizontalScrollArea, StatusBadge } from '../components/ui/DesignSystem';

const ROTATIONS = ['-rotate-3', 'rotate-2', '-rotate-2', 'rotate-3', '-rotate-1', 'rotate-1'];

function getUserInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'DS';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getClientSubTier(level?: string, totalStamps = 0): 'Đồng' | 'Bạc' | 'Vàng' {
  if (level === 'legend' || totalStamps >= 5) return 'Vàng';
  if (level === 'ambassador' || totalStamps >= 3) return 'Bạc';
  return 'Đồng';
}

export function PassportPage({ onNavigate }: { onNavigate: (to: string) => void }) {
  const { data, currentUser, aiStatus } = useApp();
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [recommendedIds, setRecommendedIds] = useState<string[]>([]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const stampsCount = data.passport?.stamps?.length || 0;
  useEffect(() => {
    let active = true;
    if (!aiStatus.enabled || !currentUser || currentUser.role !== 'customer' || stampsCount === 0) {
      setRecommendedIds([]);
      return;
    }
    aiRecommendations(4)
      .then((res) => {
        if (active) setRecommendedIds(res.tour_ids || []);
      })
      .catch(() => {
        if (active) setRecommendedIds([]);
      });
    return () => {
      active = false;
    };
  }, [aiStatus.enabled, currentUser, stampsCount]);

  if (!currentUser || currentUser.role !== 'customer') return null;

  const recommendedTours = recommendedIds
    .map((id) => data.tours.find((t) => t.id === id))
    .filter((t): t is NonNullable<typeof t> => Boolean(t));

  const passport = data.passport;
  const stamps = passport?.stamps || [];
  const badges = passport?.badges || [];
  const totalStamps = passport?.totalStamps || 0;
  const distinctCrafts = passport?.distinctCrafts || 0;
  const collectedCraftSet = new Set(stamps.map((s) => s.craft));
  const uncollectedCrafts = CRAFT_CATEGORIES.filter((c) => !collectedCraftSet.has(c));

  const nextTarget = totalStamps < 1 ? 1 : totalStamps < 5 ? 5 : 20;
  const progressPct = Math.min(100, Math.round((totalStamps / nextTarget) * 100));
  const usedVoucherSet = new Set(passport?.usedVouchers || []);

  // Client-mapped tier badge & illustrative points per docs/UI_GAPS.md (G-05)
  const subTier = getClientSubTier(passport?.level, totalStamps);
  const illustrativePoints = totalStamps * 100 + distinctCrafts * 50;
  const pointTarget =
    illustrativePoints < 500 ? 500 : illustrativePoints < 1000 ? 1000 : illustrativePoints + 500;
  const pointPct = Math.min(100, Math.round((illustrativePoints / pointTarget) * 100));
  const initials = getUserInitials(currentUser.name);
  const serial = currentUser.id.replace(/^user-/i, '').toUpperCase().slice(0, 12) || '000000';

  const copyVoucher = (code: string) => {
    navigator.clipboard?.writeText(code).catch(() => undefined);
    setCopiedCode(code);
    if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => {
      copyTimerRef.current = null;
      setCopiedCode(null);
    }, 1800);
  };

  const scrollToMissions = () => {
    const el = document.getElementById('passport-badges');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      onNavigate('/tours');
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-8 page-enter">
      {/* Open 2-Page Physical Passport Booklet Spread */}
      <section className="rounded-[24px] overflow-hidden border border-border shadow-[var(--shadow-card)] grid grid-cols-1 lg:grid-cols-12 relative bg-surface">
        {/* Center Spine Fold (Desktop) */}
        <span
          className="hidden lg:block absolute inset-y-0 left-[41.666%] w-6 -translate-x-1/2 passport-spine pointer-events-none z-20"
          aria-hidden="true"
        />

        {/* Left Page — Vermilion Lacquer Passport Cover */}
        <div className="lg:col-span-5 relative overflow-hidden bg-gradient-to-br from-[#6D1D21] via-[#8F292D] to-[#521518] text-white p-7 sm:p-8 flex flex-col items-center text-center justify-between min-h-[440px]">
          <div
            className="absolute inset-0 lattice-light opacity-30 pointer-events-none"
            aria-hidden="true"
          />
          <div
            className="absolute inset-3 rounded-[18px] border border-[#E0B96F]/45 pointer-events-none"
            aria-hidden="true"
          />
          <div
            className="absolute inset-4 rounded-[14px] border border-dashed border-[#E0B96F]/25 pointer-events-none"
            aria-hidden="true"
          />

          <div className="relative z-10 flex flex-col items-center w-full">
            <LotusLogoIcon className="w-14 h-11 text-[#E0B96F]" />
            <p className="mt-2 font-display font-bold text-xl sm:text-2xl tracking-[0.16em] text-[#E0B96F] uppercase">
              Hộ chiếu di sản
            </p>
            <p className="mt-1 text-[10px] tracking-[0.24em] text-white/70 uppercase">
              Cộng đồng Di Sản Sống
            </p>

            {/* Holder Monogram Crest */}
            <div className="mt-5 w-16 h-16 rounded-full bg-white/10 border-2 border-[#E0B96F]/80 flex items-center justify-center">
              <span className="font-display font-bold text-xl text-[#F6DFA8] tracking-wide">
                {initials}
              </span>
            </div>

            <h1 className="mt-3 font-display font-bold text-2xl text-white leading-tight">
              {currentUser.name}
            </h1>

            <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
              <span className="px-3 py-0.5 rounded-full bg-white/12 border border-white/20 text-xs font-semibold text-white">
                {passport?.levelLabel || 'Người khám phá'}
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-[#E0B96F]/20 border border-[#E0B96F]/50 text-[11px] font-semibold text-[#F6DFA8]">
                Hạng phụ: {subTier}
              </span>
            </div>

            {/* Client-calculated Illustrative Points Progress (G-05) */}
            <div className="mt-5 w-full max-w-xs space-y-1.5">
              <div className="flex items-baseline justify-between text-xs">
                <span className="text-white/75">Điểm minh họa</span>
                <span className="font-mono font-bold text-[#E0B96F] tabular-nums">
                  {illustrativePoints} / {pointTarget} điểm
                </span>
              </div>
              <div className="h-2 rounded-full bg-black/25 border border-[#E0B96F]/25 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#B58A45] via-[#E0B96F] to-[#F5E0B0] transition-[width] duration-500"
                  style={{ width: `${pointPct}%` }}
                />
              </div>
              <p className="text-[10px] text-white/60 leading-snug">
                Quy đổi minh họa: số ấn triện × 100 + số nghề × 50
              </p>
            </div>
          </div>

          <div className="relative z-10 w-full max-w-xs mt-6">
            <p className="font-mono text-[10px] tracking-[0.22em] text-[#E0B96F]/85 uppercase">
              Số hộ chiếu · VN-DSS-{serial}
            </p>
          </div>
        </div>

        {/* Right Page — Stitched Passport Identity Bio Ledger */}
        <div className="lg:col-span-7 bg-surface passport-pattern p-6 sm:p-8 flex flex-col justify-between gap-6">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-5 border-b border-border pb-5">
            <div className="space-y-2 max-w-lg">
              <p className="font-mono text-[10px] font-bold tracking-[0.2em] text-gold uppercase">
                Sổ thông hành văn hóa · Việt Nam
              </p>
              <h2 className="font-display font-bold text-2xl sm:text-3xl text-ink leading-tight">
                Hành trình lưu dấu làng nghề Việt
              </h2>
              <p className="text-sm text-ink-muted leading-relaxed">
                Mỗi ấn triện là chứng nhận định danh duy nhất được đóng dấu khi nghệ nhân xác nhận
                bạn đã hoàn tất buổi thực hành thủ công tại xưởng.
              </p>
            </div>
            <div className="shrink-0 self-center sm:self-start">
              <HeritageStampSeal
                title={
                  passport?.level === 'ambassador'
                    ? 'Đại Sứ'
                    : passport?.level === 'legend'
                      ? 'Huyền Thoại'
                      : 'Di Sản'
                }
                location={`${totalStamps} ẤN TRIỆN`}
                size="md"
                tilted
              />
            </div>
          </div>

          {/* Identity Bio Ledger */}
          <dl className="rounded-2xl border border-border bg-surface/85 divide-y divide-border overflow-hidden">
            <div className="flex items-center justify-between gap-4 px-4 py-3">
              <dt className="text-[11px] font-bold uppercase tracking-[0.1em] text-ink-muted">
                Chủ sổ
              </dt>
              <dd className="text-sm font-semibold text-ink truncate">{currentUser.name}</dd>
            </div>
            <div className="flex items-center justify-between gap-4 px-4 py-3">
              <dt className="text-[11px] font-bold uppercase tracking-[0.1em] text-ink-muted">
                Danh hiệu
              </dt>
              <dd className="text-sm font-semibold text-ink text-right">
                {passport?.levelLabel || 'Người khám phá'}
                <span className="text-ink-muted font-normal"> · Hạng {subTier}</span>
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 px-4 py-3">
              <dt className="text-[11px] font-bold uppercase tracking-[0.1em] text-ink-muted">
                Số ấn đã đóng
              </dt>
              <dd className="font-mono font-bold text-base text-accent tabular-nums">
                {totalStamps}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 px-4 py-3">
              <dt className="text-[11px] font-bold uppercase tracking-[0.1em] text-ink-muted">
                Nhóm nghề đã chạm
              </dt>
              <dd className="font-mono font-bold text-base text-ink tabular-nums">
                {distinctCrafts}
                <span className="text-sm font-normal text-ink-muted">
                  /{CRAFT_CATEGORIES.length}
                </span>
              </dd>
            </div>
            <div className="px-4 py-3 space-y-2">
              <div className="flex items-center justify-between gap-4">
                <dt className="text-[11px] font-bold uppercase tracking-[0.1em] text-ink-muted">
                  Cột mốc kế tiếp
                </dt>
                <dd className="font-mono text-xs font-bold text-moss tabular-nums">
                  {totalStamps}/{nextTarget}
                </dd>
              </div>
              <div className="h-2 rounded-full bg-surface-muted overflow-hidden">
                <div
                  className="h-full rounded-full bg-moss transition-[width] duration-500"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <p className="text-[11px] text-ink-muted">
                {totalStamps >= 20
                  ? 'Đã đạt cấp Huyền thoại Di sản'
                  : totalStamps >= 5
                    ? `Đã đạt cấp Đại sứ Di sản · Còn ${20 - totalStamps} ấn lên Huyền thoại`
                    : `Còn ${Math.max(0, nextTarget - totalStamps)} ấn để lên mốc`}
              </p>
            </div>
          </dl>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-dashed border-border">
            <div className="space-y-1">
              <p className="text-xs text-ink-muted">
                Check-in QR tại xưởng để tích thêm ấn triện &amp; mở khóa ưu đãi.
              </p>
              <button
                type="button"
                onClick={scrollToMissions}
                className="text-xs font-semibold text-gold hover:underline cursor-pointer"
              >
                Khám phá đặc quyền &amp; ưu đãi →
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate('/journey')}
                className="px-4 min-h-10 py-2 rounded-xl border border-border bg-surface hover:border-moss text-xs font-semibold text-ink transition-colors cursor-pointer"
              >
                Xem vé QR
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/tours')}
                className="px-4 min-h-10 py-2 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <span>Khám phá làng nghề</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Page 01 — Numbered Visa Stamp Album */}
      <section className="rounded-[24px] bg-surface border border-border p-6 sm:p-8 passport-pattern shadow-[var(--shadow-soft)]">
        <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-border">
          <div>
            <p className="font-mono text-[11px] font-bold tracking-[0.18em] text-accent uppercase">
              Trang 01
            </p>
            <h2 className="mt-1 font-display font-bold text-2xl text-ink flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-accent" />
              <span>Bộ sưu tập Ấn triện Làng nghề</span>
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-ink-muted tabular-nums">
              Đã thu thập {distinctCrafts} / {CRAFT_CATEGORIES.length} nghề
            </span>
            <button
              type="button"
              onClick={() => onNavigate('/journey')}
              className="px-3.5 py-2 rounded-xl border border-border bg-surface hover:border-accent text-xs font-semibold text-ink transition-colors cursor-pointer"
            >
              Xem Hành trình &amp; Vé QR →
            </button>
          </div>
        </div>

        {stamps.length === 0 && (
          <div className="mt-5 rounded-xl border border-dashed border-border bg-canvas/70 px-4 py-3 flex items-center justify-center gap-2 text-center text-xs text-ink-muted">
            <Stamp className="w-3.5 h-3.5 text-accent shrink-0" aria-hidden="true" />
            <span>
              Trang hộ chiếu đang chờ dấu mộc đầu tiên — chọn một ô thị thực bên dưới để bắt đầu
              sưu tầm.
            </span>
          </div>
        )}

        <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
          {stamps.map((s, idx) => (
            <div
              key={s.id}
              className="relative rounded-xl border border-gold-border/70 bg-canvas/70 p-4 flex items-center gap-4 transition-colors hover:border-gold-bright/80"
            >
              <span
                className="pointer-events-none absolute inset-1.5 rounded-lg border border-dashed border-gold-border/40"
                aria-hidden="true"
              />
              <span className="absolute top-2.5 right-3 font-mono text-[10px] font-bold tracking-wider text-ink-muted/70 tabular-nums">
                VISA #{String(idx + 1).padStart(2, '0')}
              </span>
              <div className={`relative z-10 shrink-0 ${ROTATIONS[idx % ROTATIONS.length]}`}>
                <HeritageStampSeal title={s.title} location={s.craft} size="sm" />
              </div>
              <div className="relative z-10 min-w-0 flex-1">
                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-[0.14em] text-accent">
                  <CraftGlyph craft={s.craft} className="w-3 h-3" />
                  {s.craft}
                </span>
                <h3 className="mt-1 font-display font-bold text-base text-ink truncate">
                  {s.title}
                </h3>
                <p className="text-xs text-ink-muted truncate">{s.village}</p>
                <p className="mt-1.5 font-mono text-[10px] text-ink-muted tabular-nums">
                  Đóng dấu · {new Date(s.stampedAt).toLocaleDateString('vi-VN')}
                </p>
              </div>
            </div>
          ))}

          {uncollectedCrafts.map((craft) => (
            <button
              key={`uncollected-${craft}`}
              type="button"
              onClick={() => onNavigate(`/tours?craft=${encodeURIComponent(craft)}`)}
              className="group relative rounded-xl border-2 border-dashed border-border-strong/70 bg-canvas/60 hover:border-accent p-4 min-h-[136px] flex flex-col items-center justify-center text-center gap-1.5 transition-colors cursor-pointer"
            >
              <CraftGlyph
                craft={craft}
                className="w-9 h-9 text-ink-muted/30 group-hover:text-accent/45 transition-colors"
              />
              <span className="font-display font-bold text-sm text-ink-muted group-hover:text-ink transition-colors">
                {craft}
              </span>
              <span className="text-[11px] font-semibold text-moss group-hover:text-accent transition-colors">
                Thu thập ấn này →
              </span>
            </button>
          ))}
        </div>

        {uncollectedCrafts.length > 0 && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
            <span className="inline-flex items-center gap-1.5">
              <Compass className="w-3.5 h-3.5 text-moss" />
              <span>{uncollectedCrafts.length} nghề chưa sưu tầm</span>
            </span>
            <span className="hidden sm:inline">Chạm vào ô thị thực trống để tìm xưởng đang mở</span>
          </div>
        )}
      </section>

      {/* Page 02 — Perforated Voucher Stubs & Milestones */}
      <section id="passport-badges" className="scroll-mt-24">
        <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
          <div>
            <p className="font-mono text-[11px] font-bold tracking-[0.18em] text-accent uppercase">
              Trang 02
            </p>
            <h2 className="mt-1 font-display font-bold text-2xl text-ink flex items-center gap-2">
              <Award className="w-5 h-5 text-accent" />
              <span>Đặc quyền &amp; Vé ưu đãi</span>
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/tours')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent hover:underline cursor-pointer"
          >
            <span>Dùng mã đặt trải nghiệm mới</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <HorizontalScrollArea
          variant="carousel"
          tone="canvas"
          ariaLabel="Huy hiệu và mã ưu đãi đã mở khóa"
          contentClassName="flex items-stretch gap-5 pb-3 pt-1 px-0.5 snap-x snap-proximity"
        >
          {badges.map((b) => {
            const pct = Math.min(
              100,
              Math.round((b.progressCurrent / Math.max(1, b.progressTarget)) * 100)
            );
            return (
              <div
                key={b.id}
                className={`w-[275px] sm:w-[300px] md:flex-1 md:min-w-[270px] shrink-0 snap-start rounded-2xl border-2 flex flex-col justify-between shadow-[var(--shadow-soft)] transition-colors ${
                  b.unlocked
                    ? 'border-gold-border bg-surface'
                    : 'border-dashed border-border bg-cream/60'
                }`}
              >
                <div className="p-5 pb-4">
                  <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                    {b.unlocked ? (
                      <StatusBadge tone="moss">
                        <span className="inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> Đã mở khóa
                        </span>
                      </StatusBadge>
                    ) : (
                      <StatusBadge tone="neutral">
                        Mục tiêu: {b.requirementLabel}
                      </StatusBadge>
                    )}
                    <span className="font-mono text-ink-muted tabular-nums">
                      {b.progressCurrent}/{b.progressTarget}
                    </span>
                  </div>

                  <h3 className="mt-3.5 font-display font-bold text-lg text-ink">{b.title}</h3>
                  <p className="mt-1.5 text-xs text-ink-muted leading-relaxed">{b.description}</p>
                </div>

                {/* Perforated Coupon Stub */}
                <div className="mx-4 ticket-divider pt-3.5 pb-5 px-1 space-y-3">
                  <div className="h-2 rounded-full bg-surface-muted overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-[width] duration-500 ${
                        b.unlocked ? 'bg-gold-bright' : 'bg-accent'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>

                  {b.rewardCode ? (() => {
                    const isUsed = Boolean(b.rewardUsed || usedVoucherSet.has(b.rewardCode!));
                    return (
                    <div
                      className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border ${
                        isUsed
                          ? 'bg-surface border-border opacity-75'
                          : b.unlocked
                            ? 'bg-gold-soft border-gold-border'
                            : 'bg-surface border-border'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5 font-mono text-xs font-bold text-gold">
                        <Tag className="w-3.5 h-3.5" />
                        {b.rewardCode}
                      </span>
                      {isUsed ? (
                        <StatusBadge tone="neutral">Đã sử dụng</StatusBadge>
                      ) : (
                        <button
                          type="button"
                          onClick={() => copyVoucher(b.rewardCode!)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface text-ink text-[11px] font-semibold hover:text-accent cursor-pointer border border-border transition-colors"
                        >
                          {copiedCode === b.rewardCode ? (
                            <>
                              <Check className="w-3 h-3 text-success" /> Đã chép
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" /> Sao chép
                            </>
                          )}
                        </button>
                      )}
                    </div>
                    );
                  })() : (
                    <p className="text-[11px] text-ink-muted italic">
                      {b.unlocked
                        ? 'Huy hiệu danh dự đầu đời trong sổ hộ chiếu'
                        : 'Tiếp tục sưu tầm ấn triện để mở khóa'}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </HorizontalScrollArea>
      </section>

      {recommendedTours.length > 0 && (
        <section className="rounded-[24px] border border-border bg-surface p-6 sm:p-8 shadow-[var(--shadow-soft)] space-y-4">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-accent" />
            <h2 className="font-display font-bold text-2xl text-ink">
              Gợi ý chặng tiếp theo cho cuốn sổ của bạn
            </h2>
          </div>
          <p className="text-xs text-ink-muted">
            Dựa trên các con dấu làng nghề bạn đã trải nghiệm (không tốn lượt AI).
          </p>
          <HorizontalScrollArea
            variant="carousel"
            tone="surface"
            ariaLabel="Gợi ý chặng tiếp theo cho cuốn sổ của bạn"
            contentClassName="flex items-stretch gap-4 pb-3 pt-1 px-0.5 snap-x snap-proximity"
          >
            {recommendedTours.map((tour) => (
              <button
                key={tour.id}
                type="button"
                onClick={() => onNavigate(`/tours/${tour.id}`)}
                className="w-[220px] sm:w-[235px] shrink-0 snap-start text-left rounded-2xl border border-border bg-canvas hover:border-accent p-4 transition-colors cursor-pointer flex flex-col justify-between gap-2"
              >
                <div className="space-y-2">
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-accent uppercase tracking-wider">
                    <CraftGlyph craft={tour.craft} className="w-3 h-3" />
                    <span>{tour.craft}</span>
                  </span>
                  <p className="font-display font-bold text-sm text-ink line-clamp-2">
                    {tour.title}
                  </p>
                </div>
                <p className="font-mono text-xs font-semibold text-accent tabular-nums">
                  {formatVND(tour.pricePerPerson)}
                </p>
              </button>
            ))}
          </HorizontalScrollArea>
        </section>
      )}
    </div>
  );
}
