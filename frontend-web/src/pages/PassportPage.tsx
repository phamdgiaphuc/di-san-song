import React, { useEffect, useState } from 'react';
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
import { BrandSealIcon, CraftGlyph, HeritageStampSeal } from '../components/HeritageVisuals';

const ROTATIONS = ['-rotate-3', 'rotate-2', '-rotate-2', 'rotate-3', '-rotate-1', 'rotate-1'];

export function PassportPage({ onNavigate }: { onNavigate: (to: string) => void }) {
  const { data, currentUser, aiStatus } = useApp();
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [recommendedIds, setRecommendedIds] = useState<string[]>([]);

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

  const copyVoucher = (code: string) => {
    navigator.clipboard?.writeText(code).catch(() => undefined);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 1800);
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-10">
      {/* Tactile Lacquer & Gold-Foil Heritage Passport Cover */}
      <section className="relative overflow-hidden rounded-3xl bg-night text-white border border-white/10 p-6 sm:p-10 shadow-[var(--shadow-lift)]">
        <div className="absolute inset-0 lattice-light opacity-60 pointer-events-none" aria-hidden="true" />
        <div
          className="absolute inset-3 sm:inset-4 rounded-2xl border border-[#D49B35]/30 pointer-events-none"
          aria-hidden="true"
        />
        <div
          className="absolute -right-20 -bottom-20 w-72 h-72 rounded-full bg-accent/25 blur-3xl pointer-events-none"
          aria-hidden="true"
        />

        <div className="relative flex flex-col md:flex-row md:items-center justify-between gap-8">
          <div className="max-w-xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-[#D49B35]/40 text-[11px] font-bold tracking-[0.16em] text-[#F0C66F] uppercase">
              <BrandSealIcon className="w-3.5 h-3.5" />
              <span>Cộng đồng Di Sản Sống · Sổ Hộ Chiếu Văn Hóa</span>
            </div>

            <div className="mt-4 flex flex-wrap items-baseline gap-3">
              <h1 className="font-display font-bold text-3xl sm:text-4xl text-white">
                {currentUser.name}
              </h1>
              <span className="px-3 py-0.5 rounded-full bg-accent text-white text-xs font-semibold">
                {passport?.levelLabel || 'Người khám phá'}
              </span>
            </div>

            <p className="mt-2.5 text-sm text-night-text leading-relaxed">
              Mỗi ấn triện là chứng nhận định danh duy nhất khi nghệ nhân xác nhận bạn đã hoàn tất
              buổi thực hành thủ công tại làng nghề Việt Nam.
            </p>

            {/* Passport Stats & Tier Progress */}
            <div className="mt-6 grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="rounded-xl bg-white/8 border border-white/10 px-4 py-3">
                <p className="text-[11px] text-night-text uppercase tracking-wider">Ấn triện</p>
                <p className="mt-1 font-mono font-bold text-2xl text-[#F0C66F] tabular-nums">
                  {totalStamps}
                </p>
              </div>
              <div className="rounded-xl bg-white/8 border border-white/10 px-4 py-3">
                <p className="text-[11px] text-night-text uppercase tracking-wider">Nghề đã chạm</p>
                <p className="mt-1 font-mono font-bold text-2xl text-white tabular-nums">
                  {distinctCrafts}
                  <span className="text-sm text-night-text font-normal">/{CRAFT_CATEGORIES.length}</span>
                </p>
              </div>
              <div className="col-span-2 sm:col-span-1 rounded-xl bg-white/8 border border-white/10 px-4 py-3">
                <div className="flex items-center justify-between text-[11px] text-night-text">
                  <span>Cột mốc kế</span>
                  <span className="font-mono text-[#F0C66F]">
                    {totalStamps}/{nextTarget}
                  </span>
                </div>
                <div className="mt-2.5 h-2 rounded-full bg-white/15 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-accent to-[#F0C66F] transition-all duration-500"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-col items-center gap-3 shrink-0 self-center">
            <HeritageStampSeal
              title={passport?.level === 'ambassador' ? 'Đại Sứ' : 'Di Sản'}
              location={`${totalStamps} ẤN TRIỆN`}
              size="lg"
              tilted
            />
            <span className="font-mono text-[11px] tracking-widest text-[#F0C66F]/90 uppercase">
              ID · {currentUser.id.slice(-8).toUpperCase()}
            </span>
          </div>
        </div>
      </section>

      {/* Milestones & Unlocked Voucher Tickets */}
      <section>
        <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-accent">
              Đặc quyền thành viên
            </p>
            <h2 className="mt-1 font-display font-bold text-2xl text-ink flex items-center gap-2">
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

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {badges.map((b) => {
            const pct = Math.min(
              100,
              Math.round((b.progressCurrent / Math.max(1, b.progressTarget)) * 100)
            );
            return (
              <div
                key={b.id}
                className={`rounded-2xl border p-5 flex flex-col justify-between shadow-[var(--shadow-soft)] transition-all ${
                  b.unlocked
                    ? 'border-accent bg-surface'
                    : 'border-border-warm bg-cream/70'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                    <span
                      className={
                        b.unlocked
                          ? 'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-success-soft text-success-strong'
                          : 'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-surface-muted text-ink-muted'
                      }
                    >
                      {b.unlocked ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" /> Đã mở khóa
                        </>
                      ) : (
                        <>Mục tiêu: {b.requirementLabel}</>
                      )}
                    </span>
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
                  <div className="h-1.5 rounded-full bg-surface-muted overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        b.unlocked ? 'bg-success' : 'bg-accent'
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
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface text-ink text-[11px] font-semibold hover:text-accent cursor-pointer"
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
        </div>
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
          <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {stamps.map((s, idx) => (
              <div
                key={s.id}
                className="relative rounded-2xl border border-border bg-canvas/95 p-5 shadow-[var(--shadow-soft)] flex items-center gap-4"
              >
                <span className="absolute top-3 right-3.5 font-mono text-[10px] font-bold text-ink-muted/70">
                  VISA #{String(idx + 1).padStart(2, '0')}
                </span>
                <div className={ROTATIONS[idx % ROTATIONS.length]}>
                  <HeritageStampSeal title={s.title} location={s.craft} size="sm" />
                </div>
                <div className="min-w-0 flex-1">
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-accent uppercase tracking-wider">
                    <CraftGlyph craft={s.craft} className="w-3 h-3" />
                    {s.craft}
                  </span>
                  <h3 className="mt-0.5 font-display font-bold text-base text-ink truncate">
                    {s.village}
                  </h3>
                  <p className="text-xs text-ink-muted mt-1 font-mono">
                    Đóng dấu: {new Date(s.stampedAt).toLocaleDateString('vi-VN')}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Uncollected Crafts Discovery Prompts */}
        {uncollectedCrafts.length > 0 && (
          <div className="mt-8 pt-6 border-t border-dashed border-border">
            <div className="flex items-center justify-between gap-2 mb-3">
              <p className="text-xs font-bold uppercase tracking-wider text-ink-muted inline-flex items-center gap-1.5">
                <Compass className="w-3.5 h-3.5 text-accent" />
                <span>Ô thị thực còn trống ({uncollectedCrafts.length} nghề chưa sưu tầm)</span>
              </p>
              <span className="text-[11px] text-ink-muted hidden sm:inline">
                Chạm vào nghề để tìm xưởng đang mở
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {uncollectedCrafts.map((craft) => (
                <button
                  key={craft}
                  type="button"
                  onClick={() => onNavigate(`/tours?craft=${encodeURIComponent(craft)}`)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-dashed border-border bg-canvas/80 hover:border-accent hover:border-solid hover:text-accent text-xs text-ink-muted transition-colors cursor-pointer"
                >
                  <Sparkles className="w-3 h-3 opacity-70" />
                  <span>{craft}</span>
                </button>
              ))}
            </div>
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
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {recommendedTours.map((tour) => (
              <button
                key={tour.id}
                type="button"
                onClick={() => onNavigate(`/tours/${tour.id}`)}
                className="text-left rounded-2xl border border-border-warm bg-canvas hover:border-accent p-4 transition-colors cursor-pointer space-y-2"
              >
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-accent uppercase tracking-wider">
                  <CraftGlyph craft={tour.craft} className="w-3 h-3" />
                  <span>{tour.craft}</span>
                </span>
                <p className="font-display font-bold text-sm text-ink line-clamp-2">
                  {tour.title}
                </p>
                <p className="font-mono text-xs font-semibold text-accent">
                  {formatVND(tour.pricePerPerson)}
                </p>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
