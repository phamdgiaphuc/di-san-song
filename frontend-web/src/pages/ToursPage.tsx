import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarCheck2,
  Compass,
  GalleryHorizontalEnd,
  LayoutGrid,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { aiSearch } from '../api/client';
import { useApp } from '../context/AppContext';
import { CRAFT_CATEGORIES, type CraftCategory } from '../types/domain';
import { getSlotRemaining } from '../utils/business';
import { filterUserVisibleTours, isSlotBookableNow } from '../utils/workflow';
import { CraftGlyph } from '../components/HeritageVisuals';
import { TourCard } from '../components/TourCard';
import {
  Button,
  EmptyState,
  ErrorState,
  FilterTabs,
  HorizontalScrollArea,
  Modal,
  SkeletonState,
  StatusBadge,
} from '../components/ui/DesignSystem';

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

type PriceRange = 'all' | 'under300' | 'mid' | 'over600';

const PRICE_RANGES: Array<{ id: PriceRange; label: string }> = [
  { id: 'all', label: 'Tất cả' },
  { id: 'under300', label: '≤ 300k' },
  { id: 'mid', label: '300k – 600k' },
  { id: 'over600', label: '> 600k' },
];

const SORT_LABELS: Record<SortOption, string> = {
  default: 'Đề xuất',
  price_asc: 'Giá thấp đến cao',
  price_desc: 'Giá cao đến thấp',
  duration_asc: 'Thời lượng ngắn đến dài',
  rating_desc: 'Đánh giá cao nhất',
};

