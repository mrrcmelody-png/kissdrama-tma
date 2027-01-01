import { Bookmark, Clock, Play } from 'lucide-react';
import { useState } from 'react';
import { formatCount, t } from '../lib/i18n';
import type { Drama, Lang, WatchHistoryItem } from '../types';

interface MyListViewProps {
  lang: Lang;
  history: WatchHistoryItem[];
  favorites: Drama[];
  onPlayEpisode: (dramaId: number, episodeNumber: number, resumeSec?: number) => void;
  onOpenDrama: (dramaId: number) => void;
  onGoDiscover: () => void;
}

export function MyListView({
  lang,
  history,
  favorites,
  onPlayEpisode,
  onOpenDrama,
  onGoDiscover,
}: MyListViewProps) {
  const strings = t(lang);
  const [subTab, setSubTab] = useState<'history' | 'favorites'>('history');

  return (
    <div className="h-full overflow-y-auto bg-black pb-24 no-scrollbar safe-top">
      <div className="mx-auto max-w-md space-y-4 px-4 pt-3">
        <h1 className="text-xl font-black text-white">{strings.tabMyList}</h1>

        <div className="grid grid-cols-2 gap-1.5 rounded-full bg-white/10 p-1">
          <button
            type="button"
            onClick={() => setSubTab('history')}
            className={`flex items-center justify-center gap-1.5 rounded-full py-2 text-xs font-bold transition-colors ${
              subTab === 'history'
                ? 'bg-[#E52E2E] text-white shadow'
                : 'text-white/65 hover:text-white'
            }`}
          >
            <Clock className="h-3.5 w-3.5" />
            {strings.historyTab}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('favorites')}
            className={`flex items-center justify-center gap-1.5 rounded-full py-2 text-xs font-bold transition-colors ${
              subTab === 'favorites'
                ? 'bg-[#E52E2E] text-white shadow'
                : 'text-white/65 hover:text-white'
            }`}
          >
            <Bookmark className="h-3.5 w-3.5" />
            {strings.favoritesTab}
          </button>
        </div>

        {subTab === 'history' ? (
          history.length === 0 ? (
            <EmptyBox
              message={strings.noHistory}
              cta={strings.exploreDramas}
              onAction={onGoDiscover}
            />
          ) : (
            <div className="space-y-3">
              {history.map((item) => {
                const title =
                  lang === 'km' ? item.drama_title_km : item.drama_title_en;
                const epTitle =
                  lang === 'km' ? item.episode_title_km : item.episode_title_en;
                const pct = item.duration_sec
                  ? Math.min(100, Math.round((item.progress_sec / item.duration_sec) * 100))
                  : 0;
                return (
                  <div
                    key={item.drama_id}
                    onClick={() =>
                      onPlayEpisode(
                        item.drama_id,
                        item.episode_number,
                        item.progress_sec,
                      )
                    }
                    className="flex cursor-pointer items-center gap-3 rounded-2xl bg-[#141416] p-2.5 ring-1 ring-white/10 active:scale-[0.99]"
                  >
                    <div className="relative aspect-[3/4] w-14 shrink-0 overflow-hidden rounded-xl bg-zinc-900">
                      <img
                        src={item.drama_poster_url}
                        alt={title}
                        className="h-full w-full object-cover"
                      />
                      <div className="absolute inset-0 flex items-center justify-center bg-black/35">
                        <Play className="h-5 w-5 fill-white text-white" />
                      </div>
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#E52E2E]">
                        <span>
                          {strings.epShort} {item.episode_number} /{' '}
                          {item.drama_total_episodes}
                        </span>
                        <span className="text-white/30">•</span>
                        <span className="text-white/60">{item.drama_genre}</span>
                      </div>
                      <h3 className="truncate text-sm font-bold text-white">{title}</h3>
                      <p className="truncate text-xs text-white/60">{epTitle}</p>
                      <div className="h-1 w-full overflow-hidden rounded-full bg-white/15">
                        <div
                          className="h-full rounded-full bg-[#E52E2E]"
                          style={{ width: `${Math.max(8, pct)}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : favorites.length === 0 ? (
          <EmptyBox
            message={strings.noFavorites}
            cta={strings.exploreDramas}
            onAction={onGoDiscover}
          />
        ) : (
          <div className="grid grid-cols-3 gap-x-2.5 gap-y-4">
            {favorites.map((drama) => {
              const title = lang === 'km' ? drama.title_km : drama.title_en;
              return (
                <div
                  key={drama.id}
                  onClick={() => onOpenDrama(drama.id)}
                  className="cursor-pointer group active:scale-[0.98]"
                >
                  <div className="relative aspect-[3/4] w-full overflow-hidden rounded-xl bg-zinc-900">
                    <img
                      src={drama.poster_url}
                      alt={title}
                      className="h-full w-full object-cover"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
                    <span className="absolute right-1.5 bottom-1.5 flex items-center gap-0.5 text-[10px] font-semibold text-white/90">
                      <Play className="h-2.5 w-2.5 fill-white" />
                      {formatCount(drama.views_count)}
                    </span>
                  </div>
                  <h3 className="mt-1.5 line-clamp-2 text-xs font-bold text-white/95">
                    {title}
                  </h3>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function EmptyBox({
  message,
  cta,
  onAction,
}: {
  message: string;
  cta: string;
  onAction: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-3xl border border-dashed border-white/15 bg-white/[0.03] px-6 py-14 text-center">
      <p className="text-sm text-white/60">{message}</p>
      <button
        type="button"
        onClick={onAction}
        className="rounded-full bg-white px-5 py-2 text-xs font-extrabold text-black active:scale-95"
      >
        {cta}
      </button>
    </div>
  );
}
