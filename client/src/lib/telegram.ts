interface TelegramWebApp {
  initData: string;
  initDataUnsafe?: {
    start_param?: string;
    user?: {
      id: number;
      first_name: string;
      last_name?: string;
      username?: string;
      language_code?: string;
      photo_url?: string;
    };
  };
  platform?: string;
  version?: string;
  isFullscreen?: boolean;
  ready: () => void;
  expand: () => void;
  requestFullscreen?: () => void;
  exitFullscreen?: () => void;
  disableVerticalSwipes?: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  setBottomBarColor?: (color: string) => void;
  openTelegramLink?: (url: string) => void;
  requestWriteAccess?: (callback?: (allowed: boolean) => void) => void;
  contentSafeAreaInset?: { top?: number; bottom?: number; left?: number; right?: number };
  safeAreaInset?: { top?: number; bottom?: number; left?: number; right?: number };
  onEvent?: (eventType: string, cb: () => void) => void;
  HapticFeedback?: {
    impactOccurred: (style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft') => void;
    notificationOccurred: (type: 'error' | 'success' | 'warning') => void;
    selectionChanged: () => void;
  };
  BackButton?: {
    show: () => void;
    hide: () => void;
    onClick: (cb: () => void) => void;
    offClick: (cb: () => void) => void;
  };
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebApp;
    };
  }
}

export function getTelegramWebApp(): TelegramWebApp | null {
  return window.Telegram?.WebApp ?? null;
}

export function initTelegramWebApp(): {
  isTelegram: boolean;
  initData: string;
  platform: string;
  languageCode: string | null;
} {
  const tg = getTelegramWebApp();
  if (!tg || !tg.initData) {
    return {
      isTelegram: false,
      initData: '',
      platform: 'web',
      languageCode: null,
    };
  }

  try {
    tg.ready();
    tg.expand();
    tg.disableVerticalSwipes?.();
    tg.requestFullscreen?.();
    tg.setHeaderColor?.('#000000');
    tg.setBackgroundColor?.('#000000');
    tg.setBottomBarColor?.('#000000');

    const syncSafeAreas = () => {
      tg.disableVerticalSwipes?.();
      const topInset =
        (tg.safeAreaInset?.top || 0) + (tg.contentSafeAreaInset?.top || 0);
      const bottomInset =
        (tg.safeAreaInset?.bottom || 0) + (tg.contentSafeAreaInset?.bottom || 0);
      if (topInset > 0) {
        document.documentElement.style.setProperty(
          '--app-safe-top',
          `${topInset}px`,
        );
      } else {
        document.documentElement.style.removeProperty('--app-safe-top');
      }
      if (bottomInset > 0) {
        document.documentElement.style.setProperty(
          '--app-safe-bottom',
          `${bottomInset}px`,
        );
      } else {
        document.documentElement.style.removeProperty('--app-safe-bottom');
      }
    };
    syncSafeAreas();
    tg.onEvent?.('contentSafeAreaChanged', syncSafeAreas);
    tg.onEvent?.('safeAreaChanged', syncSafeAreas);
    tg.onEvent?.('fullscreenChanged', syncSafeAreas);
  } catch {
    // Ignore non-critical Telegram WebApp styling errors on older clients
  }

  return {
    isTelegram: true,
    initData: tg.initData,
    platform: tg.platform || 'telegram',
    languageCode: tg.initDataUnsafe?.user?.language_code ?? null,
  };
}

export function triggerHaptic(type: 'light' | 'medium' | 'success' = 'light') {
  const hf = getTelegramWebApp()?.HapticFeedback;
  if (!hf) return;
  try {
    if (type === 'success') {
      hf.notificationOccurred('success');
    } else {
      hf.impactOccurred(type);
    }
  } catch {
    // Ignore on unsupported Telegram versions
  }
}

export function openTelegramChatUrl(url: string) {
  const tg = getTelegramWebApp();
  if (tg?.openTelegramLink && url.startsWith('https://t.me/')) {
    tg.openTelegramLink(url);
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

const DEFAULT_MINI_APP_LINK_BASE = 'https://t.me/LinFaFaVIP_bot/GroupVIP8';

export function buildMiniAppShareUrl(
  miniAppLinkBase: string | null,
  dramaId: number,
  episodeNum: number,
): string {
  const base = (
    miniAppLinkBase && miniAppLinkBase.startsWith('https://t.me/')
      ? miniAppLinkBase
      : DEFAULT_MINI_APP_LINK_BASE
  ).replace(/\/+$/, '');
  if (!dramaId || dramaId <= 0) {
    return base;
  }
  return `${base}?startapp=d${dramaId}_e${episodeNum}`;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall back to execCommand below for restricted WebViews
    }
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

export function openExternalShareUrl(url: string) {
  const tg = getTelegramWebApp();
  if (url.startsWith('https://t.me/') && tg?.openTelegramLink) {
    tg.openTelegramLink(url);
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export async function shareShot(title: string, dramaId: number, episodeNum: number): Promise<boolean> {
  const shareUrl = `${window.location.origin}/?drama=${dramaId}&ep=${episodeNum}`;
  const text = `🎬 ${title} (EP ${episodeNum}) — Watch on KissDrama!`;
  const tg = getTelegramWebApp();

  if (tg?.openTelegramLink) {
    const tgShareUrl = `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(text)}`;
    tg.openTelegramLink(tgShareUrl);
    return true;
  }

  if (navigator.share) {
    try {
      await navigator.share({ title, text, url: shareUrl });
      return true;
    } catch {
      // User cancelled or unsupported
    }
  }

  return copyTextToClipboard(`${text} ${shareUrl}`);
}

export function requestTelegramWriteAccess(): Promise<boolean> {
  const tg = getTelegramWebApp();
  if (!tg || typeof tg.requestWriteAccess !== 'function') {
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(false);
      }
    }, 15_000);
    try {
      tg.requestWriteAccess?.((allowed) => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(Boolean(allowed));
        }
      });
    } catch {
      if (!settled) {
        settled = true;
        window.clearTimeout(timer);
        resolve(false);
      }
    }
  });
}

export function getLaunchTarget(): {
  dramaId?: number;
  episodeNumber?: number;
} {
  const params = new URLSearchParams(window.location.search);
  const qDrama = params.get('drama') ? Number(params.get('drama')) : undefined;
  const qEp = params.get('ep') ? Number(params.get('ep')) : undefined;
  if (qDrama && Number.isInteger(qDrama)) {
    return {
      dramaId: qDrama,
      episodeNumber: qEp && Number.isInteger(qEp) ? qEp : undefined,
    };
  }

  const startParam =
    getTelegramWebApp()?.initDataUnsafe?.start_param ||
    params.get('tgWebAppStartParam') ||
    '';
  const match = /^d(\d+)(?:_e(\d+))?$/i.exec(startParam.trim());
  if (match) {
    return {
      dramaId: Number(match[1]),
      episodeNumber: match[2] ? Number(match[2]) : undefined,
    };
  }
  return {};
}
