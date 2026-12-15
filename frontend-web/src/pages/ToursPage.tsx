import React, { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { CRAFT_CATEGORIES, type CraftCategory } from '../types/domain';
import { TourCard } from '../components/TourCard';

const CATEGORIES: Array<'Tất cả' | CraftCategory> = [
  'Tất cả',
  ...CRAFT_CATEGORIES,
];

export function ToursPage({
  initialQuery = '',
  initialCraft = 'Tất cả',
  onNavigate,
}: {
  initialQuery?: string;
  initialCraft?: 'Tất cả' | CraftCategory;
  onNavigate: (to: string) => void;
}) {
  const { data } = useApp();
  const [query, setQuery] = useState(initialQuery);
  const [selectedCraft, setSelectedCraft] = useState<'Tất cả' | CraftCategory>(
    initialCraft
  );
  const [sortBy, setSortBy] = useState<'default' | 'price_asc' | 'price_desc'>(
    'default'
  );

  useEffect(() => {
    setSelectedCraft(initialCraft);
  }, [initialCraft]);

  useEffect(() => {
    setQuery(initialQuery);
  }, [initialQuery]);

  const filteredTours = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = data.tours.filter((tour) => {
      if (!tour.isActive) return false;
      if (selectedCraft !== 'Tất cả' && tour.craft !== selectedCraft) {
        return false;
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

    if (sortBy === 'price_asc') {
      return [...list].sort((a, b) => a.pricePerPerson - b.pricePerPerson);
    }
    if (sortBy === 'price_desc') {
      return [...list].sort((a, b) => b.pricePerPerson - a.pricePerPerson);
    }
    return list;
  }, [data.tours, data.providers, query, selectedCraft, sortBy]);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-border-warm">
        <div>
          <p className="text-xs font-semibold tracking-[0.14em] text-accent uppercase mb-2">
            Khám phá làng nghề
          </p>
          <h1 className="font-display font-bold text-3xl sm:text-4xl text-ink text-balance">
            Trải nghiệm làng nghề
          </h1>
          <p className="mt-2 text-sm text-ink-muted">
            Chọn nghề thủ công yêu thích, đăng nhập tài khoản Khách để đặt suất,
            check-in QR và tích lũy dấu ấn.
          </p>
        </div>
        <p className="inline-flex self-start md:self-auto px-3 py-1.5 rounded-full bg-accent-soft text-sm font-medium text-accent tabular-nums">
          {filteredTours.length} trải nghiệm
        </p>
      </div>

      {/* Search & Sort Row */}
      <div className="mt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search
            className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Tìm kiếm trải nghiệm"
            placeholder="Tìm tên tour, làng nghề, địa điểm..."
            className="h-11 w-full pl-9 pr-3 rounded-lg bg-surface border border-border text-sm text-ink shadow-[var(--shadow-soft)] focus:outline-none focus:border-accent"
          />
        </div>

        <select
          value={sortBy}
          onChange={(e) =>
            setSortBy(e.target.value as 'default' | 'price_asc' | 'price_desc')
          }
          aria-label="Sắp xếp trải nghiệm"
          className="h-11 px-3 rounded-lg bg-surface border border-border text-sm text-ink shadow-[var(--shadow-soft)] focus:outline-none focus:border-accent"
        >
          <option value="default">Đề xuất</option>
          <option value="price_asc">Giá thấp đến cao</option>
          <option value="price_desc">Giá cao đến thấp</option>
        </select>
      </div>

      {/* All 12 Craft Village Category Filter Tabs */}
      <div
        role="tablist"
        aria-label="Lọc theo tất cả các loại làng nghề"
        className="mt-4 flex flex-wrap items-center gap-1.5 p-1.5 bg-surface-muted rounded-xl"
      >
        {CATEGORIES.map((cat) => {
          const active = selectedCraft === cat;
          return (
            <button
              key={cat}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSelectedCraft(cat)}
              className={`inline-flex items-center justify-center min-h-11 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-accent text-surface shadow-sm'
                  : 'text-ink-muted hover:text-ink hover:bg-surface/70'
              }`}
            >
              {cat}
            </button>
          );
        })}
      </div>

      {/* Grid */}
      {filteredTours.length === 0 ? (
        <div className="mt-12 rounded-xl border border-border-warm bg-surface p-10 text-center">
          <p className="font-display text-lg font-semibold text-ink">
            Không tìm thấy trải nghiệm phù hợp
          </p>
          <p className="mt-1.5 text-sm text-ink-muted">
            Thử đổi từ khóa tìm kiếm hoặc chọn lại danh mục làng nghề khác.
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setSelectedCraft('Tất cả');
            }}
            className="mt-4 px-4 py-2 rounded-lg bg-accent text-surface text-sm font-medium hover:bg-accent-hover transition-colors cursor-pointer"
          >
            Xem tất cả trải nghiệm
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
