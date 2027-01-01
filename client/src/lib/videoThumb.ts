/**
 * Capture a JPEG frame from a local video File or CORS-enabled https:// video URL.
 */
async function grabVideoFrame(
  src: string,
  {
    maxDim = 540,
    isExternalUrl = false,
  }: { maxDim?: number; isExternalUrl?: boolean } = {},
): Promise<{ dataUrl: string; blob: Blob | null; durationSec: number } | null> {
  if (typeof document === 'undefined') return null;

  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';
    if (isExternalUrl) {
      video.crossOrigin = 'anonymous';
    }

    let settled = false;
    const finish = (
      result: { dataUrl: string; blob: Blob | null; durationSec: number } | null,
    ) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.pause();
      video.removeAttribute('src');
      video.load();
      resolve(result);
    };

    const timer = window.setTimeout(() => finish(null), 6500);

    video.onloadedmetadata = () => {
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 10;
      const seekTarget = Math.min(1.5, Math.max(0.2, dur * 0.15));
      try {
        video.currentTime = seekTarget;
      } catch {
        // Fallback if seek fails on certain streams
        video.onseeked?.(new Event('seeked'));
      }
    };

    video.onseeked = () => {
      const vw = video.videoWidth || 360;
      const vh = video.videoHeight || 640;
      const scale = Math.min(1, maxDim / Math.max(vw, vh));
      const w = Math.max(1, Math.round(vw * scale));
      const h = Math.max(1, Math.round(vh * scale));

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        finish(null);
        return;
      }
      try {
        ctx.drawImage(video, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
        const durationSec = Math.max(
          5,
          Math.round(Number.isFinite(video.duration) ? video.duration : 60),
        );
        canvas.toBlob(
          (blob) => finish({ dataUrl, blob, durationSec }),
          'image/jpeg',
          0.84,
        );
      } catch {
        // CORS tainted canvas
        finish(null);
      }
    };

    video.onerror = () => finish(null);
    video.src = src;
  });
}

export async function captureVideoThumbnailFromFile(file: File): Promise<{
  blob: Blob;
  dataUrl: string;
  durationSec: number;
} | null> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const res = await grabVideoFrame(objectUrl, { maxDim: 540, isExternalUrl: false });
    if (!res || !res.blob) return null;
    return {
      blob: res.blob,
      dataUrl: res.dataUrl,
      durationSec: res.durationSec,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function captureVideoThumbnailFromUrl(videoUrl: string) {
  return grabVideoFrame(videoUrl, { maxDim: 540, isExternalUrl: true });
}

// Sequential in-memory cache + 1-worker queue for existing grid items using .svg placeholder thumbnails
const snapshotCache = new Map<string, string>();
const failedCache = new Set<string>();
const pendingListeners = new Map<string, Set<(dataUrl: string) => void>>();
const queue: string[] = [];
let workerBusy = false;

async function processQueue() {
  if (workerBusy) return;
  workerBusy = true;
  while (queue.length > 0) {
    const url = queue.shift()!;
    if (snapshotCache.has(url) || failedCache.has(url)) continue;
    const res = await grabVideoFrame(url, { maxDim: 300, isExternalUrl: true });
    if (res?.dataUrl) {
      snapshotCache.set(url, res.dataUrl);
      const listeners = pendingListeners.get(url);
      if (listeners) {
        for (const cb of listeners) cb(res.dataUrl);
      }
    } else {
      failedCache.add(url);
    }
    pendingListeners.delete(url);
  }
  workerBusy = false;
}

export function getCachedVideoThumb(videoUrl: string): string | null {
  return snapshotCache.get(videoUrl) || null;
}

export function requestVideoThumbSnapshot(
  videoUrl: string,
  onReady: (dataUrl: string) => void,
): () => void {
  const hit = snapshotCache.get(videoUrl);
  if (hit) {
    onReady(hit);
    return () => {};
  }
  if (
    failedCache.has(videoUrl) ||
    !videoUrl.startsWith('http') ||
    videoUrl.toLowerCase().includes('.m3u8')
  ) {
    return () => {};
  }

  let set = pendingListeners.get(videoUrl);
  if (!set) {
    set = new Set();
    pendingListeners.set(videoUrl, set);
    queue.push(videoUrl);
  }
  set.add(onReady);
  processQueue();

  return () => {
    pendingListeners.get(videoUrl)?.delete(onReady);
  };
}
