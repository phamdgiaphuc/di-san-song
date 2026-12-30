// Lucian UX/UI Prompt #008 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#008
import React, { useEffect, useRef, useState } from 'react';
import './lucian-008.css';

export interface LucianCopyButtonProps {
  value: string;
  label?: string;
  copiedLabel?: string;
  displayText?: string;
  compact?: boolean;
  className?: string;
  onCopied?: () => void;
}

function writeClipboard(text: string) {
  if (typeof navigator !== 'undefined' && navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text).catch(() => undefined);
    return;
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  } catch {
    // ignore clipboard errors
  }
}

export function LucianCopyButton({
  value,
  label = 'Sao chép',
  copiedLabel = 'Đã chép',
  displayText,
  compact = false,
  className = '',
  onCopied,
}: LucianCopyButtonProps) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleCopy = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    writeClipboard(value);
    setCopied(true);
    onCopied?.();
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setCopied(false);
    }, 1800);
  };

  const icons = (
    <>
      <svg className="u008-cp" viewBox="0 0 24 24" aria-hidden="true">
        <rect x="8.5" y="8.5" width="11" height="11" rx="2.5" />
        <path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" />
      </svg>
      <svg className="u008-ok" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5.5 12.5l4.2 4.2L18.5 8" />
      </svg>
    </>
  );

  if (displayText !== undefined) {
    return (
      <span className={`ux u008 ${copied ? 'is-copied' : ''} ${className}`}>
        <span className="u008-box">
          <code className="u008-code">{displayText}</code>
          <button
            type="button"
            onClick={handleCopy}
            className="u008-btn"
            aria-label={copied ? `${copiedLabel}: ${displayText}` : `${label}: ${displayText}`}
            title={copied ? copiedLabel : label}
          >
            {icons}
          </button>
          {!compact && (
            <span className="u008-tip" role="status" aria-live="polite">
              {copied ? copiedLabel : ''}
            </span>
          )}
        </span>
      </span>
    );
  }

  if (compact) {
    return (
      <span className={`ux u008 ${copied ? 'is-copied' : ''} ${className}`}>
        <button
          type="button"
          onClick={handleCopy}
          className="u008-btn is-compact"
          aria-label={copied ? copiedLabel : label}
          title={copied ? copiedLabel : label}
        >
          {icons}
        </button>
        <span className="sr-only" role="status" aria-live="polite">
          {copied ? copiedLabel : ''}
        </span>
      </span>
    );
  }

  return (
    <span className={`ux u008 ${copied ? 'is-copied' : ''} ${className}`}>
      <button
        type="button"
        onClick={handleCopy}
        className="u008-pill"
        aria-label={copied ? copiedLabel : label}
      >
        <span className="u008-ic">{icons}</span>
        <span className="u008-lbl">{copied ? copiedLabel : label}</span>
      </button>
    </span>
  );
}
