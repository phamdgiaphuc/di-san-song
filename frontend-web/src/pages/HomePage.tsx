import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  CalendarClock,
  CheckCircle2,
  Compass,
  Landmark,
  MapPin,
  Palette,
  QrCode,
  Quote,
  Search,
  ShieldCheck,
  Sparkles,
  Stamp,
  Store,
  Timer,
  User as UserIcon,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { CRAFT_CATEGORIES } from '../types/domain';
import {
  CraftGlyph,
  CraftImage,
  HeritageStampSeal,
  LotusLogoIcon,
  SUBTITLE_BY_CRAFT,
} from '../components/HeritageVisuals';
import { TourCard } from '../components/TourCard';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  HorizontalScrollArea,
  SectionHeading,
  SkeletonState,
  StarRating,
  StatusBadge,
} from '../components/ui/DesignSystem';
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
    icon: CalendarClock,
  },
  {
    step: '02',
    title: 'Check-in vé QR mật mã ES256',
    description:
      'Vé điện tử ký số ES256 dùng một lần được phát hành ngay sau thanh toán; nghệ nhân quét mã tại xưởng để xác thực điểm danh.',
    icon: QrCode,
  },
  {
    step: '03',
    title: 'Đóng ấn Hộ chiếu & mở ưu đãi làng nghề',
    description:
      'Hoàn tất buổi thực hành để nhận ấn triện định danh vào Hộ chiếu Di sản và mở khóa mã ưu đãi DISAN10 / DISAN15.',
    icon: Stamp,
  },
];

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

  // Build top visual category cards prioritizing crafts with real published tours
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
      fallback: CRAFT_FALLBACK_MEDIA[craft],
    }));
  }, [publishedTours]);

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

  const quickLinks = [
    {
      label: 'Di sản nổi bật',
      sub: 'Được yêu thích',
      icon: Sparkles,
      to: '/tours',
      tone: 'bg-accent-soft text-accent border-accent-border/80',
    },
    {
      label: 'Làng nghề truyền thống',
      sub: 'Bảng xếp hạng',
      icon: Landmark,
      to: '/leaderboard',
      tone: 'bg-moss-soft text-moss border-moss-border/80',
    },
    {
      label: 'Trải nghiệm văn hóa',
      sub: 'Đặt suất học nghề',
      icon: Palette,
      to: '/tours',
      tone: 'bg-gold-soft text-gold border-gold-border/80',
    },
    {
      label: 'Lịch sắp diễn ra',
      sub: 'Giữ chỗ 15 phút',
      icon: CalendarClock,
      to: '/tours',
      tone: 'bg-accent-soft text-accent border-accent-border/80',
    },
  ];

  const stats = [
    {
      icon: Compass,
      value: isInitialLoading ? '—' : publishedTours.length,
      label: 'Trải nghiệm đang mở',
    },
    {
      icon: Store,
      value: isInitialLoading ? '—' : approvedProviders.length || data.providers.length,
      label: 'Làng nghề đã xác minh',
    },
    {
      icon: Sparkles,
      value: CRAFT_CATEGORIES.length,
      label: 'Nhóm nghề thủ công',
    },
    {
      icon: Timer,
      value: '15 phút',
      label: 'Giữ chỗ an toàn',
    },
  ];

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    onNavigate(q ? `/tours?q=${encodeURIComponent(q)}` : '/tours');
  };

  return (
    <div className="pb-6">
      {/* 1. Framed Vietnamese Heritage Hero Banner (ref-2.png primary + ref-1.png search) */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-5 sm:pt-7">
        <div className="relative rounded-[28px] overflow-hidden border border-border-warm bg-night shadow-[var(--shadow-float)] min-h-[430px] sm:min-h-[480px] lg:min-h-[520px] flex items-center">
          <div className="absolute inset-0">
            <CraftImage
              src={heroPotteryJpg}
              webpSrc={heroPotteryWebp}
              alt="Nghệ nhân và du khách cùng trải nghiệm bàn xoay gốm thủ công tại làng nghề Việt Nam"
              craft="Gốm"
              priority
              className="w-full h-full object-cover object-center"
            />
            <div
              className="absolute inset-0 bg-gradient-to-r from-[#1A120D]/92 via-[#241B15]/70 to-[#241B15]/28"
              aria-hidden="true"
            />
            <div
              className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-[#1A120D]/75 to-transparent"
              aria-hidden="true"
            />
          </div>

          {/* Subtle floating Heritage Stamp Seal on desktop */}
          <div className="hidden lg:block absolute top-8 right-8 seal-animate z-10">
            <HeritageStampSeal title="Di sản Việt" location="Việt Nam" size="md" tilted />
          </div>

          <div className="relative z-10 w-full px-6 py-10 sm:px-10 sm:py-14 lg:px-14 lg:py-16 max-w-3xl">
            <span className="inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 py-1.5 rounded-full bg-white/12 border border-white/20 backdrop-blur-xs text-[10px] sm:text-[11px] font-semibold tracking-[0.08em] sm:tracking-[0.12em] text-[#F5DEC0] uppercase whitespace-nowrap">
              <LotusLogoIcon className="w-4 h-3.5 text-[#F0B27A] shrink-0" />
              <span>Khám phá • Trải nghiệm • Kết nối</span>
            </span>

            <h1 className="mt-5 font-display font-bold text-3xl sm:text-5xl lg:text-[54px] text-white leading-[1.12] tracking-tight text-balance">
              Di sản Việt —{' '}
              <span className="italic font-semibold text-[#F4D5A8]">
                Sống mãi cùng thời gian
              </span>
            </h1>

            <p className="mt-4 text-sm sm:text-base lg:text-lg text-[#EDE1D2] leading-relaxed max-w-xl">
              Kết nối trực tiếp cùng nghệ nhân tại các làng nghề truyền thống. Đặt suất học nghề,
              check-in bằng vé QR ký số ES256 và sưu tầm ấn triện trong Hộ chiếu Di sản.
            </p>

            {/* Inline search bar + crimson CTA */}
            <form
              onSubmit={handleSearch}
              role="search"
              className="mt-7 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 p-2 rounded-2xl bg-[#FFFDF9]/95 border border-white/30 shadow-[var(--shadow-lift)] max-w-xl"
            >
              <div className="relative flex-1 flex items-center">
                <Search
                  className="w-4 h-4 text-accent ml-3 shrink-0 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  aria-label="Tìm kiếm di sản, làng nghề"
                  placeholder="Tìm kiếm di sản, làng nghề..."
                  className="w-full h-11 pl-3 pr-2 bg-transparent text-sm text-[#241B15] placeholder:text-[#6B5C50] outline-none border-0 shadow-none focus:shadow-none focus:border-0"
                />
              </div>
              <Button
                type="submit"
                variant="primary"
                size="md"
                rightIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
                className="h-11 px-5 shrink-0"
              >
                Khám phá ngay
              </Button>
            </form>

            {/* Quick craft filter chips */}
            <div className="mt-5 flex flex-wrap items-center gap-2 text-xs text-[#E8D9C5]">
              <span className="font-semibold text-white/90 mr-0.5">Phổ biến:</span>
              {['Gốm', 'Dệt', 'Nón lá', 'Tò he'].map((craft) => (
                <button
                  key={craft}
                  type="button"
                  onClick={() => onNavigate(`/tours?craft=${encodeURIComponent(craft)}`)}
                  className="inline-flex items-center gap-1.5 min-h-8 px-3 py-1 rounded-full bg-white/12 hover:bg-white/22 border border-white/20 text-white text-xs font-medium backdrop-blur-xs transition-colors cursor-pointer"
                >
                  <CraftGlyph craft={craft} className="w-3.5 h-3.5 text-[#F4D5A8]" />
                  <span>{craft}</span>
                </button>
              ))}
            </div>

            {/* Compact trust cues */}
            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] font-medium text-[#E8D9C5]">
              <span className="inline-flex items-center gap-1.5">
                <Timer className="w-3.5 h-3.5 text-[#F0B27A]" aria-hidden="true" />
                Giữ chỗ 15 phút
              </span>
              <span className="inline-flex items-center gap-1.5">
                <QrCode className="w-3.5 h-3.5 text-[#F0B27A]" aria-hidden="true" />
                Vé QR ký số ES256
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#F0B27A]" aria-hidden="true" />
                Hoàn 100% trước 48h
              </span>
            </div>
          </div>

          <div className="hidden sm:flex items-center gap-2 absolute bottom-5 right-6 z-10 px-3 py-1.5 rounded-full bg-black/45 backdrop-blur-xs border border-white/15 text-[11px] text-[#EDE1D2]">
            <MapPin className="w-3.5 h-3.5 text-[#F0B27A]" aria-hidden="true" />
            <span>Bàn xoay gốm thủ công · Làng nghề Việt Nam</span>
          </div>
        </div>
      </section>

      {/* 2. Circular Heritage Quick-Links Strip (ref-1.png) */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-7 pb-6">
        <div className="rounded-3xl bg-surface border border-border-warm shadow-[var(--shadow-soft)] px-4 py-5 sm:px-8 sm:py-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 sm:gap-6">
            {quickLinks.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => onNavigate(item.to)}
                  className="group flex flex-col items-center text-center gap-2.5 p-2 rounded-2xl hover:bg-cream/65 transition-colors cursor-pointer min-h-[44px]"
                >
                  <span
                    className={`w-13 h-13 sm:w-14 sm:h-14 rounded-full border flex items-center justify-center transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:scale-105 ${item.tone}`}
                  >
                    <Icon className="w-5 h-5 sm:w-6 sm:h-6" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-xs sm:text-sm font-semibold text-ink group-hover:text-accent transition-colors leading-snug">
                      {item.label}
                    </p>
                    <p className="text-[11px] text-ink-muted mt-0.5">{item.sub}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 2b. Editorial "3 Bước Trải Nghiệm Di Sản" Process Strip */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 pb-8 sm:pb-10">
        <div className="rounded-3xl border border-border-warm bg-surface shadow-[var(--shadow-soft)] overflow-hidden">
          <div className="px-5 sm:px-8 pt-6 sm:pt-7 pb-1 flex flex-col md:flex-row md:items-end md:justify-between gap-3">
            <div>
              <p className="eyebrow-pill-moss mb-2.5">Quy trình rõ ràng</p>
              <h2 className="font-display font-bold text-2xl sm:text-3xl text-ink tracking-tight">
                3 Bước Trải Nghiệm Di Sản
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-ink-muted max-w-md leading-relaxed">
              Một hành trình khép kín từ lúc giữ chỗ tại xưởng đến khi lưu dấu ấn triện trong Hộ
              chiếu Di sản — minh bạch, an toàn và trọn vẹn.
            </p>
          </div>
          <ol className="grid grid-cols-1 md:grid-cols-3 px-5 sm:px-8 pb-6 sm:pb-7 pt-4">
            {HERITAGE_STEPS.map((item, idx) => {
              const Icon = item.icon;
              return (
                <li
                  key={item.step}
                  className="relative flex items-start gap-4 py-4 md:px-6 md:first:pl-0 md:last:pr-0"
                >
                  {idx > 0 && (
                    <span
                      className="hidden md:block absolute left-0 top-6 bottom-5 w-px bg-border-warm"
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative shrink-0 w-12 h-12 rounded-2xl bg-accent-soft text-accent border border-accent-border/70 flex items-center justify-center shadow-2xs">
                    <Icon className="w-5 h-5" aria-hidden="true" />
                    <span className="absolute -top-2 -right-2 px-1.5 py-0.5 rounded-md bg-surface border border-border-warm font-mono text-[10px] font-bold text-ink-muted tabular-nums">
                      {item.step}
                    </span>
                  </span>
                  <div className="min-w-0">
                    <p className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-moss tabular-nums">
                      Bước {item.step}
                    </p>
                    <h3 className="mt-1 font-display font-bold text-base sm:text-lg text-ink leading-snug">
                      {item.title}
                    </h3>
                    <p className="mt-1 text-xs sm:text-[13px] text-ink-muted leading-relaxed">
                      {item.description}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      </section>

      {/* Error Banner if bootstrap failed */}
      {error && !loading && (
        <section className="max-w-6xl mx-auto px-4 sm:px-6 pb-6">
          <ErrorState
            title="Không thể tải dữ liệu làng nghề"
            message={error}
            onRetry={() => {
              void refreshAll();
            }}
          />
        </section>
      )}

      {/* 3. "Khám phá danh mục" Craft Grid (ref-2.png) */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-12 border-b border-border-warm">
        <SectionHeading
          eyebrow="Kho tàng thủ công Việt"
          title="Khám phá danh mục"
          description="Chọn loại hình nghệ thuật truyền thống bạn muốn tự tay trải nghiệm cùng các nghệ nhân."
          action={
            <Button
              variant="outline"
              size="sm"
              rightIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
              onClick={() => onNavigate('/tours')}
            >
              Tất cả trải nghiệm
            </Button>
          }
          className="mb-7"
        />

        {/* Visual craft cards horizontal carousel */}
        <HorizontalScrollArea
          variant="carousel"
          tone="canvas"
          ariaLabel="Danh mục nghề thủ công"
          contentClassName="flex items-stretch gap-4 sm:gap-5 pb-3 pt-1 px-0.5 snap-x snap-proximity"
        >
          {featuredCrafts.map(({ craft, count, imageUrl, fallback }) => (
            <button
              key={craft}
              type="button"
              onClick={() => onNavigate(`/tours?craft=${encodeURIComponent(craft)}`)}
              className="group text-left w-[215px] sm:w-[248px] lg:w-[264px] shrink-0 snap-start rounded-2xl overflow-hidden bg-surface-elevated border border-border-warm shadow-[var(--shadow-soft)] hover:shadow-[var(--shadow-card)] hover:border-border-strong transition-all duration-300 hover:-translate-y-0.5 cursor-pointer flex flex-col"
            >
              <div className="relative aspect-[4/3] w-full overflow-hidden bg-parchment">
                <CraftImage
                  src={imageUrl || fallback?.jpg}
                  webpSrc={!imageUrl ? fallback?.webp : undefined}
                  alt={`Danh mục nghề ${craft}`}
                  craft={craft}
                  className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                />
                <div
                  className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/60 via-black/15 to-transparent pointer-events-none"
                  aria-hidden="true"
                />
                <span className="absolute top-2.5 right-2.5 px-2.5 py-0.5 rounded-full bg-surface/95 backdrop-blur-xs text-[11px] font-semibold text-ink tabular-nums shadow-xs">
                  {count > 0 ? `${count} tour` : 'Sắp mở'}
                </span>
              </div>
              <div className="p-3.5 sm:p-4 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-display font-bold text-base sm:text-lg text-ink group-hover:text-accent transition-colors truncate">
                    {craft}
                  </h3>
                  <p className="text-xs text-ink-muted mt-0.5 line-clamp-1">
                    {SUBTITLE_BY_CRAFT[craft] || 'Làng nghề Việt Nam'}
                  </p>
                </div>
                <span className="w-8 h-8 rounded-lg bg-accent-soft text-accent flex items-center justify-center shrink-0 group-hover:bg-accent group-hover:text-white transition-colors">
                  <CraftGlyph craft={craft} className="w-4 h-4" />
                </span>
              </div>
            </button>
          ))}
        </HorizontalScrollArea>
      </section>

      {/* 4. Featured Experiences Showcase */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-14 border-b border-border-warm">
        <SectionHeading
          eyebrow="Đang mở lịch đón khách"
          title="Trải nghiệm văn hóa nổi bật"
          description="Mỗi buổi học do nghệ nhân trực tiếp hướng dẫn, giới hạn sĩ số để gìn giữ chất lượng thực hành."
          tone="moss"
          action={
            <Button
              variant="secondary"
              size="sm"
              rightIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
              onClick={() => onNavigate('/tours')}
            >
              Xem tất cả ({publishedTours.length})
            </Button>
          }
          className="mb-7"
        />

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
        ) : (
          <HorizontalScrollArea
            variant="carousel"
            tone="canvas"
            ariaLabel="Danh sách trải nghiệm văn hóa nổi bật"
            contentClassName="flex items-stretch gap-5 pb-3 pt-1 px-0.5 snap-x snap-proximity stagger"
          >
            {featuredTours.map((tour) => (
              <div
                key={tour.id}
                className="w-[292px] sm:w-[332px] lg:w-[356px] shrink-0 snap-start flex flex-col [&>a]:h-full"
              >
                <TourCard
                  tour={tour}
                  provider={providerById.get(tour.providerId)}
                  reviews={data.reviews}
                  slots={data.slots}
                  onNavigate={onNavigate}
                />
              </div>
            ))}
          </HorizontalScrollArea>
        )}
      </section>

      {/* 5. Compact Real-Data Metrics Strip */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
        <Card tone="cream" padding="md" className="rounded-3xl">
          <ul className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
            {stats.map((s) => {
              const Icon = s.icon;
              return (
                <li key={s.label} className="flex items-start sm:items-center gap-2.5 sm:gap-3.5">
                  <span className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl sm:rounded-2xl bg-surface border border-border-warm text-accent flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4 sm:w-5 sm:h-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-ink-muted leading-snug">{s.label}</p>
                    <p className="font-display font-bold text-xl sm:text-2xl text-ink tabular-nums leading-tight mt-0.5">
                      {s.value}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      </section>

      {/* 6. "Câu chuyện di sản" — Top Villages & Authentic Reviews (ref-2.png) */}
      {(storyVillages.length > 0 || featuredReviews.length > 0) && (
        <section className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-12 border-b border-border-warm">
          <SectionHeading
            eyebrow="Gìn giữ tinh hoa bản địa"
            title="Câu chuyện di sản"
            description="Những xưởng nghề được cộng đồng yêu thích và cảm nhận thực tế từ du khách đã check-in tại xưởng."
            action={
              <Button
                variant="outline"
                size="sm"
                rightIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
                onClick={() => onNavigate('/leaderboard')}
              >
                Bảng xếp hạng làng nghề
              </Button>
            }
            className="mb-8"
          />

          {storyVillages.length > 0 && (
            <HorizontalScrollArea
              variant="carousel"
              tone="canvas"
              ariaLabel="Các làng nghề nổi bật"
              contentClassName="flex items-stretch gap-5 pb-3 pt-1 px-0.5 snap-x snap-proximity"
            >
              {storyVillages.map(({ id, provider, avgRating, reviewCount, score, badge }) => (
                <a
                  key={id}
                  href={`/providers/${id}`}
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate(`/providers/${id}`);
                  }}
                  className="group w-[292px] sm:w-[336px] lg:w-[356px] shrink-0 snap-start rounded-2xl border border-border-warm bg-surface p-6 shadow-[var(--shadow-soft)] hover:shadow-[var(--shadow-card)] hover:border-border-strong transition-all duration-300 flex flex-col justify-between gap-5"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <HeritageStampSeal
                        title={provider.stampTitle || provider.craft}
                        location={provider.stampLocation || provider.province}
                        size="sm"
                      />
                      <div className="flex flex-col items-end gap-1.5">
                        <StatusBadge tone={badge.tone}>
                          {badge.tone === 'gold' && (
                            <Award className="w-3 h-3 mr-0.5 inline" aria-hidden="true" />
                          )}
                          {badge.label}
                        </StatusBadge>
                        <StatusBadge tone="moss">{provider.craft}</StatusBadge>
                      </div>
                    </div>

                    <h3 className="mt-4 font-display font-bold text-xl text-ink group-hover:text-accent transition-colors leading-snug">
                      {provider.name}
                    </h3>
                    <p className="mt-1 text-xs font-semibold text-moss">
                      {provider.artisanName}
                    </p>
                    <p className="mt-2 text-xs text-ink-muted line-clamp-2 leading-relaxed">
                      {provider.bio || provider.address}
                    </p>
                  </div>

                  <div className="pt-3.5 border-t border-dashed border-border-warm flex items-center justify-between gap-2">
                    <StarRating rating={avgRating} count={reviewCount} size="sm" />
                    {score !== null && (
                      <span className="font-mono text-sm font-bold text-accent tabular-nums whitespace-nowrap shrink-0">
                        {score.toFixed(1)} điểm
                      </span>
                    )}
                  </div>
                </a>
              ))}
            </HorizontalScrollArea>
          )}

          {/* Authentic Guest Reviews Horizontal Strip */}
          {featuredReviews.length > 0 && (
            <HorizontalScrollArea
              variant="carousel"
              tone="canvas"
              ariaLabel="Cảm nhận thực tế từ du khách"
              className="mt-6"
              contentClassName="flex items-stretch gap-5 pb-3 pt-1 px-0.5 snap-x snap-proximity"
            >
              {featuredReviews.map((rev) => {
                const tour = tourById.get(rev.tourId);
                return (
                  <Card
                    key={rev.id}
                    tone="cream"
                    padding="md"
                    className="w-[285px] sm:w-[336px] lg:w-[356px] shrink-0 snap-start flex flex-col justify-between gap-4"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <Quote className="w-5 h-5 text-accent/50" aria-hidden="true" />
                        <StarRating rating={rev.rating} showValue={false} size="sm" />
                      </div>
                      <p className="mt-3 text-sm text-ink-body leading-relaxed line-clamp-3">
                        &ldquo;{rev.comment}&rdquo;
                      </p>
                    </div>

                    <div className="pt-3 border-t border-border-warm/80 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-ink truncate">
                          {rev.visitorName}
                        </p>
                        {tour ? (
                          <button
                            type="button"
                            onClick={() => onNavigate(`/tours/${tour.id}`)}
                            className="text-[11px] text-accent hover:underline truncate max-w-full block cursor-pointer"
                          >
                            {tour.title}
                          </button>
                        ) : (
                          <p className="text-[11px] text-ink-muted">Du khách đã xác thực</p>
                        )}
                      </div>
                      <span className="text-[11px] font-mono text-ink-muted shrink-0 tabular-nums">
                        {new Date(rev.createdAt).toLocaleDateString('vi-VN')}
                      </span>
                    </div>
                  </Card>
                );
              })}
            </HorizontalScrollArea>
          )}
        </section>
      )}

      {/* 7. Role-Separated Account Portals */}
      {!currentUser ? (
        <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-12 pb-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card tone="elevated" padding="lg" className="rounded-3xl flex flex-col justify-between gap-6">
              <div>
                <StatusBadge tone="crimson" className="mb-3">
                  <UserIcon className="w-3 h-3 mr-1 inline" aria-hidden="true" />
                  Dành cho Du khách
                </StatusBadge>
                <h2 className="font-display font-bold text-2xl sm:text-3xl text-ink leading-tight text-balance">
                  Đặt suất học nghề &amp; mở Hộ chiếu Di sản
                </h2>
                <p className="mt-2.5 text-sm text-ink-muted leading-relaxed">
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
            </Card>

            <Card tone="burgundy" padding="lg" className="rounded-3xl relative overflow-hidden flex flex-col justify-between gap-6">
              <div className="absolute inset-0 lattice-light opacity-50 pointer-events-none" aria-hidden="true" />
              <div className="relative">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 border border-white/25 text-[11px] font-semibold text-[#F6DFB8]">
                  <Store className="w-3.5 h-3.5" aria-hidden="true" />
                  Dành cho Nghệ nhân &amp; Làng nghề
                </span>
                <h2 className="mt-3 font-display font-bold text-2xl sm:text-3xl text-white leading-tight text-balance">
                  Đưa xưởng nghề truyền thống đón khách bốn phương
                </h2>
                <p className="mt-2.5 text-sm text-[#F3E6DA] leading-relaxed">
                  Mở lịch học linh hoạt, điểm danh khách bằng camera quét QR ES256, theo dõi hàng
                  đợi nung/giao sản phẩm và xuất sao kê minh bạch.
                </p>
                <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-xs text-[#F5ECE0]">
                  <li className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-[#F0B27A]" aria-hidden="true" />
                    Không phí khởi tạo
                  </li>
                  <li className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-[#F0B27A]" aria-hidden="true" />
                    Điểm danh QR 1 chạm
                  </li>
                  <li className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-[#F0B27A]" aria-hidden="true" />
                    Sao kê CSV rõ ràng
                  </li>
                </ul>
              </div>
              <div className="relative flex flex-col sm:flex-row gap-3">
                <Button
                  variant="moss"
                  size="md"
                  rightIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
                  onClick={() => onNavigate('/auth?tab=signup&role=provider')}
                >
                  Đăng ký Làng nghề
                </Button>
                <button
                  type="button"
                  onClick={() => onNavigate('/auth?role=provider')}
                  className="inline-flex items-center justify-center px-4 py-2.5 min-h-[42px] rounded-xl border border-white/30 bg-white/10 hover:bg-white/20 text-white text-sm font-semibold transition-colors cursor-pointer"
                >
                  Đăng nhập Provider
                </button>
              </div>
            </Card>
          </div>
        </section>
      ) : currentUser.role === 'provider' ? (
        <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-12 pb-4">
          <Card tone="burgundy" padding="lg" className="rounded-3xl relative overflow-hidden">
            <div className="absolute inset-0 lattice-light opacity-50 pointer-events-none" aria-hidden="true" />
            <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              <div className="max-w-2xl">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 border border-white/25 text-[11px] font-semibold text-[#F6DFB8]">
                  Không gian đối tác làng nghề
                </span>
                <h2 className="mt-3 font-display font-bold text-2xl sm:text-3xl text-white leading-tight">
                  Quản lý lịch học, điểm danh QR &amp; doanh thu xưởng
                </h2>
                <p className="mt-2 text-sm text-[#F3E6DA] leading-relaxed">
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
          </Card>
        </section>
      ) : null}
    </div>
  );
}
