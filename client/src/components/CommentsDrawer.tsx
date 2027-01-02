import {
  AtSign,
  ChevronDown,
  Heart,
  ListFilter,
  Mic,
  Pause,
  Play,
  Search,
  Send,
  Smile,
  Square,
  ThumbsDown,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  deleteEpisodeComment,
  getEpisodeComments,
  postEpisodeComment,
  toggleCommentLike,
  uploadCommentMediaToR2,
} from '../lib/api';
import { formatCount, t } from '../lib/i18n';
import { triggerHaptic } from '../lib/telegram';
import type { EpisodeComment, Lang, User } from '../types';

const QUICK_EMOJIS = ['❤️', '😂', '🔥', '😭', '😍', '🥰', '👏'];
const WAVE_BARS = [8, 14, 10, 18, 12, 16, 9, 13, 7];

interface CachedCommentsEntry {
  comments: EpisodeComment[];
  totalCount: number;
  r2Enabled: boolean;
}

const commentsCache = new Map<string, CachedCommentsEntry>();

export function prefetchEpisodeComments(
  episodeId: number,
  sort: 'top' | 'newest' = 'top',
) {
  if (!episodeId || episodeId <= 0) return;
  const key = `${episodeId}:${sort}`;
  if (commentsCache.has(key)) return;
  getEpisodeComments(episodeId, sort)
    .then((res) => {
      if (commentsCache.size > 80) {
        const firstKey = commentsCache.keys().next().value;
        if (firstKey) commentsCache.delete(firstKey);
      }
      commentsCache.set(key, {
        comments: res.comments,
        totalCount: res.totalCount,
        r2Enabled: Boolean(res.r2Enabled),
      });
    })
    .catch(() => {});
}

interface CommentsDrawerProps {
  open: boolean;
  episodeId: number | null;
  initialCount?: number;
  searchLabel: string;
  lang: Lang;
  currentUser: User | null;
  onClose: () => void;
  onSearchTopic: (query: string) => void;
  onCountChange: (episodeId: number, totalCount: number) => void;
}

function formatRelativeDate(isoStr: string): string {
  const normalized = isoStr.includes('T') ? isoStr : `${isoStr.replace(' ', 'T')}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return isoStr.slice(0, 10);
  const diffSec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d`;
  return d.toISOString().slice(0, 10);
}

