import React, { useState } from 'react';
import {
  ArrowRight,
  Award,
  CheckCircle2,
  Compass,
  MapPin,
  QrCode,
  Search,
  ShieldCheck,
  Sparkles,
  Stamp,
  Star,
  Store,
  Ticket,
  Timer,
  User as UserIcon,
  Wallet,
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
import heroPotteryJpg from '../assets/images/hero_pottery_wheel_1796378784366.jpg';
import heroPotteryWebp from '../assets/images/hero_pottery_wheel_1796378784366.webp';

const PODIUM_STYLES = [
  {
    badge: 'bg-gold-soft text-gold border border-gold-border',
    ring: 'border-gold-border/80',
    label: 'Quán quân Tuần #1',
  },
  {
    badge: 'bg-neutral-soft text-ink border border-border',
    ring: 'border-border-warm',
    label: 'Á quân Tuần #2',
  },
  {
    badge: 'bg-accent-soft text-accent border border-accent-border',
    ring: 'border-border-warm',
    label: 'Hạng #3 Tuần này',
  },
];

function SectionHeading({
  eyebrow,
  title,
  subtitle,
  action,
}: {
  eyebrow: string;
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 mb-8 sm:mb-10">
      <div className="max-w-2xl">
        <p className="text-xs font-bold tracking-[0.15em] text-accent uppercase">
          {eyebrow}
        </p>
        <h2 className="mt-2 font-display font-bold text-2xl sm:text-3xl lg:text-[34px] text-ink leading-tight text-balance">
          {title}
        </h2>
        {subtitle && (
          <p className="mt-2 text-sm sm:text-base text-ink-muted leading-relaxed">
            {subtitle}
          </p>
        )}
      </div>
      {action}
    </div>
  );
}

export function HomePage({ onNavigate }: { onNavigate: (to: string) => void }) {
  const { data, currentUser, loading } = useApp();
  const [searchQuery, setSearchQuery] = useState('');

  const publishedTours = data.tours.filter((t) => t.isActive && t.status === 'published');
  const activeTours = publishedTours.slice(0, 6);
  const leaderboard = data.leaderboard.slice(0, 3);
  const countByCraft = (craft: string) => publishedTours.filter((t) => t.craft === craft).length;
  const isInitialLoading = loading && data.providers.length === 0;

  const stats = [
    {
      icon: Compass,
      value: isInitialLoading ? '—' : publishedTours.length,
      label: 'Trải nghiệm đang mở',
      sub: 'Đặt trực tiếp với xưởng',
    },
    {
      icon: Store,
      value: isInitialLoading ? '—' : data.providers.length,
      label: 'Làng nghề đã xác minh',
      sub: 'Kiểm duyệt bởi Hội đồng',
    },
    {
      icon: Sparkles,
      value: CRAFT_CATEGORIES.length,
      label: 'Di sản nghề thủ công',
      sub: 'Trải dài Bắc · Trung · Nam',
    },
    {
      icon: Timer,
      value: '15 phút',
      label: 'Giữ chỗ nguyên tử',
      sub: 'Không lo trùng hay hết suất',
    },
  ];

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    onNavigate(q ? `/tours?q=${encodeURIComponent(q)}` : '/tours');
  };

  return (
    <div>
      {/* Editorial Hero Spread */}
      <section className="relative overflow-hidden border-b border-border-warm">
        <div
          className="absolute inset-0 lattice opacity-65 [mask-image:radial-gradient(ellipse_at_top_right,black,transparent_72%)] pointer-events-none"
          aria-hidden="true"
        />
        <div className="relative max-w-6xl mx-auto px-4 sm:px-6 pt-10 pb-16 lg:pt-18 lg:pb-24 grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-14 items-center">
          {/* Left Editorial Column */}
          <div className="lg:col-span-6">
            <span className="eyebrow-pill">
              <span className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse" aria-hidden="true" />
              Ấn bản Di sản · {CRAFT_CATEGORIES.length} Nghề Thủ Công Việt Nam
            </span>

            <h1 className="mt-6 font-display font-bold text-4xl sm:text-5xl lg:text-[56px] text-ink leading-[1.1] tracking-tight text-balance">
              Chạm tay vào đất &amp; lụa,{' '}
              <span className="italic font-semibold text-accent">
                mang về một ấn triện.
              </span>
            </h1>

            <p className="mt-5 text-base sm:text-lg text-ink-body leading-relaxed max-w-xl">
              Đặt suất học nghề trực tiếp cùng nghệ nhân bản địa, giữ chỗ miễn phí 15 phút,
              check-in bằng mã QR ký số ES256 và sưu tầm dấu mộc trong{' '}
              <strong className="font-semibold text-ink">Hộ chiếu Di sản</strong>.
            </p>

            {/* Elevated Search Studio Bar */}
            <form
              onSubmit={handleSearch}
              role="search"
              className="mt-8 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 max-w-xl p-2 rounded-2xl bg-surface border border-border shadow-[var(--shadow-card)] focus-within:border-accent transition-all"
            >
              <div className="relative flex-1 flex items-center">
                <Search
                  className="w-4 h-4 text-accent ml-3.5 shrink-0 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  aria-label="Tìm trải nghiệm làng nghề"
                  placeholder="Tìm Bát Tràng, dệt lụa Vạn Phúc, nón lá..."
                  className="w-full h-11 pl-3 pr-2 bg-transparent text-sm text-ink placeholder:text-ink-muted outline-none border-0 shadow-none focus:shadow-none focus:border-0"
                />
              </div>
              <button
                type="submit"
                className="h-11 px-6 rounded-xl bg-accent hover:bg-accent-hover text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-xs transition-all duration-200 active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Khám phá</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </form>

            {/* Curated Craft Quick Chips */}
            <div className="mt-5 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
              <span className="font-semibold text-ink mr-1">Nghề nổi bật:</span>
              {['Gốm', 'Dệt', 'Nón lá', 'Tò he'].map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => onNavigate(`/tours?craft=${encodeURIComponent(c)}`)}
                  className="inline-flex items-center gap-1.5 min-h-9 px-3.5 py-1.5 rounded-full border border-border bg-surface hover:border-accent hover:bg-accent-soft hover:text-accent font-medium transition-colors cursor-pointer"
                >
                  <CraftGlyph craft={c} className="w-3.5 h-3.5 text-accent" />
                  <span>{c}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Right Framed Artwork & Tactile Overlays */}
          <div className="lg:col-span-6 relative">
            <div
              className="absolute -top-3 -right-3 sm:-top-5 sm:-right-5 w-full h-full rounded-[28px] bg-accent-soft/80 border border-accent-border/50 hidden sm:block"
              aria-hidden="true"
            />
            <div className="relative rounded-[26px] overflow-hidden border border-border-warm bg-parchment aspect-[4/3] shadow-[var(--shadow-float)]">
              <CraftImage
                src={heroPotteryJpg}
                webpSrc={heroPotteryWebp}
                alt="Nghệ nhân và du khách cùng chuốt gốm trên bàn xoay tại làng nghề Bát Tràng"
                craft="Gốm"
                priority
                className="w-full h-full object-cover"
              />
              <div
                className="absolute inset-0 ring-1 ring-inset ring-white/15 pointer-events-none"
                aria-hidden="true"
              />
              <div
                className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/70 via-black/25 to-transparent"
                aria-hidden="true"
              />
              <div className="absolute bottom-4 left-5 right-5 sm:right-56 text-white">
                <p className="text-[11px] font-mono uppercase tracking-widest text-[#F0B27A]">
                  Xưởng thực hành thủ công
                </p>
                <p className="font-display font-semibold text-base sm:text-lg leading-snug mt-0.5">
                  Bàn xoay gốm vuốt tay Bát Tràng · Gia Lâm, Hà Nội
                </p>
              </div>
            </div>

            {/* Hand-Pressed Vermilion Heritage Seal */}
            <div className="hidden sm:block absolute -top-6 -left-6 seal-animate">
              <HeritageStampSeal title="Bát Tràng" location="Hà Nội" size="md" tilted />
            </div>

            {/* Floating ES256 Ticket Verification Card */}
            <div className="hidden sm:flex absolute -bottom-5 right-4 items-center gap-3 px-4 py-3 rounded-2xl bg-surface border border-border-warm shadow-[var(--shadow-lift)]">
              <span
                className="w-10 h-10 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0"
                aria-hidden="true"
              >
                <QrCode className="w-5 h-5" />
              </span>
              <div className="leading-tight">
                <span className="inline-flex items-center gap-1 text-xs font-bold text-ink">
                  Vé QR Check-in ES256
                  <CheckCircle2 className="w-3.5 h-3.5 text-success" aria-hidden="true" />
                </span>
                <span className="block text-[11px] text-ink-muted mt-0.5">
                  Ký số bất đối xứng · Quét 1 lần tại xưởng
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Metrics Ledger */}
      <section className="border-b border-border-warm bg-surface/80">
        <dl className="max-w-6xl mx-auto px-4 sm:px-6 py-7 grid grid-cols-2 lg:grid-cols-4 gap-6 stagger">
          {stats.map((s) => {
            const Icon = s.icon;
            return (
              <div
                key={s.label}
                className="flex items-start gap-3.5 lg:px-5 lg:first:pl-0 lg:border-l lg:first:border-l-0 border-border-warm"
              >
                <span className="w-10 h-10 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0 mt-0.5">
                  <Icon className="w-5 h-5" aria-hidden="true" />
                </span>
                <div>
                  <dt className="sr-only">{s.label}</dt>
                  <dd className="font-display font-bold text-2xl sm:text-3xl text-ink tabular-nums leading-none">
                    {s.value}
                  </dd>
                  <p className="mt-1.5 text-xs sm:text-sm font-semibold text-ink">
                    {s.label}
                  </p>
                  <p className="text-[11px] text-ink-muted mt-0.5">{s.sub}</p>
                </div>
              </div>
            );
          })}
        </dl>
      </section>

      {/* Featured Experiences */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-16 border-b border-border-warm">
        <SectionHeading
          eyebrow="Đang mở lịch đón khách"
          title="Trải nghiệm thủ công tiêu biểu"
          subtitle="Mỗi buổi học được dẫn dắt trực tiếp bởi nghệ nhân tại xưởng, giới hạn sĩ số để đảm bảo chất lượng hướng dẫn."
          action={
            <a
              href="/tours"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/tours');
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-border bg-surface hover:border-accent text-sm font-semibold text-accent transition-colors group"
            >
              <span>Xem tất cả trải nghiệm</span>
              <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
            </a>
          }
        />

        {loading && activeTours.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div
                key={idx}
                className="rounded-2xl border border-border-warm bg-surface overflow-hidden shadow-[var(--shadow-soft)]"
              >
                <div className="aspect-[4/3] w-full bg-surface-muted animate-pulse" />
                <div className="p-5 space-y-3">
                  <div className="h-3.5 w-1/3 rounded bg-surface-muted animate-pulse" />
                  <div className="h-5 w-4/5 rounded bg-surface-muted animate-pulse" />
                  <div className="h-3.5 w-2/3 rounded bg-surface-muted/80 animate-pulse" />
                  <div className="pt-4 border-t border-dashed border-border-warm flex justify-between items-center">
                    <div className="h-6 w-24 rounded bg-surface-muted animate-pulse" />
                    <div className="h-6 w-20 rounded-full bg-surface-muted animate-pulse" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : activeTours.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-surface px-6 py-14 text-center">
            <p className="font-display font-semibold text-lg text-ink">
              Chưa có trải nghiệm nào đang mở lịch
            </p>
            <p className="mt-1.5 text-sm text-ink-muted">
              Các làng nghề sẽ cập nhật suất học mới tại đây trong thời gian sớm nhất.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 stagger">
            {activeTours.map((tour) => (
              <TourCard
                key={tour.id}
                tour={tour}
                provider={data.providers.find((p) => p.id === tour.providerId)}
                reviews={data.reviews}
                slots={data.slots}
                onNavigate={onNavigate}
              />
            ))}
          </div>
        )}
      </section>

      {/* 12 Craft Villages Interactive Directory */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-16 border-b border-border-warm">
        <SectionHeading
          eyebrow="Bản đồ di sản sống"
          title="12 nghề thủ công truyền thống"
          subtitle="Chọn một chất liệu truyền thống bạn muốn tự tay chế tác để lọc ngay các xưởng đang mở suất."
        />
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
          {CRAFT_CATEGORIES.map((craft) => {
            const n = countByCraft(craft);
            return (
              <button
                key={craft}
                type="button"
                onClick={() => onNavigate(`/tours?craft=${encodeURIComponent(craft)}`)}
                className="group text-left rounded-2xl border border-border-warm bg-surface hover:border-accent hover:shadow-[var(--shadow-card)] p-4 transition-all duration-200 hover:-translate-y-0.5 cursor-pointer flex flex-col justify-between gap-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors ${
                      n > 0
                        ? 'bg-accent-soft text-accent group-hover:bg-accent group-hover:text-white'
                        : 'bg-surface-muted text-ink-muted group-hover:text-accent'
                    }`}
                  >
                    <CraftGlyph craft={craft} className="w-4 h-4" />
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums ${
                      n > 0
                        ? 'bg-success-soft text-success-strong'
                        : 'bg-neutral-soft text-ink-muted'
                    }`}
                  >
                    {n > 0 ? `${n} tour` : 'Sắp mở'}
                  </span>
                </div>
                <div>
                  <p className="font-display font-bold text-base text-ink group-hover:text-accent transition-colors">
                    {craft}
                  </p>
                  <p className="text-xs text-ink-muted mt-0.5 line-clamp-1">
                    {SUBTITLE_BY_CRAFT[craft] || 'Làng nghề Việt Nam'}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 4-Step Operational & Cultural Flow */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-16 border-b border-border-warm">
        <SectionHeading
          eyebrow="Quy trình khép kín"
          title="Từ lúc giữ chỗ đến khi đóng ấn Hộ chiếu"
          subtitle="Thiết kế minh bạch, bảo vệ quyền lợi cả du khách lẫn nghệ nhân làng nghề ở từng bước."
        />
        <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {[
            {
              icon: Ticket,
              badge: 'Nguyên tử · 15p',
              title: 'Chọn suất & giữ chỗ',
              desc: 'Khóa chỗ tức thì trong 15 phút để bạn yên tâm thanh toán. Hết hạn chưa thanh toán, chỗ tự nhả về xưởng.',
            },
            {
              icon: Wallet,
              badge: 'HMAC-SHA256',
              title: 'Thanh toán xác thực',
              desc: 'Cổng thanh toán đối soát tự động bằng chữ ký số, phát hành ngay vé điện tử kèm chính sách hoàn hủy rõ ràng.',
            },
            {
              icon: ShieldCheck,
              badge: 'ECDSA P-256',
              title: 'Check-in QR tại xưởng',
              desc: 'Nghệ nhân quét mã QR ES256 dùng duy nhất 1 lần để đón khách và kích hoạt theo dõi thành phẩm nung/sơn.',
            },
            {
              icon: Stamp,
              badge: 'DISAN10 · DISAN15',
              title: 'Nhận ấn triện Di sản',
              desc: 'Hoàn tất buổi học để nhận con dấu định danh vào Hộ chiếu Di sản và mở khóa ưu đãi tới 15%.',
            },
          ].map((item, i) => {
            const Icon = item.icon;
            return (
              <li
                key={item.title}
                className="relative rounded-2xl bg-surface border border-border-warm p-6 shadow-[var(--shadow-soft)] flex flex-col"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="w-11 h-11 rounded-xl bg-accent-soft text-accent flex items-center justify-center"
                    aria-hidden="true"
                  >
                    <Icon className="w-5 h-5" />
                  </span>
                  <span
                    className="font-display font-extrabold text-3xl text-border tabular-nums select-none"
                    aria-hidden="true"
                  >
                    0{i + 1}
                  </span>
                </div>
                <span className="mt-4 inline-flex w-fit px-2 py-0.5 rounded-md bg-surface-muted font-mono text-[10px] font-semibold text-ink-muted">
                  {item.badge}
                </span>
                <h3 className="mt-2.5 font-display font-bold text-lg text-ink">
                  <span className="sr-only">Bước {i + 1}: </span>
                  {item.title}
                </h3>
                <p className="mt-2 text-sm text-ink-muted leading-relaxed">{item.desc}</p>
              </li>
            );
          })}
        </ol>
      </section>

      {/* Weekly Leaderboard Podium */}
      {leaderboard.length > 0 && (
        <section className="max-w-6xl mx-auto px-4 sm:px-6 py-16">
          <SectionHeading
            eyebrow="Bảng vàng tuần này"
            title="Làng nghề được yêu thích nhất"
            subtitle="Xếp hạng minh bạch theo công thức 40% tương tác cộng đồng + 60% chất lượng trải nghiệm thực tế."
            action={
              <a
                href="/leaderboard"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('/leaderboard');
                }}
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:text-accent-hover group"
              >
                <span>Xem toàn bộ bảng xếp hạng</span>
                <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
              </a>
            }
          />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {leaderboard.map((entry, i) => {
              const style = PODIUM_STYLES[i] || PODIUM_STYLES[2];
              return (
                <a
                  key={entry.provider.id}
                  href={`/providers/${entry.provider.id}`}
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate(`/providers/${entry.provider.id}`);
                  }}
                  className={`group rounded-2xl border ${style.ring} bg-surface p-6 shadow-[var(--shadow-soft)] hover:-translate-y-1 hover:shadow-[var(--shadow-lift)] transition-all duration-300 flex flex-col justify-between`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold ${style.badge}`}
                      >
                        {i === 0 && <Award className="w-3.5 h-3.5" aria-hidden="true" />}
                        {style.label}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-surface-muted text-xs font-medium text-ink-muted">
                        {entry.provider.craft}
                      </span>
                    </div>

                    <h3 className="mt-4 font-display font-bold text-xl text-ink group-hover:text-accent transition-colors">
                      {entry.provider.name}
                    </h3>
                    <p className="mt-1 text-xs font-medium text-ink-body">
                      {entry.provider.artisanName}
                    </p>
                    <p className="mt-1.5 text-xs text-ink-muted inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-accent/80 shrink-0" />
                      <span>{entry.provider.address}</span>
                    </p>
                  </div>

                  <div className="mt-5 pt-4 border-t border-dashed border-border-warm flex items-end justify-between gap-2">
                    <div className="text-xs text-ink-muted space-y-0.5">
                      <span className="inline-flex items-center gap-1 font-medium text-ink">
                        <Star className="w-3.5 h-3.5 fill-[#E5A034] text-[#E5A034]" />
                        {entry.avgRating || '5.0'} ({entry.reviewCount} đánh giá)
                      </span>
                      <p className="font-mono text-[11px]">
                        Social {entry.socialScore.toFixed(0)} · Exp {entry.experienceScore.toFixed(0)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] uppercase tracking-wider text-ink-muted font-semibold">
                        Điểm tuần
                      </p>
                      <p className="font-mono font-bold text-2xl text-accent tabular-nums leading-none mt-0.5">
                        {entry.weeklyScore.toFixed(1)}
                      </p>
                    </div>
                  </div>
                </a>
              );
            })}
          </div>
        </section>
      )}

      {/* Role-Separated Account Portals */}
      {!currentUser ? (
        <section className="max-w-6xl mx-auto px-4 sm:px-6 pb-4">
          <SectionHeading
            eyebrow="Cổng tài khoản theo vai trò"
            title="Chọn vai trò để đăng nhập hoặc đăng ký"
            subtitle="Hệ thống tách biệt không gian trải nghiệm cho Du khách (User) và không gian vận hành xưởng cho Nghệ nhân (Provider)."
          />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Customer / User Portal Card */}
            <div className="relative overflow-hidden rounded-3xl bg-surface border border-border-warm p-7 sm:p-9 flex flex-col justify-between gap-7 shadow-[var(--shadow-card)]">
              <div
                className="absolute -right-20 -top-20 w-56 h-56 rounded-full bg-accent/10 blur-3xl pointer-events-none"
                aria-hidden="true"
              />
              <div className="relative">
                <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-accent-soft border border-accent-border text-[11px] font-bold tracking-[0.14em] text-accent uppercase">
                  <UserIcon className="w-3.5 h-3.5" aria-hidden="true" />
                  Dành cho Du khách (User)
                </span>
                <h3 className="mt-4 font-display font-bold text-2xl sm:text-3xl text-ink text-balance leading-tight">
                  Đặt suất học nghề &amp; mở sổ Hộ chiếu Di sản
                </h3>
                <p className="mt-3 text-sm sm:text-base text-ink-muted leading-relaxed">
                  Giữ chỗ nguyên tử 15 phút tại các xưởng thủ công đã xác minh, nhận vé QR ký số
                  ES256, sưu tầm dấu mộc từng làng nghề và mở khóa ưu đãi tới 15%.
                </p>
                <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-xs text-ink-body">
                  <li className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-accent" />
                    <span>Giữ chỗ miễn phí 15 phút</span>
                  </li>
                  <li className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-accent" />
                    <span>Vé QR ký số ES256 định danh</span>
                  </li>
                  <li className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-accent" />
                    <span>Sưu tầm dấu mộc &amp; ưu đãi DISAN10/15</span>
                  </li>
                </ul>
              </div>

              <div className="relative flex flex-col sm:flex-row gap-3">
                <a
                  href="/auth?tab=signup&role=customer"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/auth?tab=signup&role=customer');
                  }}
                  className="inline-flex items-center justify-center gap-2 h-12 px-6 rounded-xl bg-accent hover:bg-accent-hover text-white text-sm font-semibold shadow-sm transition-all whitespace-nowrap"
                >
                  <span>Đăng ký tài khoản Du khách</span>
                  <ArrowRight className="w-4 h-4" />
                </a>
                <a
                  href="/auth?role=customer"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/auth?role=customer');
                  }}
                  className="inline-flex items-center justify-center h-12 px-6 rounded-xl border border-border bg-canvas hover:border-accent hover:text-accent text-ink text-xs sm:text-sm font-medium transition-colors whitespace-nowrap"
                >
                  Đã có tài khoản User? Đăng nhập
                </a>
              </div>
            </div>

            {/* Artisan / Provider Portal Card */}
            <div className="relative overflow-hidden rounded-3xl bg-night border border-white/10 p-7 sm:p-9 flex flex-col justify-between gap-7 shadow-[var(--shadow-lift)]">
              <div className="absolute inset-0 lattice-light opacity-70 pointer-events-none" aria-hidden="true" />
              <div
                className="absolute -right-24 -top-24 w-72 h-72 rounded-full bg-accent/25 blur-3xl pointer-events-none"
                aria-hidden="true"
              />

              <div className="relative">
                <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-bold tracking-[0.14em] text-night-accent uppercase">
                  <Store className="w-3.5 h-3.5" aria-hidden="true" />
                  Dành cho Nghệ nhân &amp; Xưởng thủ công
                </span>
                <h3 className="mt-4 font-display font-bold text-2xl sm:text-3xl text-white text-balance leading-tight">
                  Đưa xưởng nghề truyền thống của bạn đón khách bốn phương
                </h3>
                <p className="mt-3 text-sm sm:text-base text-night-text leading-relaxed">
                  Mở lịch học linh hoạt hoặc lặp định kỳ theo tuần, điểm danh khách bằng camera quét QR,
                  quản lý hàng đợi nung/giao thành phẩm và xuất sao kê đối soát minh bạch.
                </p>
                <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-xs text-night-text">
                  <li className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-night-accent" />
                    <span>Không phí khởi tạo xưởng</span>
                  </li>
                  <li className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-night-accent" />
                    <span>Điểm danh QR 1 chạm tại chỗ</span>
                  </li>
                  <li className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-night-accent" />
                    <span>Sao kê CSV rõ ràng từng đơn</span>
                  </li>
                </ul>
              </div>

              <div className="relative flex flex-col sm:flex-row gap-3">
                <a
                  href="/auth?tab=signup&role=provider"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/auth?tab=signup&role=provider');
                  }}
                  className="inline-flex items-center justify-center gap-2 h-12 px-6 rounded-xl bg-accent hover:bg-accent-hover text-white text-sm font-semibold shadow-md transition-all whitespace-nowrap"
                >
                  <span>Đăng ký đối tác Làng nghề</span>
                  <ArrowRight className="w-4 h-4" />
                </a>
                <a
                  href="/auth?role=provider"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/auth?role=provider');
                  }}
                  className="inline-flex items-center justify-center h-12 px-6 rounded-xl border border-white/20 bg-white/5 hover:bg-white/10 text-white text-xs sm:text-sm font-medium transition-colors whitespace-nowrap"
                >
                  Đã có tài khoản Provider? Đăng nhập
                </a>
              </div>
            </div>
          </div>
        </section>
      ) : currentUser.role === 'provider' ? (
        <section className="max-w-6xl mx-auto px-4 sm:px-6 pb-4">
          <div className="relative overflow-hidden rounded-3xl bg-night border border-white/10 px-6 sm:px-12 py-12 sm:py-14 flex flex-col lg:flex-row lg:items-center justify-between gap-8 shadow-[var(--shadow-lift)]">
            <div className="absolute inset-0 lattice-light opacity-70 pointer-events-none" aria-hidden="true" />
            <div
              className="absolute -right-24 -top-24 w-72 h-72 rounded-full bg-accent/25 blur-3xl pointer-events-none"
              aria-hidden="true"
            />

            <div className="relative max-w-2xl">
              <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-bold tracking-[0.14em] text-night-accent uppercase">
                Dành cho Nghệ nhân &amp; Xưởng thủ công
              </span>
              <h2 className="mt-4 font-display font-bold text-2xl sm:text-3xl lg:text-4xl text-white text-balance leading-tight">
                Đưa xưởng nghề truyền thống của bạn đón khách bốn phương
              </h2>
              <p className="mt-3 text-sm sm:text-base text-night-text leading-relaxed">
                Mở lịch học linh hoạt hoặc lặp định kỳ theo tuần, điểm danh khách bằng camera quét QR,
                quản lý hàng đợi nung/giao thành phẩm và xuất sao kê đối soát minh bạch.
              </p>
              <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-xs text-night-text">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-night-accent" />
                  Không phí khởi tạo xưởng
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-night-accent" />
                  Điểm danh QR 1 chạm tại chỗ
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-night-accent" />
                  Sao kê CSV rõ ràng từng đơn
                </span>
              </div>
            </div>

            <div className="relative flex flex-col sm:flex-row lg:flex-col gap-3 shrink-0">
              <a
                href="/provider"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('/provider');
                }}
                className="inline-flex items-center justify-center gap-2 h-12 px-7 rounded-xl bg-accent hover:bg-accent-hover text-white text-sm font-semibold shadow-md transition-all whitespace-nowrap"
              >
                <span>Mở Bảng điều khiển Xưởng</span>
                <ArrowRight className="w-4 h-4" />
              </a>
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
