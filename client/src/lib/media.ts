export function isVideoUrl(url?: string | null): boolean {
  const clean = String(url || '')
    .trim()
    .toLowerCase()
    .split('#')[0]
    .split('?')[0];
  return /\.(mp4|webm|mov|m4v|m3u8)$/.test(clean) || clean.includes('/videos/');
}

export function getFirstImageUrl(item: {
  thumbnail_url?: string | null;
  drama_poster_url?: string | null;
  photo_urls?: string[];
}): string {
  const thumb = String(item.thumbnail_url || '').trim();
  if (thumb && !isVideoUrl(thumb)) return thumb;
  if (Array.isArray(item.photo_urls)) {
    const img = item.photo_urls.find((u) => u && !isVideoUrl(u));
    if (img) return img;
  }
  const poster = String(item.drama_poster_url || '').trim();
  return poster && !isVideoUrl(poster) ? poster : '';
}
