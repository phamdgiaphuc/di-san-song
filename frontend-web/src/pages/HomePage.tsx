import React, { useState } from 'react';
import { ArrowRight, QrCode, Search, ShieldCheck, Stamp, Ticket, Wallet } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { CRAFT_CATEGORIES } from '../types/domain';
import { CraftImage, HeritageStampSeal } from '../components/HeritageVisuals';
import { TourCard } from '../components/TourCard';

const HERO_IMAGE_PATH = '/src/assets/images/hero_pottery_wheel_1796378784366.jpg';

// Soft medal tones for the top 3 (text always says the rank, colour is only reinforcement).
const MEDAL_TONE = [
  'bg-[#F6E7B8] text-[#6F5000]',
  'bg-[#E7E5E0] text-[#47433D]',
  'bg-[#F0D5C0] text-[#7A3E17]',
];

function SectionHeading({
  eyebrow,
  title,
  action,
}: {
  eyebrow: string;
  title: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 mb-8">
      <div>
        <p className="text-xs font-semibold tracking-[0.14em] text-accent uppercase">
          {eyebrow}
        </p>
        <h2 className="mt-2 font-display font-bold text-2xl sm:text-3xl text-ink text-balance">
          {title}
        </h2>
      </div>
      {action}
    </div>
  );
}

