import {
  Bell,
  CheckCircle2,
  ChevronRight,
  Clapperboard,
  Globe,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { t } from '../lib/i18n';
import type { Lang, User } from '../types';

interface ProfileViewProps {
  user: User | null;
  authMode: 'telegram' | 'dev';
  lang: Lang;
  autoPlayNext: boolean;
  onChangeLang: (lang: Lang) => void;
  onToggleAutoPlayNext: () => void;
  onRequestFollowAlerts: () => void;
  onOpenAdmin: () => void;
}

export function ProfileView({
  user,
  authMode,
  lang,
  autoPlayNext,
  onChangeLang,
  onToggleAutoPlayNext,
  onRequestFollowAlerts,
  onOpenAdmin,
}: ProfileViewProps) {
  const strings = t(lang);
  const initials = (user?.first_name || 'K').slice(0, 1).toUpperCase();

  return (
    <div className="h-full overflow-y-auto bg-black pb-24 no-scrollbar safe-top">
      <div className="mx-auto max-w-md space-y-5 px-4 pt-3">
        <h1 className="text-xl font-black text-white">{strings.tabProfile}</h1>

        <div className="rounded-3xl bg-[#141416] p-4 ring-1 ring-white/10">
          <div className="flex items-center gap-3.5">
            {user?.photo_url ? (
              <img
                src={user.photo_url}
                alt={user.first_name}
                className="h-14 w-14 rounded-2xl object-cover ring-2 ring-[#E52E2E]"
              />
            ) : (
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-[#E52E2E] to-[#fb7185] text-xl font-black text-white shadow-lg">
                {initials}
              </div>
            )}

            <div className="min-w-0 flex-1">
              <h2 className="truncate text-base font-bold text-white">
                {user ? `${user.first_name}${user.last_name ? ` ${user.last_name}` : ''}` : 'Viewer'}
              </h2>
              <p className="text-xs text-white/60">
                {user?.username ? `@${user.username}` : strings.appName}
              </p>
              <div className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-white/8 px-2.5 py-0.5 text-[10px] font-semibold ring-1 ring-white/10">
                {authMode === 'telegram' ? (
                  <>
                    <ShieldCheck className="h-3 w-3 text-emerald-400" />
                    <span className="text-emerald-400">{strings.telegramMode}</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-3 w-3 text-[#FFB629]" />
                    <span className="text-[#FFB629]">{strings.devMode}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          {user && (
            <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-3 text-xs text-white/60">
              <span>{strings.telegramId}</span>
              <span className="font-mono font-semibold text-white">
                {user.telegram_id}
              </span>
            </div>
          )}
        </div>

        <div className="space-y-2 rounded-3xl bg-[#141416] p-3 ring-1 ring-white/10">
          <div className="flex items-center justify-between rounded-2xl bg-white/[0.04] px-3 py-2.5">
            <div className="flex items-center gap-2.5">
              <Globe className="h-4 w-4 text-[#E52E2E]" />
              <span className="text-sm font-semibold text-white">
                {strings.language}
              </span>
            </div>
            <div className="flex rounded-full bg-black/60 p-0.5 ring-1 ring-white/10">
              <button
                type="button"
                onClick={() => onChangeLang('km')}
                className={`rounded-full px-3 py-1 text-xs font-bold transition-colors ${
                  lang === 'km' ? 'bg-[#E52E2E] text-white' : 'text-white/60'
                }`}
              >
                ខ្មែរ
              </button>
              <button
                type="button"
                onClick={() => onChangeLang('en')}
                className={`rounded-full px-3 py-1 text-xs font-bold transition-colors ${
                  lang === 'en' ? 'bg-[#E52E2E] text-white' : 'text-white/60'
                }`}
              >
                EN
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleAutoPlayNext}
            className="flex w-full items-center justify-between rounded-2xl bg-white/[0.04] px-3 py-2.5 text-left"
          >
            <div className="flex items-center gap-2.5">
              <Zap className="h-4 w-4 text-[#FFB629]" />
              <span className="text-sm font-semibold text-white">
                {strings.autoPlayNext}
              </span>
            </div>
            <TogglePill active={autoPlayNext} />
          </button>

          {/* + Follow New Episode Alerts */}
          <div className="flex items-center justify-between rounded-2xl bg-white/[0.04] px-3 py-2.5">
            <div className="flex items-center gap-2.5">
              <Bell className="h-4 w-4 text-[#FE2C55]" />
              <span className="text-sm font-semibold text-white">
                {strings.followAlertsTitle}
              </span>
            </div>
            {user?.can_notify ? (
              <span className="rounded-full bg-emerald-500/20 px-2.5 py-1 text-[11px] font-bold text-emerald-400">
                {strings.followAlertsActive}
              </span>
            ) : (
              <button
                type="button"
                onClick={onRequestFollowAlerts}
                className="rounded-full bg-[#FE2C55] px-3 py-1 text-xs font-bold text-white active:scale-95"
              >
                {strings.followAlertsBtn}
              </button>
            )}
          </div>
        </div>

        {/* Admin Studio Entry */}
        <button
          type="button"
          onClick={onOpenAdmin}
          className="flex w-full items-center justify-between rounded-3xl bg-[#141416] p-4 text-left ring-1 ring-white/10 transition-colors hover:bg-[#1c1c20]"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#E52E2E]/20 text-[#E52E2E]">
              <Clapperboard className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-white">{strings.adminStudio}</p>
              <p className="text-[11px] text-white/55">{strings.adminSubtitle}</p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-white/50" />
        </button>
      </div>
    </div>
  );
}

function TogglePill({ active }: { active: boolean }) {
  return (
    <div
      className={`h-6 w-11 rounded-full p-0.5 transition-colors ${
        active ? 'bg-[#E52E2E]' : 'bg-white/20'
      }`}
    >
      <div
        className={`h-5 w-5 rounded-full bg-white shadow transition-transform ${
          active ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </div>
  );
}
