import React from 'react';
import { Award, CheckCircle2, Stamp, Tag } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { HeritageStampSeal } from '../components/HeritageVisuals';

export function PassportPage({ onNavigate }: { onNavigate: (to: string) => void }) {
  const { data, currentUser } = useApp();
  if (!currentUser || currentUser.role !== 'customer') return null;

  const passport = data.passport;
  const stamps = passport?.stamps || [];
  const badges = passport?.badges || [];

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10">
      <div className="rounded-2xl border border-[#E4DAC9] bg-[#FFFDF8] p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div>
          <p className="text-xs font-semibold tracking-[0.14em] text-[#AD421E] uppercase">
            Hộ chiếu Di sản cá nhân · {passport?.levelLabel || 'Người khám phá'}
          </p>
          <h1 className="mt-2 font-display font-bold text-3xl text-[#2C221A]">
            {currentUser.name}
          </h1>
          <p className="mt-2 text-sm text-[#6C5E52]">
            Con dấu được đóng tự động và duy nhất cho chủ đơn khi nghệ nhân xác nhận hoàn tất buổi trải nghiệm.
          </p>
          <div className="mt-4 flex flex-wrap gap-3 text-xs">
            <span className="px-3 py-1.5 rounded-full bg-[#F9EBE4] text-[#AD421E] font-semibold">
              {passport?.totalStamps || 0} con dấu đã sưu tầm
            </span>
            <span className="px-3 py-1.5 rounded-full bg-[#EFE6D6] text-[#2C221A] font-semibold">
              {passport?.distinctCrafts || 0} nghề thủ công khác nhau
            </span>
          </div>
        </div>
        <HeritageStampSeal
          title={passport?.level === 'ambassador' ? 'Đại sứ' : 'Di sản'}
          location={`${passport?.totalStamps || 0} dấu`}
          size="lg"
        />
      </div>

      {/* Rewards & Vouchers */}
      <section className="mt-10">
        <h2 className="font-display font-bold text-2xl text-[#2C221A] mb-4 flex items-center gap-2">
          <Award className="w-5 h-5 text-[#AD421E]" />
          <span>Huy hiệu & Ưu đãi đã mở khóa</span>
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {badges.map((b) => (
            <div
              key={b.id}
              className={`rounded-xl border p-5 ${
                b.unlocked
                  ? 'border-[#AD421E] bg-[#FFFDF8]'
                  : 'border-[#E4DAC9] bg-[#F7F0E3]/70'
              }`}
            >
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className={b.unlocked ? 'text-[#166534]' : 'text-[#6C5E52]'}>
                  {b.unlocked ? (
                    <span className="inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Đã mở khóa
                    </span>
                  ) : (
                    b.requirementLabel
                  )}
                </span>
                <span className="font-mono">
                  {b.progressCurrent}/{b.progressTarget}
                </span>
              </div>
              <h3 className="mt-2 font-display font-semibold text-lg text-[#2C221A]">
                {b.title}
              </h3>
              <p className="mt-1.5 text-xs text-[#6C5E52] leading-relaxed">{b.description}</p>
              {b.rewardCode && (
                <div className="mt-3 inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#DCFCE7] text-[#166534] font-mono text-xs font-bold">
                  <Tag className="w-3.5 h-3.5" />
                  Mã giảm giá: {b.rewardCode}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Stamp Collection */}
      <section className="mt-10">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-display font-bold text-2xl text-[#2C221A] flex items-center gap-2">
            <Stamp className="w-5 h-5 text-[#AD421E]" />
            <span>Bộ sưu tập con dấu ({stamps.length})</span>
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('/journey')}
            className="text-sm font-medium text-[#AD421E] hover:underline cursor-pointer"
          >
            Xem Hành trình đặt chỗ →
          </button>
        </div>

        {stamps.length === 0 ? (
          <div className="rounded-xl border border-[#E4DAC9] bg-[#FFFDF8] p-8 text-center">
            <p className="text-sm text-[#6C5E52]">
              Hoàn thành trải nghiệm tại làng nghề để nhận con dấu đầu tiên!
            </p>
            <button
              type="button"
              onClick={() => onNavigate('/tours')}
              className="mt-4 px-5 py-2.5 rounded-lg bg-[#AD421E] text-white text-sm font-medium cursor-pointer"
            >
              Đặt trải nghiệm ngay
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-5">
            {stamps.map((s) => (
              <div
                key={s.id}
                className="rounded-xl border border-[#E4DAC9] bg-[#FFFDF8] p-5 flex items-center gap-4"
              >
                <HeritageStampSeal title={s.title} location={s.craft} size="sm" />
                <div className="min-w-0">
                  <span className="text-[11px] font-semibold text-[#AD421E] uppercase">
                    {s.craft}
                  </span>
                  <h3 className="font-display font-bold text-base text-[#2C221A] truncate">
                    {s.village}
                  </h3>
                  <p className="text-xs text-[#6C5E52] mt-1">
                    Ngày đóng dấu:{' '}
                    {new Date(s.stampedAt).toLocaleDateString('vi-VN')}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
