"use client";

import Image from "next/image";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  CornerDownRight,
  Download,
  Gamepad2,
  Heart,
  ImagePlus,
  KeyRound,
  LogOut,
  MessageCircle,
  Play,
  Plus,
  Search,
  Send,
  Star,
  Trash2,
  Upload,
  UserRound,
  Video,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  getMissingSupabaseVariables,
  getSupabaseBrowserClient,
} from "@/lib/supabase/client";
import type { Memory, MemoryComment } from "@/types/memory";

const PAGE_SIZE = 24;
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_VIDEO_SIZE = 50 * 1024 * 1024;
const MAX_FILES = 6;
const IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
]);
const VIDEO_TYPES = new Set(["video/mp4", "video/quicktime", "video/webm"]);

function formatCommentTimestamp(timestamp: string) {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "Waktu tidak valid";

  const now = new Date();
  const elapsed = Math.max(0, now.getTime() - date.getTime());
  if (elapsed < 1000) return "baru saja";
  if (elapsed < 60_000) {
    return `${Math.floor(elapsed / 1000)} detik yang lalu`;
  }
  if (elapsed < 3_600_000) {
    return `${Math.floor(elapsed / 60_000)} menit yang lalu`;
  }
  if (elapsed < 86_400_000) {
    return `${Math.floor(elapsed / 3_600_000)} jam yang lalu`;
  }

  const oneYearAgo = new Date(now);
  oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const year = date.getTime() <= oneYearAgo.getTime()
    ? `-${date.getFullYear()}`
    : "";
  return `${day}-${month}${year}`;
}

function memoryDisplayDate(memory: Memory) {
  const match = memory.memory_date?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }
  const created = new Date(memory.created_at);
  return Number.isNaN(created.getTime()) ? null : created;
}

function formatMemoryDate(memory: Memory) {
  const date = memoryDisplayDate(memory);
  if (!date) return "";
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

function memoryMonthLabel(memory: Memory) {
  const date = memoryDisplayDate(memory);
  if (!date) return "Tanpa tanggal";
  return new Intl.DateTimeFormat("id-ID", {
    month: "long",
    year: "numeric",
  }).format(date);
}

function MemoryCardStats({ memoryId }: { memoryId: string }) {
  const rootRef = useRef<HTMLSpanElement>(null);
  const [stats, setStats] = useState<{
    likes: number;
    comments: number;
  } | null>(null);

  useEffect(() => {
    const node = rootRef.current;
    if (!node) return;
    let active = true;

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();

        void (async () => {
          let likes = 0;
          let comments = 0;
          try {
            const response = await fetch(`/api/memories/${memoryId}/likes`, {
              cache: "no-store",
            });
            const result: { count?: number } = await response.json();
            if (response.ok) likes = result.count ?? 0;
          } catch {
            // Angka suka hanya pelengkap kartu; abaikan bila gagal dimuat.
          }
          try {
            const supabase = getSupabaseBrowserClient();
            if (supabase) {
              const { count } = await supabase
                .from("memory_comments")
                .select("id", { count: "exact", head: true })
                .eq("memory_id", memoryId);
              comments = count ?? 0;
            }
          } catch {
            // Angka komentar hanya pelengkap kartu; abaikan bila gagal dimuat.
          }
          if (active) setStats({ likes, comments });
        })();
      },
      { rootMargin: "240px" },
    );

    observer.observe(node);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [memoryId]);

  return (
    <span className="polaroid-stats" ref={rootRef}>
      <span className="polaroid-stat">
        <Heart aria-hidden="true" size={13} />
        {stats ? stats.likes.toLocaleString("id-ID") : "…"}
      </span>
      <span className="polaroid-stat">
        <MessageCircle aria-hidden="true" size={13} />
        {stats ? stats.comments.toLocaleString("id-ID") : "…"}
      </span>
    </span>
  );
}

