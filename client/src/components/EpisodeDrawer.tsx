import { X } from 'lucide-react';
import { t } from '../lib/i18n';
import type { Drama, Episode, Lang } from '../types';

interface EpisodeDrawerProps {
  open: boolean;
  lang: Lang;
  drama: Drama | null;
  episodes: Episode[];
  currentEpisodeNumber: number;
  loading: boolean;
  onSelectEpisode: (ep: Episode) => void;
  onClose: () => void;
}

export function EpisodeDrawer({
  open,
  lang,
  drama,
  episodes,
  currentEpisodeNumber,
  loading,
  onSelectEpisode,
  onClose,
}: EpisodeDrawerProps) {
  if (!open) return null;
  const strings = t(lang);
  const title = drama ? (lang === 'km' ? drama.title_km : drama.title_en) : '';
  const currentEp = episodes.find((e) => e.episode_number === currentEpisodeNumber);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-t-3xl border-t border-white/10 bg-[#121214] px-4 pt-4 pb-6 shadow-2xl safe-bottom"
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/20" />
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#E52E2E]">
              {strings.selectEpisode}
            </p>
            <h3 className="line-clamp-1 text-base font-black text-white">{title}</h3>
            {currentEp && (
              <p className="mt-0.5 line-clamp-1 text-xs text-white/60">
                {strings.epShort} {currentEp.episode_number}:{' '}
                {lang === 'km' ? currentEp.title_km : currentEp.title_en}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
            aria-label={strings.close}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mb-3 flex items-center justify-between border-b border-white/10 pb-2 text-xs">
          <span className="font-bold text-white">1 - {episodes.length}</span>
          <span className="text-white/50">
            {episodes.length} {strings.episodes}
          </span>
        </div>

        {loading ? (
          <div className="flex h-40 items-center justify-center">
            <div className="h-7 w-7 animate-spin rounded-full border-2 border-white/20 border-t-[#E52E2E]" />
          </div>
        ) : (
          <div className="grid max-h-72 grid-cols-6 gap-2 overflow-y-auto pr-0.5 no-scrollbar">
            {episodes.map((ep) => {
              const isCurrent = ep.episode_number === currentEpisodeNumber;
              return (
                <button
                  key={ep.id}
                  type="button"
                  onClick={() => onSelectEpisode(ep)}
                  className={`relative flex aspect-square items-center justify-center rounded-xl text-sm font-bold transition-all active:scale-95 ${
                    isCurrent
                      ? 'border border-[#E52E2E] bg-[#E52E2E]/20 text-white'
                      : 'bg-[#262629] text-white/90 hover:bg-[#333338]'
                  }`}
                >
                  <span>{ep.episode_number}</span>
                  {isCurrent && (
                    <span className="absolute right-1.5 bottom-1.5 flex h-2.5 items-end gap-[2px]">
                      <span className="eq-bar-1 h-full w-[2px] origin-bottom rounded-full bg-[#E52E2E]" />
                      <span className="eq-bar-2 h-full w-[2px] origin-bottom rounded-full bg-[#E52E2E]" />
                      <span className="eq-bar-3 h-full w-[2px] origin-bottom rounded-full bg-[#E52E2E]" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
