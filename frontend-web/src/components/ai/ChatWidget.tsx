import React, { useEffect, useRef, useState } from 'react';
import { Calendar, MessageCircle, Send, Sparkles, Trash2, X } from 'lucide-react';
import { aiChatStream, type AiChatCard, type AiChatMessage } from '../../api/client';
import { useApp } from '../../context/AppContext';
import { formatSlotDate, formatVND } from '../../utils/business';
import { sanitizeAssistantText } from '../../utils/chatFormat';
import { hasBookableOpenSlot, isSlotBookableNow } from '../../utils/workflow';

const STORAGE_KEY = 'disansong_ai_chat_v1';

interface UiMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  sig?: string;
  cards?: AiChatCard[];
  error?: boolean;
}

const STARTER_PROMPTS = [
  'Cuối tuần có tour làm gốm nào còn chỗ?',
  'Chính sách hoàn tiền khi hủy tour như thế nào?',
  'Xem các đơn đặt trải nghiệm của tôi',
];

function loadSavedMessages(): UiMessage[] {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m): m is UiMessage =>
          Boolean(m) &&
          (m.role === 'user' || m.role === 'assistant') &&
          typeof m.content === 'string' &&
          m.content.trim().length > 0
      )
      .map((m) =>
        m.role === 'assistant' && !m.error
          ? { ...m, content: sanitizeAssistantText(m.content) }
          : m
      )
      .filter((m) => m.content.trim().length > 0 || (m.cards && m.cards.length > 0))
      .slice(-20);
  } catch {
    return [];
  }
}

