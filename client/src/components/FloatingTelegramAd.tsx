import { ArrowRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { openTelegramChatUrl, triggerHaptic } from '../lib/telegram';
import type { Lang } from '../types';

interface FloatingTelegramAdProps {
  adminName: string;
  adminPhotoUrl: string;
  chatUrl: string;
  chatCta?: string | null;
  lang: Lang;
  wrapperClassName?: string;
}

/**
 * Animated floating Telegram incoming-chat banner nudging viewers to message Admin on Telegram.
 */
export function FloatingTelegramAd({
  adminName,
  adminPhotoUrl,
  chatUrl,
  chatCta,
  lang,
  wrapperClassName = 'fixed inset-x-0 bottom-4 z-50 safe-bottom',
}: FloatingTelegramAdProps) {
  const [adChatPhase, setAdChatPhase] = useState<0 | 1 | 2>(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setAdChatPhase((p) => ((p + 1) % 3) as 0 | 1 | 2);
    }, 2400);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className={`pointer-events-none mx-auto max-w-md px-4 ${wrapperClassName}`}>
      <button
        type="button"
        onClick={() => {
          triggerHaptic('medium');
          openTelegramChatUrl(chatUrl);
        }}
        className="animate-chat-bob pointer-events-auto relative flex w-full items-center gap-3 overflow-hidden rounded-2xl bg-gradient-to-r from-[#2AABEE] via-[#229ED9] to-[#1982C4] px-3.5 py-3 text-left text-white shadow-[0_14px_34px_rgba(34,158,217,0.52)] ring-2 ring-white/85 transition-transform active:scale-[0.97]"
      >
        <span className="relative flex h-12 w-12 shrink-0 items-center justify-center">
          <span className="h-11 w-11 overflow-hidden rounded-full ring-2 ring-white shadow-md">
            <img
              src={adminPhotoUrl}
              alt={adminName}
              className="h-full w-full object-cover"
            />
          </span>
          <span className="absolute right-0.5 bottom-0.5 flex h-3.5 w-3.5 items-center justify-center">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-80" />
            <span className="relative h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-[#229ED9]" />
          </span>
          <span className="absolute -top-0.5 -right-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#FE2C55] px-1 text-[10px] font-black text-white shadow ring-2 ring-white">
            1
          </span>
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <svg
              viewBox="0 0 24 24"
              className="h-3.5 w-3.5 shrink-0 fill-white"
              aria-hidden="true"
            >
              <path d="M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z" />
            </svg>
            <span className="truncate text-[13.5px] font-black leading-tight text-white">
              {adminName}
            </span>
            <span className="shrink-0 rounded-full bg-emerald-400/25 px-1.5 py-0.5 text-[9px] font-extrabold text-emerald-100">
              Online
            </span>
          </div>

          {adChatPhase === 0 ? (
            <div className="mt-1 flex items-center gap-1.5 text-[11.5px] font-semibold text-white/95">
              <span className="inline-flex items-center gap-1 rounded-full bg-white/20 px-2 py-0.5">
                <span className="typing-dot-1 h-1.5 w-1.5 rounded-full bg-white" />
                <span className="typing-dot-2 h-1.5 w-1.5 rounded-full bg-white" />
                <span className="typing-dot-3 h-1.5 w-1.5 rounded-full bg-white" />
              </span>
              <span className="truncate text-white/90">
                {lang === 'km' ? 'កំពុងផ្ញើសារមកអ្នក...' : 'Typing a message...'}
              </span>
            </div>
          ) : adChatPhase === 1 ? (
            <p className="mt-1 truncate text-[12px] font-bold text-white">
              {chatCta?.trim() ||
                (lang === 'km'
                  ? '💬 ឆាតមកបងឥឡូវនេះ 🥰 ចុចទីនេះ...'
                  : '💬 Message me now 🥰 Tap here...')}
            </p>
          ) : (
            <p className="mt-1 truncate text-[12px] font-bold text-white">
              {lang === 'km'
                ? '🔥 មានឈុតពិសេស VIP ផ្ញើជូនក្នុង Telegram!'
                : '🔥 Exclusive VIP clips waiting in Telegram!'}
            </p>
          )}
        </div>

        <span className="flex shrink-0 items-center gap-1 rounded-full bg-white px-3 py-1.5 text-xs font-black text-[#1D8CC2] shadow-md">
          <span>{lang === 'km' ? 'ឆាតតប' : 'Chat'}</span>
          <ArrowRight className="animate-arrow-nudge h-4 w-4 stroke-[2.8]" />
        </span>
      </button>
    </div>
  );
}
