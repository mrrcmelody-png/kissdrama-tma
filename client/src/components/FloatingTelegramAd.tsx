import { ArrowRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { openTelegramChatUrl, triggerHaptic } from '../lib/telegram';
import type { Lang, User } from '../types';

interface FloatingTelegramAdProps {
  adminName: string;
  adminPhotoUrl: string;
  chatUrl: string;
  chatCta?: string | null;
  viewerUser?: User | null;
  lang: Lang;
  wrapperClassName?: string;
}

/**
 * Animated floating Telegram incoming-chat banner displaying a personalized
 * Admin message addressed to the viewer's Telegram name.
 */
export function FloatingTelegramAd({
  adminName,
  adminPhotoUrl,
  chatUrl,
  chatCta,
  viewerUser,
  lang,
  wrapperClassName = 'fixed inset-x-0 bottom-12 z-50 safe-bottom',
}: FloatingTelegramAdProps) {
  const [isTyping, setIsTyping] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setIsTyping((prev) => !prev);
    }, 2600);
    return () => window.clearInterval(timer);
  }, []);

  const viewerName = viewerUser
    ? [viewerUser.first_name, viewerUser.last_name]
        .filter(Boolean)
        .join(' ')
        .trim() ||
      (viewerUser.username ? `@${viewerUser.username}` : lang === 'km' ? 'បង' : 'Friend')
    : lang === 'km'
      ? 'បង'
      : 'Friend';

  const rawCta = (chatCta || '').trim();
  const baseGreeting =
    !rawCta || rawCta === 'ឆាតមក Admin'
      ? lang === 'km'
        ? 'សួរស្ដីបងសម្លាញ់'
        : 'Hello dear'
      : rawCta;
  const greetingText = baseGreeting.includes('{name}')
    ? baseGreeting.replace(/\{name\}/gi, viewerName)
    : `${baseGreeting} ${viewerName}`;

  return (
    <div className={`pointer-events-none mx-auto max-w-md px-4 ${wrapperClassName}`}>
      <button
        type="button"
        onClick={() => {
          triggerHaptic('medium');
          openTelegramChatUrl(chatUrl);
        }}
        className="animate-chat-bob pointer-events-auto relative flex w-full items-center gap-2.5 overflow-hidden rounded-2xl bg-gradient-to-r from-[#2AABEE] via-[#229ED9] to-[#1982C4] px-3 py-2.5 text-left text-white shadow-[0_14px_34px_rgba(34,158,217,0.52)] ring-2 ring-white/85 transition-transform active:scale-[0.97]"
      >
        <span className="relative flex h-11 w-11 shrink-0 items-center justify-center">
          <span className="h-10 w-10 overflow-hidden rounded-full ring-2 ring-white shadow-md">
            <img
              src={adminPhotoUrl}
              alt={adminName}
              className="h-full w-full object-cover"
            />
          </span>
          <span className="absolute right-0 bottom-0 flex h-3.5 w-3.5 items-center justify-center">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-80" />
            <span className="relative h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-[#229ED9]" />
          </span>
          <span className="absolute -top-0.5 -right-0.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-[#FE2C55] px-1 text-[10px] font-black text-white shadow ring-2 ring-white">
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
            <span className="truncate text-[13px] font-black leading-tight text-white">
              {adminName}
            </span>
            <span className="shrink-0 text-[11px] font-bold text-white/95">
              {lang === 'km' ? 'បានឆាតមក៖' : 'messaged:'}
            </span>
          </div>

          {isTyping ? (
            <div className="mt-1 flex items-center gap-1.5 text-[11.5px] font-semibold text-white/95">
              <span className="inline-flex items-center gap-1 rounded-full bg-white/20 px-2 py-0.5">
                <span className="typing-dot-1 h-1.5 w-1.5 rounded-full bg-white" />
                <span className="typing-dot-2 h-1.5 w-1.5 rounded-full bg-white" />
                <span className="typing-dot-3 h-1.5 w-1.5 rounded-full bg-white" />
              </span>
              <span className="truncate text-white/90">
                {lang === 'km' ? 'កំពុងសរសេរសារ...' : 'Typing...'}
              </span>
            </div>
          ) : (
            <p className="mt-1 truncate text-[12px] font-extrabold text-white">
              {greetingText}
            </p>
          )}
        </div>

        <span className="flex shrink-0 items-center gap-1 rounded-full bg-white px-2.5 py-1.5 text-xs font-black text-[#1D8CC2] shadow-md">
          <span>{lang === 'km' ? 'ឆាតតប' : 'Chat'}</span>
          <ArrowRight className="animate-arrow-nudge h-3.5 w-3.5 stroke-[2.8]" />
        </span>
      </button>
    </div>
  );
}
