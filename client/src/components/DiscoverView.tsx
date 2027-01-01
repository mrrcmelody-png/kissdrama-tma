import { ChevronRight, Globe, Play, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatCount, t } from '../lib/i18n';
import type { Drama, Lang } from '../types';

interface DiscoverViewProps {
  dramas: Drama[];
  allDramas: Drama[];
  genres: string[];
  selectedGenre: string;
  lang: Lang;
  loading: boolean;
  onChangeGenre: (genre: string) => void;
  onToggleLang: () => void;
  onOpenSearch: () => void;
  onOpenDrama: (dramaId: number) => void;
  onPlayDrama: (dramaId: number, episodeNumber?: number) => void;
}

export function DiscoverView({
  dramas,
  allDramas,
  genres,
  selectedGenre,
  lang,
  loading,
  onChangeGenre,
  onToggleLang,
  onOpenSearch,
  onOpenDrama,
  onPlayDrama,
}: DiscoverViewProps) {
  const strings = t(lang);
  const featuredList = allDramas.filter((d) => d.is_featured);
  const heroSlides = featuredList.length > 0 ? featuredList : allDramas.slice(0, 4);
  const [heroIdx, setHeroIdx] = useState(0);

  useEffect(() => {
    if (heroSlides.length <= 1) return;
    const timer = window.setInterval(() => {
      setHeroIdx((prev) => (prev + 1) % heroSlides.length);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [heroSlides.length]);

  const activeHero = heroSlides[heroIdx % Math.max(1, heroSlides.length)] ?? null;
  const topRanked = [...allDramas]
    .sort((a, b) => b.views_count - a.views_count)
    .slice(0, 8);
  const showShelves = selectedGenre === 'All';

  return (
    <div className="h-full overflow-y-auto bg-black pb-24 no-scrollbar">
      <div className="mx-auto max-w-md">
        {/* Top Overlay Header + Hero Showcase */}
        <div className="relative">
          {/* Transparent Sticky-style Header Bar */}
          <header className="absolute inset-x-0 top-0 z-20 flex items-center justify-between bg-gradient-to-b from-black/75 via-black/35 to-transparent px-4 pt-3 pb-5 safe-top">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-[#E52E2E] to-[#fb7185] text-sm font-black text-white shadow">
                K
              </div>
              <span className="text-base font-extrabold tracking-tight text-white">
                {strings.appName}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onOpenSearch}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-md hover:bg-white/25 active:scale-95"
                aria-label="Search"
              >
                <Search className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={onToggleLang}
                className="flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-bold text-white backdrop-blur-md hover:bg-white/25 active:scale-95"
              >
                <Globe className="h-3 w-3" />
                {lang === 'km' ? 'ខ្មែរ' : 'EN'}
              </button>
            </div>
          </header>

          {/* ReelShort-style Tall Hero Carousel */}
          {showShelves && activeHero ? (
            <section className="relative aspect-[4/5] w-full overflow-hidden bg-zinc-950">
              <img
                src={activeHero.poster_url}
                alt={lang === 'km' ? activeHero.title_km : activeHero.title_en}
                onClick={() => onOpenDrama(activeHero.id)}
                className="h-full w-full cursor-pointer object-cover transition-opacity duration-500"
              />
              {/* Bottom fade to pure #000000 + left scrim */}
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black via-black/35 to-transparent" />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/70 via-transparent to-transparent" />

              <div className="absolute inset-x-4 bottom-4 space-y-2.5">
                {/* Trending + Genre Pills */}
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-[#E52E2E] px-2.5 py-0.5 text-[11px] font-bold text-white">
                    {strings.trendingBadge}
                  </span>
                  <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-white/90 backdrop-blur-sm">
                    {activeHero.genre}
                  </span>
                  <span className="text-[11px] font-medium text-white/75">
                    {activeHero.total_episodes} {strings.episodes}
                  </span>
                </div>

                {/* Title & Synopsis */}
                <h1
                  onClick={() => onOpenDrama(activeHero.id)}
                  className="cursor-pointer line-clamp-2 text-2xl font-black leading-tight text-white"
                >
                  {lang === 'km' ? activeHero.title_km : activeHero.title_en}
                </h1>
                <p className="line-clamp-2 text-xs leading-relaxed text-white/80">
                  {lang === 'km' ? activeHero.synopsis_km : activeHero.synopsis_en}
                </p>

                {/* Crisp Solid White Pill CTA (ReelShort signature) */}
                <div className="flex items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => onPlayDrama(activeHero.id, 1)}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-white py-2.5 text-sm font-extrabold text-black shadow-lg active:scale-[0.98]"
                  >
                    <Play className="h-4 w-4 fill-black" />
                    {strings.playNow}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenDrama(activeHero.id)}
                    className="rounded-full bg-white/15 px-4 py-2.5 text-xs font-bold text-white backdrop-blur-md hover:bg-white/25"
                  >
                    {strings.allEpisodes}
                  </button>
                </div>

                {/* Segmented Pill-Dot Carousel Indicators */}
                {heroSlides.length > 1 && (
                  <div className="flex items-center justify-center gap-1.5 pt-1">
                    {heroSlides.map((slide, i) => (
                      <button
                        key={slide.id}
                        type="button"
                        aria-label={`Slide ${i + 1}`}
                        onClick={() => setHeroIdx(i)}
                        className={`h-1 rounded-full transition-all ${
                          i === heroIdx
                            ? 'w-5 bg-white'
                            : 'w-1.5 bg-white/35 hover:bg-white/60'
                        }`}
                      />
                    ))}
                  </div>
                )}
              </div>
            </section>
          ) : (
            <div className="h-16 bg-black" />
          )}
        </div>

        {/* Category / Genre Filter Bar */}
        <div className="px-4 pt-3 pb-2">
          <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
            {['All', ...genres].map((genre) => {
              const active = selectedGenre === genre;
              return (
                <button
                  key={genre}
                  type="button"
                  onClick={() => onChangeGenre(genre)}
                  className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
                    active
                      ? 'border border-white bg-white/15 text-white'
                      : 'border border-transparent bg-white/8 text-white/70 hover:bg-white/15 hover:text-white'
                  }`}
                >
                  {genre === 'All' ? strings.allGenres : genre}
                </button>
              );
            })}
          </div>
        </div>

        {/* TOP Ranked Carousel (ReelShort 1-10 style) */}
        {showShelves && topRanked.length > 0 && (
          <section className="mt-4 space-y-3">
            <div className="flex items-center justify-between px-4">
              <h2 className="text-lg font-black tracking-tight text-white">
                {strings.topChart}
              </h2>
              <button
                type="button"
                onClick={onOpenSearch}
                className="flex items-center gap-0.5 text-xs font-medium text-white/60 hover:text-white"
              >
                {strings.viewAll}
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex gap-3 overflow-x-auto px-4 pb-2 no-scrollbar">
              {topRanked.map((drama, idx) => {
                const rank = idx + 1;
                const rankClass =
                  rank === 1
                    ? 'rank-num-1'
                    : rank === 2
                      ? 'rank-num-2'
                      : rank === 3
                        ? 'rank-num-3'
                        : 'rank-num-other';
                const title = lang === 'km' ? drama.title_km : drama.title_en;

                return (
                  <div
                    key={drama.id}
                    onClick={() => onOpenDrama(drama.id)}
                    className="w-[126px] shrink-0 cursor-pointer group"
                  >
                    <div className="relative aspect-[3/4] w-full overflow-hidden rounded-xl bg-zinc-900">
                      <img
                        src={drama.poster_url}
                        alt={title}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />

                      {/* Corner Red Badge */}
                      {drama.is_hot ? (
                        <span className="absolute top-1.5 left-1.5 rounded-[8px] bg-[#D92B2B] px-1.5 py-0.5 text-[10px] font-bold text-white">
                          {strings.hotBadge}
                        </span>
                      ) : (
                        <span className="absolute top-1.5 left-1.5 rounded-[8px] bg-[#E52E2E] px-1.5 py-0.5 text-[10px] font-bold text-white">
                          {strings.newBadge}
                        </span>
                      )}

                      {/* Oversized Ranking Numeral bottom-left */}
                      <span
                        className={`pointer-events-none absolute -bottom-2 left-1.5 text-[52px] font-black leading-none tracking-tighter drop-shadow-[0_4px_12px_rgba(0,0,0,0.9)] ${rankClass}`}
                      >
                        {rank}
                      </span>

                      {/* Bottom-right view count */}
                      <span className="absolute right-2 bottom-1.5 flex items-center gap-0.5 text-[11px] font-semibold text-white/90">
                        <Play className="h-2.5 w-2.5 fill-white" />
                        {formatCount(drama.views_count)}
                      </span>
                    </div>

                    <h3 className="mt-2 line-clamp-2 text-[13px] font-bold leading-snug text-white/95">
                      {title}
                    </h3>
                    <p className="mt-0.5 truncate text-[11px] text-white/50">
                      {[drama.genre, ...drama.tags.slice(0, 2)].join(' | ')}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* KissDrama Original Shelf */}
        {showShelves && allDramas.length > 0 && (
          <section className="mt-5 space-y-3">
            <div className="flex items-center justify-between px-4">
              <h2 className="text-lg font-black tracking-tight text-white">
                {strings.originals} 🌏
              </h2>
            </div>

            <div className="flex gap-3 overflow-x-auto px-4 pb-2 no-scrollbar">
              {allDramas.slice(0, 6).map((drama) => (
                <DramaPosterCard
                  key={drama.id}
                  drama={drama}
                  lang={lang}
                  className="w-[126px] shrink-0"
                  onOpen={() => onOpenDrama(drama.id)}
                />
              ))}
            </div>
          </section>
        )}

        {/* More Recommended / Filtered Grid */}
        <section className="mt-5 space-y-3 px-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-black tracking-tight text-white">
              {selectedGenre === 'All' ? strings.moreRecommended : selectedGenre}
            </h2>
          </div>

          {loading ? (
            <div className="grid grid-cols-3 gap-2.5">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div
                  key={n}
                  className="aspect-[3/4] animate-pulse rounded-xl bg-white/10"
                />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-x-2.5 gap-y-4">
              {dramas.map((drama) => (
                <DramaPosterCard
                  key={drama.id}
                  drama={drama}
                  lang={lang}
                  onOpen={() => onOpenDrama(drama.id)}
                />
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function DramaPosterCard({
  drama,
  lang,
  className = '',
  onOpen,
}: {
  drama: Drama;
  lang: Lang;
  className?: string;
  onOpen: () => void;
}) {
  const strings = t(lang);
  const title = lang === 'km' ? drama.title_km : drama.title_en;

  return (
    <div onClick={onOpen} className={`cursor-pointer group ${className}`}>
      <div className="relative aspect-[3/4] w-full overflow-hidden rounded-xl bg-zinc-900">
        <img
          src={drama.poster_url}
          alt={title}
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />

        {drama.is_hot && (
          <span className="absolute top-1.5 left-1.5 rounded-[8px] bg-[#D92B2B] px-1.5 py-0.5 text-[9px] font-bold text-white">
            {strings.hotBadge}
          </span>
        )}

        <span className="absolute right-1.5 bottom-1.5 flex items-center gap-0.5 text-[10px] font-semibold text-white/90">
          <Play className="h-2.5 w-2.5 fill-white" />
          {formatCount(drama.views_count)}
        </span>
      </div>

      <h3 className="mt-1.5 line-clamp-2 text-xs font-bold leading-snug text-white/95">
        {title}
      </h3>
      <p className="mt-0.5 truncate text-[10px] text-white/50">
        {[drama.genre, ...drama.tags.slice(0, 1)].join(' | ')}
      </p>
    </div>
  );
}
