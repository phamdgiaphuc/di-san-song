import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  Clock,
  MapPin,
  QrCode,
  ShieldCheck,
  Sparkles,
  Stamp,
  Users,
} from 'lucide-react';
import { aiReviewSummary, type ReviewSummaryResult } from '../../api/client';
import { useApp } from '../../context/AppContext';
import { formatDuration, formatVND } from '../../utils/business';
import { CraftGlyph, CraftImage, HeritageStampSeal } from '../HeritageVisuals';
import {
  Button,
  Card,
  HorizontalScrollArea,
  ScrollableArea,
  StarRating,
  StatusBadge,
} from '../ui/DesignSystem';
import type { Provider, Review, Tour } from '../../types/domain';

type InfoTab = 'intro' | 'schedule' | 'reviews' | 'faq';

interface TourInfoColumnProps {
  tour: Tour;
  provider: Provider;
  onNavigate: (to: string) => void;
  avgRating: string;
  tourReviews: Review[];
  onScrollToBooking?: () => void;
}

export function TourInfoColumn({
  tour,
  provider,
  onNavigate,
  avgRating,
  tourReviews,
  onScrollToBooking,
}: TourInfoColumnProps) {
  const { aiStatus } = useApp();
  const [activeTab, setActiveTab] = useState<InfoTab>('intro');
  const [reviewSummary, setReviewSummary] = useState<ReviewSummaryResult | null>(null);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    let active = true;
    if (!aiStatus.enabled || tourReviews.length < 3) {
      setReviewSummary(null);
      return;
    }
    aiReviewSummary(tour.id)
      .then((res) => {
        if (active && res.available && res.summary) setReviewSummary(res);
      })
      .catch(() => {
        if (active) setReviewSummary(null);
      });
    return () => {
      active = false;
    };
  }, [aiStatus.enabled, tour.id, tourReviews.length]);

  const numericRating = avgRating ? Number(avgRating) : null;

  const tabs: Array<{ id: InfoTab; label: string; count?: number }> = [
    { id: 'intro', label: 'Giới thiệu' },
    { id: 'schedule', label: 'Lịch trình' },
    { id: 'reviews', label: 'Đánh giá', count: tourReviews.length },
    { id: 'faq', label: 'Lưu ý / FAQ' },
  ];

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = tabs.length - 1;
    if (nextIdx === null) return;
    e.preventDefault();
    const nextTab = tabs[nextIdx];
    setActiveTab(nextTab.id);
    tabRefs.current[nextIdx]?.focus();
  };

  // Derived honest experience flow built from real tour fields
  const scheduleSteps = [
    {
      step: '01',
      title: 'Đón tiếp & Check-in bằng vé QR ES256',
      detail: `Có mặt tại ${provider.address} trước giờ bắt đầu khoảng 10 phút. Nghệ nhân quét mã QR dùng 1 lần trên mục Hành trình để đón khách.`,
    },
    {
      step: '02',
      title: `Tìm hiểu lịch sử & kỹ thuật nghề ${tour.craft}`,
      detail: `${provider.artisanName} giới thiệu nguyên liệu truyền thống, dụng cụ chế tác và quy trình tại xưởng ${provider.name}.`,
    },
    {
      step: '03',
      title: 'Thực hành trực tiếp tại xưởng',
      detail:
        tour.highlights.length > 0
          ? tour.highlights.join(' · ')
          : `Trực tiếp thực hành theo hướng dẫn của nghệ nhân trong tổng thời lượng ${formatDuration(tour.durationMinutes)}.`,
    },
    {
      step: '04',
      title: 'Hoàn tất & đóng ấn Hộ chiếu Di sản',
      detail:
        'Kết thúc buổi trải nghiệm, bạn nhận con dấu định danh của làng nghề vào Hộ chiếu Di sản (nếu có sản phẩm cần nung/sơn, tiến độ giao sẽ hiển thị trong Hành trình).',
    },
  ];

  const faqs = [
    {
      q: 'Làm thế nào để đổi lịch hoặc hủy đơn đã đặt?',
      a: 'Bạn có thể hủy hoặc đổi khung giờ trực tiếp trong trang Hành trình. Hủy trước ≥ 48 giờ được hoàn 100%, từ 24 đến dưới 48 giờ hoàn 50%, và dưới 24 giờ hỗ trợ đổi suất 1 lần.',
    },
    {
      q: 'Thời gian giữ chỗ 15 phút hoạt động như thế nào?',
      a: 'Sau khi gửi yêu cầu đặt suất, chỗ ngồi được khóa tạm thời trong 15 phút để bạn hoàn tất thanh toán. Nếu quá thời gian chưa thanh toán, chỗ sẽ tự động mở lại cho du khách khác.',
    },
    {
      q: 'Cần mang theo gì khi đến xưởng thực hành?',
      a: 'Nguyên liệu và dụng cụ cơ bản đã được xưởng chuẩn bị sẵn. Bạn chỉ cần mang điện thoại có mã QR check-in ES256 và trang phục thoải mái dễ vận động.',
    },
    {
      q: 'Tôi có nhận được dấu Hộ chiếu Di sản không?',
      a: `Có. Sau khi nghệ nhân xác nhận check-in và hoàn tất buổi học tại ${provider.name}, ấn triện "${provider.stampTitle}" sẽ được ghi nhận vào Hộ chiếu Di sản để mở khóa ưu đãi DISAN10 / DISAN15.`,
    },
  ];

  return (
    <div className="lg:col-span-7 space-y-6">
      {/* Framed Hero Image */}
      <div className="relative rounded-3xl overflow-hidden border border-border-warm bg-parchment aspect-[16/10] shadow-[var(--shadow-card)]">
        <CraftImage
          src={tour.imageUrl}
          alt={tour.title}
          craft={tour.craft}
          priority
          className="w-full h-full object-cover"
        />
        <div
          className="hidden sm:block absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/65 to-transparent pointer-events-none"
          aria-hidden="true"
        />
        <div className="absolute top-3 left-3 sm:top-4 sm:left-4 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface/95 backdrop-blur-xs text-xs font-semibold text-moss border border-moss-border/70 shadow-xs">
            <CraftGlyph craft={tour.craft} className="w-3.5 h-3.5" />
            <span>Nghề {tour.craft}</span>
          </span>
        </div>
        {tour.imageUrl && (
          <div className="hidden sm:flex absolute bottom-4 left-4 right-4 flex-wrap items-center justify-between gap-2 text-xs text-white">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/55 backdrop-blur-xs">
              <Clock className="w-3.5 h-3.5 text-[#F0B27A]" aria-hidden="true" />
              <span>Thời lượng {formatDuration(tour.durationMinutes)}</span>
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/55 backdrop-blur-xs">
              <Users className="w-3.5 h-3.5 text-[#F0B27A]" aria-hidden="true" />
              <span>Tối đa {tour.maxCapacity} khách / buổi</span>
            </span>
          </div>
        )}
      </div>

      {/* Title, StarRating & Metadata */}
      <div>
        <h1 className="font-display font-bold text-3xl sm:text-4xl text-ink leading-tight text-balance">
          {tour.title}
        </h1>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-ink-muted">
          <span className="inline-flex items-center gap-1.5">
            <MapPin className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
            <span>{provider.address}</span>
          </span>
          <span
            className={`inline-flex items-center gap-1.5 ${tour.imageUrl ? 'sm:hidden' : ''}`}
          >
            <Clock className="w-4 h-4 text-moss shrink-0" aria-hidden="true" />
            <span>{formatDuration(tour.durationMinutes)}</span>
          </span>
          <span
            className={`inline-flex items-center gap-1.5 ${tour.imageUrl ? 'sm:hidden' : ''}`}
          >
            <Users className="w-4 h-4 text-moss shrink-0" aria-hidden="true" />
            <span>Tối đa {tour.maxCapacity} khách</span>
          </span>
          {numericRating !== null ? (
            <button
              type="button"
              onClick={() => setActiveTab('reviews')}
              className="inline-flex items-center gap-1.5 hover:opacity-80 cursor-pointer"
            >
              <StarRating rating={numericRating} count={tourReviews.length} size="md" />
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-accent font-medium text-xs">
              <Stamp className="w-4 h-4" aria-hidden="true" />
              <span>Cấp 1 ấn triện Hộ chiếu Di sản</span>
            </span>
          )}
        </div>

        {/* Mobile/Tablet Quick Price & Scroll-to-Booking CTA */}
        <div className="mt-4 lg:hidden rounded-2xl border border-border-warm bg-surface p-4 flex items-center justify-between gap-3 shadow-[var(--shadow-soft)]">
          <div>
            <p className="text-[11px] font-semibold text-ink-muted">Học phí trọn gói</p>
            <p className="font-display font-bold text-xl text-accent tabular-nums leading-tight">
              {formatVND(tour.pricePerPerson)}
              <span className="text-xs font-sans font-normal text-ink-muted"> / khách</span>
            </p>
          </div>
          {onScrollToBooking && (
            <Button
              variant="primary"
              size="sm"
              rightIcon={<ArrowDown className="w-4 h-4" aria-hidden="true" />}
              onClick={onScrollToBooking}
            >
              Đặt ngay
            </Button>
          )}
        </div>
      </div>

      {/* Clean Underline Tabs */}
      <div className="border-b border-border-warm">
        <HorizontalScrollArea
          role="tablist"
          ariaLabel="Thông tin chi tiết trải nghiệm"
          tone="canvas"
          variant="strip"
          wheelToHorizontal
          contentClassName="flex items-center gap-1 sm:gap-2 -mb-px"
        >
          {tabs.map((tab, idx) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[idx] = el;
                }}
                id={`tour-info-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls={`tour-info-panel-${tab.id}`}
                tabIndex={active ? 0 : -1}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                onClick={() => setActiveTab(tab.id)}
                className={`relative px-2.5 sm:px-4 py-3 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer inline-flex items-center gap-1 sm:gap-1.5 ${
                  active
                    ? 'border-accent text-accent'
                    : 'border-transparent text-ink-muted hover:text-ink hover:border-border-strong'
                }`}
              >
                <span>{tab.label}</span>
                {typeof tab.count === 'number' && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full font-mono text-[10px] tabular-nums ${
                      active ? 'bg-accent-soft text-accent' : 'bg-surface-muted text-ink-muted'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </HorizontalScrollArea>
      </div>

      {/* Tab Content */}
      <div
        key={activeTab}
        id={`tour-info-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`tour-info-tab-${activeTab}`}
        tabIndex={0}
        className="tab-enter space-y-6"
      >
        {activeTab === 'intro' && (
          <>
            <div className="text-sm sm:text-base text-ink-body leading-relaxed whitespace-pre-line">
              {tour.description}
            </div>

            {tour.highlights.length > 0 && (
              <Card tone="default" padding="md">
                <h2 className="font-display font-bold text-xl text-ink mb-4">
                  Điểm nổi bật trong buổi học
                </h2>
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm text-ink-body">
                  {tour.highlights.map((h) => (
                    <li
                      key={h}
                      className="flex items-start gap-2.5 p-3 rounded-xl bg-canvas border border-border-warm/70"
                    >
                      <CheckCircle2
                        className="w-4 h-4 text-moss shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <span className="leading-snug">{h}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}

            {/* Host Artisan Monograph Card */}
            <a
              href={`/providers/${provider.id}`}
              onClick={(e) => {
                e.preventDefault();
                onNavigate(`/providers/${provider.id}`);
              }}
              className="group rounded-2xl border border-border-warm bg-surface hover:border-accent p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-[var(--shadow-soft)] transition-colors"
            >
              <div className="flex items-center gap-4 min-w-0">
                <HeritageStampSeal
                  title={provider.stampTitle}
                  location={provider.stampLocation}
                  size="sm"
                />
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-moss">
                    Xưởng đón tiếp &amp; hướng dẫn
                  </p>
                  <h2 className="mt-0.5 font-display font-bold text-xl text-ink group-hover:text-accent transition-colors truncate">
                    {provider.name}
                  </h2>
                  <p className="text-xs font-medium text-ink-body mt-0.5">
                    {provider.artisanName} · {provider.address}
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-accent shrink-0">
                <span>Xem hồ sơ xưởng</span>
                <ArrowUpRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </span>
            </a>

            {/* Optional Add-ons Overview */}
            {tour.addons && tour.addons.length > 0 && (
              <Card tone="cream" padding="md">
                <h2 className="font-display font-bold text-lg text-ink inline-flex items-center gap-2 mb-3">
                  <Sparkles className="w-4 h-4 text-accent" aria-hidden="true" />
                  Dịch vụ chế tác đi kèm (tùy chọn khi đặt)
                </h2>
                <ul className="divide-y divide-border-warm max-h-64 overflow-y-auto heritage-scroll pr-1">
                  {tour.addons.map((addon) => (
                    <li
                      key={addon.id}
                      className="py-2.5 flex items-start justify-between gap-3 text-sm"
                    >
                      <div>
                        <p className="font-semibold text-ink">{addon.name}</p>
                        {addon.description && (
                          <p className="text-xs text-ink-muted mt-0.5">{addon.description}</p>
                        )}
                      </div>
                      <span className="font-mono font-semibold text-accent shrink-0 tabular-nums">
                        +{formatVND(addon.price)}
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </>
        )}

        {activeTab === 'schedule' && (
          <div className="space-y-4">
            <p className="text-sm text-ink-muted leading-relaxed">
              Khung trình tự tham khảo cho buổi học{' '}
              <strong className="text-ink">{formatDuration(tour.durationMinutes)}</strong> tại{' '}
              <strong className="text-ink">{provider.name}</strong>. Vui lòng chọn ngày và giờ cụ
              thể ở khung đặt chỗ.
            </p>
            <ol className="space-y-3">
              {scheduleSteps.map((item) => (
                <li
                  key={item.step}
                  className="rounded-2xl border border-border-warm bg-surface p-5 flex items-start gap-4 shadow-[var(--shadow-soft)]"
                >
                  <span className="w-10 h-10 rounded-xl bg-accent-soft text-accent font-mono font-bold text-sm flex items-center justify-center shrink-0 tabular-nums">
                    {item.step}
                  </span>
                  <div className="min-w-0">
                    <h3 className="font-display font-bold text-base sm:text-lg text-ink">
                      {item.title}
                    </h3>
                    <p className="mt-1 text-sm text-ink-body leading-relaxed">{item.detail}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        )}

        {activeTab === 'reviews' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display font-bold text-2xl text-ink">
                Cảm nhận từ du khách ({tourReviews.length})
              </h2>
              {numericRating !== null && (
                <StatusBadge tone="gold">
                  <StarRating rating={numericRating} count={tourReviews.length} size="sm" />
                </StatusBadge>
              )}
            </div>

            {/* AI Review Summary (preserved when aiStatus.enabled && >= 3 reviews) */}
            {reviewSummary && reviewSummary.summary && (
              <div className="rounded-2xl border border-accent-border bg-accent-soft/45 p-4 space-y-2.5">
                <p className="inline-flex items-center gap-1.5 text-xs font-bold text-accent">
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Tóm tắt đánh giá bằng AI ({reviewSummary.review_count} đánh giá)</span>
                </p>
                <p className="text-xs sm:text-sm text-ink-body leading-relaxed">
                  {reviewSummary.summary}
                </p>
                {reviewSummary.pros.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {reviewSummary.pros.map((pro, i) => (
                      <span
                        key={i}
                        className="px-2.5 py-1 rounded-full bg-surface border border-border-warm text-[11px] font-medium text-ink"
                      >
                        + {pro}
                      </span>
                    ))}
                  </div>
                )}
                {reviewSummary.notes.length > 0 && (
                  <p className="text-[11px] text-ink-muted">
                    Lưu ý: {reviewSummary.notes.join(' · ')}
                  </p>
                )}
              </div>
            )}

            {tourReviews.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border bg-surface p-8 text-center text-sm text-ink-muted">
                Chưa có đánh giá nào. Hãy là du khách đầu tiên trải nghiệm và để lại dấu ấn tại
                xưởng!
              </div>
            ) : (
              <ScrollableArea
                maxHeightClass="max-h-[540px]"
                tone="canvas"
                ariaLabel="Danh sách đánh giá từ du khách"
                contentClassName="space-y-4"
              >
                {tourReviews.map((rev) => (
                  <article
                    key={rev.id}
                    className="rounded-2xl border border-border-warm bg-surface p-5 shadow-[var(--shadow-soft)]"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-9 h-9 rounded-full bg-moss-soft text-moss font-bold text-xs flex items-center justify-center shrink-0"
                          aria-hidden="true"
                        >
                          {rev.visitorName.trim().charAt(0).toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <p className="font-semibold text-sm text-ink truncate">
                            {rev.visitorName}
                          </p>
                          <p className="text-[11px] text-ink-muted">
                            {new Date(rev.createdAt).toLocaleDateString('vi-VN')} · Đã check-in tại
                            xưởng
                          </p>
                        </div>
                      </div>
                      <StarRating rating={rev.rating} size="sm" />
                    </div>

                    <p className="mt-3 text-sm text-ink-body leading-relaxed">{rev.comment}</p>

                    {rev.providerReply && (
                      <div className="mt-3.5 pl-3.5 border-l-2 border-moss bg-cream/70 rounded-r-xl py-2.5 pr-3 text-xs text-ink-body">
                        <span className="font-bold text-moss block mb-0.5">
                          Phản hồi từ {provider.name}:
                        </span>
                        {rev.providerReply}
                      </div>
                    )}
                  </article>
                ))}
              </ScrollableArea>
            )}
          </div>
        )}

        {activeTab === 'faq' && (
          <div className="space-y-5">
            {/* Refund Policy Cards */}
            <Card tone="cream" padding="md" className="space-y-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-moss" aria-hidden="true" />
                <h2 className="font-display font-bold text-lg text-ink">
                  Chính sách hoàn hủy minh bạch
                </h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3.5 rounded-xl bg-surface border border-border-warm">
                  <p className="font-bold text-success-strong">Trước ≥ 48 giờ</p>
                  <p className="mt-1 text-ink-muted leading-relaxed">
                    Hoàn tiền 100% hoặc đổi khung giờ miễn phí.
                  </p>
                </div>
                <div className="p-3.5 rounded-xl bg-surface border border-border-warm">
                  <p className="font-bold text-warning-strong">Từ 24 – dưới 48 giờ</p>
                  <p className="mt-1 text-ink-muted leading-relaxed">
                    Hủy hoàn 50% học phí hoặc đổi suất miễn phí.
                  </p>
                </div>
                <div className="p-3.5 rounded-xl bg-surface border border-border-warm">
                  <p className="font-bold text-ink">Dưới 24 giờ</p>
                  <p className="mt-1 text-ink-muted leading-relaxed">
                    Không hoàn tiền (0%) khi hủy — kể cả đơn mới đặt sát giờ (&lt;24h); hỗ trợ đổi
                    suất 1 lần.
                  </p>
                </div>
              </div>
            </Card>

            {/* ES256 Verification Notice */}
            <div className="rounded-2xl border border-moss-border/70 bg-moss-soft/50 p-4 flex items-start gap-3 text-xs sm:text-sm text-ink-body">
              <QrCode className="w-5 h-5 text-moss shrink-0 mt-0.5" aria-hidden="true" />
              <p className="leading-relaxed">
                Vé điện tử sử dụng chữ ký số <strong className="font-mono text-ink">ES256</strong>{' '}
                và chỉ quét hợp lệ 1 lần duy nhất tại xưởng nhằm bảo vệ quyền lợi du khách.
              </p>
            </div>

            {/* FAQ Accordion */}
            <div className="space-y-2.5">
              {faqs.map((faq, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div
                    key={faq.q}
                    className="rounded-2xl border border-border-warm bg-surface overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                      aria-expanded={isOpen}
                      className="w-full px-5 py-4 text-left flex items-center justify-between gap-3 cursor-pointer hover:bg-cream/50 transition-colors"
                    >
                      <span className="font-semibold text-sm text-ink">{faq.q}</span>
                      <ChevronDown
                        className={`w-4 h-4 text-ink-muted shrink-0 transition-transform ${
                          isOpen ? 'rotate-180 text-accent' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                    {isOpen && (
                      <div className="px-5 pb-4 text-xs sm:text-sm text-ink-body leading-relaxed border-t border-border-warm/60 pt-3">
                        {faq.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