function MemoryLightbox({
  memory,
  onClose,
  onMove,
  adminMode,
  deletingPhoto,
  onDeletePhoto,
}: {
  memory: Memory;
  onClose: () => void;
  onMove: (direction: -1 | 1) => void;
  adminMode: boolean;
  deletingPhoto: boolean;
  onDeletePhoto: () => void;
}) {
  const [downloading, setDownloading] = useState(false);
  const [likeCount, setLikeCount] = useState(0);
  const [liked, setLiked] = useState(false);
  const [likeBusy, setLikeBusy] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [comments, setComments] = useState<MemoryComment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(true);
  const [commentsError, setCommentsError] = useState("");
  const [authorName, setAuthorName] = useState("");
  const [commentText, setCommentText] = useState("");
  const [replyText, setReplyText] = useState("");
  const [replyingToId, setReplyingToId] = useState<string | null>(null);
  const [submittingComment, setSubmittingComment] = useState(false);
  const [deletingCommentId, setDeletingCommentId] = useState("");
  const rootComments = useMemo(
    () => comments.filter((comment) => comment.parent_comment_id === null),
    [comments],
  );
  const repliesByParent = useMemo(() => {
    const grouped = new Map<string, MemoryComment[]>();
    for (const comment of comments) {
      if (!comment.parent_comment_id) continue;
      const replies = grouped.get(comment.parent_comment_id) ?? [];
      replies.push(comment);
      grouped.set(comment.parent_comment_id, replies);
    }
    return grouped;
  }, [comments]);

  useEffect(() => {
    let active = true;

    async function loadLikeState() {
      try {
        const response = await fetch(
          `/api/memories/${memory.id}/likes`,
          { cache: "no-store" },
        );
        const result: { count?: number; liked?: boolean; error?: string } =
          await response.json();
        if (!response.ok) {
          throw new Error(result.error || "Status like gagal dimuat.");
        }
        if (active) {
          setLikeCount(result.count ?? 0);
          setLiked(result.liked === true);
        }
      } catch (error) {
        if (active) {
          console.error("Could not load memory likes:", error);
        }
      }
    }

    void loadLikeState();
    return () => {
      active = false;
    };
  }, [memory.id]);

  useEffect(() => {
    let active = true;

    async function loadComments() {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) {
        setCommentsError(
          "Komentar belum tersedia karena Supabase belum terhubung.",
        );
        setCommentsLoading(false);
        return;
      }

      try {
        const { data, error } = await supabase
          .from("memory_comments")
          .select(
            "id,memory_id,parent_comment_id,author_name,content,created_at",
          )
          .is("parent_comment_id", null)
          .eq("memory_id", memory.id)
          .order("created_at", { ascending: false })
          .limit(50);

        if (!active) return;
        if (error) {
          setCommentsError(error.message);
          return;
        }

        const roots = data as MemoryComment[];
        if (!roots.length) {
          setComments([]);
          return;
        }

        const { data: replies, error: repliesError } = await supabase
          .from("memory_comments")
          .select(
            "id,memory_id,parent_comment_id,author_name,content,created_at",
          )
          .in(
            "parent_comment_id",
            roots.map((comment) => comment.id),
          )
          .eq("memory_id", memory.id)
          .order("created_at", { ascending: true });

        if (!active) return;
        if (repliesError) {
          setComments(roots);
          setCommentsError(`Balasan gagal dimuat: ${repliesError.message}`);
        } else {
          setComments([...roots, ...(replies as MemoryComment[])]);
        }
      } catch (error) {
        if (active) {
          setCommentsError(
            error instanceof Error ? error.message : "Komentar gagal dimuat.",
          );
        }
      } finally {
        if (active) setCommentsLoading(false);
      }
    }

    void Promise.resolve().then(loadComments);
    return () => {
      active = false;
    };
  }, [memory.id]);

  async function deleteComment(comment: MemoryComment) {
    if (!window.confirm("Hapus komentar ini?")) return;
    setDeletingCommentId(comment.id);

    try {
      const response = await fetch(`/api/admin/comments/${comment.id}`, {
        method: "DELETE",
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error || "Komentar gagal dihapus.");

      setComments((current) =>
        current.filter(
          (item) =>
            item.id !== comment.id &&
            (comment.parent_comment_id !== null ||
              item.parent_comment_id !== comment.id),
        ),
      );
      toast.success("Komentar dihapus.");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Komentar gagal dihapus.",
      );
    } finally {
      setDeletingCommentId("");
    }
  }

  async function submitComment(
    event: React.FormEvent<HTMLFormElement>,
    parentCommentId: string | null = null,
  ) {
    event.preventDefault();
    const content = (parentCommentId ? replyText : commentText).trim();
    const name = authorName.trim();
    if (!content) {
      toast.error("Tulis komentar terlebih dahulu.");
      return;
    }
    if (content.length > 500 || name.length > 40) {
      toast.error(
        "Nama maksimal 40 karakter dan komentar maksimal 500 karakter.",
      );
      return;
    }

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      toast.error("Supabase belum terhubung.");
      return;
    }

    setSubmittingComment(true);
    try {
      const { data, error } = await supabase
        .from("memory_comments")
        .insert({
          memory_id: memory.id,
          parent_comment_id: parentCommentId,
          author_name: name,
          content,
        })
        .select(
          "id,memory_id,parent_comment_id,author_name,content,created_at",
        )
        .single();

      if (error) {
        toast.error(`Komentar gagal dikirim: ${error.message}`);
      } else {
        const newComment = data as MemoryComment;
        setComments((current) => [...current, newComment]);
        if (parentCommentId) {
          setReplyText("");
          setReplyingToId(null);
          toast.success("Balasan terkirim.");
        } else {
          setCommentText("");
          toast.success("Komentar terkirim.");
        }
      }
    } catch (error) {
      toast.error(
        error instanceof Error
          ? `Komentar gagal dikirim: ${error.message}`
          : "Komentar gagal dikirim.",
      );
    } finally {
      setSubmittingComment(false);
    }
  }

  async function toggleLike() {
    if (likeBusy) return;
    setLikeBusy(true);

    try {
      const response = await fetch(`/api/memories/${memory.id}/likes`, {
        method: liked ? "DELETE" : "POST",
      });
      const result: { count?: number; liked?: boolean; error?: string } =
        await response.json();
      if (!response.ok) {
        throw new Error(result.error || "Like gagal diperbarui.");
      }

      setLikeCount(result.count ?? 0);
      setLiked(result.liked === true);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Like gagal diperbarui.",
      );
    } finally {
      setLikeBusy(false);
    }
  }

  function toggleComments() {
    setShowComments((current) => !current);
  }

  async function downloadOriginal() {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      toast.error(
        `Supabase belum terhubung, jadi ${memory.media_type === "video" ? "video" : "foto"} tidak bisa diunduh.`,
      );
      return;
    }

    const storageBuckets = ["memories", "memory-videos"] as const;
    let bucket: (typeof storageBuckets)[number] | undefined;
    let path = "";
    try {
      const url = new URL(memory.image_url);
      for (const candidate of storageBuckets) {
        const marker = `/storage/v1/object/public/${candidate}/`;
        const pathStart = url.pathname.indexOf(marker);
        if (pathStart >= 0) {
          bucket = candidate;
          path = decodeURIComponent(
            url.pathname.slice(pathStart + marker.length),
          );
          break;
        }
      }
      if (!bucket || !path) throw new Error("Lokasi file tidak dikenali.");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Lokasi file tidak dikenali.",
      );
      return;
    }

    setDownloading(true);
    try {
      const { data, error } = await supabase.storage
        .from(bucket)
        .download(path);
      if (error) throw error;

      const extension = path.match(/\.[a-z0-9]+$/i)?.[0] ?? ".jpg";
      const filename =
        memory.title
          .normalize("NFKC")
          .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-")
          .trim()
          .replace(/[. ]+$/g, "")
          .slice(0, 100) || "uci-memory";
      const objectUrl = URL.createObjectURL(data);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = `${filename}${extension}`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      toast.success(
        `${memory.media_type === "video" ? "Video" : "Foto"} berhasil diunduh.`,
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? `${memory.media_type === "video" ? "Video" : "Foto"} gagal diunduh: ${error.message}`
          : "Foto gagal diunduh.",
      );
    } finally {
      setDownloading(false);
    }
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowLeft") onMove(-1);
      if (event.key === "ArrowRight") onMove(1);
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, onMove]);

  return (
    <div
      className="lightbox-backdrop lightbox-enter"
      onClick={onClose}
      role="presentation"
    >
      <section
        aria-label={memory.title}
        aria-modal="true"
        className={`lightbox lightbox-panel-enter${showComments ? " lightbox-comments-open" : ""}`}
        onClick={(event) => event.stopPropagation()}
        role="dialog"
      >
        <div className="lightbox-media-column">
          <div className="lightbox-photo">
            {memory.media_type === "video" ? (
              <video
                aria-label={memory.title}
                className="lightbox-video"
                controls
                playsInline
                preload="metadata"
                src={memory.image_url}
              />
            ) : (
              <Image
                alt={memory.title}
                fill
                preload
                sizes="(max-width: 700px) 100vw, 75vw"
                src={memory.image_url}
                unoptimized
              />
            )}
            <button
              aria-label="Tutup kenangan"
              className="lightbox-close"
              onClick={onClose}
              type="button"
            >
              <X size={19} />
            </button>
            <div
              className={`lightbox-memory-info${memory.media_type === "video" ? " lightbox-memory-info-video" : ""}`}
            >
              <strong>{memory.title}</strong>
              {memory.description && memory.description !== memory.title && (
                <p>{memory.description}</p>
              )}
            </div>
          </div>
          <aside aria-label="Aksi kenangan" className="lightbox-actions">
            <button
              aria-label="Kenangan sebelumnya"
              className="lightbox-action-button"
              onClick={() => onMove(-1)}
              type="button"
            >
              <span className="lightbox-action-icon">
                <ArrowLeft size={20} />
              </span>
              <span className="lightbox-action-label">Sebelum</span>
            </button>
            <button
              aria-label="Kenangan berikutnya"
              className="lightbox-action-button"
              onClick={() => onMove(1)}
              type="button"
            >
              <span className="lightbox-action-icon">
                <ArrowRight size={20} />
              </span>
              <span className="lightbox-action-label">Berikut</span>
            </button>
            <button
              aria-label={liked ? "Batal menyukai kenangan" : "Sukai kenangan"}
              aria-pressed={liked}
              className={`lightbox-action-button lightbox-like${liked ? " is-liked" : ""}`}
              disabled={likeBusy}
              onClick={() => void toggleLike()}
              type="button"
            >
              <span className="lightbox-action-icon">
                <Heart fill={liked ? "currentColor" : "none"} size={25} />
              </span>
              <span className="lightbox-action-count">
                {likeCount.toLocaleString("id-ID")}
              </span>
            </button>
            <button
              aria-controls="lightbox-comments"
              aria-expanded={showComments}
              aria-label={`${showComments ? "Sembunyikan" : "Tampilkan"} komentar, ${comments.length} komentar`}
              className="lightbox-action-button"
              onClick={toggleComments}
              type="button"
            >
              <span className="lightbox-action-icon">
                <MessageCircle size={23} />
              </span>
              <span className="lightbox-action-count">
                {comments.length.toLocaleString("id-ID")}
              </span>
            </button>
            <button
              aria-label={
                memory.media_type === "video" ? "Unduh video" : "Unduh foto"
              }
              className="lightbox-action-button"
              disabled={downloading}
              onClick={() => void downloadOriginal()}
              type="button"
            >
              <span className="lightbox-action-icon">
                <Download size={22} />
              </span>
              <span className="lightbox-action-label">
                {downloading ? "Mengunduh" : "Unduh"}
              </span>
            </button>
            {adminMode && (
              <button
                aria-label={
                  memory.media_type === "video" ? "Hapus video" : "Hapus foto"
                }
                className="lightbox-action-button lightbox-delete-action"
                disabled={deletingPhoto}
                onClick={onDeletePhoto}
                type="button"
              >
                <span className="lightbox-action-icon">
                  <Trash2 size={20} />
                </span>
                <span className="lightbox-action-label">
                  {deletingPhoto ? "Menghapus" : "Hapus"}
                </span>
              </button>
            )}
          </aside>
        </div>
        {showComments && (
          <button
            aria-label="Tutup kolom komentar"
            className="lightbox-comments-dismiss"
            onClick={() => setShowComments(false)}
            type="button"
          />
        )}
        <aside
          className={`lightbox-copy${showComments ? " lightbox-copy-open" : ""}`}
          id="lightbox-comments"
        >
          <section aria-label="Komentar Foto" className="lightbox-comments">
            <header className="lightbox-comments-heading">
              <div>
                <h2>{memory.title}</h2>
                <h3 id="lightbox-comments-title" tabIndex={-1}>
                  Komentar <span>{comments.length}</span>
                </h3>
              </div>
            </header>
            <div aria-live="polite" className="comment-list">
              {commentsLoading ? (
                <p className="comment-status">Memuat komentar...</p>
              ) : commentsError ? (
                <p className="comment-status comment-error">{commentsError}</p>
              ) : comments.length ? (
                rootComments.map((comment) => {
                  const replies = repliesByParent.get(comment.id) ?? [];
                  return (
                    <article className="comment-item" key={comment.id}>
                      <div className="comment-avatar">
                        <UserRound aria-hidden="true" size={16} />
                      </div>
                      <div className="comment-body">
                        <div className="comment-meta">
                          <div className="comment-author">
                            <strong>
                              {comment.author_name.trim() || "Teman"}
                            </strong>
                            <time
                              className="comment-timestamp"
                              dateTime={comment.created_at}
                            >
                              {formatCommentTimestamp(comment.created_at)}
                            </time>
                          </div>
                          <div className="comment-actions">
                            <button
                              aria-controls={`reply-form-${comment.id}`}
                              aria-expanded={replyingToId === comment.id}
                              className="comment-reply-toggle"
                              onClick={() => {
                                setReplyingToId((current) =>
                                  current === comment.id ? null : comment.id,
                                );
                                setReplyText("");
                              }}
                              type="button"
                            >
                              <CornerDownRight size={13} /> Balas
                            </button>
                            {adminMode && (
                              <button
                                aria-label="Hapus komentar"
                                className="comment-delete"
                                disabled={deletingCommentId === comment.id}
                                onClick={() => void deleteComment(comment)}
                                type="button"
                              >
                                <Trash2 size={12} />
                              </button>
                            )}
                          </div>
                        </div>
                        <p>{comment.content}</p>
                        {replies.length > 0 && (
                          <div className="comment-replies">
                            {replies.map((reply) => (
                              <article
                                className="comment-item comment-reply-item"
                                key={reply.id}
                              >
                                <div className="comment-avatar">
                                  <UserRound aria-hidden="true" size={16} />
                                </div>
                                <div className="comment-body">
                                  <div className="comment-meta">
                                    <div className="comment-author">
                                      <strong>
                                        {reply.author_name.trim() || "Teman"}
                                      </strong>
                                      <time
                                        className="comment-timestamp"
                                        dateTime={reply.created_at}
                                      >
                                        {formatCommentTimestamp(
                                          reply.created_at,
                                        )}
                                      </time>
                                    </div>
                                    {adminMode && (
                                      <button
                                        aria-label="Hapus balasan"
                                        className="comment-delete"
                                        disabled={
                                          deletingCommentId === reply.id
                                        }
                                        onClick={() =>
                                          void deleteComment(reply)
                                        }
                                        type="button"
                                      >
                                        <Trash2 size={12} />
                                      </button>
                                    )}
                                  </div>
                                  <p>{reply.content}</p>
                                </div>
                              </article>
                            ))}
                          </div>
                        )}
                        {replyingToId === comment.id && (
                          <form
                            className="comment-reply-form"
                            id={`reply-form-${comment.id}`}
                            onSubmit={(event) =>
                              void submitComment(event, comment.id)
                            }
                          >
                            <input
                              aria-label={`Balasan untuk ${comment.author_name.trim() || "Teman"}`}
                              autoFocus
                              className="field"
                              maxLength={500}
                              onChange={(event) =>
                                setReplyText(event.target.value)
                              }
                              placeholder={`Balas ${comment.author_name.trim() || "Teman"}...`}
                              required
                              value={replyText}
                            />
                            <button
                              aria-label="Kirim balasan"
                              className="comment-submit"
                              disabled={
                                submittingComment || !replyText.trim()
                              }
                              type="submit"
                            >
                              <Send size={14} />
                            </button>
                          </form>
                        )}
                      </div>
                    </article>
                  );
                })
              ) : (
                <p className="comment-status">
                  Belum ada komentar. Jadilah yang pertama!
                </p>
              )}
            </div>
            <form className="comment-form" onSubmit={submitComment}>
              <input
                aria-label="Nama pengomentar (opsional)"
                autoComplete="nickname"
                className="field"
                maxLength={40}
                onChange={(event) => setAuthorName(event.target.value)}
                placeholder="Nama (opsional)"
                value={authorName}
              />
              <div className="comment-input-row">
                <input
                  aria-label="Tulis komentar"
                  className="field"
                  id="comment-input"
                  maxLength={500}
                  onChange={(event) => setCommentText(event.target.value)}
                  placeholder="Tambahkan komentar..."
                  required
                  value={commentText}
                />
                <button
                  aria-label="Kirim komentar"
                  className="comment-submit"
                  disabled={submittingComment || !commentText.trim()}
                  type="submit"
                >
                  <Send size={15} />
                </button>
              </div>
            </form>
            <p className="comment-note">
              Komentar bersifat publik. Jangan tulis informasi pribadi.
            </p>
          </section>
        </aside>
      </section>
    </div>
  );
}

