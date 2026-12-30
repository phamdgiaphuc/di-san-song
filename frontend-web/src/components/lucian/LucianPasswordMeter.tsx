// Lucian UX/UI Prompt #036 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#036
import React, { useId, useState } from 'react';
import './lucian-036.css';

export interface LucianPasswordMeterProps {
  id?: string;
  value: string;
  onChange: (next: string) => void;
  label?: string;
  placeholder?: string;
  required?: boolean;
  minLength?: number;
  invalid?: boolean;
  describedBy?: string;
  autoComplete?: string;
}

const LEVELS: Array<[string, string]> = [
  ['Nhập mật khẩu', 'var(--ux-line-2)'],
  ['Yếu', 'var(--color-danger-strong)'],
  ['Trung bình', 'var(--color-warning-strong)'],
  ['Khá', 'var(--color-gold-bright)'],
  ['Mạnh', 'var(--ux-mint)'],
];

export function LucianPasswordMeter({
  id,
  value,
  onChange,
  label = 'Mật khẩu (tối thiểu 8 ký tự)',
  placeholder = 'Tạo mật khẩu bảo mật',
  required = true,
  minLength = 8,
  invalid = false,
  describedBy,
  autoComplete = 'new-password',
}: LucianPasswordMeterProps) {
  const autoId = useId();
  const inputId = id || `u036-${autoId}`;
  const rulesId = `${inputId}-rules`;
  const [show, setShow] = useState(false);

  const rules = [
    { key: 'len', label: `${minLength}+ ký tự`, ok: value.length >= minLength },
    { key: 'case', label: 'Chữ hoa & thường', ok: /[a-z]/.test(value) && /[A-Z]/.test(value) },
    { key: 'num', label: 'Có chữ số', ok: /\d/.test(value) },
    { key: 'sym', label: 'Ký tự đặc biệt', ok: /[^A-Za-z0-9]/.test(value) },
  ];

  const metCount = rules.reduce((acc, r) => acc + (r.ok ? 1 : 0), 0);
  const lv = value ? Math.max(1, metCount) : 0;
  const [lvText, lvColor] = LEVELS[lv];
  const mergedDescribedBy = [rulesId, describedBy].filter(Boolean).join(' ');

  return (
    <div
      className={`ux u036 ${show ? 'is-show' : ''}`}
      style={{ ['--lv' as string]: lvColor }}
    >
      <label className="u036-lab" htmlFor={inputId}>
        {label}
        {required && (
          <>
            <span className="u036-req" aria-hidden="true">*</span>
            <span className="sr-only"> (bắt buộc)</span>
          </>
        )}
      </label>
      <div className="u036-box">
        <input
          id={inputId}
          className="u036-in"
          type={show ? 'text' : 'password'}
          required={required}
          minLength={minLength}
          autoComplete={autoComplete}
          placeholder={placeholder}
          aria-invalid={invalid || undefined}
          aria-describedby={mergedDescribedBy}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          className="u036-eye"
          type="button"
          aria-label={show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
          aria-pressed={show}
          onClick={() => setShow((prev) => !prev)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <g className="u036-lid">
              <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
            </g>
            <circle className="u036-pupil" cx="12" cy="12" r="3" />
            <path className="u036-slash" d="M4 4l16 16" />
          </svg>
        </button>
      </div>
      <div
        className="u036-meter"
        role="meter"
        aria-label="Độ mạnh mật khẩu"
        aria-valuemin={0}
        aria-valuemax={4}
        aria-valuenow={lv}
      >
        {[0, 1, 2, 3].map((idx) => (
          <i key={idx} className={idx < lv ? 'on' : ''} />
        ))}
      </div>
      <p className="u036-lv">
        <span>Độ mạnh</span>
        <b aria-live="polite">{lvText}</b>
      </p>
      <ul id={rulesId} className="u036-rules">
        {rules.map((rule) => (
          <li key={rule.key} className={`u036-r ${rule.ok ? 'ok' : ''}`}>
            <i aria-hidden="true">
              <svg viewBox="0 0 20 20">
                <path d="M5.5 10.5l3 3 6-6.5" />
              </svg>
            </i>
            <span>{rule.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
