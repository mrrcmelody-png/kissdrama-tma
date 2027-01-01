import { ChevronDown, Heart, Send, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  deleteEpisodeComment,
  getEpisodeComments,
  postEpisodeComment,
  toggleCommentLike,
} from '../lib/api';
import { formatCount, t } from '../lib/i18n';
import { triggerHaptic } from '../lib/telegram';
import type { EpisodeComment, Lang, User } from '../types';

const QUICK_EMOJIS = ['❤️', '😂', '🔥', '😭', '😍', '👏'];

interface CommentsDrawerProps {
  open: boolean;
  episodeId: number | null;
  lang: Lang;
  currentUser: User | null;
  onClose: () => void;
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

export function CommentsDrawer({
  open,
  episodeId,
  lang,
  currentUser,
  onClose,
  onCountChange,
}: CommentsDrawerProps) {
  const strings = t(lang);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [loading, setLoading] = useState(false);
  const [comments, setComments] = useState<EpisodeComment[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [draft, setDraft] = useState('');
  const [replyTarget, setReplyTarget] = useState<EpisodeComment | null>(null);
  const [expandedReplies, setExpandedReplies] = useState<Record<number, boolean>>(
    {},
  );
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !episodeId) return;
    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);
    setReplyTarget(null);
    getEpisodeComments(episodeId)
      .then((res) => {
        if (cancelled) return;
        setComments(res.comments);
        setTotalCount(res.totalCount);
        onCountChange(episodeId, res.totalCount);
      })
      .catch(() => {
        if (!cancelled) setErrorMsg('Unable to load comments');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, episodeId]);

  if (!open || !episodeId) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!episodeId) return;
    const text = draft.trim();
    if (!text) return;

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await postEpisodeComment(
        episodeId,
        text,
        replyTarget ? replyTarget.id : null,
      );
      triggerHaptic('light');
      setDraft('');
      setTotalCount(res.totalCount);
      onCountChange(episodeId, res.totalCount);

      if (res.comment.parent_id) {
        const parentId = res.comment.parent_id;
        setComments((prev) =>
          prev.map((c) =>
            c.id === parentId
              ? { ...c, replies: [...c.replies, res.comment] }
              : c,
          ),
        );
        setExpandedReplies((prev) => ({ ...prev, [parentId]: true }));
      } else {
        setComments((prev) => [res.comment, ...prev]);
      }
      setReplyTarget(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      setErrorMsg(
        msg.includes('Authentication') ? strings.loginToComment : msg || 'Failed',
      );
    } finally {
      setSubmitting(false);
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-[74dvh] w-full max-w-md flex-col rounded-t-3xl bg-white text-zinc-900 shadow-2xl"
      >
        {/* Header: "{totalCount} comments" + X */}
        <div className="relative flex items-center justify-center border-b border-zinc-100 px-4 py-3.5">
          <span className="text-sm font-bold text-zinc-900">
            {totalCount} {strings.commentsTitle}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="absolute right-3.5 flex h-7 w-7 items-center justify-center rounded-full bg-zinc-100 text-zinc-700 hover:bg-zinc-200"
            aria-label={strings.close}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Comments List */}
        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-3 no-scrollbar">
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

                  {/* Nested replies */}
                  {comment.replies.length > 0 && (
                    <div className="pl-11 space-y-2.5">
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
        <div className="border-t border-zinc-100 bg-white px-3 pt-2 pb-3 safe-bottom">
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

          {/* Quick Emoji Strip */}
          <div className="mb-2 flex items-center gap-3 px-1">
            {QUICK_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => {
                  setDraft((prev) => `${prev}${emoji}`);
                  inputRef.current?.focus();
                }}
                className="text-lg leading-none transition-transform active:scale-125"
              >
                {emoji}
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="flex items-center gap-2">
            {currentUser?.photo_url ? (
              <img
                src={currentUser.photo_url}
                alt={currentUser.first_name}
                className="h-8 w-8 shrink-0 rounded-full object-cover"
              />
            ) : (
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#25F4EE] to-[#FE2C55] text-xs font-black text-white">
                {userInitial}
              </div>
            )}

            <input
              ref={inputRef}
              type="text"
              maxLength={500}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={strings.addComment}
              className="min-w-0 flex-1 rounded-full bg-zinc-100 px-3.5 py-2 text-[13px] text-zinc-900 placeholder-zinc-400 outline-none focus:ring-1 focus:ring-zinc-300"
            />

            <button
              type="submit"
              disabled={submitting || !draft.trim()}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#FE2C55] text-white disabled:opacity-35 active:scale-90"
              aria-label="Send comment"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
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
  return (
    <div className="flex items-start gap-2.5">
      {comment.author_photo_url ? (
        <img
          src={comment.author_photo_url}
          alt={comment.author_name}
          className={`${compact ? 'h-6 w-6' : 'h-8 w-8'} shrink-0 rounded-full object-cover ring-1 ring-zinc-200`}
        />
      ) : (
        <div
          className={`${
            compact ? 'h-6 w-6 text-[10px]' : 'h-8 w-8 text-xs'
          } flex shrink-0 items-center justify-center rounded-full bg-zinc-800 font-bold text-white`}
        >
          {initial}
        </div>
      )}

      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold text-zinc-500">
          {comment.author_name}
          {comment.author_username ? ` · @${comment.author_username}` : ''}
        </p>
        <p className="mt-0.5 break-words text-[13.5px] leading-snug text-zinc-900">
          {comment.body}
        </p>
        <div className="mt-1 flex items-center gap-3 text-[11px] font-medium text-zinc-400">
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
              <Trash2 className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={onLike}
        className="flex shrink-0 flex-col items-center gap-0.5 pt-1 text-zinc-400 active:scale-90"
      >
        <Heart
          className={`h-4 w-4 ${
            comment.is_liked ? 'fill-[#FE2C55] text-[#FE2C55]' : 'text-zinc-400'
          }`}
        />
        {comment.likes_count > 0 && (
          <span className="text-[10px] font-semibold text-zinc-500">
            {formatCount(comment.likes_count)}
          </span>
        )}
      </button>
    </div>
  );
}
