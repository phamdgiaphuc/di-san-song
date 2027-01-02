import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  CheckCircle2,
  Compass,
  Heart,
  MapPin,
  PackageCheck,
  Phone,
  Share2,
  Sparkles,
  Stamp,
  Star,
  UserPlus,
  Users,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';
import type { CraftDeliveryStatus } from '../types/domain';
import { formatVND } from '../utils/business';
import { CRAFT_DELIVERY_LABELS, filterUserVisibleTours } from '../utils/workflow';
import {
  CraftGlyph,
  CraftImage,
  HeritageStampSeal,
  SUBTITLE_BY_CRAFT,
} from '../components/HeritageVisuals';
import { TourCard } from '../components/TourCard';
import { VillageIntroSection } from '../components/provider/VillageIntroSection';
import { LucianRatingSummary } from '../components/lucian/LucianRatingSummary';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  HorizontalScrollArea,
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
  const {
    data,
    currentUser,
    currentProvider,
    loading,
    authLoading,
    error,
    refreshAll,
    updateProviderDescription,
  } = useApp();
  const [activeTab, setActiveTab] = useState<ProfileTab>('about');
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [interactMsg, setInteractMsg] = useState<{
    tone: 'success' | 'info' | 'error';
    text: string;
  } | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  const now = useMemo(() => new Date(nowMs), [nowMs]);

  const isProviderRole = currentUser?.role === 'provider';
  const isOwnProvider = isProviderRole && currentProvider?.id === providerId;

  const provider =
    (isOwnProvider && currentProvider) || data.providers.find((p) => p.id === providerId);
  const entry = data.leaderboard.find((e) => e.provider.id === providerId);
  const allWorkshopTours = useMemo(
    () =>
      data.tours.filter(
        (t) => t.providerId === providerId && t.status !== 'deleted'
      ),
    [data.tours, providerId]
  );
  const publishedWorkshopTours = useMemo(
    () => allWorkshopTours.filter((t) => t.isActive && t.status === 'published'),
    [allWorkshopTours]
  );
  const providerTours = useMemo(
    () =>
      isOwnProvider
        ? publishedWorkshopTours
        : filterUserVisibleTours(publishedWorkshopTours, data.slots, now),
    [isOwnProvider, publishedWorkshopTours, data.slots, now]
  );
  const providerReviews = useMemo(
    () => data.reviews.filter((r) => r.providerId === providerId),
    [data.reviews, providerId]
  );
  const providerBookings = useMemo(
    () =>
      isOwnProvider
        ? data.bookings.filter((b) => b.providerId === providerId)
        : [],
    [data.bookings, isOwnProvider, providerId]
  );
  const craftBookings = useMemo(
    () =>
      providerBookings.filter(
        (b) => b.status === 'checked_in' || b.status === 'completed'
      ),
    [providerBookings]
  );
  const checkedInAwaitingStampCount = useMemo(
    () => providerBookings.filter((b) => b.status === 'checked_in').length,
    [providerBookings]
  );
  const stampMetrics = useMemo(() => {
    const completedBookings = craftBookings.filter((b) => b.status === 'completed');
    const fallbackTotal = completedBookings.length;
    const fallbackDistinct = new Set(completedBookings.map((b) => b.visitorId)).size;
    return {
      stampedVisitorsCount:
        typeof provider?.stampedVisitorsCount === 'number'
          ? provider.stampedVisitorsCount
          : fallbackDistinct,
      totalStampsIssued:
        typeof provider?.totalStampsIssued === 'number'
          ? provider.totalStampsIssued
          : fallbackTotal,
    };
  }, [craftBookings, provider?.stampedVisitorsCount, provider?.totalStampsIssued]);
  const craftStatusCounts = useMemo<Record<CraftDeliveryStatus, number>>(() => {
    const base: Record<CraftDeliveryStatus, number> = {
      none: 0,
      crafting: 0,
      ready_pickup: 0,
      shipped: 0,
      delivered: 0,
    };
    if (provider?.craftStatusCounts) {
      for (const k of Object.keys(base) as CraftDeliveryStatus[]) {
        base[k] = Number(provider.craftStatusCounts[k] ?? 0);
      }
      return base;
    }
    for (const bk of craftBookings) {
      const st = (bk.craftStatus || 'none') as CraftDeliveryStatus;
      if (st in base) base[st] += 1;
    }
    return base;
  }, [craftBookings, provider?.craftStatusCounts]);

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
    const sourceTours = isOwnProvider ? allWorkshopTours : providerTours;
    const items: Array<{
      id: string;
      addonId: string;
      tourId: string;
      tourTitle: string;
      name: string;
      price: number;
      description?: string;
      orderCount: number;
      inProgressCount: number;
      completedCount: number;
    }> = [];
    for (const tour of sourceTours) {
      for (const addon of tour.addons || []) {
        let orderCount = 0;
        let inProgressCount = 0;
        let completedCount = 0;
        if (isOwnProvider) {
          for (const bk of craftBookings) {
            if (bk.tourId !== tour.id) continue;
            const matched = (bk.selectedAddons || []).some(
              (a) => a.id === addon.id || a.name === addon.name
            );
            if (!matched) continue;
            orderCount += 1;
            const st = bk.craftStatus || 'none';
            if (st === 'delivered' || st === 'none') {
              completedCount += 1;
            } else {
              inProgressCount += 1;
            }
          }
        }
        items.push({
          id: `${tour.id}-${addon.id}`,
          addonId: addon.id,
          tourId: tour.id,
          tourTitle: tour.title,
          name: addon.name,
          price: addon.price,
          description: addon.description,
          orderCount,
          inProgressCount,
          completedCount,
        });
      }
    }
    return items;
  }, [allWorkshopTours, craftBookings, isOwnProvider, providerTours]);

  const highlightsList = useMemo(() => {
    const set = new Set<string>();
    for (const tour of providerTours) {
      for (const h of tour.highlights || []) {
        if (h.trim()) set.add(h.trim());
      }
    }
    return Array.from(set).slice(0, 6);
  }, [providerTours]);

  if ((loading || authLoading) && !provider) {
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

  const heroImageUrl =
    providerTours.find((t) => Boolean(t.imageUrl))?.imageUrl ||
    publishedWorkshopTours.find((t) => Boolean(t.imageUrl))?.imageUrl;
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
    {
      id: 'seal',
      label: isProviderRole
        ? 'Xem số lượng ấn triện & tiến độ sản phẩm'
        : 'Ấn triện & Sản phẩm',
    },
    { id: 'reviews', label: 'Đánh giá', count: providerReviews.length },
  ];

  const canInteract = !currentUser || currentUser.role === 'customer';

  return (
    <div className="page-enter">
      {/* Full-Bleed Craft Village Hero Banner */}
      <section className="relative w-full min-h-[340px] sm:min-h-[410px] flex items-end overflow-hidden bg-[#221E1A]">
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
            className="absolute inset-0 bg-gradient-to-t from-[#171512]/82 via-[#171512]/35 to-transparent"
            aria-hidden="true"
          />
          <div
            className="absolute inset-0 bg-gradient-to-r from-[#171512]/72 via-[#171512]/25 to-transparent"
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
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-gold-bright/95 text-[#292720] text-xs font-bold">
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
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-6 pb-24 sm:pt-9 lg:pb-12 space-y-7">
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
            {tabs.map((tab, idx) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    tabRefs.current[idx] = el;
                  }}
                  id={`village-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  tabIndex={active ? 0 : -1}
                  onKeyDown={(e) => {
                    let nextIdx: number | null = null;
                    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
                    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
                    else if (e.key === 'Home') nextIdx = 0;
                    else if (e.key === 'End') nextIdx = tabs.length - 1;
                    if (nextIdx === null) return;
                    e.preventDefault();
                    setActiveTab(tabs[nextIdx].id);
                    tabRefs.current[nextIdx]?.focus();
                  }}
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
          <div
            role="tabpanel"
            aria-labelledby="village-tab-about"
            className="space-y-10 tab-enter"
          >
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

                <VillageIntroSection
                  providerId={provider.id}
                  description={provider.description}
                  isOwnProvider={isOwnProvider}
                  canEdit={isOwnProvider && provider.verificationStatus !== 'rejected'}
                  onSave={updateProviderDescription}
                  onFeedback={setInteractMsg}
                />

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
                  {isProviderRole ? (
                    <Button
                      variant="primary"
                      size="md"
                      leftIcon={<Stamp className="w-4 h-4" aria-hidden="true" />}
                      rightIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
                      onClick={() => setActiveTab('seal')}
                    >
                      Xem số lượng ấn triện &amp; tiến độ sản phẩm
                    </Button>
                  ) : (
                    <>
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
                    </>
                  )}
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
                        <span>Tương tác {entry.socialScore.toFixed(1)}</span>
                        <span>Trải nghiệm {entry.experienceScore.toFixed(1)}</span>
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
          <section
            role="tabpanel"
            aria-labelledby="village-tab-experiences"
            className="space-y-5 tab-enter"
          >
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.14em] text-moss">
                  {isProviderRole
                    ? 'Danh sách trải nghiệm công khai của xưởng'
                    : 'Đặt lịch trực tiếp cùng nghệ nhân'}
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
                description={
                  isOwnProvider
                    ? 'Xưởng hiện chưa có trải nghiệm đang phát hành. Hãy vào khu vực quản lý để tạo hoặc mở lịch suất.'
                    : 'Xưởng hiện đang chuẩn bị lịch mở suất mới. Bạn có thể theo dõi xưởng hoặc khám phá các làng nghề khác.'
                }
                action={
                  isOwnProvider ? (
                    <Button variant="primary" onClick={() => onNavigate('/provider')}>
                      Quản lý Tour &amp; Lịch suất
                    </Button>
                  ) : !isProviderRole ? (
                    <Button variant="primary" onClick={() => onNavigate('/tours')}>
                      Khám phá trải nghiệm khác
                    </Button>
                  ) : undefined
                }
              />
            ) : (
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
            )}
          </section>
        )}

        {activeTab === 'seal' && (
          <section
            role="tabpanel"
            aria-labelledby="village-tab-seal"
            className="space-y-8 tab-enter"
          >
            {isProviderRole ? (
              <>
                {/* Provider Section A: Seal Count & Tourist Stamp Metrics */}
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
                      <span>Ấn triện định danh làng nghề</span>
                    </span>
                  </div>

                  <div className="md:col-span-8 space-y-4">
                    <div className="space-y-1.5">
                      <p className="eyebrow-pill">Thống kê Ấn triện &amp; Tiến độ sản phẩm</p>
                      <h2 className="font-display font-bold text-2xl sm:text-3xl text-ink">
                        Ấn &ldquo;{provider.stampTitle}&rdquo; — {provider.stampLocation}
                      </h2>
                      <p className="text-sm text-ink-body leading-relaxed">
                        Theo dõi số lượng du khách đã nhận ấn triện tại xưởng{' '}
                        <strong>{provider.name}</strong>, các gói sản phẩm tùy chọn và tiến độ hoàn
                        thiện thành phẩm của khách.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="rounded-2xl border border-border-warm bg-surface p-4 shadow-[var(--shadow-soft)]">
                        <div className="flex items-center justify-between text-xs font-semibold text-ink-muted">
                          <span>Khách du lịch đã có ấn</span>
                          <Users className="w-4 h-4 text-accent" aria-hidden="true" />
                        </div>
                        <p className="mt-2 font-mono font-bold text-2xl text-ink tabular-nums">
                          {stampMetrics.stampedVisitorsCount}
                        </p>
                        <p className="mt-0.5 text-[11px] text-ink-muted">Du khách không trùng lặp</p>
                      </div>

                      <div className="rounded-2xl border border-border-warm bg-surface p-4 shadow-[var(--shadow-soft)]">
                        <div className="flex items-center justify-between text-xs font-semibold text-ink-muted">
                          <span>Tổng lượt ấn đã cấp</span>
                          <Stamp className="w-4 h-4 text-moss" aria-hidden="true" />
                        </div>
                        <p className="mt-2 font-mono font-bold text-2xl text-ink tabular-nums">
                          {stampMetrics.totalStampsIssued}
                        </p>
                        <p className="mt-0.5 text-[11px] text-ink-muted">Lượt hoàn tất &amp; đóng dấu</p>
                      </div>

                      {isOwnProvider && (
                        <div className="rounded-2xl border border-border-warm bg-surface p-4 shadow-[var(--shadow-soft)]">
                          <div className="flex items-center justify-between text-xs font-semibold text-ink-muted">
                            <span>Chờ hoàn tất đóng dấu</span>
                            <PackageCheck className="w-4 h-4 text-warning-strong" aria-hidden="true" />
                          </div>
                          <p className="mt-2 font-mono font-bold text-2xl text-ink tabular-nums">
                            {checkedInAwaitingStampCount}
                          </p>
                          <p className="mt-0.5 text-[11px] text-ink-muted">Đơn đã check-in tại xưởng</p>
                        </div>
                      )}
                    </div>

                    {isOwnProvider && (
                      <div className="pt-1 flex flex-wrap items-center gap-3">
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => onNavigate('/provider')}
                          rightIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
                        >
                          Quản lý Check-in &amp; Cấp ấn
                        </Button>
                      </div>
                    )}
                  </div>
                </Card>

                {/* Provider Section B: Optional Product Packages */}
                <div className="space-y-4">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-[0.14em] text-moss">
                      Cấu hình sản phẩm của xưởng
                    </p>
                    <h3 className="mt-1 font-display font-bold text-2xl text-ink">
                      Sản phẩm / gói tùy chọn từ trải nghiệm ({addonsShowcase.length})
                    </h3>
                  </div>

                  {addonsShowcase.length === 0 ? (
                    <EmptyState
                      icon={<Sparkles className="w-6 h-6" />}
                      title="Chưa cấu hình gói sản phẩm đính kèm riêng"
                      description="Hiện có 0 gói tùy chọn riêng được cấu hình cho các trải nghiệm của xưởng. Thành phẩm thủ công thường đã bao gồm trong gói trải nghiệm gốc."
                      action={
                        isOwnProvider ? (
                          <Button variant="outline" onClick={() => onNavigate('/provider')}>
                            Quản lý Tour &amp; Sản phẩm
                          </Button>
                        ) : undefined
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
                              Thuộc trải nghiệm:{' '}
                              <span className="font-medium text-ink-body">{addon.tourTitle}</span>
                            </p>
                          </div>
                          <div className="pt-3 border-t border-dashed border-border-warm space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-display font-bold text-lg text-accent tabular-nums">
                                {formatVND(addon.price)}
                              </span>
                              {isOwnProvider && (
                                <span className="px-2 py-0.5 rounded-full bg-moss-soft text-moss text-[11px] font-semibold font-mono tabular-nums">
                                  {addon.orderCount} đơn đã chọn
                                </span>
                              )}
                            </div>
                            {isOwnProvider && (
                              <p className="text-[11px] text-ink-muted tabular-nums">
                                Đang hoàn thiện: <strong className="text-ink">{addon.inProgressCount}</strong> ·
                                Đã bàn giao: <strong className="text-success-strong">{addon.completedCount}</strong>
                              </p>
                            )}
                          </div>
                        </Card>
                      ))}
                    </HorizontalScrollArea>
                  )}
                </div>

                {/* Provider Section C: Craft Product Fulfillment Progress */}
                <div className="space-y-4">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-[0.14em] text-accent">
                        Theo dõi sản xuất &amp; trả khách
                      </p>
                      <h3 className="mt-1 font-display font-bold text-2xl text-ink">
                        Trạng thái &amp; tiến độ hoàn thiện sản phẩm
                      </h3>
                    </div>
                    {isOwnProvider && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => onNavigate('/provider')}
                        rightIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
                      >
                        Cập nhật tiến độ tại Dashboard
                      </Button>
                    )}
                  </div>

                  {!isOwnProvider ? (
                    <Card tone="cream" className="text-sm text-ink-body space-y-3">
                      <p>
                        Chi tiết tiến độ hoàn thiện sản phẩm theo từng đơn đặt là dữ liệu nội bộ,
                        chỉ hiển thị cho chủ xưởng sở hữu trang làng nghề này.
                      </p>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => onNavigate('/provider')}
                      >
                        Quay về Dashboard của bạn
                      </Button>
                    </Card>
                  ) : (
                    (() => {
                      const totalTracked =
                        craftStatusCounts.none +
                        craftStatusCounts.crafting +
                        craftStatusCounts.ready_pickup +
                        craftStatusCounts.shipped +
                        craftStatusCounts.delivered;
                      const doneCount = craftStatusCounts.delivered + craftStatusCounts.none;
                      const overallPct =
                        totalTracked > 0 ? Math.round((doneCount / totalTracked) * 100) : 0;

                      const stageTiles: Array<{
                        key: string;
                        label: string;
                        count: number;
                        cls: string;
                      }> = [
                        {
                          key: 'crafting',
                          label: CRAFT_DELIVERY_LABELS.crafting.label,
                          count: craftStatusCounts.crafting,
                          cls: 'bg-warning-soft text-warning-strong border-warning-border',
                        },
                        {
                          key: 'ready_pickup',
                          label: CRAFT_DELIVERY_LABELS.ready_pickup.label,
                          count: craftStatusCounts.ready_pickup,
                          cls: 'bg-info-soft text-info border-info-border',
                        },
                        {
                          key: 'shipped',
                          label: CRAFT_DELIVERY_LABELS.shipped.label,
                          count: craftStatusCounts.shipped,
                          cls: 'bg-accent-soft text-accent border-accent-border',
                        },
                        {
                          key: 'done',
                          label: 'Đã bàn giao / Mang về tại xưởng',
                          count: doneCount,
                          cls: 'bg-success-soft text-success-strong border-success-border',
                        },
                      ];

                      return (
                        <div className="space-y-5">
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                            {stageTiles.map((tile) => (
                              <div
                                key={tile.key}
                                className={`rounded-2xl border p-4 ${tile.cls}`}
                              >
                                <p className="text-xs font-semibold">{tile.label}</p>
                                <p className="mt-2 font-mono font-bold text-2xl tabular-nums">
                                  {tile.count}
                                </p>
                              </div>
                            ))}
                          </div>

                          {totalTracked > 0 && (
                            <Card tone="cream" padding="sm" className="space-y-2">
                              <div className="flex items-center justify-between text-xs font-semibold text-ink">
                                <span>Tỷ lệ hoàn thiện tổng thể</span>
                                <span className="font-mono tabular-nums">
                                  {doneCount}/{totalTracked} đơn ({overallPct}%)
                                </span>
                              </div>
                              <div
                                role="progressbar"
                                aria-valuenow={overallPct}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-label="Tỷ lệ hoàn thiện tổng thể sản phẩm"
                                className="h-2.5 rounded-full bg-surface-muted overflow-hidden"
                              >
                                <div
                                  className="h-full rounded-full bg-moss transition-[width] duration-300"
                                  style={{ width: `${overallPct}%` }}
                                />
                              </div>
                            </Card>
                          )}

                          {craftBookings.length === 0 ? (
                            <EmptyState
                              icon={<PackageCheck className="w-6 h-6" />}
                              title="Chưa có sản phẩm nào cần theo dõi tiến độ"
                              description="Khi du khách check-in tại xưởng và hoàn tất trải nghiệm, trạng thái hoàn thiện thành phẩm sẽ hiển thị tại đây."
                              action={
                                <Button variant="outline" onClick={() => onNavigate('/provider')}>
                                  Đi tới Đơn đặt &amp; Check-in QR
                                </Button>
                              }
                            />
                          ) : (
                            <div className="space-y-3">
                              {craftBookings.map((bk) => {
                                const tourTitle =
                                  allWorkshopTours.find((t) => t.id === bk.tourId)?.title ||
                                  bk.tourTitle ||
                                  'Trải nghiệm làng nghề';
                                const st = (bk.craftStatus || 'none') as CraftDeliveryStatus;
                                const meta = CRAFT_DELIVERY_LABELS[st] || CRAFT_DELIVERY_LABELS.none;
                                const pct =
                                  st === 'none' || st === 'delivered'
                                    ? 100
                                    : st === 'shipped'
                                      ? 75
                                      : st === 'ready_pickup'
                                        ? 50
                                        : 25;
                                const addonNames = (bk.selectedAddons || [])
                                  .map((a) => a.name)
                                  .filter(Boolean);
                                return (
                                  <Card key={bk.id} tone="default" padding="sm" className="space-y-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <div className="flex flex-wrap items-center gap-2 text-xs">
                                        <span className="px-2 py-0.5 rounded-md bg-cream border border-border-warm font-mono font-bold text-ink">
                                          {bk.code}
                                        </span>
                                        <span className="font-semibold text-ink">{bk.visitorName}</span>
                                        <span className="text-ink-muted tabular-nums">({bk.guests} khách)</span>
                                        <span className="text-ink-muted">· {tourTitle}</span>
                                      </div>
                                      <span
                                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${meta.cls}`}
                                      >
                                        {meta.label}
                                      </span>
                                    </div>

                                    <p className="text-xs text-ink-body">
                                      Sản phẩm / gói:{' '}
                                      <strong className="text-ink">
                                        {addonNames.length > 0
                                          ? addonNames.join(', ')
                                          : 'Thành phẩm tiêu chuẩn từ trải nghiệm'}
                                      </strong>
                                    </p>

                                    <div className="space-y-1">
                                      <div className="flex items-center justify-between text-[11px] text-ink-muted">
                                        <span>Tiến độ hoàn thiện</span>
                                        <span className="font-mono font-semibold text-ink tabular-nums">
                                          {pct}%
                                        </span>
                                      </div>
                                      <div
                                        role="progressbar"
                                        aria-valuenow={pct}
                                        aria-valuemin={0}
                                        aria-valuemax={100}
                                        aria-label={`Tiến độ hoàn thiện đơn ${bk.code}`}
                                        className="h-2 rounded-full bg-surface-muted overflow-hidden"
                                      >
                                        <div
                                          className="h-full rounded-full bg-moss transition-[width] duration-300"
                                          style={{ width: `${pct}%` }}
                                        />
                                      </div>
                                    </div>

                                    {bk.craftNote && (
                                      <p className="text-xs text-ink-muted bg-canvas border border-border-warm rounded-xl px-3 py-2">
                                        Ghi chú: {bk.craftNote}
                                      </p>
                                    )}
                                  </Card>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })()
                  )}
                </div>
              </>
            ) : (
              <>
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
              </>
            )}
          </section>
        )}

        {activeTab === 'reviews' && (
          <section
            role="tabpanel"
            aria-labelledby="village-tab-reviews"
            className="space-y-6 tab-enter"
          >
            {/* Summary Header */}
            <Card tone="cream" className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="font-display font-bold text-2xl text-ink">
                    Đánh giá xác thực ({providerReviews.length})
                  </h2>
                  <p className="mt-1 text-xs sm:text-sm text-ink-muted">
                    Chỉ du khách đã check-in thực tế tại xưởng mới có thể gửi đánh giá.
                  </p>
                </div>
                {providerReviews.length === 0 && (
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
                )}
              </div>
              {providerReviews.length > 0 && (
                <div className="pt-3 border-t border-border-warm">
                  <LucianRatingSummary ratings={providerReviews.map((r) => r.rating)} />
                </div>
              )}
            </Card>

            {providerReviews.length === 0 ? (
              <EmptyState
                icon={<Star className="w-6 h-6" />}
                title="Chưa có đánh giá công khai"
                description={
                  isProviderRole
                    ? 'Khi du khách hoàn tất check-in thực tế và gửi nhận xét, đánh giá sẽ hiển thị tại đây.'
                    : 'Hãy trở thành một trong những du khách đầu tiên trải nghiệm và chia sẻ cảm nhận về xưởng.'
                }
                action={
                  !isProviderRole ? (
                    <Button variant="primary" onClick={() => setActiveTab('experiences')}>
                      Đặt trải nghiệm ngay
                    </Button>
                  ) : undefined
                }
              />
            ) : (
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
            )}
          </section>
        )}
      </div>
    </div>
  );
}