function formatVoiceDuration(sec?: number | null): string {
  const s = Math.max(1, sec || 1);
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, '0')}`;
}

export function CommentsDrawer({
  open,
  episodeId,
  initialCount = 0,
  searchLabel,
  lang,
  currentUser,
  onClose,
  onSearchTopic,
  onCountChange,
}: CommentsDrawerProps) {
  const strings = t(lang);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordStartRef = useRef<number>(0);
  const dragStartYRef = useRef<number | null>(null);
  const dragStartXRef = useRef<number>(0);
  const dragStartTimeRef = useRef<number>(0);
  const dragStartedInListRef = useRef<boolean>(false);
  const draggingDownRef = useRef<boolean>(false);
  const dragOffsetRef = useRef<number>(0);
  const closeAnimTimerRef = useRef<number | null>(null);

  const [loading, setLoading] = useState(false);
  const [sortMode, setSortMode] = useState<'top' | 'newest'>('top');
  const [r2Enabled, setR2Enabled] = useState(false);
  const [comments, setComments] = useState<EpisodeComment[]>([]);
  const [totalCount, setTotalCount] = useState(initialCount);
  const [draft, setDraft] = useState('');
  const [replyTarget, setReplyTarget] = useState<EpisodeComment | null>(null);
  const [expandedReplies, setExpandedReplies] = useState<Record<number, boolean>>(
    {},
  );
  const [showEmojis, setShowEmojis] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [keyboardOffsetPx, setKeyboardOffsetPx] = useState(0);
  const [viewportMaxHeightPx, setViewportMaxHeightPx] = useState<number | null>(
    null,
  );

  // Keep drawer + input box cleanly visible above the soft keyboard on iOS / Android WebViews
  useEffect(() => {
    if (!open) {
      setKeyboardOffsetPx(0);
      setViewportMaxHeightPx(null);
      if (closeAnimTimerRef.current !== null) {
        window.clearTimeout(closeAnimTimerRef.current);
        closeAnimTimerRef.current = null;
      }
      if (sheetRef.current) {
        sheetRef.current.style.transition = '';
        sheetRef.current.style.transform = '';
      }
      return;
    }
    const vv = window.visualViewport;
    if (!vv) return;
    const syncViewport = () => {
      const kbOffset = Math.max(
        0,
        Math.round(window.innerHeight - vv.height - vv.offsetTop),
      );
      setKeyboardOffsetPx(kbOffset);
      setViewportMaxHeightPx(Math.round(vv.height * (kbOffset > 40 ? 0.94 : 0.68)));
    };
    syncViewport();
    vv.addEventListener('resize', syncViewport);
    vv.addEventListener('scroll', syncViewport);
    return () => {
      vv.removeEventListener('resize', syncViewport);
      vv.removeEventListener('scroll', syncViewport);
    };
  }, [open]);

  useEffect(() => {
    if (!recording) return;
    const timer = window.setInterval(() => {
      setRecordSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [recording]);

  useEffect(() => {
    if (!open || !episodeId) return;
    let cancelled = false;
    const cacheKey = `${episodeId}:${sortMode}`;
    const cached = commentsCache.get(cacheKey);
    if (cached) {
      setComments(cached.comments);
      setTotalCount(cached.totalCount);
      setR2Enabled(cached.r2Enabled);
      setLoading(false);
    } else {
      setComments([]);
      setTotalCount(initialCount);
      setLoading(true);
    }
    setErrorMsg(null);
    setReplyTarget(null);
    setShowEmojis(false);
    getEpisodeComments(episodeId, sortMode)
      .then((res) => {
        if (cancelled) return;
        const entry: CachedCommentsEntry = {
          comments: res.comments,
          totalCount: res.totalCount,
          r2Enabled: Boolean(res.r2Enabled),
        };
        commentsCache.set(cacheKey, entry);
        setComments(entry.comments);
        setTotalCount(entry.totalCount);
        setR2Enabled(entry.r2Enabled);
        onCountChange(episodeId, entry.totalCount);
      })
      .catch(() => {
        if (!cancelled && !cached) setErrorMsg('Unable to load comments');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, episodeId, sortMode]);

  if (!open || !episodeId) return null;

  function insertCommentIntoList(newComment: EpisodeComment, nextTotal: number) {
    if (!episodeId) return;
    setTotalCount(nextTotal);
    onCountChange(episodeId, nextTotal);
    if (newComment.parent_id) {
      const parentId = newComment.parent_id;
      setComments((prev) =>
        prev.map((c) =>
          c.id === parentId
            ? { ...c, replies: [...c.replies, newComment] }
            : c,
        ),
      );
      setExpandedReplies((prev) => ({ ...prev, [parentId]: true }));
    } else {
      setComments((prev) => [newComment, ...prev]);
    }
    setReplyTarget(null);
  }

  async function handleSubmitText(e: React.FormEvent) {
    e.preventDefault();
    if (!episodeId || submitting) return;
    const text = draft.trim();
    if (!text) return;

    const activeReply = replyTarget;
    const tempId = -Date.now();
    const authorName =
      [currentUser?.first_name, currentUser?.last_name].filter(Boolean).join(' ').trim() ||
      currentUser?.username ||
      'Viewer';
    const optimisticComment: EpisodeComment = {
      id: tempId,
      episode_id: episodeId,
      author_name: authorName,
      author_username: currentUser?.username ?? null,
      author_photo_url: currentUser?.photo_url ?? null,
      parent_id: activeReply ? activeReply.id : null,
      body: text,
      likes_count: 0,
      created_at: new Date().toISOString(),
      is_liked: false,
      can_delete: true,
      replies: [],
    };

    const nextOptimisticTotal = totalCount + 1;
    triggerHaptic('light');
    setDraft('');
    setShowEmojis(false);
    setErrorMsg(null);
    setSubmitting(true);
    insertCommentIntoList(optimisticComment, nextOptimisticTotal);

    try {
      const res = await postEpisodeComment(episodeId, {
        body: text,
        parentId: activeReply ? activeReply.id : null,
      });
      setTotalCount(res.totalCount);
      onCountChange(episodeId, res.totalCount);
      setComments((prev) => {
        const nextList = prev.map((c) => {
          if (c.id === tempId) return res.comment;
          if (activeReply && c.id === activeReply.id) {
            return {
              ...c,
              replies: c.replies.map((r) => (r.id === tempId ? res.comment : r)),
            };
          }
          return c;
        });
        commentsCache.set(`${episodeId}:${sortMode}`, {
          comments: nextList,
          totalCount: res.totalCount,
          r2Enabled,
        });
        return nextList;
      });
    } catch (err) {
      // Rollback optimistic row on failure and restore draft
      setTotalCount((tCount) => Math.max(0, tCount - 1));
      onCountChange(episodeId, Math.max(0, totalCount));
      setComments((prev) =>
        prev
          .filter((c) => c.id !== tempId)
          .map((c) => ({
            ...c,
            replies: c.replies.filter((r) => r.id !== tempId),
          })),
      );
      setDraft(text);
      const msg = err instanceof Error ? err.message : '';
      setErrorMsg(
        msg.includes('Authentication') ? strings.loginToComment : msg || 'Failed',
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function toggleVoiceRecording() {
    if (!episodeId) return;
    if (recording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecording(false);
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setErrorMsg('Voice recording is not supported on this device');
      return;
    }

    setErrorMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      audioChunksRef.current = [];
      recordStartRef.current = Date.now();
      setRecordSec(0);
      setRecording(true);

      recorder.ondataavailable = (evt) => {
        if (evt.data.size > 0) audioChunksRef.current.push(evt.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const duration = Math.max(
          1,
          Math.round((Date.now() - recordStartRef.current) / 1000),
        );
        const finalType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: finalType });
        if (blob.size < 200) return;

        setSubmitting(true);
        try {
          const ext = finalType.includes('mp4') ? 'm4a' : 'webm';
          const publicUrl = await uploadCommentMediaToR2(
            episodeId,
            blob,
            `voice.${ext}`,
            finalType,
          );
          const res = await postEpisodeComment(episodeId, {
            body: '',
            parentId: replyTarget ? replyTarget.id : null,
            mediaUrl: publicUrl,
            mediaType: 'voice',
            audioDurationSec: duration,
          });
          triggerHaptic('success');
          insertCommentIntoList(res.comment, res.totalCount);
        } catch (err) {
          setErrorMsg(err instanceof Error ? err.message : 'Voice upload failed');
        } finally {
          setSubmitting(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
    } catch {
      setRecording(false);
      setErrorMsg('Microphone permission denied');
    }
  }

  async function handleLikeComment(target: EpisodeComment) {
    triggerHaptic('light');
    try {
      const res = await toggleCommentLike(target.id);
      const updateNode = (c: EpisodeComment): EpisodeComment => ({
        ...c,
        is_liked: c.id === target.id ? res.is_liked : c.is_liked,
        likes_count: c.id === target.id ? res.likes_count : c.likes_count,
        replies: c.replies.map(updateNode),
      });
      setComments((prev) => prev.map(updateNode));
    } catch {
      setErrorMsg(strings.loginToComment);
    }
  }

  async function handleDeleteComment(target: EpisodeComment) {
    if (!episodeId) return;
    try {
      const res = await deleteEpisodeComment(target.id);
      setTotalCount(res.totalCount);
      onCountChange(episodeId, res.totalCount);
      setComments((prev) =>
        prev
          .filter((c) => c.id !== target.id)
          .map((c) => ({
            ...c,
            replies: c.replies.filter((r) => r.id !== target.id),
          })),
      );
    } catch {
      // Ignore unauthorized delete
    }
  }

  function startReply(comment: EpisodeComment) {
    setReplyTarget(comment);
    inputRef.current?.focus();
  }

  const userInitial = (currentUser?.first_name || 'K').slice(0, 1).toUpperCase();

  function handleSheetTouchStart(e: React.TouchEvent<HTMLDivElement>) {
    if (e.touches.length !== 1) return;
    const target = e.target as HTMLElement | null;
    if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA') return;
    const inList = Boolean(listRef.current && target && listRef.current.contains(target));
    if (inList && (listRef.current?.scrollTop ?? 0) > 2) return;

    dragStartYRef.current = e.touches[0].clientY;
    dragStartXRef.current = e.touches[0].clientX;
    dragStartTimeRef.current = Date.now();
    dragStartedInListRef.current = inList;
    draggingDownRef.current = false;
    dragOffsetRef.current = 0;
  }

  function handleSheetTouchMove(e: React.TouchEvent<HTMLDivElement>) {
    if (dragStartYRef.current === null || e.touches.length !== 1) return;
    const dy = e.touches[0].clientY - dragStartYRef.current;
    const dx = e.touches[0].clientX - dragStartXRef.current;

    if (!draggingDownRef.current) {
      if (Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
      if (
        dy > 6 &&
        Math.abs(dy) > Math.abs(dx) * 1.1 &&
        (!dragStartedInListRef.current || (listRef.current?.scrollTop ?? 0) <= 2)
      ) {
        draggingDownRef.current = true;
      } else {
        dragStartYRef.current = null;
        return;
      }
    }

    const offset = Math.max(0, dy);
    dragOffsetRef.current = offset;
    if (sheetRef.current) {
      sheetRef.current.style.transition = 'none';
      sheetRef.current.style.transform = `translate3d(0, ${Math.round(offset)}px, 0)`;
    }
  }

  function handleSheetTouchEnd() {
    if (dragStartYRef.current === null) return;
    dragStartYRef.current = null;
    if (!draggingDownRef.current) return;
    draggingDownRef.current = false;

    const offset = dragOffsetRef.current;
    dragOffsetRef.current = 0;
    const elapsed = Math.max(1, Date.now() - dragStartTimeRef.current);
    const velocity = offset / elapsed;
    const sheet = sheetRef.current;

    if (offset >= 75 || (velocity >= 0.45 && offset >= 28)) {
      triggerHaptic('light');
      if (sheet) {
        sheet.style.transition = 'transform 160ms ease-out';
        sheet.style.transform = 'translate3d(0, 100%, 0)';
        if (closeAnimTimerRef.current !== null) {
          window.clearTimeout(closeAnimTimerRef.current);
        }
        closeAnimTimerRef.current = window.setTimeout(() => {
          closeAnimTimerRef.current = null;
          onClose();
        }, 145);
      } else {
        onClose();
      }
    } else if (sheet) {
      sheet.style.transition = 'transform 200ms cubic-bezier(0.16, 1, 0.3, 1)';
      sheet.style.transform = 'translate3d(0, 0, 0)';
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-transparent"
      style={
        keyboardOffsetPx > 0 ? { paddingBottom: `${keyboardOffsetPx}px` } : undefined
      }
      onClick={onClose}
    >
      <div
        ref={sheetRef}
        onClick={(e) => e.stopPropagation()}
        onTouchStart={handleSheetTouchStart}
        onTouchMove={handleSheetTouchMove}
        onTouchEnd={handleSheetTouchEnd}
        onTouchCancel={handleSheetTouchEnd}
        style={
          viewportMaxHeightPx
            ? { height: `${viewportMaxHeightPx}px`, maxHeight: `${viewportMaxHeightPx}px` }
            : undefined
        }
        className="flex h-[68dvh] w-full max-w-md flex-col rounded-t-2xl bg-white text-zinc-900 shadow-2xl transition-[height] duration-150 will-change-transform"
      >
        {/* Drag handle pill for swipe-down to close */}
        <div className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-zinc-300" />

        {/* Top Search Bar (only shown if Admin entered search_tag) + X button */}
        <div
          className={`flex items-center px-4 pt-1.5 pb-1 ${
            searchLabel.trim() ? 'justify-between' : 'justify-end'
          }`}
        >
          {searchLabel.trim() && (
            <button
              type="button"
              onClick={() => onSearchTopic(searchLabel)}
              className="flex min-w-0 items-center gap-1 text-left text-[13px]"
            >
              <span className="shrink-0 text-zinc-500">Search:</span>
              <span className="truncate font-semibold text-[#1d4ed8]">
                {searchLabel}
              </span>
              <Search className="h-3.5 w-3.5 shrink-0 text-[#1d4ed8]" />
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-zinc-700 hover:bg-zinc-200"
            aria-label={strings.close}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Centered Count + Sort Toggle */}
        <div className="flex items-center justify-center border-b border-zinc-100 pb-2.5">
          <button
            type="button"
            onClick={() =>
              setSortMode((prev) => (prev === 'top' ? 'newest' : 'top'))
            }
            className="flex items-center gap-1.5 text-[13px] font-bold text-zinc-900"
            title={sortMode === 'top' ? 'Top comments' : 'Newest comments'}
          >
            <span>
              {totalCount} {strings.commentsTitle}
            </span>
            <ListFilter className="h-3.5 w-3.5 text-zinc-700" />
          </button>
        </div>

        {/* Comments List */}
        <div
          ref={listRef}
          style={{ overscrollBehaviorY: 'contain' }}
          className="flex-1 space-y-4 overflow-y-auto px-4 py-3 no-scrollbar"
        >
          {loading ? (
            <div className="flex h-40 items-center justify-center">
              <div className="h-6 w-6 animate-spin rounded-full border-2 border-zinc-200 border-t-[#FE2C55]" />
            </div>
          ) : comments.length === 0 ? (
            <div className="flex h-44 flex-col items-center justify-center text-center text-xs text-zinc-400">
              <p>{strings.noComments}</p>
            </div>
          ) : (
            comments.map((comment) => {
              const isExpanded = Boolean(expandedReplies[comment.id]);
              return (
                <div key={comment.id} className="space-y-2.5">
                  <CommentRow
                    comment={comment}
                    replyLabel={strings.reply}
                    onReply={() => startReply(comment)}
                    onLike={() => handleLikeComment(comment)}
                    onDelete={() => handleDeleteComment(comment)}
                  />

                  {comment.replies.length > 0 && (
                    <div className="space-y-2.5 pl-11">
                      {!isExpanded ? (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedReplies((prev) => ({
                              ...prev,
                              [comment.id]: true,
                            }))
                          }
                          className="flex items-center gap-1.5 text-xs font-semibold text-zinc-500 hover:text-zinc-800"
                        >
                          <span className="inline-block h-[1px] w-5 bg-zinc-300" />
                          <span>
                            {strings.viewReplies} ({comment.replies.length})
                          </span>
                          <ChevronDown className="h-3.5 w-3.5" />
                        </button>
                      ) : (
                        <>
                          {comment.replies.map((reply) => (
                            <CommentRow
                              key={reply.id}
                              comment={reply}
                              compact
                              replyLabel={strings.reply}
                              onReply={() => startReply(comment)}
                              onLike={() => handleLikeComment(reply)}
                              onDelete={() => handleDeleteComment(reply)}
                            />
                          ))}
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedReplies((prev) => ({
                                ...prev,
                                [comment.id]: false,
                              }))
                            }
                            className="text-xs font-semibold text-zinc-400 hover:text-zinc-700"
                          >
                            {strings.hideReplies}
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Bottom Sticky Composer */}
        <div
          className={`border-t border-zinc-100 bg-white px-3 pt-2 ${
            keyboardOffsetPx > 20 ? 'pb-2' : 'pb-3 safe-bottom'
          }`}
        >
          {errorMsg && (
            <p className="mb-1.5 rounded-lg bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-[#FE2C55]">
              {errorMsg}
            </p>
          )}

          {replyTarget && (
            <div className="mb-1.5 flex items-center justify-between rounded-lg bg-zinc-100 px-2.5 py-1 text-[11px] text-zinc-600">
              <span className="truncate">
                {strings.replyingTo}{' '}
                <strong className="text-zinc-900">{replyTarget.author_name}</strong>
              </span>
              <button
                type="button"
                onClick={() => setReplyTarget(null)}
                className="ml-2 text-zinc-500 hover:text-zinc-800"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {showEmojis && (
            <div className="mb-2 flex items-center gap-3.5 px-1">
              {QUICK_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => {
                    setDraft((prev) => `${prev}${emoji}`);
                    inputRef.current?.focus();
                  }}
                  className="text-xl leading-none transition-transform active:scale-125"
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}

          <form onSubmit={handleSubmitText} className="flex items-center gap-2">
            {currentUser?.photo_url ? (
              <img
                src={currentUser.photo_url}
                alt={currentUser.first_name}
                className="h-9 w-9 shrink-0 rounded-full object-cover"
              />
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#25F4EE] to-[#FE2C55] text-xs font-black text-white">
                {userInitial}
              </div>
            )}

            <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-full bg-zinc-100 px-3.5 py-1.5">
              {recording ? (
                <div className="flex flex-1 items-center gap-2 py-0.5 text-xs font-bold text-[#FE2C55]">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-[#FE2C55]" />
                  <span>Recording {formatVoiceDuration(recordSec)}...</span>
                </div>
              ) : (
                <input
                  ref={inputRef}
                  type="text"
                  maxLength={500}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={strings.addComment}
                  className="min-w-0 flex-1 bg-transparent py-0.5 text-[13px] text-zinc-900 placeholder-zinc-400 outline-none"
                />
              )}

              {r2Enabled && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={toggleVoiceRecording}
                  className={`p-1 ${
                    recording
                      ? 'text-[#FE2C55]'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                  title={recording ? 'Stop & send voice' : 'Record voice comment'}
                >
                  {recording ? (
                    <Square className="h-4 w-4 fill-[#FE2C55]" />
                  ) : (
                    <Mic className="h-4.5 w-4.5" />
                  )}
                </button>
              )}

              {!recording && (
                <>
                  <button
                    type="button"
                    onClick={() => setShowEmojis((v) => !v)}
                    className="p-1 text-zinc-600 hover:text-zinc-900"
                    aria-label="Emoji"
                  >
                    <Smile className="h-4.5 w-4.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setDraft((prev) => `${prev}@`);
                      inputRef.current?.focus();
                    }}
                    className="p-1 text-zinc-600 hover:text-zinc-900"
                    aria-label="Mention"
                  >
                    <AtSign className="h-4.5 w-4.5" />
                  </button>
                </>
              )}
            </div>

            {draft.trim() && !recording && (
              <button
                type="submit"
                disabled={submitting}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#FE2C55] text-white disabled:opacity-40 active:scale-90"
                aria-label="Send comment"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}

function CommentRow({
  comment,
  compact = false,
  replyLabel,
  onReply,
  onLike,
  onDelete,
}: {
  comment: EpisodeComment;
  compact?: boolean;
  replyLabel: string;
  onReply: () => void;
  onLike: () => void;
  onDelete: () => void;
}) {
  const initial = (comment.author_name || 'V').slice(0, 1).toUpperCase();
  const [disliked, setDisliked] = useState(false);

  return (
    <div className="flex items-start gap-2.5">
      {comment.author_photo_url ? (
        <img
          src={comment.author_photo_url}
          alt={comment.author_name}
          className={`${compact ? 'h-7 w-7' : 'h-9 w-9'} shrink-0 rounded-full object-cover ring-1 ring-zinc-200`}
        />
      ) : (
        <div
          className={`${
            compact ? 'h-7 w-7 text-[11px]' : 'h-9 w-9 text-xs'
          } flex shrink-0 items-center justify-center rounded-full bg-[#0f766e] font-bold text-white ring-2 ring-[#25F4EE]/60`}
        >
          {initial}
        </div>
      )}

      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-[12.5px] font-semibold text-zinc-500">
          {comment.author_name}
        </p>

        {comment.media_type === 'voice' && comment.media_url && (
          <VoiceNotePill
            url={comment.media_url}
            durationSec={comment.audio_duration_sec}
          />
        )}

        {comment.media_type === 'image' && comment.media_url && (
          <img
            src={comment.media_url}
            alt="Comment attachment"
            className="max-h-48 max-w-[175px] rounded-xl border border-zinc-200 object-cover"
          />
        )}

        {comment.body && (
          <p className="break-words text-[14px] font-medium leading-snug text-zinc-900">
            {comment.body}
          </p>
        )}

        <div className="flex items-center justify-between pt-0.5">
          <div className="flex items-center gap-3 text-[12px] font-medium text-zinc-400">
            <span>{formatRelativeDate(comment.created_at)}</span>
            <button
              type="button"
              onClick={onReply}
              className="font-semibold text-zinc-500 hover:text-zinc-900"
            >
              {replyLabel}
            </button>
            {comment.can_delete && (
              <button
                type="button"
                onClick={onDelete}
                className="text-zinc-400 hover:text-[#FE2C55]"
                aria-label="Delete comment"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-3 text-zinc-400">
            <button
              type="button"
              onClick={onLike}
              className="flex items-center gap-1 active:scale-90"
            >
              <Heart
                className={`h-4 w-4 ${
                  comment.is_liked
                    ? 'fill-[#FE2C55] text-[#FE2C55]'
                    : 'text-zinc-400'
                }`}
              />
              {comment.likes_count > 0 && (
                <span className="text-[12px] font-semibold text-zinc-500">
                  {formatCount(comment.likes_count)}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setDisliked((v) => !v)}
              className="active:scale-90"
              aria-label="Dislike"
            >
              <ThumbsDown
                className={`h-3.5 w-3.5 ${
                  disliked ? 'fill-zinc-600 text-zinc-600' : 'text-zinc-400'
                }`}
              />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function VoiceNotePill({
  url,
  durationSec,
}: {
  url: string;
  durationSec?: number | null;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);

  function togglePlay() {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      audio.play().catch(() => {});
      setPlaying(true);
    } else {
      audio.pause();
      setPlaying(false);
    }
  }

  return (
    <div className="inline-flex items-center gap-2.5 rounded-2xl bg-zinc-100 px-3 py-2">
      <audio
        ref={audioRef}
        src={url}
        onEnded={() => setPlaying(false)}
        preload="none"
      />
      <button
        type="button"
        onClick={togglePlay}
        className="flex h-6 w-6 items-center justify-center rounded-full bg-zinc-900 text-white active:scale-90"
        aria-label={playing ? 'Pause voice comment' : 'Play voice comment'}
      >
        {playing ? (
          <Pause className="h-3 w-3 fill-white" />
        ) : (
          <Play className="ml-0.5 h-3 w-3 fill-white" />
        )}
      </button>

      <div className="flex items-center gap-[2.5px]">
        {WAVE_BARS.map((h, i) => (
          <span
            key={i}
            style={{ height: `${h}px` }}
            className={`w-[2.5px] rounded-full ${
              playing ? 'animate-pulse bg-[#FE2C55]' : 'bg-zinc-900'
            }`}
          />
        ))}
      </div>

      <span className="text-xs font-bold tabular-nums text-zinc-900">
        {formatVoiceDuration(durationSec)}
      </span>
    </div>
  );
}