export function MemoryGallery() {
  const [memories, setMemories] = useState<Memory[]>([]);
  const [selected, setSelected] = useState<Memory | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [showPhotoUpload, setShowPhotoUpload] = useState(false);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoCaption, setVideoCaption] = useState("");
  const [caption, setCaption] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [error, setError] = useState("");
  const [configured, setConfigured] = useState(true);
  const [missingVariables, setMissingVariables] = useState<string[]>([]);
  const [adminMode, setAdminMode] = useState(false);
  const [showAdminDialog, setShowAdminDialog] = useState(false);
  const [adminCode, setAdminCode] = useState("");
  const [adminError, setAdminError] = useState("");
  const [adminBusy, setAdminBusy] = useState(false);
  const [deletingPhoto, setDeletingPhoto] = useState(false);
  const featuredMemory = memories[0];
  const visibleMemories = useMemo(() => {
    const query = searchTerm.trim().toLocaleLowerCase();
    if (!query) return memories;
    return memories.filter(
      (memory) =>
        memory.title.toLocaleLowerCase().includes(query) ||
        memory.description.toLocaleLowerCase().includes(query),
    );
  }, [memories, searchTerm]);
  const monthGroups = useMemo(() => {
    const groups: { label: string; items: Memory[] }[] = [];
    const byLabel = new Map<string, Memory[]>();
    for (const memory of visibleMemories) {
      const label = memoryMonthLabel(memory);
      const existing = byLabel.get(label);
      if (existing) {
        existing.push(memory);
      } else {
        const items = [memory];
        byLabel.set(label, items);
        groups.push({ label, items });
      }
    }
    return groups;
  }, [visibleMemories]);

  const previews = useMemo(
    () => files.map((file) => ({ file, url: URL.createObjectURL(file) })),
    [files],
  );
  const videoPreview = useMemo(
    () => (videoFile ? URL.createObjectURL(videoFile) : null),
    [videoFile],
  );

  useEffect(() => {
    return () =>
      previews.forEach((preview) => URL.revokeObjectURL(preview.url));
  }, [previews]);

  useEffect(() => {
    return () => {
      if (videoPreview) URL.revokeObjectURL(videoPreview);
    };
  }, [videoPreview]);

  useEffect(() => {
    if (showPhotoUpload) {
      document
        .getElementById("photo-upload")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [showPhotoUpload]);


  useEffect(() => {
    let active = true;
    async function checkAdminSession() {
      try {
        const response = await fetch("/api/admin/session", {
          cache: "no-store",
        });
        if (!response.ok)
          throw new Error("Status admin tidak dapat diperiksa.");
        const result: { authorized?: boolean } = await response.json();
        if (active) setAdminMode(result.authorized === true);
      } catch (error) {
        if (active) console.error("Could not check admin session:", error);
      }
    }

    void Promise.resolve().then(checkAdminSession);
    return () => {
      active = false;
    };
  }, []);

  const loadMemories = useCallback(async () => {
    await Promise.resolve();
    setLoading(true);
    setError("");

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setConfigured(false);
      setMissingVariables(getMissingSupabaseVariables());
      setLoading(false);
      return;
    }

    setConfigured(true);
    setMissingVariables([]);
    const allMemories: Memory[] = [];
    try {
      let requestedPage = 0;
      while (true) {
        const { data, error: queryError } = await supabase
          .from("memories")
          .select("*")
          .order("created_at", { ascending: false })
          .range(
            requestedPage * PAGE_SIZE,
            (requestedPage + 1) * PAGE_SIZE - 1,
          );

        if (queryError) {
          setError(queryError.message);
          setMemories(allMemories);
          setTotal(allMemories.length);
          return;
        }

        const batch = data as Memory[];
        allMemories.push(...batch);
        if (batch.length < PAGE_SIZE) break;
        requestedPage += 1;
      }

      setMemories(allMemories);
      setTotal(allMemories.length);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Foto-foto tidak dapat dimuat.",
      );
      setMemories(allMemories);
      setTotal(allMemories.length);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => loadMemories());
  }, [loadMemories]);

  const moveLightbox = useCallback(
    (direction: -1 | 1) => {
      const index = memories.findIndex((memory) => memory.id === selected?.id);
      if (index < 0 || !memories.length) return;
      setSelected(
        memories[(index + direction + memories.length) % memories.length],
      );
    },
    [memories, selected],
  );

  async function submitAdminCode(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAdminBusy(true);
    setAdminError("");

    try {
      const response = await fetch("/api/admin/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: adminCode }),
      });
      const result: { error?: string; authorized?: boolean } =
        await response.json();
      if (!response.ok || !result.authorized) {
        throw new Error(result.error || "Kode admin tidak cocok.");
      }

      setAdminMode(true);
      setAdminCode("");
      setShowAdminDialog(false);
      toast.success("Mode admin aktif.");
    } catch (error) {
      setAdminError(
        error instanceof Error ? error.message : "Mode admin gagal dibuka.",
      );
    } finally {
      setAdminBusy(false);
    }
  }

  async function logoutAdmin() {
    setAdminBusy(true);
    try {
      const response = await fetch("/api/admin/session", { method: "DELETE" });
      if (!response.ok) {
        const result: { error?: string } = await response.json();
        throw new Error(result.error || "Gagal keluar dari mode admin.");
      }

      setAdminMode(false);
      setShowAdminDialog(false);
      setVideoFile(null);
      setVideoCaption("");
      toast.success("Mode admin dimatikan.");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Gagal keluar dari mode admin.",
      );
    } finally {
      setAdminBusy(false);
    }
  }

  function closeAdminDialog() {
    setShowAdminDialog(false);
    setAdminCode("");
    setAdminError("");
  }

  async function deleteMemory() {
    if (
      !selected ||
      !window.confirm(`Hapus Foto “${selected.title}” beserta komentarnya?`)
    )
      return;
    setDeletingPhoto(true);

    try {
      const response = await fetch(`/api/admin/memories/${selected.id}`, {
        method: "DELETE",
      });
      const result: { error?: string; warning?: string | null } =
        await response.json();
      if (!response.ok) throw new Error(result.error || "Foto gagal dihapus.");

      setMemories((current) =>
        current.filter((memory) => memory.id !== selected.id),
      );
      setTotal((current) => Math.max(0, current - 1));
      setSelected(null);
      if (result.warning) toast.warning(result.warning);
      else toast.success("Foto dan komentarnya berhasil dihapus.");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Foto gagal dihapus.",
      );
    } finally {
      setDeletingPhoto(false);
    }
  }

  function chooseFiles(event: React.ChangeEvent<HTMLInputElement>) {
    const selectedFiles = Array.from(event.target.files ?? []);
    if (selectedFiles.length > MAX_FILES) {
      toast.error(`Maksimal ${MAX_FILES} foto sekali unggah.`);
      event.target.value = "";
      return;
    }
    const invalid = selectedFiles.find(
      (file) => !IMAGE_TYPES.has(file.type) || file.size > MAX_FILE_SIZE,
    );
    if (invalid) {
      toast.error(
        !IMAGE_TYPES.has(invalid.type)
          ? `${invalid.name} bukan format foto yang didukung.`
          : `${invalid.name} lebih besar dari batas 10 MB.`,
      );
      event.target.value = "";
      return;
    }
    setFiles(selectedFiles);
  }

  function chooseVideo(event: React.ChangeEvent<HTMLInputElement>) {
    const selectedFile = event.target.files?.[0] ?? null;
    if (!selectedFile) return;
    if (!VIDEO_TYPES.has(selectedFile.type)) {
      toast.error("Pilih video MP4, MOV, atau WebM.");
      event.target.value = "";
      return;
    }
    if (selectedFile.size > MAX_VIDEO_SIZE) {
      toast.error("Ukuran video maksimal 50 MB.");
      event.target.value = "";
      return;
    }
    setVideoFile(selectedFile);
  }

  async function uploadVideo(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!adminMode) {
      toast.error("Mode admin diperlukan untuk mengunggah video.");
      return;
    }
    if (!videoFile) {
      toast.error("Pilih video yang ingin diunggah.");
      return;
    }

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      toast.error("Supabase belum terhubung.");
      return;
    }

    const title =
      videoCaption.trim() ||
      videoFile.name.replace(/\.[^.]+$/, "").slice(0, 120) ||
      "Video Roblox";
    let uploadPath = "";
    setUploadingVideo(true);

    try {
      const signedResponse = await fetch("/api/admin/videos/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contentType: videoFile.type,
          size: videoFile.size,
        }),
      });
      const signedResult: { error?: string; path?: string; token?: string } =
        await signedResponse.json();
      if (!signedResponse.ok || !signedResult.path || !signedResult.token) {
        throw new Error(
          signedResult.error || "Upload video tidak dapat disiapkan.",
        );
      }

      uploadPath = signedResult.path;
      const { error: uploadError } = await supabase.storage
        .from("memory-videos")
        .uploadToSignedUrl(uploadPath, signedResult.token, videoFile, {
          cacheControl: "31536000",
          contentType: videoFile.type,
        });
      if (uploadError) throw uploadError;

      const saveResponse = await fetch("/api/admin/videos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: uploadPath, title }),
      });
      const saveResult: { error?: string; warning?: string | null } =
        await saveResponse.json();
      if (!saveResponse.ok) {
        const detail = saveResult.warning ? ` ${saveResult.warning}` : "";
        throw new Error(
          `${saveResult.error || "Data video gagal disimpan."}${detail}`,
        );
      }

      setVideoFile(null);
      setVideoCaption("");
      await loadMemories();
      toast.success("Video berhasil ditambahkan.");
    } catch (error) {
      let cleanupMessage = "";
      if (uploadPath) {
        try {
          const cleanupResponse = await fetch("/api/admin/videos", {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ path: uploadPath }),
          });
          if (!cleanupResponse.ok) {
            const cleanupResult: { error?: string } =
              await cleanupResponse.json();
            cleanupMessage = ` File yang belum tercatat mungkin perlu dibersihkan di Supabase: ${cleanupResult.error || "gagal dibersihkan"}`;
          }
        } catch {
          cleanupMessage =
            " File yang belum tercatat mungkin perlu dibersihkan manual di Supabase Storage.";
        }
      }
      toast.error(
        `${error instanceof Error ? error.message : "Video gagal diunggah."}${cleanupMessage}`,
      );
    } finally {
      setUploadingVideo(false);
    }
  }

  async function uploadPhotos(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      const missing = getMissingSupabaseVariables();
      toast.error(
        `Supabase belum terhubung. Tambahkan ${missing.join(" dan ")} di Vercel Environment Variables, lalu deploy ulang.`,
      );
      return;
    }
    if (!files.length) {
      toast.error("Pilih foto yang ingin diunggah.");
      return;
    }

    setUploading(true);
    const failures: string[] = [];
    const failedFiles: File[] = [];

    try {
      for (const file of files) {
        const safeName = file.name.replace(/[^\w.-]+/g, "-");
        const path = `${new Date().getFullYear()}/${crypto.randomUUID()}-${safeName}`;
        const { error: uploadError } = await supabase.storage
          .from("memories")
          .upload(path, file, {
            cacheControl: "31536000",
            contentType: file.type,
            upsert: false,
          });

        if (uploadError) {
          failures.push(`${file.name}: ${uploadError.message}`);
          failedFiles.push(file);
          continue;
        }

        const imageUrl = supabase.storage.from("memories").getPublicUrl(path)
          .data.publicUrl;
        const title =
          caption.trim() ||
          file.name.replace(/\.[^.]+$/, "").slice(0, 120) ||
          "Screenshot Roblox";
        const { error: insertError } = await supabase.from("memories").insert({
          title,
          description: "",
          image_url: imageUrl,
          category: "Hangout",
          is_favorite: false,
        });

        if (insertError) {
          failures.push(
            `${file.name}: ${insertError.message} (file mungkin perlu dihapus dari Storage di Supabase Dashboard)`,
          );
          failedFiles.push(file);
        }
      }

      if (failures.length) {
        toast.error(`Sebagian foto gagal diunggah: ${failures.join(" · ")}`);
        setFiles(failedFiles);
      } else {
        toast.success(`${files.length} foto berhasil ditambahkan.`);
        setFiles([]);
        setCaption("");
        setShowPhotoUpload(false);
      }
      await loadMemories();
    } catch (uploadError) {
      toast.error(
        uploadError instanceof Error
          ? uploadError.message
          : "Foto gagal diunggah.",
      );
    } finally {
      setUploading(false);
    }
  }

  return (
    <>
      <header className="book-header">
        <a className="book-wordmark" href="#home">
          Our Little World
        </a>
        <nav aria-label="Navigasi situs" className="book-actions">
          <a className="book-nav-link" href="#album">
            Album
          </a>
          <a
            aria-label="Cari kenangan"
            className="book-icon-button"
            href="#memory-search"
            title="Cari kenangan"
          >
            <Search size={19} />
          </a>
          <button
            aria-controls="photo-upload"
            aria-expanded={showPhotoUpload}
            aria-label={showPhotoUpload ? "Tutup panel unggah" : "Tambah kenangan"}
            className="book-icon-button"
            onClick={() => setShowPhotoUpload((open) => !open)}
            title={showPhotoUpload ? "Tutup panel unggah" : "Tambah kenangan"}
            type="button"
          >
            {showPhotoUpload ? <X size={20} /> : <Plus size={20} />}
          </button>
          {adminMode ? (
            <button
              aria-label="Keluar dari mode admin"
              className="book-icon-button admin-active"
              disabled={adminBusy}
              onClick={() => void logoutAdmin()}
              title="Keluar dari mode admin"
              type="button"
            >
              <LogOut size={18} />
            </button>
          ) : (
            <button
              aria-label="Buka mode admin"
              className="book-icon-button"
              onClick={() => {
                setAdminError("");
                setShowAdminDialog(true);
              }}
              title="Mode admin"
              type="button"
            >
              <KeyRound size={18} />
            </button>
          )}
        </nav>
      </header>

      <div className="page-wrap">
        <section aria-label="Sampul buku kenangan" className="book-cover" id="home">
          <div className="book-cover-copy">
            <span className="cover-eyebrow">
              <Gamepad2 size={15} /> Buku kenangan kita berdua
            </span>
            <h1 className="cover-title">Our Little World</h1>
            <p className="cover-subtitle">
              Foto-foto kecil penuh cerita dari dunia Roblox kami, ditempel
              satu-satu di buku ini.
            </p>
            <span className="cover-count">
              {total} momen tersimpan · Foto dan video kita
            </span>
          </div>
          {featuredMemory ? (
            <button
              aria-label={`Lihat kenangan: ${featuredMemory.title}`}
              className="cover-polaroid"
              onClick={() => setSelected(featuredMemory)}
              type="button"
            >
              <span aria-hidden="true" className="tape" />
              <span className="cover-polaroid-media">
                {featuredMemory.media_type === "video" ? (
                  <video
                    aria-hidden="true"
                    autoPlay
                    loop
                    muted
                    playsInline
                    preload="metadata"
                    src={featuredMemory.image_url}
                  />
                ) : (
                  <Image
                    alt=""
                    fill
                    preload
                    sizes="(max-width: 700px) 88vw, 430px"
                    src={featuredMemory.image_url}
                    unoptimized
                  />
                )}
                {featuredMemory.media_type === "video" && (
                  <span className="polaroid-play">
                    <Play fill="currentColor" size={20} />
                  </span>
                )}
              </span>
              <span className="cover-polaroid-caption">
                {featuredMemory.title}
              </span>
            </button>
          ) : (
            <div className="cover-polaroid cover-polaroid-empty">
              <span aria-hidden="true" className="tape" />
              <span className="cover-polaroid-note">
                Polaroid pertama kalian akan menempel di sini.
              </span>
            </div>
          )}
        </section>

      <section
        aria-labelledby="upload-title"
        className="upload-section photo-upload-section"
        hidden={!showPhotoUpload}
        id="photo-upload"
      >
        <form className="upload-card photo-upload-card" id="photo-upload-form" onSubmit={uploadPhotos}>
          <div className="photo-upload-heading">
            <div>
              <span className="eyebrow">Kenangan baru</span>
              <h2 id="upload-title">Tambah foto</h2>
            </div>
            <button
              aria-label="Tutup form tambah foto"
              className="photo-upload-toggle"
              onClick={() => setShowPhotoUpload(false)}
              type="button"
            >
              <X size={15} />
            </button>
          </div>
          <label className="upload-dropzone">
            <input
              accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
              aria-label="Pilih foto Roblox"
              multiple
              onChange={chooseFiles}
              type="file"
            />
            <span className="upload-icon">
              <ImagePlus size={20} />
            </span>
            <span className="upload-label">
              <strong>
                {files.length
                  ? `${files.length} foto dipilih`
                  : "Pilih foto Roblox kalian"}
              </strong>
              <small>
                JPG, PNG, WebP, AVIF, GIF · maks. 10 MB per foto · hingga 6 foto
              </small>
            </span>
            <span className="secondary-button">Pilih foto</span>
          </label>

          {previews.length > 0 && (
            <div aria-label="Pratinjau foto" className="upload-preview">
              {previews.map(({ file, url }) => (
                <div
                  className="upload-preview-item"
                  key={`${file.name}-${file.lastModified}`}
                >
                  {/* Local preview URLs are intentionally not passed through the remote image optimizer. */}
                  <Image
                    alt={file.name}
                    height={96}
                    src={url}
                    unoptimized
                    width={120}
                  />
                  <span>{file.name}</span>
                </div>
              ))}
            </div>
          )}

          <div className="upload-fields">
            <label className="field-label">
              Caption <span>(satu caption untuk foto yang dipilih)</span>
              <input
                className="field"
                maxLength={120}
                onChange={(event) => setCaption(event.target.value)}
                placeholder="Misalnya: nyasar bareng di obby..."
                value={caption}
              />
            </label>
          </div>
          <div className="upload-footer">
            <span>
              <span className="privacy-dot" /> Foto dapat dilihat publik; siapa
              pun yang punya tautan bisa mengunggah.
            </span>
            <button
              className="primary-button"
              disabled={uploading}
              type="submit"
            >
              <Upload size={15} /> {uploading ? "Mengunggah..." : "Tambah Foto"}
            </button>
          </div>
        </form>
      {adminMode && (
        <form
          aria-labelledby="video-upload-title"
          className="upload-card photo-upload-card"
          onSubmit={uploadVideo}
        >
          <div className="photo-upload-heading">
            <div>
              <span className="eyebrow">Khusus admin</span>
              <h2 id="video-upload-title">Tambah video</h2>
            </div>
            <button
              aria-label="Tutup form tambah video"
              className="photo-upload-toggle"
              onClick={() => setShowPhotoUpload(false)}
              type="button"
            >
              <X size={15} />
            </button>
          </div>
          <label className="upload-dropzone">
              <input
                accept="video/mp4,video/quicktime,video/webm"
                aria-label="Pilih video Roblox"
                onChange={chooseVideo}
                type="file"
              />
              <span className="upload-icon">
                <Video size={20} />
              </span>
              <span className="upload-label">
                <strong>
                  {videoFile ? videoFile.name : "Pilih video Roblox"}
                </strong>
                <small>
                  MP4, MOV, WebM · maks. 50 MB · hanya terlihat saat mode admin
                  aktif
                </small>
              </span>
              <span className="secondary-button">Pilih video</span>
            </label>
            {videoPreview && (
              <video
                aria-label="Pratinjau video"
                className="admin-video-preview"
                controls
                playsInline
                preload="metadata"
                src={videoPreview}
              />
            )}
            <div className="upload-fields">
              <label className="field-label">
                Caption <span>(opsional)</span>
                <input
                  className="field"
                  maxLength={120}
                  onChange={(event) => setVideoCaption(event.target.value)}
                  placeholder="Caption video..."
                  value={videoCaption}
                />
              </label>
            </div>
            <div className="upload-footer">
              <span>
                <span className="privacy-dot" /> Video dapat ditonton publik
                setelah ditambahkan.
              </span>
              <button
                className="primary-button"
                disabled={uploadingVideo || !videoFile}
                type="submit"
              >
                <Upload size={15} />{" "}
                {uploadingVideo ? "Mengunggah..." : "Simpan video"}
              </button>
            </div>
        </form>
      )}
      </section>

      <section
        aria-labelledby="gallery-title"
        className="album-section"
        id="album"
      >
        <div className="album-heading">
          <div>
            <span className="cover-eyebrow">
              <Camera size={14} /> Koleksi pribadi
            </span>
            <h2 id="gallery-title">Kenangan kita</h2>
            <p>Ketuk satu polaroid untuk melihat foto, video, dan komentarnya.</p>
          </div>
          <label className="album-search" id="memory-search">
            <Search aria-hidden="true" size={17} />
            <input
              aria-label="Cari nama atau caption kenangan"
              onChange={(event) => setSearchTerm(event.target.value)}
              placeholder="Cari kenangan"
              type="search"
              value={searchTerm}
            />
          </label>
        </div>

        {!configured ? (
          <div className="gallery-message">
            <p>
              Supabase belum terhubung. Variabel{" "}
              <code>{missingVariables.join(" dan ") || "Supabase"}</code> belum
              tersedia pada build ini. Tambahkan di{" "}
              <strong>Vercel → Project Settings → Environment Variables</strong>
              , lalu buat deployment baru. <code>.env.local</code> hanya dipakai
              untuk lokal.
            </p>
          </div>
        ) : error ? (
          <div className="gallery-message">
            <p>Foto tidak dapat dimuat: {error}</p>
          </div>
        ) : loading ? (
          <div aria-live="polite" className="album-loading" role="status">
            <span className="album-loading-bar" />
            Memuat kenangan...
          </div>
        ) : memories.length ? (
          visibleMemories.length ? (
            monthGroups.map((group) => (
              <div className="feed-month" key={group.label}>
                <h3 className="feed-month-title">
                  <span>{group.label}</span>
                </h3>
                <div className="polaroid-grid">
                  {group.items.map((memory) => (
                    <button
                      aria-label={`Buka ${memory.media_type === "video" ? "video" : "foto"}: ${memory.title}`}
                      className="polaroid"
                      key={memory.id}
                      onClick={() => setSelected(memory)}
                      type="button"
                    >
                      <span aria-hidden="true" className="tape" />
                      <span className="polaroid-media">
                        {memory.media_type === "video" ? (
                          <video
                            aria-label={memory.title}
                            muted
                            playsInline
                            preload="metadata"
                            src={memory.image_url}
                          />
                        ) : (
                          <Image
                            alt={memory.title}
                            fill
                            loading="lazy"
                            sizes="(max-width: 620px) 46vw, (max-width: 1000px) 31vw, 300px"
                            src={memory.image_url}
                            unoptimized
                          />
                        )}
                        {memory.media_type === "video" && (
                          <span className="polaroid-play">
                            <Play fill="currentColor" size={18} />
                          </span>
                        )}
                        {memory.is_favorite && (
                          <span className="polaroid-fav" title="Favorit">
                            <Star fill="currentColor" size={12} />
                          </span>
                        )}
                      </span>
                      <span className="polaroid-caption">
                        <strong>{memory.title}</strong>
                        {memory.description &&
                        memory.description !== memory.title ? (
                          <small>{memory.description}</small>
                        ) : null}
                      </span>
                      <span className="polaroid-meta">
                        <span className="polaroid-stamp">
                          {formatMemoryDate(memory)}
                        </span>
                        <MemoryCardStats memoryId={memory.id} />
                      </span>
                      {memory.category ? (
                        <span className="polaroid-tag">{memory.category}</span>
                      ) : null}
                    </button>
                  ))}
                </div>
              </div>
            ))
          ) : (
            <div className="album-empty">
              <Search size={22} />
              <strong>Tidak ada kenangan yang cocok.</strong>
              <span>Coba kata kunci lain.</span>
            </div>
          )
        ) : (
          <div className="album-empty">
            <Camera size={24} />
            <strong>Belum ada kenangan.</strong>
            <span>Tambahkan foto pertama kalian dari tombol “Tambah foto”.</span>
          </div>
        )}
      </section>
      </div>

      {selected && (
        <MemoryLightbox
          adminMode={adminMode}
          deletingPhoto={deletingPhoto}
          key={selected.id}
          memory={selected}
          onClose={() => setSelected(null)}
          onDeletePhoto={() => void deleteMemory()}
          onMove={moveLightbox}
        />
      )}
      {showAdminDialog && (
        <div
          className="admin-dialog-backdrop"
          onClick={closeAdminDialog}
          role="presentation"
        >
          <section
            aria-labelledby="admin-dialog-title"
            aria-modal="true"
            className="admin-dialog"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
          >
            <button
              aria-label="Tutup dialog admin"
              className="admin-dialog-close"
              onClick={closeAdminDialog}
              type="button"
            >
              <X size={16} />
            </button>
            <span className="eyebrow">
              <KeyRound size={13} /> Akses terbatas
            </span>
            <h2 id="admin-dialog-title">Mode admin</h2>
            <p>Khusus apis dan uciiiii😋</p>
            <form className="admin-code-form" onSubmit={submitAdminCode}>
              <input
                autoComplete="current-password"
                autoFocus
                className="field"
                maxLength={256}
                onChange={(event) => setAdminCode(event.target.value)}
                placeholder="Kode admin"
                required
                type="password"
                value={adminCode}
              />
              {adminError && (
                <p className="admin-code-error" role="alert">
                  {adminError}
                </p>
              )}
              <button
                className="primary-button"
                disabled={adminBusy}
                type="submit"
              >
                <KeyRound size={14} /> {adminBusy ? "Memeriksa..." : "Masuk"}
              </button>
            </form>
            <p className="admin-code-note">
              uciuciuciuciii
            </p>
          </section>
        </div>
      )}
    </>
  );
}