export function ToursPage({
  initialQuery = '',
  initialCraft = 'Tất cả',
  onNavigate,
}: {
  initialQuery?: string;
  initialCraft?: 'Tất cả' | CraftCategory;
  onNavigate: (to: string) => void;
}) {
  const { data, loading, error, aiStatus, refreshAll } = useApp();
  const [query, setQuery] = useState(initialQuery);
  const [selectedCraft, setSelectedCraft] = useState<'Tất cả' | CraftCategory>(
    initialCraft
  );
  const [sortBy, setSortBy] = useState<SortOption>('default');
  const [priceRange, setPriceRange] = useState<PriceRange>('all');
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [scrollLayout, setScrollLayout] = useState<'vertical' | 'horizontal'>('vertical');
  const [filterModalOpen, setFilterModalOpen] = useState(false);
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

  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const now = useMemo(() => new Date(nowMs), [nowMs]);

  const activeTours = useMemo(
    () => filterUserVisibleTours(data.tours, data.slots, now),
    [data.tours, data.slots, now]
  );

  const providerById = useMemo(
    () => new Map(data.providers.map((p) => [p.id, p])),
    [data.providers]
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

  const openSeatsByTour = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of data.slots) {
      if (!isSlotBookableNow(s, now)) continue;
      map.set(s.tourId, (map.get(s.tourId) || 0) + getSlotRemaining(s));
    }
    return map;
  }, [data.slots, now]);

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

  const filterTabItems = useMemo(
    () =>
      CATEGORIES.map((cat) => ({
        id: cat,
        label: cat,
        count: craftCounts.get(cat) || 0,
        icon:
          cat !== 'Tất cả' ? (
            <CraftGlyph
              craft={cat}
              className={`w-3.5 h-3.5 ${selectedCraft === cat ? 'text-white' : 'text-accent/80'}`}
            />
          ) : undefined,
      })),
    [craftCounts, selectedCraft]
  );

  const filteredTours = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = activeTours.filter((tour) => {
      if (selectedCraft !== 'Tất cả' && tour.craft !== selectedCraft) {
        return false;
      }
      if (onlyAvailable && (openSeatsByTour.get(tour.id) || 0) <= 0) {
        return false;
      }
      if (priceRange === 'under300' && tour.pricePerPerson > 300000) {
        return false;
      }
      if (
        priceRange === 'mid' &&
        (tour.pricePerPerson <= 300000 || tour.pricePerPerson > 600000)
      ) {
        return false;
      }
      if (priceRange === 'over600' && tour.pricePerPerson <= 600000) {
        return false;
      }
      if (aiOrderedIds !== null) {
        return aiOrderedIds.includes(tour.id);
      }
      if (!q) return true;
      const prov = providerById.get(tour.providerId);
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
    providerById,
    query,
    selectedCraft,
    onlyAvailable,
    priceRange,
    openSeatsByTour,
    sortBy,
    avgRatingByTour,
    aiOrderedIds,
  ]);

  const hasFilters =
    query.trim() !== '' ||
    selectedCraft !== 'Tất cả' ||
    onlyAvailable ||
    priceRange !== 'all' ||
    sortBy !== 'default' ||
    aiOrderedIds !== null;

  const resetFilters = () => {
    setQuery('');
    setSelectedCraft('Tất cả');
    setOnlyAvailable(false);
    setPriceRange('all');
    setSortBy('default');
    setAiOrderedIds(null);
    setAiMode(null);
    setAiError(null);
  };

  const activePriceLabel =
    priceRange !== 'all'
      ? PRICE_RANGES.find((p) => p.id === priceRange)?.label
      : undefined;

  const activeFilterChips: Array<{ key: string; label: string; onRemove: () => void }> = [];
  if (query.trim() !== '') {
    activeFilterChips.push({
      key: 'query',
      label: `Từ khóa: “${query.trim()}”`,
      onRemove: () => {
        setQuery('');
        setAiOrderedIds(null);
        setAiMode(null);
        setAiError(null);
      },
    });
  }
  if (selectedCraft !== 'Tất cả') {
    activeFilterChips.push({
      key: 'craft',
      label: `Nghề: ${selectedCraft}`,
      onRemove: () => {
        setSelectedCraft('Tất cả');
        if (aiOrderedIds !== null) {
          setAiOrderedIds(null);
          setAiMode(null);
        }
      },
    });
  }
  if (activePriceLabel) {
    activeFilterChips.push({
      key: 'price',
      label: `Giá: ${activePriceLabel}`,
      onRemove: () => setPriceRange('all'),
    });
  }
  if (onlyAvailable) {
    activeFilterChips.push({
      key: 'available',
      label: 'Còn suất mở đặt',
      onRemove: () => setOnlyAvailable(false),
    });
  }
  if (sortBy !== 'default') {
    activeFilterChips.push({
      key: 'sort',
      label: `Sắp xếp: ${SORT_LABELS[sortBy]}`,
      onRemove: () => setSortBy('default'),
    });
  }
  if (aiOrderedIds !== null) {
    activeFilterChips.push({
      key: 'ai',
      label: aiMode === 'semantic' ? 'AI: Tìm theo ngữ nghĩa' : 'AI: Tìm theo từ khóa',
      onRemove: () => {
        setAiOrderedIds(null);
        setAiMode(null);
      },
    });
  }

  const viewSwitch = (
    <div
      role="group"
      aria-label="Chế độ cuộn danh sách trải nghiệm"
      className="inline-flex items-center shrink-0 rounded-xl border border-border bg-canvas p-0.5"
    >
      <button
        type="button"
        onClick={() => setScrollLayout('vertical')}
        aria-pressed={scrollLayout === 'vertical'}
        className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-[10px] text-xs font-semibold transition-colors cursor-pointer min-h-[36px] ${
          scrollLayout === 'vertical'
            ? 'bg-surface text-ink shadow-[var(--shadow-soft)]'
            : 'text-ink-muted hover:text-ink'
        }`}
      >
        <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Lưới</span>
      </button>
      <button
        type="button"
        onClick={() => setScrollLayout('horizontal')}
        aria-pressed={scrollLayout === 'horizontal'}
        className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-[10px] text-xs font-semibold transition-colors cursor-pointer min-h-[36px] ${
          scrollLayout === 'horizontal'
            ? 'bg-surface text-ink shadow-[var(--shadow-soft)]'
            : 'text-ink-muted hover:text-ink'
        }`}
      >
        <GalleryHorizontalEnd className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Lướt ngang</span>
      </button>
    </div>
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14">
      {/* Open Editorial Publication Masthead */}
      <header className="ra-hero-fade border-b border-border pb-7 flex flex-col md:flex-row md:items-end justify-between gap-5" style={{ '--ra-delay': '40ms' } as React.CSSProperties}>
        <div className="max-w-2xl">
          <p className="editorial-kicker">Ấn phẩm trải nghiệm làng nghề</p>
          <h1 className="mt-3 font-display font-bold text-4xl sm:text-5xl text-ink tracking-tight leading-[1.08] text-balance">
            Trải nghiệm văn hóa
          </h1>
          <p className="mt-3 text-sm sm:text-base text-ink-muted leading-relaxed">
            Khám phá các buổi học nghề thủ công cùng nghệ nhân bản địa, giữ chỗ miễn phí 15 phút
            và sưu tầm ấn triện vào Hộ chiếu Di sản.
          </p>
        </div>
        <p className="text-xs sm:text-sm text-ink-muted tabular-nums shrink-0">
          <span className="font-display font-bold text-2xl sm:text-3xl text-ink align-baseline">
            {filteredTours.length}
          </span>{' '}
          / {activeTours.length} hành trình
        </p>
      </header>

      {/* Calm Discovery Toolbar */}
      <section
        aria-label="Tìm kiếm và lọc trải nghiệm"
        className="mt-6 rounded-2xl bg-surface border border-border p-3.5 shadow-[var(--shadow-soft)]"
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (aiStatus.enabled && query.trim()) {
                  void runAiSearch();
                }
              }}
              className="flex flex-col sm:flex-row sm:items-center gap-2 flex-1 min-w-0"
            >
              <div className="relative flex-1 min-w-0">
                <Search
                  className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="tours-search"
                  name="q"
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
                      ? 'Tìm theo tên hoặc mô tả mong muốn (VD: làm gốm cuối tuần)...'
                      : 'Tìm tên trải nghiệm, làng nghề, nghệ nhân, địa điểm...'
                  }
                  className="h-11 w-full pl-10 pr-9 rounded-xl bg-canvas border border-border text-sm text-ink placeholder:text-ink-muted focus:border-accent [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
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
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg inline-flex items-center justify-center text-ink-muted hover:text-ink cursor-pointer transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
              {aiStatus.enabled && (
                <Button
                  type="submit"
                  variant="secondary"
                  size="sm"
                  loading={aiSearching}
                  disabled={!query.trim()}
                  leftIcon={<Sparkles className="w-3.5 h-3.5" aria-hidden="true" />}
                  className="h-11 px-4 rounded-xl shrink-0"
                >
                  {aiSearching ? 'Đang tìm...' : 'Tìm theo mong muốn'}
                </Button>
              )}
            </form>

            <button
              type="button"
              onClick={() => setFilterModalOpen(true)}
              className="md:hidden h-11 px-4 rounded-xl border border-border bg-canvas text-xs font-semibold text-ink inline-flex items-center justify-center gap-2 cursor-pointer shrink-0 transition-colors hover:border-border-strong"
            >
              <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
              <span>Bộ lọc</span>
              {activeFilterChips.length > 0 && (
                <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-accent text-white font-mono text-[10px] leading-none font-bold inline-flex items-center justify-center tabular-nums">
                  {activeFilterChips.length}
                </span>
              )}
            </button>
          </div>

          {/* Desktop Quick Controls */}
          <div className="hidden md:flex flex-wrap items-center gap-2 pt-3 border-t border-border">
            <button
              type="button"
              onClick={() => setOnlyAvailable((v) => !v)}
              aria-pressed={onlyAvailable}
              className={`h-10 px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
                onlyAvailable
                  ? 'border-moss bg-moss text-white'
                  : 'border-border bg-canvas text-ink-body hover:border-moss hover:text-moss'
              }`}
            >
              <CalendarCheck2 className="w-4 h-4" aria-hidden="true" />
              <span>Còn suất</span>
            </button>

            <div className="relative inline-flex items-center">
              <SlidersHorizontal
                className="w-3.5 h-3.5 text-ink-muted absolute left-3 pointer-events-none"
                aria-hidden="true"
              />
              <select
                id="tours-price-filter"
                name="price_range"
                value={priceRange}
                onChange={(e) => setPriceRange(e.target.value as PriceRange)}
                aria-label="Lọc theo khoảng giá"
                className="h-10 pl-8 pr-8 rounded-xl bg-canvas border border-border text-xs font-medium text-ink focus:border-accent cursor-pointer"
              >
                {PRICE_RANGES.map((range) => (
                  <option key={range.id} value={range.id}>
                    Giá: {range.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="relative inline-flex items-center">
              <SlidersHorizontal
                className="w-3.5 h-3.5 text-ink-muted absolute left-3 pointer-events-none"
                aria-hidden="true"
              />
              <select
                id="tours-sort-select"
                name="sort_by"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                aria-label="Sắp xếp trải nghiệm"
                className="h-10 pl-8 pr-8 rounded-xl bg-canvas border border-border text-xs font-medium text-ink focus:border-accent cursor-pointer"
              >
                <option value="default">Sắp xếp: Đề xuất</option>
                <option value="price_asc">Giá: Thấp đến cao</option>
                <option value="price_desc">Giá: Cao đến thấp</option>
                <option value="duration_asc">Thời lượng: Ngắn đến dài</option>
                <option value="rating_desc">Đánh giá cao nhất</option>
              </select>
            </div>

            <div className="ml-auto">{viewSwitch}</div>
          </div>
        </div>

        {(aiMode || aiError) && (
          <div className="mt-3 pt-3 border-t border-border flex flex-wrap items-center gap-2 text-xs">
            {aiMode === 'semantic' && (
              <StatusBadge tone="crimson">
                <Sparkles className="w-3 h-3 mr-1 inline" aria-hidden="true" />
                Kết quả sắp xếp theo ngữ nghĩa AI
              </StatusBadge>
            )}
            {aiMode === 'keyword' && (
              <StatusBadge tone="neutral">Tìm theo từ khóa</StatusBadge>
            )}
            {aiError && <StatusBadge tone="warning">{aiError}</StatusBadge>}
          </div>
        )}
      </section>

      {/* Craft Category Tabs */}
      <div className="mt-5">
        <FilterTabs
          items={filterTabItems}
          value={selectedCraft}
          onChange={(next) => {
            setSelectedCraft(next);
            if (aiOrderedIds !== null) {
              setAiOrderedIds(null);
              setAiMode(null);
            }
          }}
          variant="crimson"
          tone="canvas"
          ariaLabel="Lọc theo danh mục nghề thủ công"
          className="py-1"
        />
      </div>

      {/* Active Filter Summary Chips */}
      {hasFilters && (
        <div className="mt-4 flex flex-wrap items-center gap-2 border-y border-border py-2.5">
          <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-muted">
            Đang lọc:
          </span>
          {activeFilterChips.map((chip) => (
            <span
              key={chip.key}
              className="inline-flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-full border border-border bg-surface text-[11px] font-medium text-ink-body"
            >
              <span className="max-w-[220px] truncate">{chip.label}</span>
              <button
                type="button"
                onClick={chip.onRemove}
                aria-label={`Bỏ lọc ${chip.label}`}
                className="w-5 h-5 rounded-full inline-flex items-center justify-center text-ink-muted hover:text-accent hover:bg-accent-soft transition-colors cursor-pointer"
              >
                <X className="w-3 h-3" aria-hidden="true" />
              </button>
            </span>
          ))}
          <button
            type="button"
            onClick={resetFilters}
            className="ml-auto inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-ink-body hover:text-accent transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            <span>Xóa tất cả bộ lọc</span>
          </button>
        </div>
      )}

      {/* Mobile Filter Drawer */}
      <Modal
        open={filterModalOpen}
        onClose={() => setFilterModalOpen(false)}
        title="Bộ lọc trải nghiệm"
        description="Tinh chỉnh suất mở, khoảng giá và cách sắp xếp hành trình."
        size="md"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={resetFilters}
            >
              Đặt lại
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => setFilterModalOpen(false)}
            >
              Xem {filteredTours.length} hành trình
            </Button>
          </>
        }
      >
        <div className="space-y-5">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-muted mb-2">
              Suất mở đặt
            </p>
            <button
              type="button"
              onClick={() => setOnlyAvailable((v) => !v)}
              aria-pressed={onlyAvailable}
              className={`w-full h-11 px-4 rounded-xl border text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
                onlyAvailable
                  ? 'border-moss bg-moss text-white'
                  : 'border-border bg-canvas text-ink-body'
              }`}
            >
              <CalendarCheck2 className="w-4 h-4" aria-hidden="true" />
              <span>Chỉ hiện trải nghiệm còn suất</span>
            </button>
          </div>

          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-muted mb-2">
              Khoảng giá
            </p>
            <div role="group" aria-label="Lọc theo khoảng giá" className="flex flex-wrap gap-2">
              {PRICE_RANGES.map((range) => {
                const active = priceRange === range.id;
                return (
                  <button
                    key={range.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setPriceRange(range.id)}
                    className={`min-h-10 px-3.5 py-2 rounded-full border text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
                      active
                        ? 'border-accent bg-accent text-white'
                        : 'border-border bg-canvas text-ink-body'
                    }`}
                  >
                    {range.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label
              htmlFor="mobile-sort-select"
              className="block text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-muted mb-2"
            >
              Sắp xếp
            </label>
            <select
              id="mobile-sort-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="w-full h-11 px-3 rounded-xl bg-canvas border border-border text-sm font-medium text-ink focus:border-accent cursor-pointer"
            >
              <option value="default">Đề xuất</option>
              <option value="price_asc">Giá: Thấp đến cao</option>
              <option value="price_desc">Giá: Cao đến thấp</option>
              <option value="duration_asc">Thời lượng: Ngắn đến dài</option>
              <option value="rating_desc">Đánh giá cao nhất</option>
            </select>
          </div>

          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-muted mb-2">
              Cách hiển thị
            </p>
            {viewSwitch}
          </div>
        </div>
      </Modal>

      {/* Error State */}
      {error && !loading && activeTours.length === 0 ? (
        <div className="mt-8">
          <ErrorState
            title="Không thể tải danh sách trải nghiệm"
            message={error}
            onRetry={() => {
              void refreshAll();
            }}
          />
        </div>
      ) : loading && activeTours.length === 0 ? (
        <div className="mt-8">
          <SkeletonState variant="cards" count={6} />
        </div>
      ) : filteredTours.length === 0 ? (
        <div className="mt-8">
          <EmptyState
            icon={<Compass className="w-6 h-6" aria-hidden="true" />}
            title="Không tìm thấy trải nghiệm khớp bộ lọc"
            description="Hãy thử bỏ lọc 'Còn suất mở đặt', đổi từ khóa tìm kiếm hoặc chọn một nhóm nghề thủ công khác."
            action={
              <Button variant="primary" size="sm" onClick={resetFilters}>
                Xem tất cả trải nghiệm đang mở
              </Button>
            }
          />
        </div>
      ) : scrollLayout === 'horizontal' ? (
        <div className="mt-7">
          <HorizontalScrollArea
            variant="carousel"
            tone="canvas"
            wheelToHorizontal
            ariaLabel="Danh sách trải nghiệm cuộn ngang"
            contentClassName="flex items-stretch gap-5 pb-3 pt-1 px-0.5 snap-x snap-proximity stagger"
          >
            {filteredTours.map((tour) => (
              <div
                key={tour.id}
                className="w-[292px] sm:w-[336px] lg:w-[356px] shrink-0 snap-start flex flex-col [&>a]:h-full"
              >
                <TourCard
                  tour={tour}
                  provider={providerById.get(tour.providerId)}
                  reviews={reviewsByTour.get(tour.id) || []}
                  slots={slotsByTour.get(tour.id) || []}
                  now={now}
                  onNavigate={onNavigate}
                />
              </div>
            ))}
          </HorizontalScrollArea>
        </div>
      ) : !hasFilters && filteredTours.length >= 4 ? (
        <div className="mt-7 space-y-7">
          <TourCard
            variant="featured"
            tour={filteredTours[0]}
            provider={providerById.get(filteredTours[0].providerId)}
            reviews={reviewsByTour.get(filteredTours[0].id) || []}
            slots={slotsByTour.get(filteredTours[0].id) || []}
            now={now}
            onNavigate={onNavigate}
          />
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-7 ra-tours-stagger">
            {filteredTours.slice(1).map((tour, idx) => (
              <div key={tour.id} className={idx >= 3 ? 'cv-card-row h-full' : 'h-full'}>
                <TourCard
                  tour={tour}
                  provider={providerById.get(tour.providerId)}
                  reviews={reviewsByTour.get(tour.id) || []}
                  slots={slotsByTour.get(tour.id) || []}
                  now={now}
                  onNavigate={onNavigate}
                />
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="mt-7 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-7 ra-tours-stagger">
          {filteredTours.map((tour, idx) => (
            <div key={tour.id} className={idx >= 3 ? 'cv-card-row h-full' : 'h-full'}>
              <TourCard
                tour={tour}
                provider={providerById.get(tour.providerId)}
                reviews={reviewsByTour.get(tour.id) || []}
                slots={slotsByTour.get(tour.id) || []}
                now={now}
                onNavigate={onNavigate}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
