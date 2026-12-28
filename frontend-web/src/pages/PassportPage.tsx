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
import {
  HorizontalScrollArea,
  ScrollableArea,
  StatusBadge,
} from '../components/ui/DesignSystem';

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

  const nextTarget = totalStamps < 1 ? 1 : totalStamps < 5 ? 5 : 12;
  const progressPct = Math.min(100, Math.round((totalStamps / nextTarget) * 100));

  // Client-mapped tier badge & illustrative points per docs/UI_GAPS.md (G-05)
  const subTier = getClientSubTier(passport?.level, totalStamps);
  const illustrativePoints = totalStamps * 100 + distinctCrafts * 50;
  const pointTarget =
    illustrativePoints < 500 ? 500 : illustrativePoints < 1000 ? 1000 : illustrativePoints + 500;
  const pointPct = Math.min(100, Math.round((illustrativePoints / pointTarget) * 100));
  const initials = getUserInitials(currentUser.name);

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
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-10 page-enter">
      {/* Burgundy Heritage Passport Cover (ref-2.png) + Ivory Companion Stats */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Embossed Burgundy Passport Booklet Cover */}
        <div className="lg:col-span-5 relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#7A1C1D] via-[#8A2223] to-[#561112] text-white p-7 sm:p-8 shadow-[var(--shadow-float)] border border-[#D8A242]/35 flex flex-col items-center text-center justify-between min-h-[430px]">
          <div className="absolute inset-0 lattice-light opacity-45 pointer-events-none" aria-hidden="true" />
          <div
            className="absolute inset-3 rounded-2xl border border-[#D8A242]/45 pointer-events-none"
            aria-hidden="true"
          />
          <div
            className="absolute inset-4 rounded-[14px] border border-dashed border-[#D8A242]/25 pointer-events-none"
            aria-hidden="true"
          />
          <div
            className="absolute -top-20 left-1/2 -translate-x-1/2 w-64 h-64 rounded-full bg-[#D8A242]/15 blur-3xl pointer-events-none"
            aria-hidden="true"
          />

          <div className="relative z-10 flex flex-col items-center w-full">
            <LotusLogoIcon className="w-14 h-11 text-[#D8A242] drop-shadow-sm" />
            <p className="mt-2 font-display font-bold text-xl sm:text-2xl tracking-[0.14em] text-[#F1CC80] uppercase">
              Hộ chiếu di sản
            </p>
            <p className="mt-0.5 text-[10px] tracking-[0.22em] text-white/75 uppercase">
              Cộng đồng Di Sản Sống
            </p>

            {/* User Monogram Avatar */}
            <div className="mt-5 w-16 h-16 rounded-full bg-white/12 border-2 border-[#D8A242]/80 flex items-center justify-center shadow-inner">
              <span className="font-display font-bold text-xl text-[#F7DFAA] tracking-wide">
                {initials}
              </span>
            </div>

            <h1 className="mt-3 font-display font-bold text-2xl text-white leading-tight">
              {currentUser.name}
            </h1>

            <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
              <span className="px-3 py-0.5 rounded-full bg-white/15 border border-white/20 text-xs font-semibold text-white">
                {passport?.levelLabel || 'Người khám phá'}
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-[#D8A242]/20 border border-[#D8A242]/50 text-[11px] font-semibold text-[#F6DFA8]">
                Hạng phụ: {subTier}
              </span>
            </div>

            {/* Client-calculated Illustrative Points Progress (G-05) */}
            <div className="mt-5 w-full max-w-xs space-y-1.5">
              <div className="flex items-baseline justify-between text-xs">
                <span className="text-white/80">Điểm minh họa</span>
                <span className="font-mono font-bold text-[#F1CC80] tabular-nums">
                  {illustrativePoints} / {pointTarget} điểm
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-black/30 border border-[#D8A242]/30 overflow-hidden p-0.5">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#C8922F] via-[#E5B85C] to-[#F7DFAA] transition-all duration-500"
                  style={{ width: `${pointPct}%` }}
                />
              </div>
              <p className="text-[10px] text-white/65 leading-snug">
                Quy đổi minh họa: số ấn triện × 100 + số nghề × 50
              </p>
            </div>
          </div>

          <div className="relative z-10 w-full max-w-xs mt-6 space-y-3">
            <button
              type="button"
              onClick={scrollToMissions}
              className="w-full min-h-11 px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#D8A242] via-[#E3B55B] to-[#D8A242] hover:brightness-105 text-[#241B15] text-sm font-bold shadow-md transition-all cursor-pointer"
            >
              Khám phá nhiệm vụ
            </button>
            <p className="font-mono text-[10px] tracking-[0.2em] text-[#F1CC80]/80 uppercase">
              ID · {currentUser.id.replace(/^user-/i, '').toUpperCase().slice(0, 12)}
            </p>
          </div>
        </div>

        {/* Companion Warm Ivory Summary & Progress Panel */}
        <div className="lg:col-span-7 rounded-3xl border border-border-warm bg-surface p-6 sm:p-8 shadow-[var(--shadow-card)] flex flex-col justify-between gap-6 passport-pattern">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-5">
            <div className="space-y-2 max-w-lg">
              <span className="eyebrow-pill-moss">Sổ chứng nhận văn hóa</span>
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
                title={passport?.level === 'ambassador' ? 'Đại Sứ' : passport?.level === 'legend' ? 'Huyền Thoại' : 'Di Sản'}
                location={`${totalStamps} ẤN TRIỆN`}
                size="md"
                tilted
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
            <div className="rounded-2xl bg-canvas border border-border-warm p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                Ấn triện
              </p>
              <p className="mt-1.5 font-mono font-bold text-3xl text-accent tabular-nums">
                {totalStamps}
              </p>
              <p className="mt-1 text-[11px] text-ink-muted">Đã xác thực tại xưởng</p>
            </div>

            <div className="rounded-2xl bg-canvas border border-border-warm p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                Nghề đã chạm
              </p>
              <p className="mt-1.5 font-mono font-bold text-3xl text-ink tabular-nums">
                {distinctCrafts}
                <span className="text-base font-normal text-ink-muted">
                  /{CRAFT_CATEGORIES.length}
                </span>
              </p>
              <p className="mt-1 text-[11px] text-ink-muted">Nhóm nghề truyền thống</p>
            </div>

            <div className="col-span-2 sm:col-span-1 rounded-2xl bg-canvas border border-border-warm p-4 flex flex-col justify-between">
              <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                <span>Cột mốc kế</span>
                <span className="font-mono text-moss tabular-nums">
                  {totalStamps}/{nextTarget}
                </span>
              </div>
              <div className="my-2.5 h-2.5 rounded-full bg-surface-muted overflow-hidden">
                <div
                  className="h-full rounded-full bg-moss transition-all duration-500"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <p className="text-[11px] text-ink-muted">
                {totalStamps >= 5
                  ? 'Đã đạt cấp Đại sứ Di sản'
                  : `Còn ${Math.max(0, nextTarget - totalStamps)} ấn để lên mốc`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-dashed border-border">
            <p className="text-xs text-ink-muted">
              Check-in QR tại xưởng để tích thêm ấn triện &amp; mở khóa ưu đãi.
            </p>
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
                <span>Khám phá trải nghiệm</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Milestones & Unlocked Voucher Tickets */}
      <section id="passport-badges" className="scroll-mt-24">
        <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
          <div>
            <p className="eyebrow-pill mb-2">Đặc quyền thành viên</p>
            <h2 className="font-display font-bold text-2xl text-ink flex items-center gap-2">
              <Award className="w-5 h-5 text-accent" />
              <span>Huy hiệu &amp; Mã ưu đãi đã mở khóa</span>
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
                className={`w-[275px] sm:w-[300px] md:flex-1 md:min-w-[270px] shrink-0 snap-start rounded-2xl border p-5 flex flex-col justify-between shadow-[var(--shadow-soft)] transition-all ${
                  b.unlocked
                    ? 'border-moss-border bg-surface'
                    : 'border-border-warm bg-cream/70'
                }`}
              >
                <div>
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

                  <h3 className="mt-3.5 font-display font-bold text-lg text-ink">
                    {b.title}
                  </h3>
                  <p className="mt-1.5 text-xs text-ink-muted leading-relaxed">
                    {b.description}
                  </p>
                </div>

                <div className="mt-4 pt-3.5 border-t border-dashed border-border-warm space-y-3">
                  <div className="h-2 rounded-full bg-surface-muted overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        b.unlocked ? 'bg-moss' : 'bg-accent'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>

                  {b.rewardCode ? (
                    <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-gold-soft border border-gold-border">
                      <span className="inline-flex items-center gap-1.5 font-mono text-xs font-bold text-gold">
                        <Tag className="w-3.5 h-3.5" />
                        {b.rewardCode}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyVoucher(b.rewardCode!)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface text-ink text-[11px] font-semibold hover:text-accent cursor-pointer border border-border-warm"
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
                    </div>
                  ) : (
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

      {/* Passport Visa Stamp Booklet Pages */}
      <section className="rounded-3xl border border-border-warm bg-surface p-6 sm:p-8 shadow-[var(--shadow-card)] passport-pattern">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-5 border-b border-border-warm">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-accent">
              Trang thị thực làng nghề
            </p>
            <h2 className="mt-1 font-display font-bold text-2xl text-ink flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-accent" />
              <span>Bộ sưu tập ấn triện ({stamps.length})</span>
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/journey')}
            className="px-3.5 py-2 rounded-xl border border-border bg-canvas hover:border-accent text-xs font-semibold text-ink transition-colors cursor-pointer"
          >
            Xem Hành trình &amp; Vé QR →
          </button>
        </div>

        {stamps.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-dashed border-border bg-canvas/90 p-10 text-center">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-accent-soft text-accent flex items-center justify-center">
              <Stamp className="w-6 h-6" />
            </div>
            <h3 className="mt-3 font-display font-bold text-lg text-ink">
              Trang hộ chiếu đang chờ dấu mộc đầu tiên
            </h3>
            <p className="mt-1 text-sm text-ink-muted max-w-md mx-auto">
              Đặt một buổi thực hành thủ công, check-in QR tại xưởng và nhận ấn triện đỏ thắm từ
              nghệ nhân ngay khi hoàn thành.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('/tours')}
              className="mt-5 px-5 py-2.5 rounded-xl bg-accent hover:bg-accent-hover text-white text-sm font-semibold cursor-pointer"
            >
              Khám phá trải nghiệm ngay
            </button>
          </div>
        ) : (
          <ScrollableArea
            maxHeightClass="max-h-[480px]"
            tone="surface"
            ariaLabel="Bộ sưu tập ấn triện"
            className="mt-6"
            contentClassName="p-0.5"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {stamps.map((s, idx) => (
                <div
                  key={s.id}
                  className="group relative rounded-2xl border-2 border-[#D8A242]/45 bg-gradient-to-br from-canvas via-surface to-cream/80 p-5 shadow-[0_6px_18px_-10px_rgb(36_27_21/0.35),inset_0_1px_0_rgb(255_255_255/0.65)] hover:border-[#D8A242]/80 hover:shadow-[0_14px_30px_-14px_rgb(36_27_21/0.4)] hover:-translate-y-0.5 transition-all duration-300 flex items-center gap-4"
                >
                  <span
                    className="pointer-events-none absolute inset-1.5 rounded-xl border border-dashed border-[#D8A242]/30 group-hover:border-[#D8A242]/55 transition-colors"
                    aria-hidden="true"
                  />
                  <span className="absolute top-3 right-3.5 font-mono text-[10px] font-bold text-ink-muted/70 tabular-nums">
                    VISA #{String(idx + 1).padStart(2, '0')}
                  </span>
                  <div className={`relative z-10 shrink-0 ${ROTATIONS[idx % ROTATIONS.length]}`}>
                    <HeritageStampSeal title={s.title} location={s.craft} size="sm" />
                  </div>
                  <div className="relative z-10 min-w-0 flex-1">
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-accent uppercase tracking-wider">
                      <CraftGlyph craft={s.craft} className="w-3 h-3" />
                      {s.craft}
                    </span>
                    <h3 className="mt-0.5 font-display font-bold text-base text-ink truncate">
                      {s.village}
                    </h3>
                    <p className="text-xs text-ink-muted mt-1 font-mono tabular-nums">
                      Đóng dấu: {new Date(s.stampedAt).toLocaleDateString('vi-VN')}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </ScrollableArea>
        )}

        {/* Uncollected Crafts Discovery Prompts */}
        {uncollectedCrafts.length > 0 && (
          <div className="mt-8 pt-6 border-t border-dashed border-border">
            <div className="flex items-center justify-between gap-2 mb-3">
              <p className="text-xs font-bold uppercase tracking-wider text-ink-muted inline-flex items-center gap-1.5">
                <Compass className="w-3.5 h-3.5 text-moss" />
                <span>Ô thị thực còn trống ({uncollectedCrafts.length} nghề chưa sưu tầm)</span>
              </p>
              <span className="text-[11px] text-ink-muted hidden sm:inline">
                Chạm vào nghề để tìm xưởng đang mở
              </span>
            </div>
            <HorizontalScrollArea
              variant="strip"
              tone="surface"
              wheelToHorizontal
              ariaLabel="Các nghề chưa sưu tầm"
              contentClassName="flex items-center gap-2 py-1 px-0.5"
            >
              {uncollectedCrafts.map((craft) => (
                <button
                  key={craft}
                  type="button"
                  onClick={() => onNavigate(`/tours?craft=${encodeURIComponent(craft)}`)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-dashed border-border bg-canvas/80 hover:border-moss hover:border-solid hover:text-moss text-xs text-ink-muted whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                >
                  <Sparkles className="w-3 h-3 opacity-70" />
                  <span>{craft}</span>
                </button>
              ))}
            </HorizontalScrollArea>
          </div>
        )}
      </section>

      {recommendedTours.length > 0 && (
        <section className="rounded-3xl border border-border-warm bg-surface p-6 sm:p-8 shadow-[var(--shadow-soft)] space-y-4">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-accent" />
            <h2 className="font-display font-bold text-2xl text-ink">
              Gợi ý trải nghiệm tiếp theo cho bạn
            </h2>
          </div>
          <p className="text-xs text-ink-muted">
            Dựa trên các con dấu làng nghề bạn đã trải nghiệm (không tốn lượt AI).
          </p>
          <HorizontalScrollArea
            variant="carousel"
            tone="surface"
            ariaLabel="Gợi ý trải nghiệm tiếp theo"
            contentClassName="flex items-stretch gap-4 pb-3 pt-1 px-0.5 snap-x snap-proximity"
          >
            {recommendedTours.map((tour) => (
              <button
                key={tour.id}
                type="button"
                onClick={() => onNavigate(`/tours/${tour.id}`)}
                className="w-[220px] sm:w-[235px] shrink-0 snap-start text-left rounded-2xl border border-border-warm bg-canvas hover:border-accent p-4 transition-colors cursor-pointer flex flex-col justify-between gap-2"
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
