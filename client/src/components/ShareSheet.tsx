import { Check, Copy, ExternalLink, Link2, Send, Share2, X } from 'lucide-react';
import { useState } from 'react';
import { t } from '../lib/i18n';
import {
  buildMiniAppShareUrl,
  copyTextToClipboard,
  openExternalShareUrl,
  triggerHaptic,
} from '../lib/telegram';
import type { Lang } from '../types';

interface ShareSheetProps {
  open: boolean;
  lang: Lang;
  title: string;
  dramaId: number | null;
  episodeNumber: number;
  miniAppLinkBase: string | null;
  onClose: () => void;
}

export function ShareSheet({
  open,
  lang,
  title: _title,
  dramaId,
  episodeNumber,
  miniAppLinkBase,
  onClose,
}: ShareSheetProps) {
  const strings = t(lang);
  const [copied, setCopied] = useState(false);
  const [copiedFb, setCopiedFb] = useState(false);
  const [fbSlug, setFbSlug] = useState('');

  if (!open || dramaId === null) return null;

  const shareUrl = buildMiniAppShareUrl(miniAppLinkBase, dramaId, episodeNumber);
  const cleanSlug = fbSlug
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const fbShareUrl =
    dramaId > 0
      ? cleanSlug
        ? `${window.location.origin}/s/${dramaId}/${episodeNumber}/${cleanSlug}`
        : `${window.location.origin}/s/${dramaId}/${episodeNumber}`
      : cleanSlug
        ? `${window.location.origin}/s?ref=${encodeURIComponent(cleanSlug)}`
        : `${window.location.origin}/s`;
  const catchyHeading =
    lang === 'km'
      ? 'ផ្ញើជូនមិត្តភក្តិចូលមើលជាមួយគ្នា ❤️🔥'
      : 'Share this moment with friends ❤️🔥';
  const shareText =
    lang === 'km'
      ? '🔥 ឈុតពិសេសៗកំពុងល្បីខ្លាំង — ចុចមើលឥឡូវនេះ ❤️'
      : '🔥 Trending exclusive shots — tap to watch now ❤️';

  async function handleCopy() {
    const ok = await copyTextToClipboard(shareUrl);
    if (ok) {
      triggerHaptic('success');
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  }

  async function handleCopyFacebookUrl() {
    const ok = await copyTextToClipboard(fbShareUrl);
    if (ok) {
      triggerHaptic('success');
      setCopiedFb(true);
      window.setTimeout(() => setCopiedFb(false), 2000);
    }
  }

  function handleTelegramShare() {
    triggerHaptic('light');
    const url = `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareText)}`;
    openExternalShareUrl(url);
  }

  async function handleNativeShare() {
    triggerHaptic('light');
    if (navigator.share) {
      try {
        await navigator.share({
          title: strings.appName,
          text: shareText,
          url: shareUrl,
        });
        return;
      } catch {
        // User cancelled or unsupported
      }
    }
    await handleCopy();
  }

  function handleFacebookShare() {
    triggerHaptic('light');
    openExternalShareUrl(
      `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(fbShareUrl)}`,
    );
  }

  function handleWhatsAppShare() {
    triggerHaptic('light');
    openExternalShareUrl(
      `https://wa.me/?text=${encodeURIComponent(`${shareText} ${shareUrl}`)}`,
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-t-3xl border-t border-white/10 bg-[#141418] px-4 pt-3 pb-6 text-white shadow-2xl safe-bottom"
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/20" />

        <div className="mb-4 flex items-center justify-between">
          <div className="min-w-0 pr-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-white/50">
              {strings.shareTo}
            </p>
            <h3 className="truncate text-sm font-extrabold text-white">
              {catchyHeading}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
            aria-label={strings.close}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Copyable Mini App Link Pill */}
        <div className="mb-5 flex items-center gap-2 rounded-2xl border border-white/10 bg-black/60 px-3 py-2">
          <Link2 className="h-4 w-4 shrink-0 text-white/50" />
          <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-white/80">
            {shareUrl}
          </span>
          <button
            type="button"
            onClick={handleCopy}
            className={`flex shrink-0 items-center gap-1 rounded-full px-3 py-1 text-[11px] font-bold transition-colors ${
              copied
                ? 'bg-emerald-500 text-white'
                : 'bg-white text-black active:scale-95'
            }`}
          >
            {copied ? (
              <>
                <Check className="h-3 w-3" />
                {strings.copiedLink}
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                {strings.copyLink}
              </>
            )}
          </button>
        </div>

        {/* Copyable Facebook Preview Link Pill (shows Image + Title on Facebook) */}
        <div className="mb-2 flex items-center gap-2 rounded-2xl border border-[#1877F2]/35 bg-[#1877F2]/10 px-3 py-2">
          <span className="shrink-0 rounded-md bg-[#1877F2] px-1.5 py-0.5 text-[10px] font-black text-white">
            FB
          </span>
          <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-white/85">
            {fbShareUrl}
          </span>
          <button
            type="button"
            onClick={handleCopyFacebookUrl}
            className={`flex shrink-0 items-center gap-1 rounded-full px-3 py-1 text-[11px] font-bold transition-colors ${
              copiedFb
                ? 'bg-emerald-500 text-white'
                : 'bg-[#1877F2] text-white active:scale-95'
            }`}
          >
            {copiedFb ? (
              <>
                <Check className="h-3 w-3" />
                {strings.copiedLink}
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                Copy FB
              </>
            )}
          </button>
        </div>

        {/* Optional Custom URL Suffix / Tag */}
        <div className="mb-5 flex items-center gap-2 px-1">
          <span className="shrink-0 text-[10.5px] font-semibold text-white/55">
            កន្ទុយ Link (ស្រេចចិត្ត):
          </span>
          <input
            value={fbSlug}
            onChange={(e) => setFbSlug(e.target.value)}
            placeholder="ឧ. video1 ឬ clip-hot"
            className="min-w-0 flex-1 rounded-xl border border-white/15 bg-black/70 px-2.5 py-1 text-[11px] text-white outline-none focus:border-[#1877F2]"
          />
        </div>

        {/* Apps Row */}
        <div className="grid grid-cols-5 gap-2 text-center">
          <ShareAppButton
            label="Telegram"
            bg="bg-[#229ED9]"
            icon={<Send className="h-5 w-5 text-white" />}
            onClick={handleTelegramShare}
          />
          <ShareAppButton
            label={copied ? 'Copied' : strings.copyLink}
            bg={copied ? 'bg-emerald-500' : 'bg-zinc-700'}
            icon={
              copied ? (
                <Check className="h-5 w-5 text-white" />
              ) : (
                <Copy className="h-5 w-5 text-white" />
              )
            }
            onClick={handleCopy}
          />
          <ShareAppButton
            label="Facebook"
            bg="bg-[#1877F2]"
            icon={<ExternalLink className="h-5 w-5 text-white" />}
            onClick={handleFacebookShare}
          />
          <ShareAppButton
            label="WhatsApp"
            bg="bg-[#25D366]"
            icon={<Send className="h-5 w-5 text-white" />}
            onClick={handleWhatsAppShare}
          />
          <ShareAppButton
            label={strings.moreApps}
            bg="bg-gradient-to-tr from-[#25F4EE] via-rose-500 to-[#FE2C55]"
            icon={<Share2 className="h-5 w-5 text-white" />}
            onClick={handleNativeShare}
          />
        </div>
      </div>
    </div>
  );
}

function ShareAppButton({
  label,
  bg,
  icon,
  onClick,
}: {
  label: string;
  bg: string;
  icon: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-col items-center gap-1.5 active:scale-90 transition-transform"
    >
      <div
        className={`flex h-12 w-12 items-center justify-center rounded-full shadow-lg ${bg}`}
      >
        {icon}
      </div>
      <span className="line-clamp-1 text-[11px] font-medium text-white/80">
        {label}
      </span>
    </button>
  );
}
