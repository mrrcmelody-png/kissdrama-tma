import { Flame, Play, Search, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { formatCount, t } from '../lib/i18n';
import type { Drama, Lang } from '../types';

interface SearchModalProps {
  open: boolean;
  lang: Lang;
  query: string;
  results: Drama[];
  hotDramas: Drama[];
  onChangeQuery: (q: string) => void;
  onSelectDrama: (dramaId: number) => void;
  onClose: () => void;
}

export function SearchModal({
  open,
  lang,
  query,
  results,
  hotDramas,
  onChangeQuery,
  onSelectDrama,
  onClose,
}: SearchModalProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const strings = t(lang);

  useEffect(() => {
    if (open) {
      window.setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [open]);

  if (!open) return null;

  const listToShow = query.trim() ? results : hotDramas.slice(0, 8);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-black/95 backdrop-blur-md safe-top"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="mx-auto flex h-full w-full max-w-md flex-col px-4 pt-3 pb-6"
      >
        {/* Search Input Row */}
        <div className="flex items-center gap-2.5">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-white/50" />
            <input
              ref={inputRef}
              type="search"
              value={query}
              onChange={(e) => onChangeQuery(e.target.value)}
              placeholder={strings.searchPlaceholder}
              className="w-full rounded-full border border-white/15 bg-white/10 py-2.5 pr-4 pl-10 text-sm text-white placeholder-white/50 outline-none focus:border-white/40"
            />
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
            aria-label={strings.close}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Section Title */}
        <div className="mt-5 mb-3 flex items-center gap-2">
          <Flame className="h-4 w-4 text-[#E52E2E]" />
          <h2 className="text-sm font-bold text-white">
            {query.trim() ? `${results.length} results` : strings.hotMovie}
          </h2>
        </div>

        {/* Ranked Hot Movie / Search Results List */}
        <div className="flex-1 space-y-2.5 overflow-y-auto no-scrollbar">
          {listToShow.map((drama, index) => {
            const title = lang === 'km' ? drama.title_km : drama.title_en;
            const rank = index + 1;
            const rankColor =
              rank === 1
                ? 'text-[#FFB629]'
                : rank === 2
                  ? 'text-[#D1DCE8]'
                  : rank === 3
                    ? 'text-[#BB8F67]'
                    : 'text-white/50';

            return (
              <button
                key={drama.id}
                type="button"
                onClick={() => onSelectDrama(drama.id)}
                className="flex w-full items-center gap-3 rounded-xl bg-white/[0.04] p-2 text-left transition-colors hover:bg-white/10 active:scale-[0.99]"
              >
                {!query.trim() && (
                  <span
                    className={`w-5 shrink-0 text-center text-base font-black tabular-nums ${rankColor}`}
                  >
                    {rank}
                  </span>
                )}

                <div className="relative aspect-[3/4] w-14 shrink-0 overflow-hidden rounded-lg bg-zinc-900">
                  <img
                    src={drama.poster_url}
                    alt={title}
                    className="h-full w-full object-cover"
                  />
                  {drama.is_hot && (
                    <span className="absolute top-1 left-1 rounded bg-[#D92B2B] px-1 py-0.2 text-[8px] font-bold text-white uppercase">
                      {strings.hotBadge}
                    </span>
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-1">
                  <h3 className="line-clamp-1 text-sm font-bold text-white">
                    {title}
                  </h3>
                  <div className="flex flex-wrap gap-1">
                    <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-white/75">
                      {drama.genre}
                    </span>
                    {drama.tags.slice(0, 1).map((tag) => (
                      <span
                        key={tag}
                        className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-white/75"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                  <div className="flex items-center gap-1 text-[11px] text-white/70">
                    <Play className="h-2.5 w-2.5 fill-white/70" />
                    <span>{formatCount(drama.views_count)}</span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