export function HomePage({ onNavigate }: { onNavigate: (to: string) => void }) {
  const { data } = useApp();
  const [searchQuery, setSearchQuery] = useState('');

  const publishedTours = data.tours.filter((t) => t.isActive && t.status === 'published');
  const activeTours = publishedTours.slice(0, 6);
  const leaderboard = data.leaderboard.slice(0, 3);
  const countByCraft = (craft: string) => publishedTours.filter((t) => t.craft === craft).length;

  const stats = [
    { value: publishedTours.length, label: 'Trải nghiệm đang mở' },
    { value: data.providers.length, label: 'Làng nghề đã xác minh' },
    { value: CRAFT_CATEGORIES.length, label: 'Loại nghề truyền thống' },
    { value: '15 phút', label: 'Giữ chỗ miễn phí' },
  ];

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    onNavigate(q ? `/tours?q=${encodeURIComponent(q)}` : '/tours');
  };

  return (
    <div>
      {/* Hero */}
      <section className="relative overflow-hidden border-b border-border-warm">
        <div className="absolute inset-0 lattice opacity-60 [mask-image:linear-gradient(to_bottom_left,black,transparent_60%)]" aria-hidden="true" />
        <div className="relative max-w-6xl mx-auto px-4 sm:px-6 pt-12 pb-16 lg:pt-20 lg:pb-24 grid grid-cols-1 lg:grid-cols-12 gap-14 items-center">
          <div className="lg:col-span-6">
            <p className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-accent-soft text-xs font-semibold tracking-[0.12em] text-accent uppercase">
              <span className="w-1.5 h-1.5 rounded-full bg-accent" aria-hidden="true" />
              {CRAFT_CATEGORIES.length} làng nghề truyền thống Việt Nam
            </p>
            <h1 className="mt-6 font-display font-bold text-4xl sm:text-5xl lg:text-[58px] text-ink leading-[1.08] tracking-tight text-balance">
              Chạm tay vào nghề,{' '}
              <span className="italic font-semibold text-accent">mang về một con dấu.</span>
            </h1>
            <p className="mt-6 text-base sm:text-lg text-ink-muted leading-relaxed max-w-xl">
              Đặt suất trải nghiệm tại làng nghề, thanh toán an toàn, quét mã QR để
              check-in và nhận con dấu trong Hộ chiếu Di sản.
            </p>

            <form
              onSubmit={handleSearch}
              role="search"
              className="mt-8 flex items-center gap-2 max-w-xl p-1.5 rounded-xl bg-surface border border-border shadow-[var(--shadow-soft)] focus-within:border-accent focus-within:shadow-[0_0_0_3px_rgb(173_66_30/0.16)] transition-shadow"
            >
              <div className="relative flex-1">
                <Search
                  className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  aria-label="Tìm trải nghiệm"
                  placeholder="Tìm theo tên, nghề hoặc địa điểm"
                  className="w-full h-11 pl-10 pr-2 bg-transparent text-sm text-ink placeholder:text-ink-muted outline-none border-0 shadow-none focus:shadow-none focus:border-0"
                />
              </div>
              <button
                type="submit"
                className="h-11 px-6 rounded-lg bg-accent hover:bg-accent-hover text-surface text-sm font-medium transition-[background-color,transform] duration-200 ease-out active:scale-[0.97] whitespace-nowrap shrink-0 cursor-pointer"
              >
                Tìm
              </button>
            </form>

            <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
              <span>Gợi ý:</span>
              {['Gốm', 'Dệt', 'Nón lá', 'Tò he'].map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => onNavigate(`/tours?craft=${encodeURIComponent(c)}`)}
                  className="inline-flex items-center min-h-11 px-3.5 py-1 rounded-full border border-border bg-surface/70 hover:border-accent hover:text-accent transition-colors cursor-pointer"
                >
                  {c}
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-6 relative">
            <div
              className="absolute -top-4 -right-4 w-full h-full rounded-3xl bg-accent-soft hidden sm:block"
              aria-hidden="true"
            />
            <div className="relative rounded-3xl overflow-hidden border border-border-warm bg-parchment aspect-[4/3] shadow-[var(--shadow-float)]">
              <CraftImage
                src={HERO_IMAGE_PATH}
                alt="Nghệ nhân và du khách cùng chuốt gốm trên bàn xoay tại làng nghề Bát Tràng"
                craft="Gốm"
                className="w-full h-full object-cover"
              />
              <div
                className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-ink/45 to-transparent"
                aria-hidden="true"
              />
            </div>
            <div className="hidden sm:block absolute -bottom-6 -left-6">
              <HeritageStampSeal title="Bát Tràng" location="Hà Nội" size="md" />
            </div>
            <div className="hidden sm:flex absolute bottom-5 right-5 items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-surface/95 backdrop-blur-sm shadow-[var(--shadow-lift)]">
              <span className="w-8 h-8 rounded-lg bg-accent-soft text-accent flex items-center justify-center" aria-hidden="true">
                <QrCode className="w-4 h-4" />
              </span>
              <span className="leading-tight">
                <span className="block text-xs font-semibold text-ink">Check-in bằng QR</span>
                <span className="block text-[11px] text-ink-muted">Ký số, dùng một lần</span>
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Stats */}
      <section className="border-b border-border-warm bg-surface/70">
        <dl className="max-w-6xl mx-auto px-4 sm:px-6 py-6 grid grid-cols-2 lg:grid-cols-4 gap-y-5 gap-x-6 stagger">
          {stats.map((s) => (
            <div key={s.label} className="lg:px-6 lg:first:pl-0 lg:border-l lg:first:border-l-0 border-border-warm">
              <dt className="sr-only">{s.label}</dt>
              <dd className="font-display font-bold text-2xl sm:text-3xl text-ink tabular-nums">
                {s.value}
              </dd>
              <p className="mt-0.5 text-xs sm:text-sm text-ink-muted" aria-hidden="true">
                {s.label}
              </p>
            </div>
          ))}
        </dl>
      </section>

      {/* Crafts */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-14 border-b border-border-warm">
        <SectionHeading eyebrow="Khám phá" title="Chọn một nghề để bắt đầu" />
        <div className="flex flex-wrap gap-2.5">
          {CRAFT_CATEGORIES.map((craft) => {
            const n = countByCraft(craft);
            return (
              <button
                key={craft}
                type="button"
                onClick={() => onNavigate(`/tours?craft=${encodeURIComponent(craft)}`)}
                className="group inline-flex items-center gap-2 min-h-11 pl-4 pr-2.5 py-2 rounded-full border border-border bg-surface hover:border-accent hover:bg-accent-soft hover:-translate-y-0.5 text-sm font-medium text-ink transition-[transform,border-color,background-color] duration-200 ease-out whitespace-nowrap shrink-0 cursor-pointer"
              >
                {craft}
                <span
                  className={`min-w-6 px-1.5 py-0.5 rounded-full text-[11px] tabular-nums text-center ${
                    n > 0
                      ? 'bg-accent-soft text-accent group-hover:bg-surface'
                      : 'bg-neutral-soft text-ink-muted'
                  }`}
                  aria-label={`${n} trải nghiệm`}
                >
                  {n}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* How it works */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-16 border-b border-border-warm">
        <SectionHeading eyebrow="Cách hoạt động" title="Từ lúc đặt đến lúc nhận dấu" />
        <ol className="relative grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {[
            {
              icon: Ticket,
              title: 'Giữ chỗ 15 phút',
              desc: 'Chọn khung giờ và giữ chỗ trong hệ thống. Quá 15 phút chưa thanh toán, chỗ tự động được nhả.',
            },
            {
              icon: Wallet,
              title: 'Thanh toán & nhận QR',
              desc: 'Thanh toán qua cổng thanh toán để nhận mã QR check-in được ký số, chỉ dùng được một lần.',
            },
            {
              icon: ShieldCheck,
              title: 'Nghệ nhân quét QR',
              desc: 'Làng nghề quét mã tại xưởng để xác nhận bạn đã tham gia đúng buổi đã đặt.',
            },
            {
              icon: Stamp,
              title: 'Nhận con dấu Di sản',
              desc: 'Hoàn thành buổi học để nhận con dấu vào Hộ chiếu và mở khóa mã ưu đãi DISAN10/15.',
            },
          ].map((item, i) => {
            const Icon = item.icon;
            return (
              <li
                key={item.title}
                className="relative rounded-2xl bg-surface border border-border-warm p-6 shadow-[var(--shadow-soft)]"
              >
                <div className="flex items-center justify-between">
                  <span className="w-11 h-11 rounded-xl bg-accent-soft text-accent flex items-center justify-center" aria-hidden="true">
                    <Icon className="w-5 h-5" />
                  </span>
                  <span className="font-display font-bold text-3xl text-[#E9D8C4] tabular-nums" aria-hidden="true">
                    0{i + 1}
                  </span>
                </div>
                <h3 className="mt-5 font-display font-semibold text-lg text-ink">
                  <span className="sr-only">Bước {i + 1}: </span>
                  {item.title}
                </h3>
                <p className="mt-2 text-sm text-ink-muted leading-relaxed">{item.desc}</p>
              </li>
            );
          })}
        </ol>
      </section>

      {/* Tours */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-16 border-b border-border-warm">
        <SectionHeading
          eyebrow="Đang mở đặt chỗ"
          title="Trải nghiệm nổi bật"
          action={
            <a
              href="/tours"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/tours');
              }}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:text-accent-hover group"
            >
              <span>Xem tất cả</span>
              <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
            </a>
          }
        />
        {activeTours.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-surface px-6 py-12 text-center">
            <p className="font-display font-semibold text-lg text-ink">
              Chưa có trải nghiệm nào đang mở
            </p>
            <p className="mt-1 text-sm text-ink-muted">
              Các làng nghề sẽ mở suất mới tại đây. Xem thêm những nghề đang chờ mở lịch.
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

      {/* Leaderboard */}
      {leaderboard.length > 0 && (
        <section className="max-w-6xl mx-auto px-4 sm:px-6 py-16">
          <SectionHeading
            eyebrow="Bảng xếp hạng tuần"
            title="Làng nghề được yêu thích"
            action={
              <a
                href="/leaderboard"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('/leaderboard');
                }}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:text-accent-hover group"
              >
                <span>Bảng xếp hạng đầy đủ</span>
                <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
              </a>
            }
          />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {leaderboard.map((entry, i) => (
              <a
                key={entry.provider.id}
                href={`/providers/${entry.provider.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate(`/providers/${entry.provider.id}`);
                }}
                className="group rounded-2xl border border-border-warm bg-surface p-6 shadow-[var(--shadow-soft)] hover:border-[#D9C7AC] hover:-translate-y-1 hover:shadow-[var(--shadow-lift)] transition-[transform,border-color,box-shadow] duration-300 ease-out"
              >
                <div className="flex items-center justify-between gap-3">
                  <span
                    className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold tabular-nums ${
                      MEDAL_TONE[i] ?? MEDAL_TONE[2]
                    }`}
                  >
                    Hạng #{entry.rank}
                  </span>
                  <span className="text-xs font-mono font-semibold text-ink-muted tabular-nums">
                    {entry.weeklyScore.toFixed(1)} điểm
                  </span>
                </div>
                <h3 className="mt-4 font-display font-bold text-xl text-ink group-hover:text-accent transition-colors">
                  {entry.provider.name}
                </h3>
                <p className="mt-1 text-sm text-ink-muted">{entry.provider.address}</p>
              </a>
            ))}
          </div>
        </section>
      )}

      {/* Provider CTA */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 pb-4">
        <div className="relative overflow-hidden rounded-3xl bg-night px-6 sm:px-12 py-12 sm:py-14 flex flex-col md:flex-row md:items-center justify-between gap-8">
          <div className="absolute inset-0 lattice opacity-20" aria-hidden="true" />
          <div className="relative max-w-xl">
            <p className="text-xs font-semibold tracking-[0.14em] text-night-accent uppercase">
              Dành cho nghệ nhân
            </p>
            <h2 className="mt-3 font-display font-bold text-2xl sm:text-3xl text-white text-balance">
              Đưa nghề của bạn đến với du khách
            </h2>
            <p className="mt-3 text-sm sm:text-base text-night-text leading-relaxed">
              Mở suất trải nghiệm, nhận đặt chỗ, check-in bằng QR và đối soát doanh thu trong
              một bảng điều khiển duy nhất.
            </p>
          </div>
          <a
            href="/auth?tab=signup&role=provider"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/auth?tab=signup&role=provider');
            }}
            className="relative inline-flex items-center justify-center gap-2 h-12 px-7 rounded-lg bg-white hover:bg-night-text text-night text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            Đăng ký Làng nghề
            <ArrowRight className="w-4 h-4" />
          </a>
        </div>
      </section>
    </div>
  );
}
