import React, { useMemo, useState } from 'react';
import {
  Award,
  Crown,
  Info,
  MapPin,
  Search,
  ShieldAlert,
  ShieldCheck,
  Star,
  Trophy,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { LeaderboardEntry } from '../utils/business';
import {
  CraftGlyph,
  LotusLogoIcon,
} from '../components/HeritageVisuals';
import {
  Card,
  EmptyState,
  FilterTabs,
  SkeletonState,
  StatusBadge,
} from '../components/ui/DesignSystem';

type RankingPeriod = 'weekly' | 'monthly' | 'all';

function getInitials(name: string): string {
  const words = name
    .replace(/^(làng nghề|làng|xưởng|cơ sở|lò)\s+/i, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'DS';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase();
}

export function LeaderboardPage({
  onNavigate,
}: {
  onNavigate: (to: string) => void;
}) {
  const { data, loading } = useApp();
  const [period, setPeriod] = useState<RankingPeriod>('weekly');
  const [query, setQuery] = useState('');

  const periodEntries: LeaderboardEntry[] = useMemo(() => {
    const weekly = data.leaderboard;
    if (period === 'weekly') return weekly;

    const weeklyByProvider = new Map(weekly.map((e) => [e.provider.id, e]));
    const nowMs = Date.now();
    const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;

    // Combine real approved providers + reviews + leaderboard metrics deterministically (no double-counting)
    const approvedProviders = data.providers.filter(
      (provider) => provider.verificationStatus === 'approved'
    );
    const computed: LeaderboardEntry[] = approvedProviders.map((provider) => {
      const base = weeklyByProvider.get(provider.id);
      const allRevs = data.reviews.filter((r) => r.providerId === provider.id);
      const recentRevs = allRevs.filter((r) => {
        const ts = Date.parse(r.createdAt);
        return Number.isFinite(ts) && nowMs - ts <= thirtyDaysMs;
      });

      const revsForPeriod = period === 'monthly' ? recentRevs : allRevs;
      const reviewCount = revsForPeriod.length;
      const avgRating =
        reviewCount > 0
          ? Number(
              (
                revsForPeriod.reduce((sum, r) => sum + r.rating, 0) / reviewCount
              ).toFixed(1)
            )
          : base?.avgRating ?? 0;

      const socialBase = base?.socialScore ?? provider.communityScore ?? 0;
      const expBase = base?.experienceScore ?? provider.experienceScore ?? 0;
      const completed = base?.completedBookings ?? 0;

      // Deterministic score derived once from real available fields (no double-counting)
      const socialScore =
        period === 'monthly'
          ? Number((socialBase + recentRevs.length * 1.5).toFixed(1))
          : Number((socialBase + allRevs.length * 1.5).toFixed(1));

      const experienceScore =
        period === 'monthly'
          ? Number(expBase.toFixed(1))
          : Number((expBase + avgRating * 2 + completed).toFixed(1));

      const weeklyScore = Number((0.4 * socialScore + 0.6 * experienceScore).toFixed(1));

      return {
        rank: 0,
        provider,
        socialScore,
        experienceScore,
        weeklyScore,
        avgRating,
        reviewCount: period === 'monthly' ? recentRevs.length || base?.reviewCount || 0 : allRevs.length || base?.reviewCount || 0,
        completedBookings: completed,
        antiCheatFlags: base?.antiCheatFlags ?? [],
      };
    });

    computed.sort((a, b) => b.weeklyScore - a.weeklyScore);
    return computed.map((item, idx) => ({ ...item, rank: idx + 1 }));
  }, [data.leaderboard, data.providers, data.reviews, period]);

  const maxScore = useMemo(
    () => Math.max(1, ...periodEntries.map((e) => e.weeklyScore)),
    [periodEntries]
  );

  const isSearching = query.trim().length > 0;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return periodEntries;
    return periodEntries.filter(
      (e) =>
        e.provider.name.toLowerCase().includes(q) ||
        e.provider.craft.toLowerCase().includes(q) ||
        e.provider.address.toLowerCase().includes(q) ||
        e.provider.artisanName.toLowerCase().includes(q)
    );
  }, [periodEntries, query]);

  const topThree = periodEntries.slice(0, 3);
  const restEntries = isSearching ? filtered : periodEntries.slice(3);

  const podiumOrder: Array<{
    entry: LeaderboardEntry;
    place: 1 | 2 | 3;
    orderClass: string;
  }> = useMemo(() => {
    const items: Array<{ entry: LeaderboardEntry; place: 1 | 2 | 3; orderClass: string }> = [];
    if (topThree[0]) {
      items.push({ entry: topThree[0], place: 1, orderClass: 'order-1 md:order-2' });
    }
    if (topThree[1]) {
      items.push({ entry: topThree[1], place: 2, orderClass: 'order-2 md:order-1' });
    }
    if (topThree[2]) {
      items.push({ entry: topThree[2], place: 3, orderClass: 'order-3 md:order-3' });
    }
    return items;
  }, [topThree]);

  const scoreLabel =
    period === 'weekly'
      ? 'Điểm tuần'
      : period === 'monthly'
        ? 'Điểm tháng*'
        : 'Tổng điểm*';

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-8 pb-24 sm:pt-12 lg:pb-12 space-y-8 page-enter">
      {/* Centered Editorial Serif Header */}
      <header className="text-center space-y-4">
        <div className="inline-flex items-center justify-center gap-2.5 px-4 py-1.5 rounded-full bg-gold-soft border border-gold-border text-gold text-xs font-bold tracking-[0.12em] uppercase">
          <Trophy className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Bảng vàng Làng nghề</span>
          <LotusLogoIcon className="w-4 h-3.5 text-accent" />
        </div>

        <div className="space-y-2 max-w-2xl mx-auto">
          <h1 className="font-display font-bold text-3xl sm:text-5xl text-ink tracking-tight">
            Bảng xếp hạng
          </h1>
          <p className="text-sm sm:text-base text-ink-muted leading-relaxed">
            Vinh danh các làng nghề truyền thống và nghệ nhân được cộng đồng yêu mến, đánh giá xác thực cao nhất trên Di Sản Sống.
          </p>
        </div>

        {/* Formula Pill Note */}
        <div className="inline-flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 px-4 py-2 rounded-2xl bg-surface border border-border-warm text-xs shadow-[var(--shadow-soft)]">
          <span className="inline-flex items-center gap-1.5 font-semibold text-moss">
            <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Tiêu chí xếp hạng minh bạch:</span>
          </span>
          <span className="font-mono font-semibold text-accent">
            40% Tương tác + 60% Trải nghiệm
          </span>
        </div>

        {/* 3 Period Pill Tabs (ref-2.png) */}
        <div className="pt-2 flex justify-center">
          <FilterTabs<RankingPeriod>
            value={period}
            onChange={setPeriod}
            variant="crimson"
            ariaLabel="Chọn chu kỳ bảng xếp hạng"
            items={[
              { id: 'weekly', label: 'Tuần này' },
              { id: 'monthly', label: 'Tháng này' },
              { id: 'all', label: 'Tất cả thời gian' },
            ]}
          />
        </div>

        {/* Transparent UI Gap Note for G-03 & G-04 */}
        <p className="text-[11px] sm:text-xs text-ink-muted max-w-2xl mx-auto inline-flex items-start sm:items-center justify-center gap-1.5 text-left sm:text-center">
          <Info className="w-3.5 h-3.5 text-moss shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
          <span>
            {period === 'weekly'
              ? 'Dữ liệu xếp hạng theo tuần được cập nhật trực tiếp từ hệ thống (thông tin cá nhân du khách luôn được bảo mật).'
              : 'Tổng hợp từ dữ liệu hoạt động, đánh giá thực tế và bảng xếp hạng tuần của các làng nghề.'}
          </span>
        </p>
      </header>

      {/* Loading State */}
      {loading && periodEntries.length === 0 ? (
        <div className="space-y-6">
          <SkeletonState variant="cards" count={3} />
          <SkeletonState variant="list" count={4} />
        </div>
      ) : (
        <>
          {/* Top 3 Podium (#1 Center, #2 Left, #3 Right) */}
          {!isSearching && podiumOrder.length > 0 && (
            <section
              aria-label="Top 3 Làng nghề dẫn đầu"
              className="grid grid-cols-1 md:grid-cols-3 gap-5 items-end pt-3"
            >
              {podiumOrder.map(({ entry, place, orderClass }) => {
                const isFirst = place === 1;
                const isSecond = place === 2;

                const ringClass = isFirst
                  ? 'border-gold-bright ring-4 ring-gold-soft bg-gradient-to-br from-gold-soft to-cream text-gold'
                  : isSecond
                    ? 'border-border-strong ring-4 ring-surface-muted bg-gradient-to-br from-surface-muted to-cream text-ink-body'
                    : 'border-accent-border ring-4 ring-accent-soft bg-gradient-to-br from-accent-soft to-cream text-accent';

                const badgeClass = isFirst
                  ? 'bg-[#D8A242] text-white shadow-xs'
                  : isSecond
                    ? 'bg-[#8C8880] text-white'
                    : 'bg-[#A6653E] text-white';

                const cardClass = isFirst
                  ? 'md:-mt-4 md:pb-8 bg-surface border-gold-border shadow-[var(--shadow-card)] ring-1 ring-gold-border/60'
                  : 'bg-surface border-border-warm shadow-[var(--shadow-soft)] hover:shadow-[var(--shadow-card)]';

                return (
                  <a
                    key={entry.provider.id}
                    href={`/providers/${entry.provider.id}`}
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate(`/providers/${entry.provider.id}`);
                    }}
                    className={`${orderClass} group relative rounded-3xl border p-6 text-center transition-[transform,border-color] duration-200 hover:-translate-y-0.5 flex flex-col items-center ${cardClass}`}
                  >
                    {/* Top Rank Indicator */}
                    <div className="mb-3 flex items-center justify-center gap-1.5">
                      {isFirst ? (
                        <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-gold-soft border border-gold-border text-gold text-xs font-bold">
                          <Crown className="w-3.5 h-3.5 fill-gold-bright text-gold" aria-hidden="true" />
                          <span>Quán quân #1</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-surface-muted text-ink-body text-xs font-bold border border-border-warm">
                          Hạng #{place}
                        </span>
                      )}
                    </div>

                    {/* Circular Monogram Avatar + Rank Dot */}
                    <div className="relative mb-4">
                      <div
                        className={`${
                          isFirst ? 'w-24 h-24 text-2xl' : 'w-20 h-20 text-xl'
                        } rounded-full border-2 flex items-center justify-center font-display font-bold tracking-wide transition-transform duration-300 group-hover:scale-105 ${ringClass}`}
                      >
                        {getInitials(entry.provider.name)}
                      </div>
                      <span
                        className={`absolute -bottom-1.5 left-1/2 -translate-x-1/2 inline-flex items-center justify-center w-7 h-7 rounded-full font-mono text-xs font-bold border-2 border-surface ${badgeClass}`}
                        aria-hidden="true"
                      >
                        {place}
                      </span>
                    </div>

                    <h2 className="font-display font-bold text-lg sm:text-xl text-ink group-hover:text-accent transition-colors leading-snug line-clamp-2">
                      {entry.provider.name}
                    </h2>

                    <p className="mt-1 text-xs font-medium text-moss inline-flex items-center gap-1">
                      <CraftGlyph craft={entry.provider.craft} className="w-3.5 h-3.5 shrink-0" />
                      <span>{entry.provider.craft}</span>
                    </p>

                    <p className="mt-0.5 text-xs text-ink-muted line-clamp-1">
                      {entry.provider.artisanName}
                    </p>

                    {/* Anti-cheat warning if flagged */}
                    {entry.antiCheatFlags && entry.antiCheatFlags.length > 0 && (
                      <div className="mt-2">
                        <StatusBadge tone="warning" dot>
                          Cảnh báo tương tác
                        </StatusBadge>
                      </div>
                    )}

                    {/* Score & Breakdown Footer */}
                    <div className="mt-5 pt-4 border-t border-dashed border-border-warm w-full space-y-2.5">
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                          {scoreLabel}
                        </p>
                        <p className="font-mono font-bold text-3xl text-accent tabular-nums leading-tight mt-0.5">
                          {entry.weeklyScore.toFixed(1)}
                        </p>
                      </div>
                      <div className="flex items-center justify-center gap-2 flex-wrap text-[11px] font-mono text-ink-muted tabular-nums">
                        <span className="px-2 py-0.5 rounded-full bg-cream border border-border-warm">
                          Tương tác {entry.socialScore.toFixed(1)}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-cream border border-border-warm">
                          Trải nghiệm {entry.experienceScore.toFixed(1)}
                        </span>
                      </div>
                      <p className="text-[11px] text-ink-muted inline-flex items-center justify-center gap-1 tabular-nums">
                        <Star className="w-3.5 h-3.5 fill-gold-bright text-gold-bright" aria-hidden="true" />
                        <span className="font-semibold text-ink-body">
                          {entry.avgRating || '—'}
                        </span>
                        <span>({entry.reviewCount} đánh giá)</span>
                      </p>
                    </div>
                  </a>
                );
              })}
            </section>
          )}

          {/* Ranked List Section (#4+ or Search Results) */}
          <Card tone="default" padding="none" className="overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-border-warm bg-cream/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display font-bold text-lg sm:text-xl text-ink">
                  {isSearching
                    ? `Kết quả tìm kiếm (${filtered.length})`
                    : periodEntries.length > 3
                      ? `Các hạng tiếp theo (#4 – #${periodEntries.length})`
                      : 'Danh sách xếp hạng làng nghề'}
                </h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  Nhấn vào từng làng nghề để xem hồ sơ nghệ nhân, trải nghiệm &amp; đánh giá xác thực.
                </p>
              </div>

              <div className="relative w-full sm:w-72 shrink-0">
                <Search
                  className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="leaderboard-search"
                  name="leaderboard_query"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Tìm làng nghề, nghệ nhân..."
                  aria-label="Tìm kiếm làng nghề trong bảng xếp hạng"
                  className="w-full h-10 pl-9 pr-8 rounded-xl bg-surface border border-border text-xs sm:text-sm text-ink placeholder:text-ink-muted"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    aria-label="Xóa từ khóa tìm kiếm"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-ink-muted hover:text-ink hover:bg-surface-muted cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            {restEntries.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<Trophy className="w-6 h-6" />}
                  title={
                    isSearching
                      ? 'Không tìm thấy làng nghề phù hợp'
                      : 'Tất cả làng nghề đã hiển thị trên bục vinh danh'
                  }
                  description={
                    isSearching
                      ? `Không có kết quả nào khớp với từ khóa "${query}". Thử tìm theo tên nghề hoặc tỉnh thành.`
                      : 'Khi có thêm làng nghề được kiểm duyệt và hoạt động, danh sách xếp hạng mở rộng sẽ xuất hiện tại đây.'
                  }
                />
              </div>
            ) : (
              <ul className="divide-y divide-border-warm/80" aria-label="Danh sách xếp hạng làng nghề">
                {restEntries.map((entry) => {
                  const barWidth = Math.max(
                    8,
                    Math.round((entry.weeklyScore / maxScore) * 100)
                  );
                  return (
                    <li key={entry.provider.id}>
                      <a
                        href={`/providers/${entry.provider.id}`}
                        onClick={(e) => {
                          e.preventDefault();
                          onNavigate(`/providers/${entry.provider.id}`);
                        }}
                        className="group flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 px-4 sm:px-6 py-4 hover:bg-surface-muted/50 transition-colors"
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          {/* Rank Number */}
                          <span
                            className={`inline-flex items-center justify-center w-8 h-8 rounded-xl font-mono font-bold text-xs shrink-0 tabular-nums ${
                              entry.rank === 1
                                ? 'bg-gold-soft text-gold border border-gold-border'
                                : entry.rank <= 3
                                  ? 'bg-accent-soft text-accent border border-accent-border/70'
                                  : 'bg-surface-muted text-ink-body'
                            }`}
                          >
                            {entry.rank}
                          </span>

                          {/* Avatar Monogram */}
                          <span
                            className="w-10 h-10 rounded-full bg-cream border border-border text-ink font-display font-bold text-xs flex items-center justify-center shrink-0"
                            aria-hidden="true"
                          >
                            {getInitials(entry.provider.name)}
                          </span>

                          {/* Village Info */}
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-semibold text-sm sm:text-base text-ink group-hover:text-accent transition-colors truncate">
                                {entry.provider.name}
                              </span>
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-moss-soft text-moss border border-moss-border/70 text-[10px] font-semibold shrink-0">
                                <CraftGlyph craft={entry.provider.craft} className="w-3 h-3" />
                                {entry.provider.craft}
                              </span>
                              {entry.antiCheatFlags && entry.antiCheatFlags.length > 0 && (
                                <span
                                  title={`Cờ chống gian lận: ${entry.antiCheatFlags.join(', ')}`}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-warning-soft text-warning-strong border border-warning-border text-[10px] font-semibold shrink-0"
                                >
                                  <ShieldAlert className="w-3 h-3" aria-hidden="true" />
                                  <span>Cảnh báo</span>
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-xs text-ink-muted flex items-center gap-1 truncate">
                              <MapPin className="w-3 h-3 text-accent/80 shrink-0" aria-hidden="true" />
                              <span className="truncate">
                                {entry.provider.artisanName} · {entry.provider.address}
                              </span>
                            </p>
                          </div>
                        </div>

                        {/* Metrics & Score Bar */}
                        <div className="flex items-center justify-between sm:justify-end gap-4 pl-11 sm:pl-0 shrink-0">
                          <div className="hidden lg:flex items-center gap-4 text-xs text-ink-muted font-mono tabular-nums">
                            <span>Tương tác {entry.socialScore.toFixed(1)}</span>
                            <span>Trải nghiệm {entry.experienceScore.toFixed(1)}</span>
                          </div>

                          <div className="inline-flex items-center gap-1 text-xs font-semibold text-ink tabular-nums">
                            <Star className="w-3.5 h-3.5 fill-gold-bright text-gold-bright" aria-hidden="true" />
                            <span>{entry.avgRating || '—'}</span>
                            <span className="text-ink-muted font-normal">({entry.reviewCount})</span>
                          </div>

                          <div className="text-right min-w-[92px]">
                            <p className="font-mono font-bold text-base sm:text-lg text-accent tabular-nums leading-none inline-flex items-center gap-1">
                              {entry.rank === 1 && (
                                <Award className="w-4 h-4 text-gold shrink-0" aria-hidden="true" />
                              )}
                              <span>{entry.weeklyScore.toFixed(1)}</span>
                            </p>
                            <div className="mt-1.5 w-24 h-1.5 rounded-full bg-surface-muted overflow-hidden ml-auto">
                              <div
                                className="h-full rounded-full bg-accent"
                                style={{ width: `${barWidth}%` }}
                              />
                            </div>
                          </div>
                        </div>
                      </a>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
