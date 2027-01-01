import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  CalendarCheck2,
  CheckCircle2,
  Compass,
  Info,
  QrCode,
  Quote,
  Search,
  Stamp,
  Store,
  User as UserIcon,
} from 'lucide-react';
import { LucianRevealCard, LucianRevealHeading } from '../components/lucian/LucianScrollReveal';
import { RevealBlock, RevealText } from '../components/motion/ReanimatePrimitives';
import { useApp } from '../context/AppContext';
import { CRAFT_CATEGORIES } from '../types/domain';
import {
  CraftGlyph,
  CraftImage,
  HeritageStampSeal,
  SUBTITLE_BY_CRAFT,
} from '../components/HeritageVisuals';
import { TourCard } from '../components/TourCard';
import {
  Button,
  EmptyState,
  ErrorState,
  SkeletonState,
  StarRating,
  StatusBadge,
} from '../components/ui/DesignSystem';
import { formatDuration, formatSlotDate, formatVND } from '../utils/business';
import {
  filterUserVisibleTours,
  isSlotBookableNow,
  selectFeaturedLeaderboardTour,
} from '../utils/workflow';
import heroFlowerJpg from '../assets/images/hero_hoa_giay_thanh_tien.jpg';
import heroFlowerWebp from '../assets/images/hero_hoa_giay_thanh_tien.webp';
import heroFlower640 from '../assets/images/hero_hoa_giay_thanh_tien-640w.webp';
import heroFlower960 from '../assets/images/hero_hoa_giay_thanh_tien-960w.webp';
import heroFlower1440 from '../assets/images/hero_hoa_giay_thanh_tien-1440w.webp';
import ceramicJpg from '../assets/images/tour_men_lam_ceramic_1796378783935.jpg';
import ceramicWebp from '../assets/images/tour_men_lam_ceramic_1796378783935.webp';
import ceramic480 from '../assets/images/tour_men_lam_ceramic_1796378783935-480w.webp';
import ceramic800 from '../assets/images/tour_men_lam_ceramic_1796378783935-800w.webp';
import silkJpg from '../assets/images/tour_van_phuc_silk_1796378785401.jpg';
import silkWebp from '../assets/images/tour_van_phuc_silk_1796378785401.webp';
import silk480 from '../assets/images/tour_van_phuc_silk_1796378785401-480w.webp';
import silk800 from '../assets/images/tour_van_phuc_silk_1796378785401-800w.webp';
import nonLaJpg from '../assets/images/tour_non_la_chuong_1796378784413.jpg';
import nonLaWebp from '../assets/images/tour_non_la_chuong_1796378784413.webp';
import nonLa480 from '../assets/images/tour_non_la_chuong_1796378784413-480w.webp';
import nonLa800 from '../assets/images/tour_non_la_chuong_1796378784413-800w.webp';
import toHeJpg from '../assets/images/tour_to_he_xuan_la_1796378784539.jpg';
import toHeWebp from '../assets/images/tour_to_he_xuan_la_1796378784539.webp';
import toHe480 from '../assets/images/tour_to_he_xuan_la_1796378784539-480w.webp';
import toHe800 from '../assets/images/tour_to_he_xuan_la_1796378784539-800w.webp';

const CRAFT_FALLBACK_MEDIA: Record<string, { jpg: string; webp: string; webpSrcSet: string }> = {
  Gốm: {
    jpg: ceramicJpg,
    webp: ceramicWebp,
    webpSrcSet: `${ceramic480} 480w, ${ceramic800} 800w, ${ceramicWebp} 960w`,
  },
  Dệt: {
    jpg: silkJpg,
    webp: silkWebp,
    webpSrcSet: `${silk480} 480w, ${silk800} 800w, ${silkWebp} 960w`,
  },
  'Nón lá': {
    jpg: nonLaJpg,
    webp: nonLaWebp,
    webpSrcSet: `${nonLa480} 480w, ${nonLa800} 800w, ${nonLaWebp} 960w`,
  },
  'Tò he': {
    jpg: toHeJpg,
    webp: toHeWebp,
    webpSrcSet: `${toHe480} 480w, ${toHe800} 800w, ${toHeWebp} 960w`,
  },
};

const PODIUM_BADGES = [
  { tone: 'gold' as const, label: 'Hạng #1 tuần này' },
  { tone: 'moss' as const, label: 'Hạng #2 tuần này' },
  { tone: 'crimson' as const, label: 'Hạng #3 tuần này' },
];

