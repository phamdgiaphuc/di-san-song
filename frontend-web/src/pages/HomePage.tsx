import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  CheckCircle2,
  Compass,
  MapPin,
  Quote,
  Search,
  Store,
  User as UserIcon,
} from 'lucide-react';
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
import { isSlotBookableNow } from '../utils/workflow';
import heroPotteryJpg from '../assets/images/hero_pottery_wheel_1796378784366.jpg';
import heroPotteryWebp from '../assets/images/hero_pottery_wheel_1796378784366.webp';
import ceramicJpg from '../assets/images/tour_men_lam_ceramic_1796378783935.jpg';
import ceramicWebp from '../assets/images/tour_men_lam_ceramic_1796378783935.webp';
import silkJpg from '../assets/images/tour_van_phuc_silk_1796378785401.jpg';
import silkWebp from '../assets/images/tour_van_phuc_silk_1796378785401.webp';
import nonLaJpg from '../assets/images/tour_non_la_chuong_1796378784413.jpg';
import nonLaWebp from '../assets/images/tour_non_la_chuong_1796378784413.webp';
import toHeJpg from '../assets/images/tour_to_he_xuan_la_1796378784539.jpg';
import toHeWebp from '../assets/images/tour_to_he_xuan_la_1796378784539.webp';

const CRAFT_FALLBACK_MEDIA: Record<string, { jpg: string; webp: string }> = {
  Gốm: { jpg: ceramicJpg, webp: ceramicWebp },
  Dệt: { jpg: silkJpg, webp: silkWebp },
  'Nón lá': { jpg: nonLaJpg, webp: nonLaWebp },
  'Tò he': { jpg: toHeJpg, webp: toHeWebp },
};

const PODIUM_BADGES = [
  { tone: 'gold' as const, label: 'Hạng #1 tuần này' },
  { tone: 'moss' as const, label: 'Hạng #2 tuần này' },
  { tone: 'crimson' as const, label: 'Hạng #3 tuần này' },
];

const HERITAGE_STEPS = [
  {
    step: '01',
    title: 'Chọn xưởng & giữ chỗ 15 phút',
    description:
      'Duyệt lịch mở xưởng theo ngày giờ Việt Nam, chọn số khách và khóa tạm chỗ ngồi miễn phí trong 15 phút trước khi thanh toán.',
  },
  {
    step: '02',
    title: 'Check-in vé QR mật mã ES256',
    description:
      'Vé điện tử ký số ES256 dùng một lần được phát hành ngay sau thanh toán; nghệ nhân quét mã tại xưởng để xác thực điểm danh.',
  },
  {
    step: '03',
    title: 'Đóng ấn Hộ chiếu & mở ưu đãi làng nghề',
    description:
      'Hoàn tất buổi thực hành để nhận ấn triện định danh vào Hộ chiếu Di sản và mở khóa mã ưu đãi DISAN10 / DISAN15.',
  },
];

const SECTION_WRAP = 'max-w-7xl mx-auto px-4 sm:px-6 lg:px-8';

