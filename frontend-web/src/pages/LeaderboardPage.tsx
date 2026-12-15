import React, { useMemo, useState } from 'react';
import { Award, MapPin, Search, ShieldAlert, ShieldCheck, Star, Trophy } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { CraftGlyph, HeritageStampSeal } from '../components/HeritageVisuals';

export function LeaderboardPage({
  onNavigate,
}: {
  onNavigate: (to: string) => void;
}) {
  const { data } = useApp();
  const [query, setQuery] = useState('');
  const entries = data.leaderboard;
  const topThree = entries.slice(0, 3);

  const maxWeekly = useMemo(
    () => Math.max(1, ...entries.map((e) => e.weeklyScore)),
    [entries]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (e) =>
        e.provider.name.toLowerCase().includes(q) ||
        e.provider.craft.toLowerCase().includes(q) ||
        e.provider.address.toLowerCase().includes(q) ||
        e.provider.artisanName.toLowerCase().includes(q)
    );
  }, [entries, query]);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-8">
      {/* Editorial Header & Formula Callout */}
      <div className="rounded-3xl border border-border-warm bg-surface p-6 sm:p-8 shadow-[var(--shadow-soft)] relative overflow-hidden">
        <div className="absolute inset-0 lattice opacity-45 pointer-events-none" aria-hidden="true" />
        <div className="relative flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="max-w-2xl">
            <span className="eyebrow-pill">
              <Trophy className="w-3.5 h-3.5" />
              Bảng vàng tuần · Chuẩn PRD FR-010
            </span>
            <h1 className="mt-3 font-display font-bold text-3xl sm:text-4xl text-ink">
              Bảng xếp hạng Làng nghề truyền thống
            </h1>
            <p className="mt-2.5 text-sm sm:text-base text-ink-muted leading-relaxed">
              Vinh danh những xưởng thủ công được cộng đồng yêu mến và có chất lượng hướng dẫn xuất sắc nhất trong tuần.
            </p>
          </div>

          <div className="rounded-2xl bg-cream border border-border-warm p-4 text-xs space-y-1.5 shrink-0 lg:max-w-sm">
            <p className="font-bold text-ink inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-success" />
              <span>Công thức chấm điểm chống gian lận</span>
            </p>
            <p className="font-mono text-[11px] text-accent font-semibold">
              Điểm Tuần = 0,4 × Social + 0,6 × Experience
            </p>
            <p className="text-[11px] text-ink-muted leading-snug">
              Tương tác bất thường bị gắn cờ tự động; điểm trải nghiệm chỉ tính từ khách đã check-in thực tế.
            </p>
          </div>
        </div>
      </div>

      {/* Top 3 Podium Showcase */}
      {topThree.length > 0 && !query.trim() && (
        <section aria-label="Top 3 Làng nghề dẫn đầu" className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {topThree.map((entry, idx) => {
            const isChampion = idx === 0;
            return (
              <a
                key={entry.provider.id}
                href={`/providers/${entry.provider.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate(`/providers/${entry.provider.id}`);
                }}
                className={`group relative rounded-3xl border p-6 transition-all duration-300 hover:-translate-y-1 flex flex-col justify-between ${
                  isChampion
                    ? 'border-gold-border bg-surface shadow-[var(--shadow-card)] ring-1 ring-gold-border/40'
                    : 'border-border-warm bg-surface shadow-[var(--shadow-soft)] hover:shadow-[var(--shadow-card)]'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span
                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${
                        isChampion
                          ? 'bg-gold-soft text-gold border border-gold-border'
                          : idx === 1
                            ? 'bg-neutral-soft text-ink'
                            : 'bg-accent-soft text-accent'
                      }`}
                    >
                      {isChampion && <Award className="w-3.5 h-3.5" />}
                      Hạng #{entry.rank}
                    </span>
                    <h2 className="mt-3.5 font-display font-bold text-xl text-ink group-hover:text-accent transition-colors">
                      {entry.provider.name}
                    </h2>
                    <p className="text-xs font-medium text-ink-body mt-0.5">
                      {entry.provider.artisanName}
                    </p>
                    <p className="text-xs text-ink-muted inline-flex items-center gap-1 mt-1.5">
                      <MapPin className="w-3.5 h-3.5 text-accent/80 shrink-0" />
                      <span>{entry.provider.address}</span>
                    </p>
                  </div>

                  <HeritageStampSeal
                    title={entry.provider.stampTitle}
                    location={entry.provider.craft}
                    size="sm"
                    tilted={isChampion}
                  />
                </div>

                <div className="mt-5 pt-4 border-t border-dashed border-border-warm flex items-end justify-between gap-2">
                  <div className="space-y-1 text-xs">
                    <span className="inline-flex items-center gap-1 font-semibold text-ink">
                      <Star className="w-3.5 h-3.5 fill-[#E5A034] text-[#E5A034]" />
                      {entry.avgRating || '5.0'}
                      <span className="font-normal text-ink-muted">
                        ({entry.reviewCount} đánh giá)
                      </span>
                    </span>
                    <p className="font-mono text-[11px] text-ink-muted">
                      Social {entry.socialScore.toFixed(1)} · Exp {entry.experienceScore.toFixed(1)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-ink-muted">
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
        </section>
      )}

      {/* Search & Full Ranking Table */}
      <section className="rounded-3xl border border-border-warm bg-surface shadow-[var(--shadow-soft)] overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-border-warm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="font-display font-bold text-lg text-ink">
            Bảng tổng sắp chi tiết ({filtered.length} làng nghề)
          </h2>
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm làng nghề, nghệ nhân, nghề..."
              className="w-full h-10 pl-9 pr-3 rounded-xl bg-canvas border border-border text-xs text-ink"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-border-warm bg-cream text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                <th className="py-3.5 px-4 w-16">Hạng</th>
                <th className="py-3.5 px-4">Làng nghề &amp; Nghệ nhân</th>
                <th className="py-3.5 px-4">Nghề</th>
                <th className="py-3.5 px-4 text-right">Social (40%)</th>
                <th className="py-3.5 px-4 text-right">Experience (60%)</th>
                <th className="py-3.5 px-4 text-right">Đánh giá</th>
                <th className="py-3.5 px-4 text-right w-40">Điểm tuần</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-warm/70 text-sm">
              {filtered.map((entry) => {
                const barWidth = Math.max(
                  8,
                  Math.round((entry.weeklyScore / maxWeekly) * 100)
                );
                return (
                  <tr
                    key={entry.provider.id}
                    className="hover:bg-surface-muted/45 transition-colors"
                  >
                    <td className="py-4 px-4 font-mono font-bold text-ink tabular-nums">
                      <span
                        className={`inline-flex items-center justify-center w-8 h-8 rounded-xl text-xs ${
                          entry.rank === 1
                            ? 'bg-gold-soft text-gold border border-gold-border'
                            : entry.rank <= 3
                              ? 'bg-accent-soft text-accent'
                              : 'bg-surface-muted text-ink-muted'
                        }`}
                      >
                        #{entry.rank}
                      </span>
                    </td>
                    <td className="py-4 px-4">
                      <div className="flex items-center gap-2 flex-wrap">
                        <a
                          href={`/providers/${entry.provider.id}`}
                          onClick={(e) => {
                            e.preventDefault();
                            onNavigate(`/providers/${entry.provider.id}`);
                          }}
                          className="font-semibold text-ink hover:text-accent transition-colors"
                        >
                          {entry.provider.name}
                        </a>
                        {entry.antiCheatFlags && entry.antiCheatFlags.length > 0 && (
                          <span
                            title={`Cờ chống gian lận: ${entry.antiCheatFlags.join(', ')}`}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-warning-soft text-warning-strong"
                          >
                            <ShieldAlert className="w-3 h-3" />
                            Cảnh báo tương tác
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-ink-muted flex items-center gap-1 mt-0.5">
                        <MapPin className="w-3 h-3 text-accent/80 shrink-0" />
                        <span>
                          {entry.provider.artisanName} · {entry.provider.address}
                        </span>
                      </p>
                    </td>
                    <td className="py-4 px-4 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface-muted text-xs font-medium text-ink-body">
                        <CraftGlyph craft={entry.provider.craft} className="w-3.5 h-3.5 text-accent" />
                        {entry.provider.craft}
                      </span>
                    </td>
                    <td className="py-4 px-4 text-right font-mono text-xs tabular-nums text-ink-body">
                      {entry.socialScore.toFixed(1)}
                    </td>
                    <td className="py-4 px-4 text-right font-mono text-xs tabular-nums text-ink-body">
                      {entry.experienceScore.toFixed(1)}
                    </td>
                    <td className="py-4 px-4 text-right tabular-nums">
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-ink">
                        <Star className="w-3.5 h-3.5 fill-[#E5A034] text-[#E5A034]" />
                        <span>{entry.avgRating || '—'}</span>
                        <span className="text-ink-muted font-normal">({entry.reviewCount})</span>
                      </span>
                    </td>
                    <td className="py-4 px-4 text-right">
                      <div className="flex flex-col items-end gap-1">
                        <span className="font-mono font-bold text-base text-accent tabular-nums inline-flex items-center gap-1">
                          {entry.rank === 1 && (
                            <Award className="w-4 h-4 text-gold" aria-hidden="true" />
                          )}
                          {entry.weeklyScore.toFixed(1)}
                        </span>
                        <div className="w-24 h-1.5 rounded-full bg-surface-muted overflow-hidden">
                          <div
                            className="h-full rounded-full bg-accent"
                            style={{ width: `${barWidth}%` }}
                          />
                        </div>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {filtered.length === 0 && (
            <p className="py-10 text-center text-sm text-ink-muted">
              Không tìm thấy làng nghề khớp từ khóa &ldquo;{query}&rdquo;.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
