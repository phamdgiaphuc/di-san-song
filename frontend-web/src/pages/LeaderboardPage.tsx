import React from 'react';
import { Award, MapPin, ShieldAlert, Star } from 'lucide-react';
import { useApp } from '../context/AppContext';

export function LeaderboardPage({
  onNavigate,
}: {
  onNavigate: (to: string) => void;
}) {
  const { data } = useApp();
  const entries = data.leaderboard;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 sm:py-12">
      <div className="pb-6 border-b border-border-warm">
        <p className="text-xs font-semibold tracking-[0.14em] text-accent uppercase">
          Bảng xếp hạng theo tuần (chuẩn PRD FR-010)
        </p>
        <h1 className="mt-2 font-display font-bold text-3xl sm:text-4xl text-ink">
          Bảng xếp hạng làng nghề tuần này
        </h1>
        <p className="mt-2.5 text-sm sm:text-base text-ink-muted max-w-2xl">
          Điểm tuần = 0,4 × Social (like, bình luận, chia sẻ, theo dõi, click trong tuần) + 0,6 × Experience
          (sao trung bình × 2 + số đánh giá + số đơn hoàn tất). Hệ thống tự gắn cờ chống gian lận tương tác.
        </p>
      </div>

      <div className="mt-8 overflow-x-auto rounded-xl border border-border-warm bg-surface">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-border-warm bg-cream text-xs font-semibold text-ink-muted">
              <th className="py-3.5 px-4 w-16">Hạng</th>
              <th className="py-3.5 px-4">Làng nghề & Nghệ nhân</th>
              <th className="py-3.5 px-4">Nghề</th>
              <th className="py-3.5 px-4 text-right">Social (40%)</th>
              <th className="py-3.5 px-4 text-right">Experience (60%)</th>
              <th className="py-3.5 px-4 text-right">Đánh giá</th>
              <th className="py-3.5 px-4 text-right">Điểm tuần</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-parchment text-sm">
            {entries.map((entry) => (
              <tr key={entry.provider.id} className="hover:bg-cream transition-colors">
                <td className="py-4 px-4 font-mono font-semibold text-ink tabular-nums">
                  #{entry.rank}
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
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-warning-soft text-warning-strong"
                      >
                        <ShieldAlert className="w-3 h-3" />
                        Cảnh báo
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-ink-muted flex items-center gap-1 mt-0.5">
                    <MapPin className="w-3 h-3 shrink-0" />
                    <span>{entry.provider.address}</span>
                  </p>
                </td>
                <td className="py-4 px-4 text-ink-muted whitespace-nowrap">
                  {entry.provider.craft}
                </td>
                <td className="py-4 px-4 text-right font-mono tabular-nums text-ink">
                  {entry.socialScore.toFixed(1)}
                </td>
                <td className="py-4 px-4 text-right font-mono tabular-nums text-ink">
                  {entry.experienceScore.toFixed(1)}
                </td>
                <td className="py-4 px-4 text-right tabular-nums">
                  <span className="inline-flex items-center gap-1 text-ink">
                    <Star className="w-3.5 h-3.5 fill-[#C97B2B] text-[#C97B2B]" />
                    <span>{entry.avgRating || '—'}</span>
                    <span className="text-xs text-ink-muted">({entry.reviewCount})</span>
                  </span>
                </td>
                <td className="py-4 px-4 text-right font-mono font-bold text-accent tabular-nums">
                  <span className="inline-flex items-center gap-1">
                    {entry.rank === 1 && (
                      <Award className="w-4 h-4 text-accent" aria-hidden="true" />
                    )}
                    {entry.weeklyScore.toFixed(1)}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