const HERITAGE_STEPS = [
  {
    step: '01',
    icon: CalendarCheck2,
    title: 'Chọn xưởng & giữ chỗ 15 phút',
    description:
      'Duyệt lịch mở xưởng theo ngày giờ Việt Nam, chọn số khách và khóa tạm chỗ ngồi miễn phí trong 15 phút trước khi thanh toán.',
  },
  {
    step: '02',
    icon: QrCode,
    title: 'Check-in nhanh bằng vé QR điện tử',
    description:
      'Vé điện tử dùng một lần được phát hành ngay sau thanh toán; nghệ nhân quét mã tại xưởng để xác thực điểm danh.',
  },
  {
    step: '03',
    icon: Stamp,
    title: 'Đóng ấn Hộ chiếu & mở ưu đãi làng nghề',
    description:
      'Hoàn tất buổi thực hành để nhận ấn triện định danh vào Hộ chiếu Di sản và mở khóa mã ưu đãi DISAN10 / DISAN15.',
  },
];

const SECTION_WRAP = 'max-w-7xl mx-auto px-4 sm:px-6 lg:px-8';

export function HomePage({ onNavigate }: { onNavigate: (to: string) => void }) {
  const { data, currentUser, loading, error, refreshAll } = useApp();
  const [searchQuery, setSearchQuery] = useState('');
  const [showPhotoInfo, setShowPhotoInfo] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const now = useMemo(() => new Date(nowMs), [nowMs]);

  const publishedTours = useMemo(
    () => filterUserVisibleTours(data.tours, data.slots, now),
    [data.tours, data.slots, now]
  );

  const featuredSelection = useMemo(
    () => selectFeaturedLeaderboardTour(data.tours, data.slots, data.leaderboard, now),
    [data.tours, data.slots, data.leaderboard, now]
  );
  const leadTour = featuredSelection?.tour;
  const leadTourRank = featuredSelection?.rank ?? null;
  const secondaryTours = useMemo(
    () => publishedTours.filter((t) => t.id !== leadTour?.id).slice(0, 3),
    [publishedTours, leadTour?.id]
  );

  const approvedProviders = useMemo(
    () => data.providers.filter((p) => p.verificationStatus === 'approved'),
    [data.providers]
  );

  const providerById = useMemo(
    () => new Map(data.providers.map((p) => [p.id, p])),
    [data.providers]
  );

  const tourById = useMemo(
    () => new Map(data.tours.map((t) => [t.id, t])),
    [data.tours]
  );

  const reviewsByTour = useMemo(() => {
    const map = new Map<string, typeof data.reviews>();
    for (const r of data.reviews) {
      const list = map.get(r.tourId);
      if (list) list.push(r);
      else map.set(r.tourId, [r]);
    }
    return map;
  }, [data.reviews]);

  const slotsByTour = useMemo(() => {
    const map = new Map<string, typeof data.slots>();
    for (const s of data.slots) {
      const list = map.get(s.tourId);
      if (list) list.push(s);
      else map.set(s.tourId, [s]);
    }
    return map;
  }, [data.slots]);

  const isInitialLoading = loading && data.providers.length === 0 && publishedTours.length === 0;

  // Visual craft directory prioritizing crafts with real published tours
  const featuredCrafts = useMemo(() => {
    const counts = new Map<string, number>();
    const imageByCraft = new Map<string, string>();
    for (const tour of publishedTours) {
      counts.set(tour.craft, (counts.get(tour.craft) || 0) + 1);
      if (!imageByCraft.has(tour.craft) && tour.imageUrl) {
        imageByCraft.set(tour.craft, tour.imageUrl);
      }
    }
    const sorted = [...CRAFT_CATEGORIES].sort(
      (a, b) => (counts.get(b) || 0) - (counts.get(a) || 0)
    );
    return sorted.map((craft) => ({
      craft,
      count: counts.get(craft) || 0,
      imageUrl: imageByCraft.get(craft),
    }));
  }, [publishedTours]);

  const primaryCrafts = featuredCrafts.slice(0, 4);
  const indexCrafts = featuredCrafts.slice(4);

  // Top craft village stories from leaderboard or fallback to approved providers
  const storyVillages = useMemo(() => {
    if (data.leaderboard.length > 0) {
      return data.leaderboard.slice(0, 8).map((entry, idx) => ({
        id: entry.provider.id,
        provider: entry.provider,
        avgRating: entry.avgRating || null,
        reviewCount: entry.reviewCount,
        score: entry.weeklyScore,
        badge:
          PODIUM_BADGES[idx] || {
            tone: 'neutral' as const,
            label: `Hạng #${idx + 1} tuần này`,
          },
      }));
    }
    return approvedProviders.slice(0, 8).map((prov, idx) => {
      const provReviews = data.reviews.filter((r) =>
        data.tours.some((t) => t.id === r.tourId && t.providerId === prov.id)
      );
      const avg =
        provReviews.length > 0
          ? provReviews.reduce((s, r) => s + r.rating, 0) / provReviews.length
          : null;
      return {
        id: prov.id,
        provider: prov,
        avgRating: avg,
        reviewCount: provReviews.length,
        score: null,
        badge:
          PODIUM_BADGES[idx] || {
            tone: 'neutral' as const,
            label: 'Làng nghề xác minh',
          },
      };
    });
  }, [data.leaderboard, data.reviews, data.tours, approvedProviders]);

  const featuredReviews = useMemo(
    () =>
      [...data.reviews]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 8),
    [data.reviews]
  );

  const leadReview = featuredReviews[0];
  const leadReviewTour = leadReview ? tourById.get(leadReview.tourId) : undefined;
  const secondaryReviews = featuredReviews.slice(1, 3);

  const leadTourProvider = leadTour ? providerById.get(leadTour.providerId) : undefined;
  const leadTourNextSlot = useMemo(() => {
    if (!leadTour) return undefined;
    return data.slots
      .filter((s) => s.tourId === leadTour.id && isSlotBookableNow(s, now))
      .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime))[0];
  }, [leadTour, data.slots, now]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    onNavigate(q ? `/tours?q=${encodeURIComponent(q)}` : '/tours');
  };

  const verifiedVillageCount = isInitialLoading
    ? '—'
    : approvedProviders.length || data.providers.length;
  const publishedTourCount = isInitialLoading ? '—' : publishedTours.length;
  const searchPlaceholder =
    !isInitialLoading && typeof publishedTourCount === 'number' && publishedTourCount > 0
      ? `Tìm kiếm ${publishedTourCount} trải nghiệm, ${verifiedVillageCount} làng nghề...`
      : 'Tìm làng nghề, di sản...';

  return (
    <div className="pb-10">
      {/* Section 1 — Full-Bleed Atmospheric Heritage Hero (centered editorial search layout) */}
      <section
        aria-label="Khám phá Di Sản Sống"
        className="relative w-full overflow-hidden min-h-[580px] sm:min-h-[650px] lg:min-h-[min(84vh,780px)] flex items-start justify-center bg-[#18120E] border-b border-border"
      >
        <picture className="contents">
          <source
            type="image/webp"
            srcSet={`${heroFlower640} 640w, ${heroFlower960} 960w, ${heroFlower1440} 1440w, ${heroFlowerWebp} 1920w`}
            sizes="100vw"
          />
          <img
            src={heroFlowerJpg}
            alt="Nghệ nhân làng nghề hoa giấy truyền thống Việt Nam giữa không gian hoa giấy rực rỡ"
            width={1920}
            height={1264}
            loading="eager"
            decoding="async"
            fetchPriority="high"
            className="ra-hero-bg absolute inset-0 w-full h-full object-cover object-[50%_20%] lg:object-[50%_14%] select-none pointer-events-none"
          />
        </picture>

        {/* Directional warm editorial scrim: tames top sunlit slats behind copy while letting artisan & flowers glow below */}
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'linear-gradient(180deg, rgba(15, 11, 8, 0.70) 0%, rgba(15, 11, 8, 0.56) 36%, rgba(15, 11, 8, 0.24) 64%, rgba(15, 11, 8, 0.46) 100%)',
          }}
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(ellipse 74% 48% at 50% 26%, rgba(16, 11, 8, 0.42) 0%, rgba(16, 11, 8, 0.14) 60%, rgba(16, 11, 8, 0) 100%)',
          }}
        />

        <div className="relative z-10 w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-14 pb-36 sm:pt-20 sm:pb-44 lg:pt-[min(11vh,104px)] lg:pb-[min(26vh,228px)] text-center">
          <p
            style={{ '--ra-delay': '0ms' } as React.CSSProperties}
            className="ra-hero-fade mb-3.5 sm:mb-4 inline-flex items-center justify-center gap-3 text-[11px] sm:text-xs font-semibold uppercase tracking-[0.26em] text-[#F5D9A6]/95 [text-shadow:0_1px_10px_rgba(0,0,0,0.75)]"
          >
            <span className="w-6 sm:w-9 h-px bg-[#F5D9A6]/55" aria-hidden="true" />
            <span>Tinh hoa làng nghề Việt Nam</span>
            <span className="w-6 sm:w-9 h-px bg-[#F5D9A6]/55" aria-hidden="true" />
          </p>

          <RevealText
            as="h1"
            layout="stack"
            ariaLabel="Di sản Việt — Sống mãi cùng thời gian"
            delayMs={70}
            className="font-display tracking-[-0.015em] text-center"
            lines={[
              {
                text: 'Di sản Việt',
                className:
                  'font-bold text-[42px] sm:text-[56px] lg:text-[66px] xl:text-[74px] leading-[1.06] text-[#FFFDF8] [text-shadow:0_4px_28px_rgba(10,6,4,0.74),0_1px_3px_rgba(10,6,4,0.88)]',
              },
              {
                text: 'Sống mãi cùng thời gian',
                maskClassName: 'mt-1.5 sm:mt-2',
                className:
                  'italic font-semibold text-[26px] sm:text-[36px] lg:text-[44px] xl:text-[50px] leading-[1.16] text-[#FAD2BE] [text-shadow:0_3px_22px_rgba(10,6,4,0.76)]',
              },
            ]}
          />

          <form
            onSubmit={handleSearch}
            role="search"
            aria-label="Tìm kiếm di sản và làng nghề"
            style={{ '--ra-delay': '200ms' } as React.CSSProperties}
            className="ra-hero-fade mt-7 sm:mt-9 mx-auto max-w-[650px] flex items-center gap-1.5 p-1.5 sm:p-2 rounded-xl sm:rounded-2xl bg-[#FFFDF9]/96 text-[#231F1A] shadow-[0_18px_46px_rgba(0,0,0,0.44)] ring-1 ring-white/45 transition-shadow focus-within:ring-2 focus-within:ring-white focus-within:shadow-[0_20px_52px_rgba(0,0,0,0.54)]"
          >
            <label htmlFor="hero-search-input" className="sr-only">
              Tìm kiếm di sản, làng nghề và trải nghiệm thủ công
            </label>
            <div className="relative flex-1 flex items-center min-w-0">
              <Search
                className="w-5 h-5 text-[#665F55] ml-3 sm:ml-3.5 shrink-0 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="hero-search-input"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={searchPlaceholder}
                className="w-full h-11 sm:h-12 pl-3 pr-2 bg-transparent text-sm sm:text-[15px] text-[#231F1A] placeholder:text-[#6E675C] outline-none border-0 shadow-none focus:shadow-none focus-visible:shadow-none focus:border-0"
              />
            </div>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 h-11 sm:h-12 px-3.5 sm:px-5 rounded-lg sm:rounded-xl bg-[#8F292D] hover:bg-[#742125] active:scale-[0.99] text-white text-sm font-semibold transition-all cursor-pointer shrink-0 shadow-[0_2px_8px_rgba(143,41,45,0.28)]"
            >
              <span>Khám phá</span>
              <ArrowRight className="w-4 h-4 hidden sm:inline" aria-hidden="true" />
            </button>
          </form>

          <div
            style={{ '--ra-delay': '300ms' } as React.CSSProperties}
            className="ra-hero-fade mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs sm:text-[13px] text-white/90 drop-shadow-[0_1px_8px_rgba(0,0,0,0.65)]"
          >
            <button
              type="button"
              onClick={() => onNavigate('/leaderboard')}
              className="inline-flex items-center gap-1.5 font-semibold text-white hover:text-[#F8C8BC] hover:underline underline-offset-4 transition-colors cursor-pointer"
            >
              <span>Xem bảng xếp hạng làng nghề</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <span className="hidden sm:inline text-white/45" aria-hidden="true">·</span>
            <span className="text-white/80">Giữ chỗ 15 phút · Hoàn 100% trước 48h</span>
          </div>
        </div>

        {/* Bottom-left heritage background photo info toggle */}
        <div className="absolute bottom-4 left-4 sm:bottom-5 sm:left-6 z-20 flex items-end gap-2.5">
          <button
            type="button"
            onClick={() => setShowPhotoInfo((prev) => !prev)}
            aria-expanded={showPhotoInfo}
            aria-controls="hero-photo-caption"
            aria-label="Thông tin ảnh nền di sản"
            title="Thông tin ảnh nền làng nghề"
            className="w-9 h-9 rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-md border border-white/25 text-white flex items-center justify-center transition-colors cursor-pointer shadow-[0_4px_14px_rgba(0,0,0,0.35)]"
          >
            <Info className="w-4 h-4" aria-hidden="true" />
          </button>
          {showPhotoInfo && (
            <div
              id="hero-photo-caption"
              className="ra-pop-in max-w-xs sm:max-w-sm rounded-xl bg-[#18130F]/88 backdrop-blur-md border border-white/15 px-3.5 py-2.5 text-left text-xs text-white/90 shadow-[0_10px_28px_rgba(0,0,0,0.45)]"
            >
              <p className="font-semibold text-white">
                Nghệ nhân làm hoa giấy thủ công · Làng nghề truyền thống Việt Nam
              </p>
              <p className="mt-1 text-[11px] text-white/75 tabular-nums">
                {publishedTourCount} trải nghiệm · {verifiedVillageCount} làng nghề xác minh ·{' '}
                {CRAFT_CATEGORIES.length} nhóm nghề
              </p>
            </div>
          )}
        </div>
      </section>

      {/* Error Banner if bootstrap failed */}
      {error && !loading && (
        <div className={`${SECTION_WRAP} pt-8 pb-2`}>
          <ErrorState
            title="Không thể tải dữ liệu làng nghề"
            message={error}
            onRetry={() => {
              void refreshAll();
            }}
          />
        </div>
      )}

      {/* Section 2 — Chuyên đề kỳ này (Asymmetric Featured Spread) */}
      <section className={`${SECTION_WRAP} py-12 sm:py-16 lg:py-20`}>
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 mb-8 sm:mb-10">
          <div>
            <p className="editorial-kicker">Đang mở lịch đón khách</p>
            <h2 className="mt-2 font-display font-bold text-3xl sm:text-4xl lg:text-[42px] leading-tight text-ink tracking-tight">
              Chuyên đề kỳ này
            </h2>
            <p className="mt-2 text-sm sm:text-base text-ink-muted leading-relaxed max-w-2xl">
              Mỗi buổi học do nghệ nhân trực tiếp hướng dẫn, giới hạn sĩ số để gìn giữ chất lượng
              thực hành.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/tours')}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline cursor-pointer shrink-0 min-h-[44px]"
          >
            <span>Xem tất cả ({publishedTours.length})</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {isInitialLoading ? (
          <SkeletonState variant="cards" count={3} />
        ) : !leadTour ? (
          <EmptyState
            icon={<Compass className="w-6 h-6" aria-hidden="true" />}
            title="Chưa có trải nghiệm nào đang mở lịch"
            description="Các làng nghề sẽ cập nhật khung giờ học nghề mới tại đây trong thời gian sớm nhất."
            action={
              <Button variant="primary" size="sm" onClick={() => void refreshAll()}>
                Tải lại danh sách
              </Button>
            }
          />
        ) : leadTour ? (
          <>
            {/* Lead Feature — 7/5 magazine spread */}
            <RevealBlock variant="clip">
            <article className="group grid grid-cols-1 lg:grid-cols-12 gap-0 rounded-[20px] overflow-hidden bg-surface border border-border shadow-[var(--shadow-soft)]">
              <button
                type="button"
                onClick={() => onNavigate(`/tours/${leadTour.id}`)}
                aria-label={`Xem trải nghiệm ${leadTour.title}`}
                className="lg:col-span-7 relative overflow-hidden bg-parchment aspect-[16/10] lg:aspect-auto lg:min-h-[420px] cursor-pointer"
              >
                <CraftImage
                  src={leadTour.imageUrl}
                  alt={leadTour.title}
                  craft={leadTour.craft}
                  sizes="(max-width: 1024px) 100vw, 58vw"
                  priority
                  className="w-full h-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.03]"
                />
              </button>

              <div className="lg:col-span-5 flex flex-col justify-center p-6 sm:p-8 lg:p-10">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-moss">
                  <CraftGlyph craft={leadTour.craft} className="w-4 h-4" />
                  <span>Chuyên đề · {leadTour.craft}</span>
                  {leadTourRank !== null && (
                    <StatusBadge tone="gold" className="normal-case tracking-normal">
                      <Award className="w-3 h-3 mr-0.5 inline" aria-hidden="true" />
                      Hạng #{leadTourRank} tuần này
                    </StatusBadge>
                  )}
                </div>
                <h3 className="mt-3 font-display font-bold text-2xl sm:text-3xl lg:text-[34px] leading-[1.15] text-ink text-balance">
                  {leadTour.title}
                </h3>
                <p className="mt-3 text-sm text-ink-muted leading-relaxed">
                  <span className="font-semibold text-moss">
                    {leadTourProvider?.artisanName || leadTourProvider?.name || 'Nghệ nhân'}
                  </span>
                  {leadTourProvider?.address ? ` · ${leadTourProvider.address}` : ' · Việt Nam'}
                </p>

                {leadTour.description && (
                  <p className="mt-4 text-sm sm:text-[15px] text-ink-body leading-relaxed line-clamp-3">
                    {leadTour.description}
                  </p>
                )}

                {leadTour.highlights.length > 0 && (
                  <ul className="mt-4 space-y-1.5 text-sm text-ink-body">
                    {leadTour.highlights.slice(0, 3).map((h) => (
                      <li key={h} className="flex items-start gap-2 leading-snug">
                        <span
                          className="mt-[7px] w-1 h-1 rounded-full bg-moss shrink-0"
                          aria-hidden="true"
                        />
                        <span>{h}</span>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-ink-muted">
                  <span>{formatDuration(leadTour.durationMinutes)}</span>
                  {leadTourNextSlot && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        Suất gần nhất {formatSlotDate(leadTourNextSlot.date)} ·{' '}
                        {leadTourNextSlot.startTime}
                      </span>
                    </>
                  )}
                </div>

                <div className="mt-6 pt-4 border-t border-border flex flex-wrap items-center justify-between gap-3">
                  <p className="tabular-nums leading-none">
                    <span className="font-sans font-bold text-xl sm:text-2xl text-ink">
                      {formatVND(leadTour.pricePerPerson)}
                    </span>
                    <span className="ml-1 text-xs font-medium text-ink-muted">/ khách</span>
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigate(`/tours/${leadTour.id}`)}
                    className="inline-flex items-center gap-1.5 min-h-[44px] text-sm font-semibold text-accent hover:underline cursor-pointer"
                  >
                    <span>Đọc &amp; Đặt trải nghiệm</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </article>
            </RevealBlock>

            {/* Editorial gallery of next 3 features */}
            {secondaryTours.length > 0 && (
              <div className="mt-10 sm:mt-12 grid grid-cols-1 md:grid-cols-3 gap-7">
                {secondaryTours.map((tour, idx) => (
                  <RevealBlock key={tour.id} variant="fade-up" delayMs={idx * 90} className="h-full">
                    <TourCard
                      tour={tour}
                      provider={providerById.get(tour.providerId)}
                      reviews={reviewsByTour.get(tour.id) || []}
                      slots={slotsByTour.get(tour.id) || []}
                      now={now}
                      onNavigate={onNavigate}
                    />
                  </RevealBlock>
                ))}
              </div>
            )}
          </>
        ) : null}
      </section>

      {/* Section 3 — Bản đồ 12 Nghề Thủ Công Việt (Editorial Craft Index) */}
      <section className={`cv-section ${SECTION_WRAP} py-12 sm:py-16 lg:py-20 border-t border-border`}>
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 mb-8 sm:mb-10">
          <div>
            <p className="editorial-kicker">Kho tàng thủ công Việt</p>
            <h2 className="mt-2 font-display font-bold text-3xl sm:text-4xl lg:text-[42px] leading-tight text-ink tracking-tight">
              Bản đồ 12 Nghề Thủ Công Việt
            </h2>
            <p className="mt-2 text-sm sm:text-base text-ink-muted leading-relaxed max-w-2xl">
              Chọn loại hình nghệ thuật truyền thống bạn muốn tự tay trải nghiệm cùng các nghệ
              nhân.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/tours')}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline cursor-pointer shrink-0 min-h-[44px]"
          >
            <span>Tất cả trải nghiệm</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Visual plates for top crafts */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-5 sm:gap-7">
          {primaryCrafts.map(({ craft, count, imageUrl }, idx) => {
            const fallback = CRAFT_FALLBACK_MEDIA[craft];
            return (
              <RevealBlock key={craft} variant="scale" delayMs={idx * 80} className="flex flex-col">
                <button
                  type="button"
                  onClick={() => onNavigate(`/tours?craft=${encodeURIComponent(craft)}`)}
                  className="group text-left cursor-pointer flex flex-col"
                >
                  <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-border bg-parchment">
                    <CraftImage
                      src={imageUrl || fallback?.jpg}
                      webpSrc={!imageUrl ? fallback?.webp : undefined}
                      webpSrcSet={!imageUrl ? fallback?.webpSrcSet : undefined}
                      sizes="(max-width: 1024px) 50vw, 25vw"
                      alt={`Danh mục nghề ${craft}`}
                      craft={craft}
                      className="w-full h-full object-cover transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.05]"
                    />
                  </div>
                  <div className="mt-3.5 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-display font-bold text-lg sm:text-xl text-ink group-hover:text-accent transition-colors truncate">
                        {craft}
                      </h3>
                      <p className="text-xs text-ink-muted mt-0.5 line-clamp-1">
                        {SUBTITLE_BY_CRAFT[craft] || 'Làng nghề Việt Nam'}
                      </p>
                    </div>
                    <span className="text-[11px] font-medium text-ink-muted tabular-nums whitespace-nowrap pt-1.5">
                      {count > 0 ? `${count} trải nghiệm` : 'Sắp mở'}
                    </span>
                  </div>
                </button>
              </RevealBlock>
            );
          })}
        </div>

        {/* Compact index of remaining crafts */}
        {indexCrafts.length > 0 && (
          <div className="mt-10 sm:mt-12 pt-6 border-t border-border">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-muted mb-3">
              Tiếp tục khám phá
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-8">
              {indexCrafts.map(({ craft, count }) => (
                <button
                  key={craft}
                  type="button"
                  onClick={() => onNavigate(`/tours?craft=${encodeURIComponent(craft)}`)}
                  className="group flex items-center justify-between gap-3 py-3 border-b border-border text-left cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2.5 min-w-0">
                    <CraftGlyph craft={craft} className="w-4 h-4 text-moss shrink-0" />
                    <span className="text-sm font-medium text-ink group-hover:text-accent transition-colors truncate">
                      {craft}
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-2 shrink-0 text-[11px] text-ink-muted tabular-nums">
                    {count > 0 ? count : 'Sắp mở'}
                    <ArrowRight
                      className="w-3.5 h-3.5 opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-[opacity,transform] duration-200"
                      aria-hidden="true"
                    />
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Section 4 — Nhịp Hành Trình Di Sản (Lucian #251 Scroll Reveal) */}
      <section className={`cv-section ${SECTION_WRAP} py-12 sm:py-16 lg:py-20 border-t border-border`}>
        <div className="max-w-3xl">
          <LucianRevealHeading
            eyebrow="Quy trình rõ ràng"
            title="Nhịp Hành Trình Di Sản"
            description="Một hành trình khép kín từ lúc giữ chỗ tại xưởng đến khi lưu dấu ấn triện trong Hộ chiếu Di sản — minh bạch, an toàn và trọn vẹn."
          />
        </div>
        <div className="mt-10 grid grid-cols-1 md:grid-cols-3 gap-6 md:gap-7">
          {HERITAGE_STEPS.map((item, idx) => {
            const StepIcon = item.icon;
            return (
              <LucianRevealCard
                key={item.step}
                index={idx}
                stepLabel={item.step}
                icon={<StepIcon className="w-5 h-5" aria-hidden="true" />}
                title={item.title}
                description={item.description}
              />
            );
          })}
        </div>
      </section>

      {/* Section 5 — Chân dung Làng nghề & Lời kể từ Xưởng */}
      {(storyVillages.length > 0 || featuredReviews.length > 0) && (
        <section className={`cv-section ${SECTION_WRAP} py-12 sm:py-16 lg:py-20 border-t border-border`}>
          <div className="mb-8 sm:mb-10">
            <p className="editorial-kicker">Gìn giữ tinh hoa bản địa</p>
            <h2 className="mt-2 font-display font-bold text-3xl sm:text-4xl lg:text-[42px] leading-tight text-ink tracking-tight">
              Chân dung Làng nghề &amp; Lời kể từ Xưởng
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12">
            {/* Left: Editorial Pull-Quote */}
            <RevealBlock variant="fade-up" className="lg:col-span-5">
              {leadReview ? (
                <>
                  <Quote className="w-9 h-9 text-accent/35" aria-hidden="true" />
                  <blockquote className="mt-2">
                    <p className="font-display italic text-xl sm:text-2xl text-ink leading-relaxed">
                      &ldquo;{leadReview.comment}&rdquo;
                    </p>
                    <footer className="mt-5 flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-ink">
                          {leadReview.visitorName}
                        </p>
                        {leadReviewTour ? (
                          <button
                            type="button"
                            onClick={() => onNavigate(`/tours/${leadReviewTour.id}`)}
                            className="text-xs text-accent hover:underline truncate max-w-full block cursor-pointer text-left"
                          >
                            {leadReviewTour.title}
                          </button>
                        ) : (
                          <p className="text-xs text-ink-muted">Du khách đã xác thực</p>
                        )}
                      </div>
                      <StarRating
                        rating={leadReview.rating}
                        showValue={false}
                        size="sm"
                      />
                    </footer>
                  </blockquote>
                </>
              ) : (
                <p className="text-sm text-ink-muted leading-relaxed">
                  Lời kể từ những du khách đầu tiên sẽ được ghi lại tại đây sau mỗi buổi học nghề.
                </p>
              )}

              {secondaryReviews.length > 0 && (
                <div className="mt-7 border-t border-border">
                  {secondaryReviews.map((rev) => {
                    const tour = tourById.get(rev.tourId);
                    return (
                      <article key={rev.id} className="py-4 border-b border-border">
                        <p className="text-sm text-ink-body leading-relaxed">
                          &ldquo;{rev.comment}&rdquo;
                        </p>
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                          <span className="font-medium text-ink-body">
                            {rev.visitorName}
                          </span>
                          {tour ? (
                            <button
                              type="button"
                              onClick={() => onNavigate(`/tours/${tour.id}`)}
                              className="text-accent hover:underline cursor-pointer truncate max-w-[220px]"
                            >
                              {tour.title}
                            </button>
                          ) : null}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </RevealBlock>

            {/* Right: Curated Village Directory */}
            <RevealBlock variant="fade-up" delayMs={100} className="lg:col-span-7">
              <div className="flex items-center justify-between gap-3 pb-3 border-b border-border">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-muted">
                  Hồ sơ làng nghề được yêu thích
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('/leaderboard')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline cursor-pointer"
                >
                  <span>Bảng xếp hạng</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>

              <div>
                {storyVillages.slice(0, 4).map(
                  ({ id, provider, avgRating, reviewCount, score, badge }) => (
                    <a
                      key={id}
                      href={`/providers/${id}`}
                      onClick={(e) => {
                        e.preventDefault();
                        onNavigate(`/providers/${id}`);
                      }}
                      className="group flex items-start gap-4 sm:gap-5 py-5 border-b border-border"
                    >
                      <HeritageStampSeal
                        title={provider.stampTitle || provider.craft}
                        location={provider.stampLocation || provider.province}
                        size="sm"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                          <h3 className="font-display font-bold text-lg sm:text-xl text-ink group-hover:text-accent transition-colors leading-snug">
                            {provider.name}
                          </h3>
                          <StatusBadge tone={badge.tone}>
                            {badge.tone === 'gold' && (
                              <Award className="w-3 h-3 mr-0.5 inline" aria-hidden="true" />
                            )}
                            {badge.label}
                          </StatusBadge>
                        </div>
                        <p className="mt-1 text-xs font-semibold text-moss">
                          {provider.artisanName} · {provider.craft}
                        </p>
                        <p className="mt-1.5 text-xs sm:text-sm text-ink-muted leading-relaxed line-clamp-2">
                          {provider.bio || provider.address}
                        </p>
                        <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5">
                          <StarRating rating={avgRating} count={reviewCount} size="sm" />
                          {score !== null && (
                            <span className="font-mono text-xs font-bold text-accent tabular-nums whitespace-nowrap">
                              {score.toFixed(1)} điểm tuần
                            </span>
                          )}
                        </div>
                      </div>
                    </a>
                  )
                )}
              </div>
            </RevealBlock>
          </div>
        </section>
      )}

      {/* Section 6 — Quiet Dual Invitation */}
      {!currentUser ? (
        <section className={`cv-section ${SECTION_WRAP} pt-12 sm:pt-16 lg:pt-20`}>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-8">
            <div className="rounded-[20px] bg-surface border border-border p-6 sm:p-8 lg:p-10 flex flex-col justify-between gap-6">
              <div>
                <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-accent">
                  <UserIcon className="w-3.5 h-3.5" aria-hidden="true" />
                  Dành cho Du khách
                </p>
                <h2 className="mt-2.5 font-display font-bold text-2xl sm:text-3xl text-ink leading-tight text-balance">
                  Đặt suất học nghề &amp; mở Hộ chiếu Di sản
                </h2>
                <p className="mt-2.5 text-sm text-ink-body leading-relaxed">
                  Giữ chỗ trong 15 phút tại các xưởng thủ công đã xác minh, nhận vé QR điện tử
                  và sưu tầm ấn triện mở khóa ưu đãi.
                </p>
                <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-xs text-ink-body">
                  <li className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-moss" aria-hidden="true" />
                    Giữ chỗ 15 phút
                  </li>
                  <li className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-moss" aria-hidden="true" />
                    Vé QR điện tử bảo mật
                  </li>
                  <li className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-moss" aria-hidden="true" />
                    Hoàn 100% trước 48h
                  </li>
                </ul>
              </div>
              <div className="flex flex-col sm:flex-row gap-3">
                <Button
                  variant="primary"
                  size="md"
                  rightIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
                  onClick={() => onNavigate('/auth?tab=signup&role=customer')}
                >
                  Đăng ký Du khách
                </Button>
                <Button
                  variant="outline"
                  size="md"
                  onClick={() => onNavigate('/auth?role=customer')}
                >
                  Đăng nhập
                </Button>
              </div>
            </div>

            <div className="rounded-[20px] bg-cream border border-border p-6 sm:p-8 lg:p-10 flex flex-col justify-between gap-6">
              <div>
                <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-moss">
                  <Store className="w-3.5 h-3.5" aria-hidden="true" />
                  Dành cho Nghệ nhân &amp; Làng nghề
                </p>
                <h2 className="mt-2.5 font-display font-bold text-2xl sm:text-3xl text-ink leading-tight text-balance">
                  Đưa xưởng nghề truyền thống đón khách bốn phương
                </h2>
                <p className="mt-2.5 text-sm text-ink-body leading-relaxed">
                  Mở lịch học linh hoạt, điểm danh khách bằng camera quét mã QR, theo dõi hàng
                  đợi nung/giao sản phẩm và xuất sao kê minh bạch.
                </p>
                <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-xs text-ink-body">
                  <li className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-moss" aria-hidden="true" />
                    Không phí khởi tạo
                  </li>
                  <li className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-moss" aria-hidden="true" />
                    Điểm danh QR 1 chạm
                  </li>
                  <li className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-moss" aria-hidden="true" />
                    Sao kê CSV rõ ràng
                  </li>
                </ul>
              </div>
              <div className="flex flex-col sm:flex-row gap-3">
                <Button
                  variant="moss"
                  size="md"
                  rightIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
                  onClick={() => onNavigate('/auth?tab=signup&role=provider')}
                >
                  Đăng ký Làng nghề
                </Button>
                <Button
                  variant="outline"
                  size="md"
                  onClick={() => onNavigate('/auth?role=provider')}
                >
                  Đăng nhập Làng nghề
                </Button>
              </div>
            </div>
          </div>
        </section>
      ) : currentUser.role === 'provider' ? (
        <section className={`cv-section ${SECTION_WRAP} pt-12 sm:pt-16 lg:pt-20`}>
          <div className="rounded-[20px] bg-surface border border-border p-6 sm:p-8 lg:p-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="max-w-2xl">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-moss">
                Không gian đối tác làng nghề
              </p>
              <h2 className="mt-2 font-display font-bold text-2xl sm:text-3xl text-ink leading-tight">
                Quản lý lịch học, điểm danh QR &amp; doanh thu xưởng
              </h2>
              <p className="mt-2 text-sm text-ink-body leading-relaxed">
                Mở khung giờ trải nghiệm mới, cập nhật tiến độ nung/sơn sản phẩm và theo dõi
                đánh giá từ du khách.
              </p>
            </div>
            <Button
              variant="moss"
              size="lg"
              rightIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
              onClick={() => onNavigate('/provider')}
              className="shrink-0"
            >
              Mở Bảng điều khiển Xưởng
            </Button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
