export type Lang = 'km' | 'en';
export type TabKey = 'shorts' | 'discover' | 'mylist' | 'profile';

export interface User {
  id: number;
  telegram_id: string;
  username: string | null;
  first_name: string;
  last_name: string | null;
  photo_url: string | null;
  language_code: string;
  is_dev: number | boolean;
  can_notify?: number | boolean;
  is_admin?: boolean;
}

export interface AdminProfile {
  name: string;
  username: string;
  photo_url: string | null;
  cover_url?: string | null;
  bio: string;
  note: string;
  badge_text?: string;
  chat_cta?: string;
  following_count?: number;
  followers_count: number;
  likes_base?: number;
  likes_count: number;
  chat_url: string | null;
  discover_tabs?: string[];
  share_title?: string;
  share_description?: string;
  share_image_url?: string;
}

export interface Drama {
  id: number;
  slug: string;
  title_en: string;
  title_km: string;
  synopsis_en: string;
  synopsis_km: string;
  genre: string;
  tags: string[];
  poster_url: string;
  backdrop_url: string;
  total_episodes: number;
  views_count: number;
  likes_count: number;
  is_featured: boolean;
  is_hot: boolean;
  show_episodes?: boolean;
  release_year: number;
  is_favorite: boolean;
}

export interface Episode {
  id: number;
  drama_id: number;
  episode_number: number;
  title_en: string;
  title_km: string;
  caption_en: string;
  caption_km: string;
  video_url: string;
  stream_type: 'mp4' | 'hls' | 'photo';
  photo_urls?: string[];
  show_on_profile?: boolean;
  show_on_discover?: boolean;
  show_ep_label?: boolean;
  is_pinned?: boolean;
  show_floating_ad?: boolean;
  discover_tab?: string;
  search_tag?: string;
  author_name?: string;
  author_photo_url?: string;
  source_domain?: string;
  audio_url?: string;
  thumbnail_url: string;
  duration_sec: number;
  likes_count: number;
  views_count: number;
  real_views_count?: number;
  comments_count?: number;
  is_liked?: boolean;
}

export interface EpisodeComment {
  id: number;
  episode_id: number;
  author_name: string;
  author_username: string | null;
  author_photo_url: string | null;
  parent_id: number | null;
  body: string;
  media_url?: string | null;
  media_type?: 'image' | 'voice' | null;
  audio_duration_sec?: number | null;
  likes_count: number;
  created_at: string;
  is_liked: boolean;
  can_delete: boolean;
  replies: EpisodeComment[];
}

export interface FeedItem extends Episode {
  drama_slug: string;
  drama_title_en: string;
  drama_title_km: string;
  drama_genre: string;
  drama_poster_url: string;
  drama_total_episodes: number;
  is_liked: boolean;
  is_favorite_drama: boolean;
  is_watched?: boolean;
}

export interface WatchHistoryItem {
  drama_id: number;
  episode_id: number;
  progress_sec: number;
  updated_at: string;
  drama_title_en: string;
  drama_title_km: string;
  drama_poster_url: string;
  drama_genre: string;
  drama_total_episodes: number;
  episode_number: number;
  episode_title_en: string;
  episode_title_km: string;
  duration_sec: number;
}