function renderFormattedText(text: string): React.ReactNode {
  const sanitized = sanitizeAssistantText(text);
  const parts = sanitized.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export function ChatWidget({ onNavigate }: { onNavigate: (to: string) => void }) {
  const { currentUser, aiStatus, data } = useApp();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<UiMessage[]>(() => loadSavedMessages());
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const endRef = useRef<HTMLDivElement | null>(null);
  const prevUserIdRef = useRef<string | null>(currentUser?.id || null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const now = new Date(nowMs);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  useEffect(() => {
    const curId = currentUser?.id || null;
    if (prevUserIdRef.current && prevUserIdRef.current !== curId) {
      abortRef.current?.abort();
      abortRef.current = null;
      setSending(false);
      setMessages([]);
      try {
        sessionStorage.removeItem(STORAGE_KEY);
      } catch {
        // ignore
      }
    }
    prevUserIdRef.current = curId;
  }, [currentUser?.id]);

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-20)));
    } catch {
      // ignore
    }
  }, [messages]);

  useEffect(() => {
    if (open) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  if (!aiStatus.enabled || !currentUser || currentUser.role !== 'customer') {
    return null;
  }

  const sendMessage = async (rawText: string) => {
    const text = rawText.trim().slice(0, 1000);
    if (!text || sending) return;

    const userMsg: UiMessage = { id: `u-${Date.now()}`, role: 'user', content: text };
    const assistantId = `a-${Date.now() + 1}`;
    const nextHistory: AiChatMessage[] = [
      ...messages
        .filter((m) => !m.error)
        .map((m) => ({
          role: m.role,
          content: (m.role === 'assistant' ? sanitizeAssistantText(m.content) : m.content)
            .trim()
            .slice(0, 1000),
          ...(m.role === 'assistant' && m.sig ? { sig: m.sig } : {}),
        }))
        .filter((m) => m.content.length > 0)
        .slice(-9),
      { role: 'user', content: text },
    ];

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setInput('');
    setSending(true);
    setMessages((prev) => [
      ...prev,
      userMsg,
      { id: assistantId, role: 'assistant', content: '' },
    ]);

    try {
      await aiChatStream(
        nextHistory,
        {
          onToken: (piece) => {
            if (controller.signal.aborted) return;
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, content: m.content + piece } : m))
            );
          },
          onTourCards: (cards) => {
            if (controller.signal.aborted) return;
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, cards } : m))
            );
          },
          onError: (errMsg) => {
            if (controller.signal.aborted) return;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: errMsg, error: true } : m
              )
            );
          },
          onDone: (sig?: string) => {
            if (controller.signal.aborted) return;
            setMessages((prev) =>
              prev.map((m) => {
                if (m.id !== assistantId) return m;
                const nextContent = !m.content.trim()
                  ? 'Mình chưa tìm được thông tin phù hợp. Bạn thử diễn đạt rõ hơn nhé!'
                  : m.content;
                return { ...m, content: nextContent, ...(sig ? { sig } : {}) };
              })
            );
          },
        },
        controller.signal
      );
    } catch (err) {
      if (
        controller.signal.aborted ||
        (err instanceof DOMException && err.name === 'AbortError')
      ) {
        return;
      }
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? { ...m, content: 'Trợ lý AI tạm hết lượt, vui lòng thử lại sau.', error: true }
            : m
        )
      );
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setSending(false);
      }
    }
  };

  const clearChat = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setSending(false);
    setMessages([]);
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  return (
    <div className="fixed bottom-20 lg:bottom-5 right-4 sm:right-5 z-50 flex flex-col items-end gap-3">
      {open && (
        <div
          role="dialog"
          aria-label="Trợ lý tư vấn Di Sản Sống"
          className="w-[min(92vw,390px)] h-[min(75vh,560px)] rounded-3xl border border-border-warm bg-surface shadow-[var(--shadow-lift)] flex flex-col overflow-hidden"
        >
          {/* Header */}
          <div className="px-4 py-3.5 bg-night text-white flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-xl bg-accent flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4 text-white" />
              </span>
              <div className="min-w-0">
                <p className="font-display font-bold text-sm truncate">Trợ lý Di Sản Sống</p>
                <p className="text-[10px] text-night-text">Chỉ tư vấn · Không tự đặt/hủy chỗ</p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={clearChat}
                  title="Xóa hội thoại phiên này"
                  aria-label="Xóa hội thoại phiên này"
                  className="w-8 h-8 rounded-lg hover:bg-white/10 inline-flex items-center justify-center text-night-text hover:text-white cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Đóng cửa sổ chat"
                className="w-8 h-8 rounded-lg hover:bg-white/10 inline-flex items-center justify-center text-night-text hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto heritage-scroll p-4 space-y-3 bg-canvas/70">
            {messages.length === 0 ? (
              <div className="space-y-3">
                <div className="rounded-2xl bg-surface border border-border-warm p-3.5 text-xs text-ink-body leading-relaxed">
                  Xin chào <strong>{currentUser.name}</strong>! Mình có thể giúp bạn tìm trải nghiệm làng nghề phù hợp, xem suất còn trống, chính sách hoàn tiền hoặc kiểm tra đơn đã đặt.
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void sendMessage(prompt)}
                      className="text-left px-3 py-1.5 rounded-xl border border-border bg-surface hover:border-accent text-[11px] font-medium text-ink-body hover:text-accent transition-colors cursor-pointer"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m, idx) => (
                <div key={m.id} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
                  <div
                    className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                      m.role === 'user'
                        ? 'bg-accent text-white rounded-br-sm'
                        : m.error
                          ? 'bg-danger-soft text-danger border border-danger-border rounded-bl-sm'
                          : 'bg-surface text-ink-body border border-border-warm rounded-bl-sm'
                    }`}
                  >
                    {(() => {
                      const isLast = idx === messages.length - 1;
                      if (m.role === 'assistant' && !m.error) {
                        const display = sanitizeAssistantText(m.content);
                        if (display) return renderFormattedText(display);
                        if (m.cards && m.cards.length > 0) {
                          return 'Mình đã tìm thấy các trải nghiệm phù hợp ở thẻ bên dưới. Bạn bấm vào thẻ để xem chi tiết và đặt chỗ nhé!';
                        }
                        if (sending && isLast) {
                          return (
                            <span
                              role="status"
                              aria-label="Trợ lý đang tra cứu thông tin"
                              className="inline-flex items-center gap-1.5 py-0.5"
                            >
                              <span className="typing-dot w-1.5 h-1.5 rounded-full bg-accent" />
                              <span className="typing-dot w-1.5 h-1.5 rounded-full bg-accent" />
                              <span className="typing-dot w-1.5 h-1.5 rounded-full bg-accent" />
                            </span>
                          );
                        }
                        return '';
                      }
                      return m.content;
                    })()}
                  </div>
                  {m.cards && m.cards.length > 0 && (() => {
                    const visibleCards = m.cards.filter((card) => {
                      const tour = data.tours.find((t) => t.id === card.tour_id);
                      return Boolean(
                        tour &&
                          tour.isActive &&
                          tour.status === 'published' &&
                          hasBookableOpenSlot(tour.id, data.slots, now)
                      );
                    });
                    if (visibleCards.length === 0) return null;
                    return (
                      <div className="mt-2 w-[88%] space-y-1.5">
                        {visibleCards.map((card) => {
                          const tour = data.tours.find((t) => t.id === card.tour_id);
                          if (!tour) return null;
                          const rawSlot = card.slot_id
                            ? data.slots.find((s) => s.id === card.slot_id)
                            : undefined;
                          const slot =
                            rawSlot && isSlotBookableNow(rawSlot, now) ? rawSlot : undefined;
                          return (
                            <button
                              key={`${card.tour_id}-${slot?.id || 'any'}`}
                              type="button"
                              onClick={() => {
                                setOpen(false);
                                onNavigate(
                                  slot
                                    ? `/tours/${card.tour_id}?slot=${encodeURIComponent(slot.id)}`
                                    : `/tours/${card.tour_id}`
                                );
                              }}
                              className="w-full text-left rounded-xl border border-border-warm bg-surface hover:border-accent p-2.5 transition-colors cursor-pointer shadow-2xs"
                            >
                              <p className="font-semibold text-xs text-ink line-clamp-1">{tour.title}</p>
                              <div className="mt-1 flex items-center justify-between gap-2 text-[11px]">
                                <span className="text-ink-muted">{tour.craft}</span>
                                <span className="font-mono font-bold text-accent">
                                  {formatVND(tour.pricePerPerson)}
                                </span>
                              </div>
                              {slot && (
                                <p className="mt-1 inline-flex items-center gap-1 text-[10px] font-medium text-success-strong">
                                  <Calendar className="w-3 h-3" />
                                  <span>
                                    {formatSlotDate(slot.date)} · {slot.startTime}
                                  </span>
                                </p>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>
              ))
            )}
            <div ref={endRef} />
          </div>

          {/* Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage(input);
            }}
            className="p-3 border-t border-border-warm bg-surface flex items-center gap-2 shrink-0"
          >
            <input
              type="text"
              value={input}
              maxLength={1000}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Hỏi về tour, lịch trống, hoàn tiền..."
              disabled={sending}
              className="flex-1 h-10 px-3 rounded-xl bg-canvas border border-border text-xs text-ink placeholder:text-ink-muted focus:border-accent"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              aria-label="Gửi tin nhắn"
              className="w-10 h-10 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-white inline-flex items-center justify-center shrink-0 cursor-pointer"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? 'Đóng trợ lý AI' : 'Mở trợ lý AI'}
        className="h-12 px-4 rounded-full bg-accent hover:bg-accent-hover text-white shadow-[var(--shadow-lift)] inline-flex items-center gap-2 text-sm font-semibold transition-transform hover:scale-[1.02] cursor-pointer"
      >
        {open ? <X className="w-4 h-4" /> : <MessageCircle className="w-4 h-4" />}
        <span>{open ? 'Đóng' : 'Hỏi trợ lý AI'}</span>
      </button>
    </div>
  );
}
