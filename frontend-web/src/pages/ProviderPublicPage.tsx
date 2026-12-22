import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  CheckCircle2,
  Compass,
  Heart,
  MapPin,
  Phone,
  Share2,
  Sparkles,
  Stamp,
  Star,
  UserPlus,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';
import { formatVND } from '../utils/business';
import {
  CraftGlyph,
  CraftImage,
  HeritageStampSeal,
  SUBTITLE_BY_CRAFT,
} from '../components/HeritageVisuals';
import { TourCard } from '../components/TourCard';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  HorizontalScrollArea,
  ScrollableArea,
  SkeletonState,
  StarRating,
  StatusBadge,
  Toast,
} from '../components/ui/DesignSystem';

type ProfileTab = 'about' | 'experiences' | 'seal' | 'reviews';

export function ProviderPublicPage({
  providerId,
  onNavigate,
}: {
  providerId: string;
  onNavigate: (to: string) => void;
}) {
  const { data, currentUser, loading, error, refreshAll } = useApp();
  const [activeTab, setActiveTab] = useState<ProfileTab>('about');
  const [interactMsg, setInteractMsg] = useState<{
    tone: 'success' | 'info' | 'error';
    text: string;
  } | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const provider = data.providers.find((p) => p.id === providerId);
  const entry = data.leaderboard.find((e) => e.provider.id === providerId);
  const providerTours = useMemo(
    () =>
      data.tours.filter(
        (t) => t.providerId === providerId && t.isActive && t.status === 'published'
      ),
    [data.tours, providerId]
  );
  const providerReviews = useMemo(
    () => data.reviews.filter((r) => r.providerId === providerId),
    [data.reviews, providerId]
  );

  const avgRating = useMemo(() => {
    if (providerReviews.length > 0) {
      return (
        providerReviews.reduce((sum, r) => sum + r.rating, 0) /
        providerReviews.length
      );
    }
    return entry && entry.avgRating > 0 ? entry.avgRating : null;
  }, [providerReviews, entry]);

  const addonsShowcase = useMemo(() => {
    const items: Array<{
      id: string;
      tourId: string;
      tourTitle: string;
      name: string;
      price: number;
      description?: string;
    }> = [];
    for (const tour of providerTours) {
      for (const addon of tour.addons || []) {
        items.push({
          id: `${tour.id}-${addon.id}`,
          tourId: tour.id,
          tourTitle: tour.title,
          name: addon.name,
          price: addon.price,
          description: addon.description,
        });
      }
    }
    return items;
  }, [providerTours]);

  const highlightsList = useMemo(() => {
    const set = new Set<string>();
    for (const tour of providerTours) {
      for (const h of tour.highlights || []) {
        if (h.trim()) set.add(h.trim());
      }
    }
    return Array.from(set).slice(0, 6);
  }, [providerTours]);

  if (loading && !provider) {
    return <SkeletonState variant="page" count={3} />;
  }

  if (error && !provider) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16">
        <ErrorState
          title="Không thể tải hồ sơ làng nghề"
          message={error}
          onRetry={() => refreshAll()}
        />
      </div>
    );
  }

  if (!provider) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16">
        <EmptyState
          icon={<Compass className="w-6 h-6" />}
          title="Không tìm thấy hồ sơ làng nghề"
          description="Làng nghề bạn đang tìm có thể đã tạm ẩn hoặc đường dẫn không còn hợp lệ."
          action={
            <Button
              variant="primary"
              onClick={() => onNavigate('/leaderboard')}
              leftIcon={<ArrowLeft className="w-4 h-4" />}
            >
              Về bảng xếp hạng
            </Button>
          }
        />
      </div>
    );
  }

  const heroImageUrl = providerTours.find((t) => Boolean(t.imageUrl))?.imageUrl;
  const craftSubtitle =
    SUBTITLE_BY_CRAFT[provider.craft] || 'Làng nghề thủ công Việt Nam';

  const interact = async (
    action: 'follow' | 'like' | 'share',
    label: string
  ) => {
    if (!currentUser) {
      onNavigate(
        `/auth?redirect=${encodeURIComponent(`/providers/${providerId}`)}`
      );
      return;
    }
    setBusyAction(action);
    setInteractMsg(null);
    try {
      if (action === 'share') {
        await navigator.clipboard
          ?.writeText(window.location.href)
          .catch(() => undefined);
      }
      const res = await apiFetch('/api/v1/interactions', {
        method: 'POST',
        body: JSON.stringify({ provider_id: providerId, action_type: action }),
      });
      setInteractMsg({
        tone: res.counted ? 'success' : 'info',
        text: res.counted
          ? `Đã ${label} xưởng ${provider.name}.`
          : `Bạn đã ${label} xưởng này trong tuần hiện tại.`,
      });
    } catch (err) {
      setInteractMsg({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Thao tác thất bại.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const tabs: Array<{ id: ProfileTab; label: string; count?: number }> = [
    { id: 'about', label: 'Giới thiệu' },
    { id: 'experiences', label: 'Trải nghiệm', count: providerTours.length },
    { id: 'seal', label: 'Ấn triện & Sản phẩm' },
    { id: 'reviews', label: 'Đánh giá', count: providerReviews.length },
  ];

  const canInteract = !currentUser || currentUser.role === 'customer';

  return (
    <div className="page-enter">
      {/* Full-Bleed Craft Village Hero Banner */}
      <section className="relative w-full min-h-[340px] sm:min-h-[410px] flex items-end overflow-hidden bg-[#241B15]">
        {/* Background Craft Photo */}
        <div className="absolute inset-0">
          {heroImageUrl ? (
            <CraftImage
              src={heroImageUrl}
              alt={provider.name}
              craft={provider.craft}
              priority
              className="w-full h-full object-cover object-center"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-[#3A271D] via-[#59241E] to-[#231A15] lattice-light" />
          )}
          {/* Warm heritage scrim ensuring strong contrast */}
          <div
            className="absolute inset-0 bg-gradient-to-t from-[#1D140E]/92 via-[#241B15]/68 to-[#241B15]/32"
            aria-hidden="true"
          />
          <div
            className="absolute inset-0 bg-gradient-to-r from-[#1D140E]/85 via-[#1D140E]/40 to-transparent"
            aria-hidden="true"
          />
        </div>

        {/* Hero Foreground Content */}
        <div className="relative w-full max-w-6xl mx-auto px-4 sm:px-6 pt-6 pb-8 sm:pb-11 text-white">
          <button
            type="button"
            onClick={() => onNavigate('/leaderboard')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-white/85 hover:text-white bg-black/25 hover:bg-black/40 backdrop-blur-xs border border-white/15 px-3 py-1.5 rounded-full transition-colors mb-5 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Bảng xếp hạng làng nghề</span>
          </button>

          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="max-w-2xl space-y-3">
              {/* Eyebrow & Status Pills */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-accent/90 border border-white/20 text-[11px] font-bold uppercase tracking-[0.14em] text-white">
                  <CraftGlyph craft={provider.craft} className="w-3.5 h-3.5" />
                  <span>Làng nghề Truyền thống · {provider.craft}</span>
                </span>
                {entry && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-gold-bright/95 text-[#241B15] text-xs font-bold">
                    <Award className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Hạng #{entry.rank} tuần này</span>
                  </span>
                )}
                {provider.verificationStatus === 'approved' && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#2E6B47]/90 text-white border border-white/20 text-xs font-semibold">
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Đã xác minh</span>
                  </span>
                )}
              </div>

              <h1 className="font-display font-bold text-3xl sm:text-5xl text-white leading-tight tracking-tight text-balance">
                {provider.name}
              </h1>

              <p className="text-sm sm:text-base font-medium text-[#F5DCAD]">
                {/^nghệ nhân/i.test(provider.artisanName.trim())
                  ? provider.artisanName
                  : `Nghệ nhân: ${provider.artisanName}`}
              </p>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs sm:text-sm text-white/90">
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-gold-bright shrink-0" aria-hidden="true" />
                  <span>{provider.address}</span>
                </span>
                {provider.phone && (
                  <span className="inline-flex items-center gap-1.5 font-mono">
                    <Phone className="w-3.5 h-3.5 text-gold-bright shrink-0" aria-hidden="true" />
                    <span>{provider.phone}</span>
                  </span>
                )}
              </div>

              <div className="pt-1 flex flex-wrap items-center gap-3">
                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/35 border border-white/15 backdrop-blur-xs">
                  <StarRating
                    rating={avgRating}
                    size="sm"
                    showValue={false}
                  />
                  <span className="text-xs font-semibold text-white tabular-nums">
                    {avgRating !== null ? avgRating.toFixed(1) : 'Mới'}{' '}
                    <span className="font-normal text-white/75">
                      ({providerReviews.length} đánh giá)
                    </span>
                  </span>
                </div>
                {entry && (
                  <span className="text-xs font-mono text-white/85 tabular-nums">
                    Điểm tuần: <strong className="text-gold-bright">{entry.weeklyScore.toFixed(1)}</strong>
                  </span>
                )}
              </div>
            </div>

            {/* Social Interaction Actions */}
            {canInteract && (
              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => interact('like', 'yêu thích')}
                  className="inline-flex items-center gap-1.5 px-4 h-10 rounded-xl bg-white/15 hover:bg-white/25 backdrop-blur-xs border border-white/25 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
                >
                  <Heart className="w-4 h-4 text-[#F4B4AE]" aria-hidden="true" />
                  <span>Yêu thích</span>
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => interact('follow', 'theo dõi')}
                  className="inline-flex items-center gap-1.5 px-4 h-10 rounded-xl bg-white/15 hover:bg-white/25 backdrop-blur-xs border border-white/25 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
                >
                  <UserPlus className="w-4 h-4 text-[#F5DCAD]" aria-hidden="true" />
                  <span>Theo dõi</span>
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => interact('share', 'sao chép & chia sẻ')}
                  className="inline-flex items-center gap-1.5 px-4 h-10 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs sm:text-sm font-semibold shadow-sm transition-colors cursor-pointer disabled:opacity-60"
                >
                  <Share2 className="w-4 h-4" aria-hidden="true" />
                  <span>Chia sẻ</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Main Content Container */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-9 space-y-7">
        {/* Feedback Toast */}
        {interactMsg && (
          <Toast
            tone={interactMsg.tone}
            message={interactMsg.text}
            onClose={() => setInteractMsg(null)}
          />
        )}

        {/* Underline Navigation Tabs (ref-2.png) */}
        <nav
          aria-label="Mục hồ sơ làng nghề"
          className="border-b border-border-warm"
        >
          <HorizontalScrollArea
            role="tablist"
            ariaLabel="Mục hồ sơ làng nghề"
            tone="canvas"
            variant="strip"
            wheelToHorizontal
            contentClassName="flex items-center gap-6 sm:gap-8 min-w-max"
          >
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative pb-3.5 text-sm sm:text-base font-semibold transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'text-accent'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  <span>{tab.label}</span>
                  {typeof tab.count === 'number' && (
                    <span
                      className={`px-2 py-0.5 rounded-full font-mono text-[11px] tabular-nums ${
                        active
                          ? 'bg-accent-soft text-accent'
                          : 'bg-surface-muted text-ink-muted'
                      }`}
                    >
                      {tab.count}
                    </span>
                  )}
                  {active && (
                    <span
                      className="absolute inset-x-0 bottom-0 h-[3px] rounded-t-full bg-accent"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </HorizontalScrollArea>
        </nav>

        {/* Tab Panels */}
        {activeTab === 'about' && (
          <div className="space-y-10 tab-enter">
            {/* Editorial Story + Seal Summary */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-8 space-y-5">
                <div className="space-y-2">
                  <p className="eyebrow-pill-moss">{craftSubtitle}</p>
                  <h2 className="font-display font-bold text-2xl sm:text-3xl text-ink leading-snug">
                    {provider.name}
                  </h2>
                </div>

                <p className="text-sm sm:text-base text-ink-body leading-relaxed whitespace-pre-line">
                  {provider.bio}
                </p>

                {highlightsList.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                    {highlightsList.map((item, idx) => (
                      <div
                        key={idx}
                        className="flex items-start gap-2 text-xs sm:text-sm text-ink-body bg-cream/70 border border-border-warm rounded-xl px-3.5 py-2.5"
                      >
                        <Sparkles className="w-4 h-4 text-gold shrink-0 mt-0.5" aria-hidden="true" />
                        <span>{item}</span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="pt-2 flex flex-wrap items-center gap-3">
                  <Button
                    variant="primary"
                    size="md"
                    rightIcon={<ArrowRight className="w-4 h-4" />}
                    onClick={() => setActiveTab('experiences')}
                  >
                    Khám phá
                  </Button>
                  <Button
                    variant="outline"
                    size="md"
                    leftIcon={<Stamp className="w-4 h-4 text-accent" />}
                    onClick={() => setActiveTab('seal')}
                  >
                    Xem ấn triện làng nghề
                  </Button>
                </div>
              </div>

              {/* Seal & Ranking Ledger */}
              <Card tone="cream" className="lg:col-span-4 flex flex-col items-center text-center gap-4">
                <HeritageStampSeal
                  title={provider.stampTitle}
                  location={provider.stampLocation}
                  size="lg"
                  tilted
                />
                <div className="w-full pt-3 border-t border-dashed border-border space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-ink-muted">Nghệ nhân đại diện</span>
                    <span className="font-semibold text-ink">{provider.artisanName}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-ink-muted">Nhóm nghề</span>
                    <StatusBadge tone="moss">{provider.craft}</StatusBadge>
                  </div>
                  {entry && (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-ink-muted">Điểm tuần này</span>
                        <span className="font-mono font-bold text-base text-accent tabular-nums">
                          {entry.weeklyScore.toFixed(1)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-ink-muted tabular-nums">
                        <span>Social {entry.socialScore.toFixed(1)}</span>
                        <span>Exp {entry.experienceScore.toFixed(1)}</span>
                      </div>
                    </>
                  )}
                </div>
              </Card>
            </div>

            {/* Preview Featured Tours */}
            {providerTours.length > 0 && (
              <section className="space-y-5 pt-4 border-t border-border-warm">
                <div className="flex items-end justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-[0.14em] text-accent">
                      Trải nghiệm nổi bật
                    </p>
                    <h3 className="mt-1 font-display font-bold text-xl sm:text-2xl text-ink">
                      Lịch thực hành tại xưởng ({providerTours.length})
                    </h3>
                  </div>
                  {providerTours.length > 3 && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('experiences')}
                      className="text-xs sm:text-sm font-semibold text-accent hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>Xem tất cả</span>
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                </div>

                <HorizontalScrollArea
                  variant="carousel"
                  tone="canvas"
                  ariaLabel="Lịch thực hành tại xưởng"
                  contentClassName="flex items-stretch gap-5 pb-3 pt-1 px-0.5 snap-x snap-proximity"
                >
                  {providerTours.map((tour) => (
                    <div
                      key={tour.id}
                      className="w-[292px] sm:w-[332px] lg:w-[356px] shrink-0 snap-start flex flex-col [&>a]:h-full"
                    >
                      <TourCard
                        tour={tour}
                        provider={provider}
                        reviews={data.reviews}
                        slots={data.slots}
                        onNavigate={onNavigate}
                      />
                    </div>
                  ))}
                </HorizontalScrollArea>
              </section>
            )}
          </div>
        )}

        {activeTab === 'experiences' && (
          <section className="space-y-5 tab-enter">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.14em] text-moss">
                  Đặt lịch trực tiếp cùng nghệ nhân
                </p>
                <h2 className="mt-1 font-display font-bold text-2xl sm:text-3xl text-ink">
                  Trải nghiệm đang mở ({providerTours.length})
                </h2>
              </div>
            </div>

            {providerTours.length === 0 ? (
              <EmptyState
                icon={<Compass className="w-6 h-6" />}
                title="Chưa có suất trải nghiệm đang mở"
                description="Xưởng hiện đang chuẩn bị lịch mở suất mới. Bạn có thể theo dõi xưởng hoặc khám phá các làng nghề khác."
                action={
                  <Button variant="primary" onClick={() => onNavigate('/tours')}>
                    Khám phá trải nghiệm khác
                  </Button>
                }
              />
            ) : (
              <ScrollableArea
                framed
                tone="cream"
                maxHeightClass="max-h-[70vh]"
                ariaLabel="Trải nghiệm đang mở của xưởng"
                contentClassName="p-1"
              >
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
                  {providerTours.map((tour) => (
                    <TourCard
                      key={tour.id}
                      tour={tour}
                      provider={provider}
                      reviews={data.reviews}
                      slots={data.slots}
                      onNavigate={onNavigate}
                    />
                  ))}
                </div>
              </ScrollableArea>
            )}
          </section>
        )}

        {activeTab === 'seal' && (
          <section className="space-y-8 tab-enter">
            {/* Heritage Stamp Showcase */}
            <Card tone="cream" padding="lg" className="grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
              <div className="md:col-span-4 flex flex-col items-center">
                <HeritageStampSeal
                  title={provider.stampTitle}
                  location={provider.stampLocation}
                  size="lg"
                  tilted
                />
                <span className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-accent">
                  <Stamp className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Ấn triện Hộ chiếu Di sản</span>
                </span>
              </div>

              <div className="md:col-span-8 space-y-3">
                <p className="eyebrow-pill">Con dấu định danh</p>
                <h2 className="font-display font-bold text-2xl sm:text-3xl text-ink">
                  Ấn &ldquo;{provider.stampTitle}&rdquo; — {provider.stampLocation}
                </h2>
                <p className="text-sm sm:text-base text-ink-body leading-relaxed">
                  Mỗi khi bạn hoàn thành trải nghiệm và check-in bằng mã QR tại xưởng{' '}
                  <strong>{provider.name}</strong>, hệ thống tự động đóng con dấu chính thức này vào Hộ chiếu Di sản của bạn để tích lũy cấp độ và mở khóa ưu đãi.
                </p>
                <div className="pt-2 flex flex-wrap items-center gap-3">
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => setActiveTab('experiences')}
                  >
                    Đặt suất để nhận ấn triện
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onNavigate('/passport')}
                  >
                    Mở Hộ chiếu Di sản
                  </Button>
                </div>
              </div>
            </Card>

            {/* Real Tour Add-ons / Craft Products */}
            <div className="space-y-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.14em] text-moss">
                  Dịch vụ &amp; thành phẩm đi kèm
                </p>
                <h3 className="mt-1 font-display font-bold text-2xl text-ink">
                  Sản phẩm / gói tùy chọn từ trải nghiệm ({addonsShowcase.length})
                </h3>
              </div>

              {addonsShowcase.length === 0 ? (
                <EmptyState
                  icon={<Sparkles className="w-6 h-6" />}
                  title="Chưa có gói sản phẩm đính kèm riêng"
                  description="Thành phẩm thủ công thường đã bao gồm trong gói trải nghiệm. Hãy xem chi tiết từng trải nghiệm để biết thêm quyền lợi."
                  action={
                    <Button variant="outline" onClick={() => setActiveTab('experiences')}>
                      Xem danh sách trải nghiệm
                    </Button>
                  }
                />
              ) : (
                <HorizontalScrollArea
                  variant="carousel"
                  tone="canvas"
                  ariaLabel="Sản phẩm và gói tùy chọn của xưởng"
                  contentClassName="flex items-stretch gap-4 pb-3 pt-1 px-0.5 snap-x snap-proximity"
                >
                  {addonsShowcase.map((addon) => (
                    <Card
                      key={addon.id}
                      tone="default"
                      padding="md"
                      className="w-[280px] sm:w-[325px] shrink-0 snap-start flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-1.5">
                        <StatusBadge tone="gold">{provider.craft}</StatusBadge>
                        <h4 className="font-display font-bold text-lg text-ink leading-snug">
                          {addon.name}
                        </h4>
                        {addon.description && (
                          <p className="text-xs text-ink-body leading-relaxed">
                            {addon.description}
                          </p>
                        )}
                        <p className="text-[11px] text-ink-muted">
                          Đi kèm: <span className="font-medium text-ink-body">{addon.tourTitle}</span>
                        </p>
                      </div>
                      <div className="pt-3 border-t border-dashed border-border-warm flex items-center justify-between gap-2">
                        <span className="font-display font-bold text-lg text-accent tabular-nums">
                          {formatVND(addon.price)}
                        </span>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => onNavigate(`/tours/${addon.tourId}`)}
                        >
                          Xem tour
                        </Button>
                      </div>
                    </Card>
                  ))}
                </HorizontalScrollArea>
              )}
            </div>
          </section>
        )}

        {activeTab === 'reviews' && (
          <section className="space-y-6 tab-enter">
            {/* Summary Header */}
            <Card tone="cream" className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="font-display font-bold text-2xl text-ink">
                  Đánh giá xác thực ({providerReviews.length})
                </h2>
                <p className="mt-1 text-xs sm:text-sm text-ink-muted">
                  Chỉ du khách đã check-in thực tế tại xưởng mới có thể gửi đánh giá.
                </p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="font-mono font-bold text-3xl text-accent tabular-nums">
                  {avgRating !== null ? avgRating.toFixed(1) : '—'}
                </span>
                <div className="space-y-0.5">
                  <StarRating rating={avgRating} showValue={false} size="md" />
                  <p className="text-[11px] text-ink-muted tabular-nums">
                    {providerReviews.length} nhận xét công khai
                  </p>
                </div>
              </div>
            </Card>

            {providerReviews.length === 0 ? (
              <EmptyState
                icon={<Star className="w-6 h-6" />}
                title="Chưa có đánh giá công khai"
                description="Hãy trở thành một trong những du khách đầu tiên trải nghiệm và chia sẻ cảm nhận về xưởng."
                action={
                  <Button variant="primary" onClick={() => setActiveTab('experiences')}>
                    Đặt trải nghiệm ngay
                  </Button>
                }
              />
            ) : (
              <ScrollableArea
                maxHeightClass="max-h-[560px]"
                tone="canvas"
                ariaLabel="Danh sách đánh giá xác thực của xưởng"
                contentClassName="p-0.5"
              >
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {providerReviews.map((rev) => (
                    <article
                      key={rev.id}
                      className="rounded-2xl border border-border-warm bg-surface p-5 shadow-[var(--shadow-soft)] flex flex-col justify-between"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className="w-9 h-9 rounded-full bg-accent-soft border border-accent-border/70 text-accent font-display font-bold text-xs flex items-center justify-center shrink-0"
                              aria-hidden="true"
                            >
                              {rev.visitorName.trim().charAt(0).toUpperCase()}
                            </span>
                            <div className="min-w-0">
                              <p className="font-semibold text-sm text-ink truncate">
                                {rev.visitorName}
                              </p>
                              <p className="text-[11px] text-ink-muted font-mono tabular-nums">
                                {new Date(rev.createdAt).toLocaleDateString('vi-VN')}
                              </p>
                            </div>
                          </div>
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-gold-soft border border-gold-border text-xs font-semibold text-gold tabular-nums shrink-0">
                            <Star className="w-3.5 h-3.5 fill-gold-bright text-gold-bright" aria-hidden="true" />
                            <span>{rev.rating}.0</span>
                          </span>
                        </div>

                        <p className="mt-3 text-sm text-ink-body leading-relaxed">
                          {rev.comment}
                        </p>
                      </div>

                      {rev.providerReply && (
                        <div className="mt-4 pl-3.5 border-l-2 border-moss bg-moss-soft/60 rounded-r-xl py-2.5 pr-3 text-xs text-ink-body">
                          <span className="font-bold text-moss block mb-0.5">
                            {provider.name} phản hồi:
                          </span>
                          {rev.providerReply}
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              </ScrollableArea>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
