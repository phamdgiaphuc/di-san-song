import React, { useEffect, useMemo, useState } from 'react';
import { CalendarCheck2, RotateCcw, Search, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import { aiSearch } from '../api/client';
import { useApp } from '../context/AppContext';
import { CRAFT_CATEGORIES, type CraftCategory } from '../types/domain';
import { getSlotRemaining } from '../utils/business';
import { CraftGlyph } from '../components/HeritageVisuals';
import { TourCard } from '../components/TourCard';

const CATEGORIES: Array<'Tất cả' | CraftCategory> = [
  'Tất cả',
  ...CRAFT_CATEGORIES,
];

type SortOption =
  | 'default'
  | 'price_asc'
  | 'price_desc'
  | 'duration_asc'
  | 'rating_desc';

export function ToursPage({
  initialQuery = '',
  initialCraft = 'Tất cả',
  onNavigate,
}: {
  initialQuery?: string;
  initialCraft?: 'Tất cả' | CraftCategory;
  onNavigate: (to: string) => void;
}) {
  const { data, loading, aiStatus } = useApp();
  const [query, setQuery] = useState(initialQuery);
  const [selectedCraft, setSelectedCraft] = useState<'Tất cả' | CraftCategory>(
    initialCraft
  );
  const [sortBy, setSortBy] = useState<SortOption>('default');
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [aiOrderedIds, setAiOrderedIds] = useState<string[] | null>(null);
  const [aiMode, setAiMode] = useState<'semantic' | 'keyword' | null>(null);
  const [aiSearching, setAiSearching] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const runAiSearch = async () => {
    const clean = query.trim();
    if (!clean || !aiStatus.enabled) return;
    setAiSearching(true);
    setAiError(null);
    try {
      const res = await aiSearch(
        clean,
        12,
        selectedCraft !== 'Tất cả' ? selectedCraft : undefined
      );
      setAiOrderedIds((res.results || []).map((r) => r.tour_id));
      setAiMode(res.mode);
    } catch (err) {
      setAiOrderedIds(null);
      setAiMode(null);
      setAiError(err instanceof Error ? err.message : 'Tìm kiếm AI tạm thời gián đoạn.');
    } finally {
      setAiSearching(false);
    }
  };

  useEffect(() => {
    setSelectedCraft(initialCraft);
  }, [initialCraft]);

  useEffect(() => {
    setQuery(initialQuery);
  }, [initialQuery]);

  const activeTours = useMemo(
    () => data.tours.filter((t) => t.isActive && t.status === 'published'),
    [data.tours]
  );

  const openSeatsByTour = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of data.slots) {
      if (s.isLocked || (s.status && s.status !== 'open')) continue;
      map.set(s.tourId, (map.get(s.tourId) || 0) + getSlotRemaining(s));
    }
    return map;
  }, [data.slots]);

  const avgRatingByTour = useMemo(() => {
    const sums = new Map<string, { total: number; count: number }>();
    for (const r of data.reviews) {
      const cur = sums.get(r.tourId) || { total: 0, count: 0 };
      cur.total += r.rating;
      cur.count += 1;
      sums.set(r.tourId, cur);
    }
    const avg = new Map<string, number>();
    sums.forEach((v, k) => avg.set(k, v.total / v.count));
    return avg;
  }, [data.reviews]);

  const craftCounts = useMemo(() => {
    const counts = new Map<string, number>();
    counts.set('Tất cả', activeTours.length);
    for (const c of CRAFT_CATEGORIES) {
      counts.set(c, activeTours.filter((t) => t.craft === c).length);
    }
    return counts;
  }, [activeTours]);

  const filteredTours = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = activeTours.filter((tour) => {
      if (selectedCraft !== 'Tất cả' && tour.craft !== selectedCraft) {
        return false;
      }
      if (onlyAvailable && (openSeatsByTour.get(tour.id) || 0) <= 0) {
        return false;
      }
      if (aiOrderedIds !== null) {
        return aiOrderedIds.includes(tour.id);
      }
      if (!q) return true;
      const prov = data.providers.find((p) => p.id === tour.providerId);
      return (
        tour.title.toLowerCase().includes(q) ||
        tour.craft.toLowerCase().includes(q) ||
        (prov?.name.toLowerCase().includes(q) ?? false) ||
        (prov?.address.toLowerCase().includes(q) ?? false)
      );
    });

    if (aiOrderedIds !== null && sortBy === 'default') {
      const rank = new Map(aiOrderedIds.map((id, idx) => [id, idx]));
      list = [...list].sort((a, b) => (rank.get(a.id) ?? 999) - (rank.get(b.id) ?? 999));
    }

    if (sortBy === 'price_asc') {
      return [...list].sort((a, b) => a.pricePerPerson - b.pricePerPerson);
    }
    if (sortBy === 'price_desc') {
      return [...list].sort((a, b) => b.pricePerPerson - a.pricePerPerson);
    }
    if (sortBy === 'duration_asc') {
      return [...list].sort((a, b) => a.durationMinutes - b.durationMinutes);
    }
    if (sortBy === 'rating_desc') {
      return [...list].sort(
        (a, b) => (avgRatingByTour.get(b.id) || 0) - (avgRatingByTour.get(a.id) || 0)
      );
    }
    return list;
  }, [
    activeTours,
    data.providers,
    query,
    selectedCraft,
    onlyAvailable,
    openSeatsByTour,
    sortBy,
    avgRatingByTour,
    aiOrderedIds,
  ]);

  const hasFilters =
    query.trim() !== '' || selectedCraft !== 'Tất cả' || onlyAvailable || sortBy !== 'default';

  const resetFilters = () => {
    setQuery('');
    setSelectedCraft('Tất cả');
    setOnlyAvailable(false);
    setSortBy('default');
    setAiOrderedIds(null);
    setAiMode(null);
    setAiError(null);
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
      {/* Page Header */}
      <div className="rounded-3xl border border-border-warm bg-surface p-6 sm:p-8 shadow-[var(--shadow-soft)] relative overflow-hidden">
        <div className="absolute inset-0 lattice opacity-40 pointer-events-none" aria-hidden="true" />
        <div className="relative flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="max-w-2xl">
            <span className="eyebrow-pill">Danh mục trải nghiệm thực hành</span>
            <h1 className="mt-3 font-display font-bold text-3xl sm:text-4xl text-ink text-balance">
              Khám phá xưởng nghề truyền thống
            </h1>
            <p className="mt-2 text-sm sm:text-base text-ink-muted leading-relaxed">
              Lọc theo 12 nhóm nghề thủ công, chọn khung giờ phù hợp để giữ chỗ miễn phí 15 phút và
              tích lũy ấn triện vào Hộ chiếu Di sản.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="px-3.5 py-2 rounded-xl bg-accent-soft border border-accent-border text-sm font-semibold text-accent tabular-nums">
              {filteredTours.length} / {activeTours.length} trải nghiệm
            </span>
          </div>
        </div>

        {/* Search, Availability Toggle & Sort Controls */}
        <div className="relative mt-6 pt-6 border-t border-border-warm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (aiStatus.enabled && query.trim()) {
                void runAiSearch();
              }
            }}
            className="flex flex-wrap items-center gap-2 flex-1 max-w-2xl"
          >
            <div className="relative flex-1 min-w-[220px]">
              <Search
                className="w-4 h-4 text-accent absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  if (aiOrderedIds !== null) {
                    setAiOrderedIds(null);
                    setAiMode(null);
                  }
                }}
                aria-label="Tìm kiếm trải nghiệm"
                placeholder={
                  aiStatus.enabled
                    ? 'Tìm theo tên hoặc mô tả mong muốn (VD: làm gốm cuối tuần cho bé)...'
                    : 'Tìm tên buổi học, làng nghề, nghệ nhân, địa điểm...'
                }
                className="h-11 w-full pl-10 pr-9 rounded-xl bg-canvas border border-border text-sm text-ink placeholder:text-ink-muted focus:border-accent"
              />
              {query && (
                <button
                  type="button"
                  aria-label="Xóa từ khóa"
                  onClick={() => {
                    setQuery('');
                    setAiOrderedIds(null);
                    setAiMode(null);
                    setAiError(null);
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg inline-flex items-center justify-center text-ink-muted hover:text-ink cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            {aiStatus.enabled && (
              <button
                type="submit"
                disabled={aiSearching || !query.trim()}
                className="h-11 px-3.5 rounded-xl bg-accent-soft border border-accent-border hover:bg-accent/15 disabled:opacity-50 text-accent text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{aiSearching ? 'Đang tìm...' : 'Tìm theo mong muốn'}</span>
              </button>
            )}
          </form>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setOnlyAvailable((v) => !v)}
              aria-pressed={onlyAvailable}
              className={`h-11 px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
                onlyAvailable
                  ? 'border-accent bg-accent-soft text-accent'
                  : 'border-border bg-canvas text-ink-body hover:border-accent'
              }`}
            >
              <CalendarCheck2 className="w-4 h-4" aria-hidden="true" />
              <span>Còn suất mở đặt</span>
            </button>

            <div className="relative inline-flex items-center">
              <SlidersHorizontal
                className="w-3.5 h-3.5 text-ink-muted absolute left-3 pointer-events-none"
                aria-hidden="true"
              />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                aria-label="Sắp xếp trải nghiệm"
                className="h-11 pl-8 pr-4 rounded-xl bg-canvas border border-border text-xs font-medium text-ink focus:border-accent cursor-pointer"
              >
                <option value="default">Sắp xếp: Đề xuất</option>
                <option value="price_asc">Giá: Thấp đến cao</option>
                <option value="price_desc">Giá: Cao đến thấp</option>
                <option value="duration_asc">Thời lượng: Ngắn đến dài</option>
                <option value="rating_desc">Đánh giá cao nhất</option>
              </select>
            </div>

            {hasFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="h-11 px-3 rounded-xl border border-border-warm bg-surface-muted/70 hover:bg-surface-muted text-xs font-medium text-ink-muted hover:text-ink inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Đặt lại</span>
              </button>
            )}
          </div>
        </div>
        {(aiMode || aiError) && (
          <div className="relative mt-3 flex flex-wrap items-center gap-2 text-xs">
            {aiMode === 'semantic' && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-accent-soft border border-accent-border text-accent font-semibold">
                <Sparkles className="w-3 h-3" />
                <span>Kết quả sắp xếp theo ngữ nghĩa AI</span>
              </span>
            )}
            {aiMode === 'keyword' && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface-muted border border-border text-ink-body font-medium">
                <span>Tìm theo từ khóa</span>
              </span>
            )}
            {aiError && (
              <span className="text-warning-strong bg-warning-soft border border-warning-border px-3 py-1 rounded-full font-medium">
                {aiError}
              </span>
            )}
          </div>
        )}
      </div>

      {/* All 12 Craft Village Category Filter Tabs */}
      <div
        role="tablist"
        aria-label="Lọc theo tất cả các loại làng nghề"
        className="mt-5 flex flex-wrap items-center gap-1.5 p-2 bg-surface border border-border-warm rounded-2xl shadow-[var(--shadow-soft)]"
      >
        {CATEGORIES.map((cat) => {
          const active = selectedCraft === cat;
          const cnt = craftCounts.get(cat) || 0;
          return (
            <button
              key={cat}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSelectedCraft(cat)}
              className={`inline-flex items-center gap-1.5 min-h-10 px-3 py-1.5 text-xs font-medium rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-accent text-white font-semibold shadow-xs'
                  : 'text-ink-muted hover:text-ink hover:bg-surface-muted/80'
              }`}
            >
              {cat !== 'Tất cả' && (
                <CraftGlyph
                  craft={cat}
                  className={`w-3.5 h-3.5 ${active ? 'text-white' : 'text-accent/80'}`}
                />
              )}
              <span>{cat}</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono tabular-nums ${
                  active
                    ? 'bg-white/20 text-white'
                    : cnt > 0
                      ? 'bg-surface-muted text-ink-body'
                      : 'text-ink-muted/60'
                }`}
              >
                {cnt}
              </span>
            </button>
          );
        })}
      </div>

      {/* Results Grid */}
      {loading && activeTours.length === 0 ? (
        <div className="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {Array.from({ length: 6 }).map((_, idx) => (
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
      ) : filteredTours.length === 0 ? (
        <div className="mt-10 rounded-2xl border border-dashed border-border bg-surface p-12 text-center shadow-[var(--shadow-soft)]">
          <p className="font-display text-xl font-bold text-ink">
            Không tìm thấy trải nghiệm khớp bộ lọc
          </p>
          <p className="mt-2 text-sm text-ink-muted max-w-md mx-auto">
            Hãy thử bỏ lọc &ldquo;Còn suất mở đặt&rdquo;, đổi từ khóa tìm kiếm hoặc khám phá một
            nhóm nghề truyền thống khác.
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="mt-5 px-5 py-2.5 rounded-xl bg-accent hover:bg-accent-hover text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            Xem tất cả trải nghiệm đang mở
          </button>
        </div>
      ) : (
        <div className="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 stagger">
          {filteredTours.map((tour) => (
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
    </div>
  );
}