export function HomePage({ onNavigate }: { onNavigate: (to: string) => void }) {
  const { data, currentUser, loading, error, refreshAll } = useApp();
  const [searchQuery, setSearchQuery] = useState('');

  const publishedTours = useMemo(
    () => data.tours.filter((t) => t.isActive && t.status === 'published'),
    [data.tours]
  );

  const featuredTours = useMemo(() => publishedTours.slice(0, 12), [publishedTours]);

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

  const leadTour = featuredTours[0];
  const leadTourProvider = leadTour ? providerById.get(leadTour.providerId) : undefined;
  const leadTourNextSlot = useMemo(() => {
    if (!leadTour) return undefined;
    const now = new Date();
    return data.slots
      .filter((s) => s.tourId === leadTour.id && isSlotBookableNow(s, now))
      .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime))[0];
  }, [leadTour, data.slots]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    onNavigate(q ? `/tours?q=${encodeURIComponent(q)}` : '/tours');
  };

  const verifiedVillageCount = isInitialLoading
    ? '—'
    : approvedProviders.length || data.providers.length;
  const publishedTourCount = isInitialLoading ? '—' : publishedTours.length;

  return (
    <div className="pb-10">
      <div className={SECTION_WRAP}>
        {/* Editorial Issue Strip */}
        <div className="border-y border-border py-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.14em]">
          <span className="text-ink-body">
            Tạp chí Làng nghề Việt Nam · Số đặc biệt
          </span>
          <span className="text-ink-muted tabular-nums normal-case tracking-normal font-medium">
            {publishedTourCount} trải nghiệm · {verifiedVillageCount} làng nghề xác minh ·{' '}
            {CRAFT_CATEGORIES.length} nhóm nghề
          </span>
        </div>

        {/* Section 1 — Asymmetric Magazine Cover Spread */}
        <section className="py-12 sm:py-16 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          <div className="lg:col-span-6 xl:col-span-6">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-moss">
              Khám phá · Trải nghiệm · Gìn giữ
            </p>
            <h1 className="mt-4 font-display font-bold text-4xl sm:text-5xl lg:text-[60px] leading-[1.08] tracking-tight text-ink text-balance">
              Di sản Việt —{' '}
              <span className="italic font-semibold text-accent">Sống mãi cùng thời gian</span>
            </h1>
            <p className="mt-5 text-base sm:text-lg text-ink-body leading-relaxed max-w-xl">
              Kết nối trực tiếp cùng nghệ nhân tại các làng nghề truyền thống. Đặt suất học nghề,
              check-in bằng vé QR ký số ES256 và sưu tầm ấn triện trong Hộ chiếu Di sản.
            </p>

            <form
              onSubmit={handleSearch}
              role="search"
              className="mt-7 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 p-2 rounded-2xl bg-surface border border-border max-w-xl"
            >
              <div className="relative flex-1 flex items-center min-w-0">
                <Search
                  className="w-4 h-4 text-ink-muted ml-3 shrink-0 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  aria-label="Tìm kiếm di sản, làng nghề"
                  placeholder="Tìm kiếm di sản, làng nghề..."
                  className="w-full h-11 pl-3 pr-2 bg-transparent text-sm text-ink placeholder:text-ink-muted outline-none border-0 shadow-none focus:shadow-none focus:border-0"
                />
              </div>
              <Button
                type="submit"
                variant="primary"
                size="md"
                rightIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
                className="h-11 px-5 shrink-0"
              >
                Khám phá trải nghiệm
              </Button>
            </form>

            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
              <button
                type="button"
                onClick={() => onNavigate('/leaderboard')}
                className="inline-flex items-center gap-1.5 font-semibold text-accent hover:underline cursor-pointer"
              >
                <span>Xem bảng xếp hạng làng nghề</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <span className="text-ink-muted">Giữ chỗ 15 phút · Hoàn 100% trước 48h</span>
            </div>
          </div>

          <div className="lg:col-span-6 xl:col-span-6">
            <div className="relative rounded-[20px] overflow-hidden border border-border bg-parchment aspect-[4/3] lg:aspect-[5/4] shadow-[var(--shadow-soft)]">
              <CraftImage
                src={heroPotteryJpg}
                webpSrc={heroPotteryWebp}
                alt="Nghệ nhân và du khách cùng trải nghiệm bàn xoay gốm thủ công tại làng nghề Việt Nam"
                craft="Gốm"
                priority
                className="w-full h-full object-cover object-center"
              />
              <div className="hidden sm:block absolute top-4 right-4 seal-animate">
                <HeritageStampSeal
                  title="Di sản Việt"
                  location="Việt Nam"
                  size="sm"
                  tilted
                />
              </div>
            </div>
            <div className="mt-3 flex items-center gap-2 text-xs text-ink-muted">
              <MapPin className="w-3.5 h-3.5 text-accent shrink-0" aria-hidden="true" />
              <span>Bàn xoay gốm thủ công · Làng nghề truyền thống Việt Nam</span>
            </div>
          </div>
        </section>
      </div>

      {/* Error Banner if bootstrap failed */}
      {error && !loading && (
        <div className={`${SECTION_WRAP} pb-6`}>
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
      <section className={`${SECTION_WRAP} py-12 sm:py-16 lg:py-20 border-t border-border`}>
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
        ) : featuredTours.length === 0 ? (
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
                  priority
                  className="w-full h-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.03]"
                />
              </button>

              <div className="lg:col-span-5 flex flex-col justify-center p-6 sm:p-8 lg:p-10">
                <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-moss">
                  <CraftGlyph craft={leadTour.craft} className="w-4 h-4" />
                  <span>Chuyên đề · {leadTour.craft}</span>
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

            {/* Editorial gallery of next 3 features */}
            {featuredTours.length > 1 && (
              <div className="mt-10 sm:mt-12 grid grid-cols-1 md:grid-cols-3 gap-7">
                {featuredTours.slice(1, 4).map((tour) => (
                  <TourCard
                    key={tour.id}
                    tour={tour}
                    provider={providerById.get(tour.providerId)}
                    reviews={data.reviews}
                    slots={data.slots}
                    onNavigate={onNavigate}
                  />
                ))}
              </div>
            )}
          </>
        ) : null}
      </section>

      {/* Section 3 — Bản đồ 12 Nghề Thủ Công Việt (Editorial Craft Index) */}
      <section className={`${SECTION_WRAP} py-12 sm:py-16 lg:py-20 border-t border-border`}>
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
          {primaryCrafts.map(({ craft, count, imageUrl }) => {
            const fallback = CRAFT_FALLBACK_MEDIA[craft];
            return (
              <button
                key={craft}
                type="button"
                onClick={() => onNavigate(`/tours?craft=${encodeURIComponent(craft)}`)}
                className="group text-left cursor-pointer flex flex-col"
              >
                <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-border bg-parchment">
                  <CraftImage
                    src={imageUrl || fallback?.jpg}
                    webpSrc={!imageUrl ? fallback?.webp : undefined}
                    alt={`Danh mục nghề ${craft}`}
                    craft={craft}
                    className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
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

      {/* Section 4 — Nhịp Hành Trình Di Sản (Minimalist 3-Column Footnotes) */}
      <section className={`${SECTION_WRAP} py-12 sm:py-16 lg:py-20 border-t border-border`}>
        <div className="max-w-3xl">
          <p className="editorial-kicker">Quy trình rõ ràng</p>
          <h2 className="mt-2 font-display font-bold text-3xl sm:text-4xl lg:text-[42px] leading-tight text-ink tracking-tight">
            Nhịp Hành Trình Di Sản
          </h2>
          <p className="mt-3 text-sm sm:text-base text-ink-muted leading-relaxed">
            Một hành trình khép kín từ lúc giữ chỗ tại xưởng đến khi lưu dấu ấn triện trong Hộ
            chiếu Di sản — minh bạch, an toàn và trọn vẹn.
          </p>
        </div>
        <div className="mt-10 grid grid-cols-1 md:grid-cols-3 gap-10 md:gap-12">
          {HERITAGE_STEPS.map((item) => (
            <div key={item.step}>
              <p className="font-display italic text-3xl sm:text-4xl text-gold leading-none tabular-nums">
                {item.step}
              </p>
              <h3 className="mt-4 font-display font-bold text-lg sm:text-xl text-ink leading-snug">
                {item.title}
              </h3>
              <p className="mt-2 text-sm text-ink-muted leading-relaxed">{item.description}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Section 5 — Chân dung Làng nghề & Lời kể từ Xưởng */}
      {(storyVillages.length > 0 || featuredReviews.length > 0) && (
        <section className={`${SECTION_WRAP} py-12 sm:py-16 lg:py-20 border-t border-border`}>
          <div className="mb-8 sm:mb-10">
            <p className="editorial-kicker">Gìn giữ tinh hoa bản địa</p>
            <h2 className="mt-2 font-display font-bold text-3xl sm:text-4xl lg:text-[42px] leading-tight text-ink tracking-tight">
              Chân dung Làng nghề &amp; Lời kể từ Xưởng
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12">
            {/* Left: Editorial Pull-Quote */}
            <div className="lg:col-span-5">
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
            </div>

            {/* Right: Curated Village Directory */}
            <div className="lg:col-span-7">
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
            </div>
          </div>
        </section>
      )}

      {/* Section 6 — Quiet Dual Invitation */}
      {!currentUser ? (
        <section className={`${SECTION_WRAP} pt-12 sm:pt-16 lg:pt-20`}>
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
                  Giữ chỗ nguyên tử 15 phút tại các xưởng thủ công đã xác minh, nhận vé QR ES256
                  và sưu tầm ấn triện mở khóa ưu đãi.
                </p>
                <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-xs text-ink-body">
                  <li className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-moss" aria-hidden="true" />
                    Giữ chỗ 15 phút
                  </li>
                  <li className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-moss" aria-hidden="true" />
                    Vé QR ký số ES256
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
                  Mở lịch học linh hoạt, điểm danh khách bằng camera quét QR ES256, theo dõi hàng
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
                  Đăng nhập Provider
                </Button>
              </div>
            </div>
          </div>
        </section>
      ) : currentUser.role === 'provider' ? (
        <section className={`${SECTION_WRAP} pt-12 sm:pt-16 lg:pt-20`}>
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
