"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";

import { chatGroups as groups } from "./chat-data";

type Role = "hapis" | "uci";
type LiveMessage = {
  id: string;
  sender: Role;
  body: string;
  media_url: string | null;
  media_kind: "foto" | "video" | null;
  created_at: string;
  read_at: string | null;
  edited_at?: string | null;
  reactions?: Partial<Record<Role, string>> | null;
  reply_to_id?: string | null;
  quoted?: { id: string; sender: Role; body: string; media_url: string | null; media_kind: "foto" | "video" | null } | null;
};

const REACTION_EMOJIS = ["❤️", "😂", "😮", "😢", "😡", "👍", "🎉"];
const c = {
  bg: "#f4f4f6",
  panel: "#ffffff",
  side: "#eceef2",
  text: "#17181d",
  muted: "#6b7280",
  bubble: "#e8eaef",
  border: "#dde1e8",
  input: "#ffffff",
  blue: "#2f6bff",
};

function timeLabel(iso: string) {
  return new Date(iso).toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
  });
}
function dateLabel(iso: string) {
  const d = new Date(iso);
  const same = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
  if (same(d, new Date())) return "Hari ini";
  if (same(d, new Date(Date.now() - 86400000))) return "Kemarin";
  return d.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

// Cache pesan terakhir per identitas: kunjungan berikutnya langsung
// menampilkan chatnya, polling 2 detik yang menyelaraskan edit/hapus.
const chatCacheKey = (role: Role) => `uci-chat-cache-${role}`;
function readChatCache(role: Role): LiveMessage[] {
  try {
    const raw = localStorage.getItem(chatCacheKey(role));
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.slice(-100) : [];
  } catch { return []; }
}
function writeChatCache(role: Role, list: LiveMessage[]) {
  try { localStorage.setItem(chatCacheKey(role), JSON.stringify(list.slice(-100))); } catch {}
}
function clearChatCache() {
  try { localStorage.removeItem(chatCacheKey("hapis")); localStorage.removeItem(chatCacheKey("uci")); } catch {}
}


// Link di bubble: kenali http/https/www, pisahkan tanda baca ekor.
const URL_RE = /(https?:\/\/[^\s<]+|www\.[^\s<]+)/gi;
function extractUrls(text: string): string[] {
  return (text.match(URL_RE) || []).map((u) => u.replace(/[),.!?;:'"\]]+$/, ""));
}
function renderLinkified(text: string, own: boolean) {
  const parts = text.split(URL_RE);
  return parts.map((part, i) => {
    if (!/^(https?:\/\/|www\.)/i.test(part)) return part;
    const trail = part.match(/[),.!?;:'"\]]+$/)?.[0] || "";
    const url = trail ? part.slice(0, -trail.length) : part;
    const href = /^www\./i.test(url) ? `https://${url}` : url;
    return (
      <span key={i}>
        <a href={href} target="_blank" rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          style={{ color: own ? "#fff" : c.blue, textDecoration: "underline", textUnderlineOffset: 3, textDecorationThickness: 1.5, fontWeight: 600, overflowWrap: "anywhere", wordBreak: "break-word" }}>
          {url}
        </a>{trail}
      </span>
    );
  });
}
async function copyToClipboard(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch {}
  try {
    const ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta); return ok;
  } catch { return false; }
}

export default function ChatPage() {
  const [avatars, setAvatars] = useState<{ hapis?: string; uci?: string }>({});
  const [tab, setTab] = useState<"kenangan" | "live">("kenangan");
  const [role, setRole] = useState<Role | null>(null);
  const [sessionChecked, setSessionChecked] = useState(false);
  const [messagesLoaded, setMessagesLoaded] = useState(false);
  const [messages, setMessages] = useState<LiveMessage[]>([]);
  const roleRef = useRef<Role | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [setup, setSetup] = useState(false);
  const [sending, setSending] = useState(false);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [pending, setPending] = useState<{
    file: File;
    url: string;
    kind: "foto" | "video";
  } | null>(null);
  const [fullscreen, setFullscreen] = useState<string | null>(null);
  const [unreadBelow, setUnreadBelow] = useState(0);
  const [menu, setMenu] = useState<{ msg: LiveMessage; x: number; y: number } | null>(null);
  const [editing, setEditing] = useState<LiveMessage | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<LiveMessage | null>(null);
  const [replying, setReplying] = useState<LiveMessage | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [toast, setToast] = useState("");
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = (msg: string) => { setToast(msg); if (toastTimer.current) clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setToast(""), 1800); };
  const copyText = async (text: string, label: string) => { setMenu(null); showToast(await copyToClipboard(text) ? label : "Gagal menyalin, coba lagi yaa"); };
  const composerRef = useRef<HTMLTextAreaElement>(null);
  // Fokus sinkron di dalam gestur pengguna supaya keyboard HP langsung
  // terbuka; kursor ditaruh di akhir teks setelah draft terpasang.
  const focusComposer = (text = "") => {
    const el = composerRef.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    requestAnimationFrame(() => {
      const end = text.length;
      try { el.setSelectionRange(end, end); } catch {}
      el.scrollTop = el.scrollHeight;
    });
  };
  // Composer membesar mengikuti isi sampai ~5 baris, lalu scroll
  // internal dengan kursor tetap terlihat; menyusut lagi saat kosong.
  const resizeComposer = useCallback(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = "auto";
    const next = Math.min(el.scrollHeight, 140);
    el.style.height = `${next}px`;
    el.style.overflowY = el.scrollHeight > 140 ? "auto" : "hidden";
    if (document.activeElement === el && el.selectionStart === el.value.length) {
      el.scrollTop = el.scrollHeight;
    }
  }, []);
  useEffect(() => { resizeComposer(); }, [draft, resizeComposer]);
  async function react(msg: LiveMessage, emoji: string) {
    setMenu(null);
    if (!role) return;
    const prev = messages;
    const nextReactions = { ...(msg.reactions ?? {}) };
    if (nextReactions[role] === emoji) delete nextReactions[role];
    else nextReactions[role] = emoji;
    const optimistic = messages.map((m) => m.id === msg.id ? { ...m, reactions: nextReactions } : m);
    setMessages(optimistic);
    writeChatCache(role, optimistic);
    if (navigator.vibrate) navigator.vibrate(10);
    const res = await fetch("/api/chat-live/messages", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: msg.id, emoji }),
    }).catch(() => null);
    if (!res?.ok) {
      setMessages(prev);
      writeChatCache(role, prev);
      const data = await res?.json().catch(() => ({}));
      showToast(data?.error || "Reaction-nya gagal, coba lagi yaa");
      return;
    }
    await loadMessages();
  }
  const lastTapRef = useRef<{ id: string; at: number }>({ id: "", at: 0 });
  const [swipe, setSwipe] = useState<{ id: string; dx: number } | null>(null);
  const swipeRef = useRef<{ id: string; x: number; y: number; engaged: boolean } | null>(null);
  const swipedRef = useRef(false);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressPos = useRef({ x: 0, y: 0 });
  const scrollRef = useRef<HTMLDivElement>(null);
  const nearBottomRef = useRef(true);
  const fileRef = useRef<HTMLInputElement>(null);
  const lastCountRef = useRef(0);

  useEffect(() => {
    fetch("/api/roblox-avatars")
      .then((r) => r.json())
      .then((d) => setAvatars(d))
      .catch(() => {});
    // Identitas chat dari sesi admin yang sama, tanpa login terpisah.
    fetch("/api/admin/session", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (d.identity) {
          roleRef.current = d.identity;
          const cached = readChatCache(d.identity);
          if (cached.length) {
            setMessages(cached);
            lastCountRef.current = cached.length;
            requestAnimationFrame(() => scrollToBottom(false));
          }
          setRole(d.identity);
          setTab("live");
        }
      })
      .catch(() => {})
      .finally(() => setSessionChecked(true));
  }, []);

  const scrollToBottom = useCallback((smooth = false) => {
    const el = scrollRef.current;
    if (el)
      el.scrollTo({
        top: el.scrollHeight,
        behavior: smooth ? "smooth" : "auto",
      });
    setUnreadBelow(0);
  }, []);

  const loadMessages = useCallback(async () => {
    try {
      const res = await fetch("/api/chat-live/messages", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.setup) { setSetup(true); setMessagesLoaded(true); }
        else if (res.status === 401) { clearChatCache(); roleRef.current = null; setRole(null); setMessages([]); setMessagesLoaded(false); }
        else setError(data.error || "Pesan gagal dimuat.");
        return;
      }
      setSetup(false);
      setError("");
      setMessagesLoaded(true);
      if (roleRef.current) writeChatCache(roleRef.current, data.messages ?? []);
      setMessages((prev) => {
        const next: LiveMessage[] = data.messages ?? [];
        if (next.length > lastCountRef.current && lastCountRef.current > 0) {
          if (nearBottomRef.current) {
            requestAnimationFrame(() => scrollToBottom(true));
          } else {
            setUnreadBelow((n) => n + (next.length - lastCountRef.current));
          }
        } else if (lastCountRef.current === 0 && next.length > 0) {
          requestAnimationFrame(() => scrollToBottom(false));
        }
        lastCountRef.current = next.length;
        const sig = (list: LiveMessage[]) =>
          list.map((m) => `${m.id}:${m.body}:${m.edited_at ?? ""}:${m.read_at ?? ""}:${JSON.stringify(m.reactions ?? {})}`).join("|");
        return sig(next) === sig(prev) ? prev : next;
      });
    } catch {
      // Jaringan sesaat putus: polling berikutnya mencoba lagi.
    }
  }, [scrollToBottom]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setMenu(null); setConfirmDelete(null); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (tab !== "live" || !role) return;
    const kick = setTimeout(loadMessages, 0);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") loadMessages();
    }, 2000);
    return () => {
      clearTimeout(kick);
      clearInterval(timer);
    };
  }, [tab, role, loadMessages]);

  async function logout() {
    await fetch("/api/admin/session", { method: "DELETE" }).catch(() => {});
    clearChatCache();
    roleRef.current = null;
    setRole(null);
    setMessagesLoaded(false);
    setMessages([]);
    lastCountRef.current = 0;
  }

  function pickFile(file: File | undefined) {
    if (!file) return;
    const kind = file.type.startsWith("image/")
      ? "foto"
      : file.type.startsWith("video/")
        ? "video"
        : null;
    if (!kind) {
      setError("File itu bukan foto atau video.");
      return;
    }
    if (kind === "foto" && file.size > 10 * 1024 * 1024) {
      setError("Fotonya kegedean, maks. 10 MB yaa.");
      return;
    }
    if (kind === "video" && file.size > 100 * 1024 * 1024) {
      setError("Videonya kegedean, maks. 100 MB yaa.");
      return;
    }
    setError("");
    setPending({ file, url: URL.createObjectURL(file), kind });
  }

  async function uploadPending() {
    if (!pending) return null;
    const res = await fetch("/api/chat-live/upload-url", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contentType: pending.file.type,
        size: pending.file.size,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Unggahan gagal disiapkan.");
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", data.uploadUrl);
      xhr.setRequestHeader("Content-Type", pending.file.type);
      xhr.setRequestHeader(
        "Cache-Control",
        "public, max-age=31536000, immutable",
      );
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable)
          setUploadPct(Math.round((e.loaded / e.total) * 100));
      };
      xhr.onload = () =>
        xhr.status >= 200 && xhr.status < 300
          ? resolve()
          : reject(new Error("Unggahan medianya gagal, coba lagi yaa."));
      xhr.onerror = () =>
        reject(new Error("Unggahan medianya gagal, coba lagi yaa."));
      xhr.send(pending.file);
    });
    return { mediaUrl: data.mediaUrl as string, mediaKind: data.mediaKind };
  }

  function openMenu(msg: LiveMessage, x: number, y: number) {
    setMenu({
      msg,
      x: Math.max(8, Math.min(x, window.innerWidth - 270)),
      y: Math.max(8, Math.min(y, window.innerHeight - 340)),
    });
    if (navigator.vibrate) navigator.vibrate(15);
  }
  function startPress(msg: LiveMessage, x: number, y: number) {
    pressPos.current = { x, y };
    if (pressTimer.current) clearTimeout(pressTimer.current);
    pressTimer.current = setTimeout(() => openMenu(msg, x, y), 450);
  }
  function cancelPress() {
    if (pressTimer.current) clearTimeout(pressTimer.current);
    pressTimer.current = null;
  }
  async function deleteMessage(msg: LiveMessage) {
    setConfirmDelete(null);
    const res = await fetch("/api/chat-live/messages", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: msg.id }),
    }).catch(() => null);
    if (!res?.ok) setError("Pesan gagal dihapus, coba lagi yaa.");
    lastCountRef.current = Math.max(0, lastCountRef.current - 1);
    await loadMessages();
  }

  async function send() {
    const text = draft.trim();
    if (editing) {
      if (sending) return;
      setSending(true);
      try {
        const res = await fetch("/api/chat-live/messages", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: editing.id, body: text }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Pesan gagal diedit.");
        setEditing(null);
        setDraft("");
        await loadMessages();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Pesan gagal diedit.");
      } finally {
        setSending(false);
      }
      return;
    }
    if ((!text && !pending) || sending) return;
    setSending(true);
    setError("");
    try {
      const media = pending ? await uploadPending() : null;
      const res = await fetch("/api/chat-live/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          body: text,
          mediaUrl: media?.mediaUrl,
          mediaKind: media?.mediaKind,
          replyToId: replying?.id,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.setup) setSetup(true);
        throw new Error(data.error || "Pesan gagal terkirim.");
      }
      setDraft("");
      setReplying(null);
      if (pending) URL.revokeObjectURL(pending.url);
      setPending(null);
      nearBottomRef.current = true;
      await loadMessages();
      requestAnimationFrame(() => scrollToBottom(true));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Pesan gagal terkirim.");
    } finally {
      setSending(false);
      setUploadPct(null);
    }
  }

  const other: Role = role === "uci" ? "hapis" : "uci";
  const otherName = other === "uci" ? "uciiii" : "hapis";
  const otherAvatar = other === "uci" ? avatars.uci : avatars.hapis;
  const ownAvatar = role === "uci" ? avatars.uci : avatars.hapis;
  const headerAvatar = tab === "live" ? otherAvatar : avatars.uci;

  const tabButton = (key: "kenangan" | "live", label: string) => (
    <button
      key={key}
      onClick={() => setTab(key)}
      aria-pressed={tab === key}
      style={{
        flex: 1,
        padding: "10px 8px",
        borderRadius: 999,
        border: "none",
        cursor: "pointer",
        fontWeight: 800,
        fontSize: 14,
        background: tab === key ? c.blue : "transparent",
        color: tab === key ? "#fff" : c.muted,
      }}
    >
      {label}
    </button>
  );

  return (
    <div
      className="chat-page"
      style={{
        background: c.bg,
        color: c.text,
        height: "100dvh",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        fontFamily: "var(--font-sans),system-ui,sans-serif",
      }}
    >
      <style>{`.site-footer{display:none!important}.site-main{padding:0!important;max-width:none!important;min-height:0!important;height:100dvh}html,body{height:100%;overflow:hidden;overscroll-behavior:none}`}</style>
      <div
        style={{
          display: "flex",
          width: "100%",
          maxWidth: 1200,
          margin: "0 auto",
          flex: 1,
          minHeight: 0,
        }}
      >
        <aside
          className="chat-side"
          style={{
            width: 320,
            background: c.side,
            borderRight: `1px solid ${c.border}`,
            padding: 20,
            overflowY: "auto",
            flexShrink: 0,
          }}
        >
          <h1 style={{ fontSize: 28, margin: "4px 0 16px" }}>Chat</h1>
          <div
            style={{
              background: c.input,
              border: `1px solid ${c.border}`,
              borderRadius: 999,
              padding: "10px 16px",
              color: c.muted,
            }}
          >
            ⌕&nbsp; Cari
          </div>
          <div
            style={{
              display: "flex",
              gap: 12,
              alignItems: "center",
              marginTop: 22,
              padding: 12,
              borderRadius: 14,
              background: c.panel,
            }}
          >
            {avatars.uci ? (
              <img
                src={avatars.uci}
                alt="Uci"
                width={48}
                height={48}
                style={{ borderRadius: "50%", objectFit: "cover" }}
              />
            ) : (
              <div
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: "50%",
                  background: "#3b82f6",
                }}
              />
            )}
            <div>
              <strong>uciiii</strong>
              <div style={{ color: c.muted, fontSize: 13 }}>
                Satu bulan pertama + 15 Agustus · 23 Mei–15 Agustus
              </div>
            </div>
          </div>
          <p
            style={{
              color: c.muted,
              fontSize: 13,
              lineHeight: 1.6,
              marginTop: 24,
            }}
          >
            Awal chat Hapis &amp; Uci, disimpan apa adanya. Gaada kiri tanpa
            kanan, gaada uciii tanpa haphap.
          </p>
          <a href="/" style={{ color: "#3b82f6", fontWeight: 700 }}>
            ← Kembali ke galeri
          </a>
        </aside>
        <section
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            minWidth: 0,
            minHeight: 0,
            background: c.panel,
          }}
        >
          <header
            style={{
              display: "flex",
              alignItems: "center",
              gap: 12,
              padding: "14px 18px",
              borderBottom: `1px solid ${c.border}`,
              flexShrink: 0,
            }}
          >
            <a
              href="/"
              aria-label="Kembali"
              style={{ color: c.text, textDecoration: "none", fontSize: 22 }}
            >
              ←
            </a>
            {headerAvatar && (
              <img
                src={headerAvatar}
                alt=""
                width={44}
                height={44}
                style={{ borderRadius: "50%", objectFit: "cover" }}
              />
            )}
            <div style={{ flex: 1, minWidth: 0 }}>
              <strong style={{ fontSize: 19 }}>
                {tab === "live" ? otherName : "uciiii"}
              </strong>
              <div style={{ color: c.muted, fontSize: 13 }}>
                {tab === "live"
                  ? role
                    ? `Kamu masuk sebagai ${role === "uci" ? "uciiii" : "hapis"}`
                    : "Khusus Hapis & Uci"
                  : "Tepercaya • Chat tanpa filter"}
              </div>
            </div>
            {tab === "live" && role && (
              <button
                onClick={logout}
                style={{
                  border: `1px solid ${c.border}`,
                  background: c.panel,
                  borderRadius: 999,
                  padding: "8px 14px",
                  fontWeight: 700,
                  cursor: "pointer",
                  color: c.text,
                }}
              >
                Keluar
              </button>
            )}
          </header>
          <div
            role="tablist"
            aria-label="Pilih chat"
            style={{
              display: "flex",
              gap: 4,
              margin: "12px 18px 0",
              padding: 4,
              borderRadius: 999,
              background: c.side,
              flexShrink: 0,
            }}
          >
            {tabButton("kenangan", "Kenangan")}
            {tabButton("live", "Chat beneran")}
          </div>

          {tab === "kenangan" ? (
            <>
              <div
                style={{ flex: 1, minHeight: 0, overflowY: "auto", overscrollBehavior: "contain", padding: "22px 18px 30px" }}
              >
                <p
                  style={{
                    textAlign: "center",
                    color: c.muted,
                    fontWeight: 700,
                  }}
                >
                  Percakapan pertama dengan uciiii
                </p>
                {groups.map((g) => (
                  <div key={g.date}>
                    <p
                      style={{
                        textAlign: "center",
                        color: c.muted,
                        fontSize: 13,
                        margin: "26px 0 12px",
                      }}
                    >
                      {g.date}
                    </p>
                    {g.msgs.map((m, i) =>
                      m.from === "system" ? (
                        <p
                          key={i}
                          style={{
                            textAlign: "center",
                            color: c.muted,
                            fontSize: 13,
                            maxWidth: 420,
                            margin: "0 auto",
                          }}
                        >
                          {m.text}
                        </p>
                      ) : (
                        <div
                          key={i}
                          style={{
                            display: "flex",
                            justifyContent:
                              m.from === "hapis" ? "flex-end" : "flex-start",
                            alignItems: "flex-end",
                            gap: 8,
                            margin: "6px 0",
                          }}
                        >
                          {m.from === "uci" &&
                            (avatars.uci ? (
                              <img
                                src={avatars.uci}
                                alt=""
                                width={30}
                                height={30}
                                style={{
                                  borderRadius: "50%",
                                  objectFit: "cover",
                                }}
                              />
                            ) : (
                              <span style={{ width: 30 }} />
                            ))}
                          <div
                            style={{
                              maxWidth: "78%",
                              background:
                                m.from === "hapis" ? c.blue : c.bubble,
                              color: m.from === "hapis" ? "#fff" : c.text,
                              padding: "11px 16px",
                              borderRadius: 22,
                              lineHeight: 1.45,
                              overflowWrap: "anywhere",
                            }}
                          >
                            {m.text}
                          </div>
                        </div>
                      ),
                    )}
                  </div>
                ))}
                <p
                  style={{
                    textAlign: "center",
                    color: c.muted,
                    fontSize: 13,
                    marginTop: 34,
                  }}
                >
                  — akhir 15 Agustus —
                </p>
              </div>
              <footer
                style={{
                  display: "flex",
                  gap: 10,
                  alignItems: "center",
                  padding: 14,
                  paddingBottom: "max(14px, env(safe-area-inset-bottom))",
                  borderTop: `1px solid ${c.border}`,
                  flexShrink: 0,
                  background: c.panel,
                }}
              >
                <span style={{ fontSize: 24, color: c.muted }}>+</span>
                <div
                  style={{
                    flex: 1,
                    border: `1px solid ${c.border}`,
                    background: c.input,
                    borderRadius: 14,
                    padding: "13px 16px",
                    color: c.muted,
                  }}
                >
                  Katakan sesuatu
                </div>
                <span style={{ color: c.muted, fontSize: 20 }}>➤</span>
              </footer>
            </>
          ) : !role && !sessionChecked ? (
            <div aria-hidden="true" style={{ flex: 1, padding: "18px 18px 24px" }}>
              <div className="chat-skel-date" />
              {[{ own: false, w: "52%" }, { own: true, w: "44%" }, { own: false, w: "62%" }, { own: true, w: "34%" }].map((row, i) => (
                <div key={i} style={{ display: "flex", justifyContent: row.own ? "flex-end" : "flex-start", alignItems: "flex-end", gap: 8, margin: "10px 0" }}>
                  {!row.own && <span className="chat-skel chat-skel-avatar" />}
                  <span className={`chat-skel ${row.own ? "chat-skel-own" : "chat-skel-other"}`} style={{ width: row.w, height: 44 }} />
                  {row.own && <span className="chat-skel chat-skel-avatar" />}
                </div>
              ))}
            </div>
          ) : !role ? (
            <div
              style={{
                flex: 1,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                padding: 24,
                textAlign: "center",
                gap: 12,
              }}
            >
              <div style={{ fontSize: 44 }} aria-hidden>
                💬
              </div>
              <h2 style={{ margin: 0, fontSize: 22 }}>
                Chat beneran Hapis &amp; Uci
              </h2>
              <p
                style={{
                  color: c.muted,
                  maxWidth: 360,
                  lineHeight: 1.6,
                  margin: 0,
                }}
              >
                Masuk dulu lewat mode admin di galeri pakai kodemu. Kode
                biasanya masuk sebagai Uci, kode baru masuk sebagai Hapis.
              </p>
              <Link
                href="/?admin=1"
                style={{
                  padding: "12px 28px",
                  borderRadius: 999,
                  background: c.blue,
                  color: "#fff",
                  fontWeight: 800,
                  fontSize: 15,
                  textDecoration: "none",
                }}
              >
                Masuk mode admin
              </Link>
              {error && (
                <p
                  role="alert"
                  style={{ color: "#dc2626", margin: 0, fontWeight: 700 }}
                >
                  {error}
                </p>
              )}
            </div>
          ) : (
            <>
              <div
                ref={scrollRef}
                onScroll={(e) => {
                  const el = e.currentTarget;
                  nearBottomRef.current =
                    el.scrollHeight - el.scrollTop - el.clientHeight < 120;
                  if (nearBottomRef.current) setUnreadBelow(0);
                }}
                style={{
                  flex: 1,
                  minHeight: 0,
                  overflowY: "auto",
                  overscrollBehavior: "contain",
                  padding: "18px 18px 24px",
                }}
              >
                {setup ? (
                  <p
                    style={{
                      textAlign: "center",
                      color: c.muted,
                      lineHeight: 1.6,
                    }}
                  >
                    Chat benerannya belum diaktifkan di server. Sebentar lagi
                    yaa, tunggu Hapis menyalakannya.
                  </p>
                ) : !messagesLoaded && messages.length === 0 ? (
                  <div aria-hidden="true" role="status" aria-label="Memuat chat">
                    <div className="chat-skel-date" />
                    {[
                      { own: false, w: "52%", h: 44 },
                      { own: false, w: "36%", h: 44 },
                      { own: true, w: "44%", h: 44 },
                      { own: false, w: "62%", h: 66 },
                      { own: true, w: "30%", h: 44 },
                      { own: true, w: "48%", h: 44 },
                      { own: false, w: "40%", h: 44 },
                    ].map((row, i) => (
                      <div key={i} style={{ display: "flex", justifyContent: row.own ? "flex-end" : "flex-start", alignItems: "flex-end", gap: 8, margin: "10px 0" }}>
                        {!row.own && <span className="chat-skel chat-skel-avatar" />}
                        <span className={`chat-skel ${row.own ? "chat-skel-own" : "chat-skel-other"}`} style={{ width: row.w, height: row.h }} />
                        {row.own && <span className="chat-skel chat-skel-avatar" />}
                      </div>
                    ))}
                  </div>
                ) : messages.length === 0 ? (
                  <div
                    style={{
                      textAlign: "center",
                      color: c.muted,
                      marginTop: 40,
                      lineHeight: 1.7,
                    }}
                  >
                    <div style={{ fontSize: 40 }} aria-hidden>
                      🌱
                    </div>
                    Belum ada pesan di sini.
                    <br />
                    Kirim pesan pertama buat {otherName} yaa!
                  </div>
                ) : (
                  messages.map((m, i) => {
                    const own = m.sender === role;
                    const showDate =
                      i === 0 ||
                      dateLabel(m.created_at) !==
                        dateLabel(messages[i - 1].created_at);
                    const isLastOwn =
                      own &&
                      messages.slice(i + 1).every((x) => x.sender !== role);
                    return (
                      <div key={m.id}>
                        {showDate && (
                          <p
                            style={{
                              textAlign: "center",
                              color: c.muted,
                              fontSize: 13,
                              margin: "22px 0 12px",
                              fontWeight: 700,
                            }}
                          >
                            {dateLabel(m.created_at)}
                          </p>
                        )}
                        <div
                          className="chat-bubble-row"
                          data-msg-id={m.id}
                          style={{
                            display: "flex",
                            justifyContent: own ? "flex-end" : "flex-start",
                            borderRadius: 18,
                            background: highlightId === m.id ? "rgba(47,107,255,.14)" : undefined,
                            transform: swipe?.id === m.id ? `translateX(${swipe.dx}px)` : undefined,
                            transition: swipe?.id === m.id ? "background .4s" : "background .4s, transform .25s ease",
                            touchAction: "pan-y",
                            position: "relative",
                            alignItems: "flex-end",
                            gap: 8,
                            margin: "6px 0",
                          }}
                        >
                          {swipe?.id === m.id && swipe.dx > 18 && (
                            <span aria-hidden style={{ position: "absolute", left: own ? "56%" : -6, alignSelf: "center", width: 34, height: 34, borderRadius: "50%", background: c.blue, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 17, opacity: Math.min(1, swipe.dx / 56), transform: `scale(${0.7 + Math.min(0.3, swipe.dx / 200)})` }}>↩</span>
                          )}
                          {!own &&
                            (otherAvatar ? (
                              <img
                                src={otherAvatar}
                                alt=""
                                width={30}
                                height={30}
                                style={{
                                  borderRadius: "50%",
                                  objectFit: "cover",
                                }}
                              />
                            ) : (
                              <span style={{ width: 30 }} />
                            ))}
                          <div
                            style={{
                              maxWidth: "78%",
                              display: "flex",
                              flexDirection: "column",
                              alignItems: own ? "flex-end" : "flex-start",
                              position: "relative",
                            }}
                          >
                            <span style={{ position: "absolute", top: "50%", ...(own ? { right: "calc(100% + 8px)" } : { left: "calc(100% + 8px)" }), display: "flex", gap: 6, transform: "translateY(-50%)", zIndex: 2 }}>
                              <button
                                className="reply-hover-btn"
                                aria-label="Balas pesan ini"
                                title="Balas"
                                onClick={() => { setReplying(m); setEditing(null); focusComposer(draft); }}
                                style={{ width: 34, height: 34, borderRadius: "50%", border: `1px solid ${c.border}`, background: c.panel, color: c.blue, fontSize: 16, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 3px 10px rgba(0,0,0,.12)", flexShrink: 0 }}
                              >↩</button>
                              {(
                                <button
                                  className="reply-hover-btn"
                                  aria-label="Menu pesan"
                                  title="Menu pesan"
                                  onClick={(e) => openMenu(m, e.clientX, e.clientY)}
                                  style={{ width: 34, height: 34, borderRadius: "50%", border: `1px solid ${c.border}`, background: c.panel, color: c.muted, fontSize: 16, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 3px 10px rgba(0,0,0,.12)", flexShrink: 0 }}
                                >⌄</button>
                              )}
                            </span>
                            <div
                              className="chat-bubble"
                              {...(true
                                ? {
                                    tabIndex: 0,
                                    role: "button",
                                    "aria-haspopup": "menu" as const,
                                    "aria-label": own ? "Pesan kamu, tahan atau klik kanan untuk balas, edit, atau hapus" : "Tahan atau klik kanan untuk membalas pesan ini",
                                    onContextMenu: (e: React.MouseEvent) => {
                                      e.preventDefault();
                                      openMenu(m, e.clientX, e.clientY);
                                    },
                                    onPointerDown: (e: React.PointerEvent) => {
                                      swipeRef.current = { id: m.id, x: e.clientX, y: e.clientY, engaged: false };
                                      if (e.pointerType === "touch") startPress(m, e.clientX, e.clientY);
                                    },
                                    onPointerMove: (e: React.PointerEvent) => {
                                      const sw = swipeRef.current;
                                      if (Math.abs(e.clientX - pressPos.current.x) > 10 || Math.abs(e.clientY - pressPos.current.y) > 10) cancelPress();
                                      if (!sw || sw.id !== m.id) return;
                                      const dx = e.clientX - sw.x;
                                      const dy = e.clientY - sw.y;
                                      if (!sw.engaged && dx > 12 && dx > Math.abs(dy) * 1.4) sw.engaged = true;
                                      if (sw.engaged && dx > 0) setSwipe({ id: m.id, dx: Math.min(dx * 0.65, 92) });
                                    },
                                    onPointerUp: (e: React.PointerEvent) => {
                                      cancelPress();
                                      const sw = swipeRef.current;
                                      swipeRef.current = null;
                                      if (sw?.engaged) {
                                        const dx = e.clientX - sw.x;
                                        setSwipe(null);
                                        if (dx > 64) {
                                          swipedRef.current = true;
                                          setReplying(m);
                                          setEditing(null);
                                          if (navigator.vibrate) navigator.vibrate(10);
                                          focusComposer(draft);
                                          setTimeout(() => { swipedRef.current = false; }, 350);
                                        }
                                      } else if (e.pointerType === "touch" && !(e.target as HTMLElement).closest("button,video,a")) {
                                        const now = Date.now();
                                        if (lastTapRef.current.id === m.id && now - lastTapRef.current.at < 320) {
                                          lastTapRef.current = { id: "", at: 0 };
                                          cancelPress();
                                          react(m, "❤️");
                                        } else {
                                          lastTapRef.current = { id: m.id, at: now };
                                        }
                                      }
                                    },
                                    onPointerCancel: () => { cancelPress(); swipeRef.current = null; setSwipe(null); },
                                    onKeyDown: (e: React.KeyboardEvent) => {
                                      if (e.key === "ContextMenu" || e.key === "Enter") {
                                        const r = e.currentTarget.getBoundingClientRect();
                                        openMenu(m, r.left, r.bottom);
                                      }
                                    },
                                  }
                                : {})}
                              style={{
                                background: own ? c.blue : c.bubble,
                                userSelect: "none",
                                WebkitUserSelect: "none",
                                WebkitTouchCallout: "none",
                                color: own ? "#fff" : c.text,
                                padding: m.media_url ? 6 : "11px 16px",
                                borderRadius: 22,
                                lineHeight: 1.45,
                                overflowWrap: "anywhere",
                                whiteSpace: "pre-wrap",
                              }}
                            >
                              {m.reply_to_id && (
                                <button
                                  onClick={() => {
                                    const el = document.querySelector(`[data-msg-id="${m.reply_to_id}"]`);
                                    if (el) {
                                      el.scrollIntoView({ behavior: "smooth", block: "center" });
                                      setHighlightId(m.reply_to_id ?? null);
                                      setTimeout(() => setHighlightId(null), 1600);
                                    }
                                  }}
                                  style={{ display: "block", width: "100%", textAlign: "left", border: "none", borderLeft: `3px solid ${own ? "#fff" : c.blue}`, background: own ? "rgba(255,255,255,.18)" : "rgba(47,107,255,.08)", borderRadius: 10, padding: "6px 9px", marginBottom: 6, cursor: "pointer", color: "inherit", fontSize: 12.5, lineHeight: 1.4 }}
                                >
                                  {m.quoted ? (
                                    <>
                                      <strong>{m.quoted.sender === "uci" ? "uciiii" : "hapis"}</strong>
                                      <span style={{ display: "block", opacity: 0.85, overflowWrap: "anywhere" }}>
                                        {m.quoted.body || (m.quoted.media_kind === "video" ? "🎬 Video" : "🖼️ Foto")}
                                      </span>
                                    </>
                                  ) : (
                                    <span style={{ opacity: 0.85 }}>Pesan dihapus</span>
                                  )}
                                </button>
                              )}
                              {m.media_url && m.media_kind === "foto" && (
                                <button
                                  onClick={() => { if (!swipedRef.current) setFullscreen(m.media_url); }}
                                  aria-label="Lihat foto layar penuh"
                                  style={{
                                    display: "block",
                                    border: "none",
                                    padding: 0,
                                    background: "none",
                                    cursor: "pointer",
                                  }}
                                >
                                  <img
                                    src={m.media_url}
                                    alt="Foto kiriman"
                                    style={{
                                      display: "block",
                                      maxWidth: "min(320px,68vw)",
                                      maxHeight: 360,
                                      width: "auto",
                                      height: "auto",
                                      borderRadius: 16,
                                      objectFit: "cover",
                                    }}
                                  />
                                </button>
                              )}
                              {m.media_url && m.media_kind === "video" && (
                                <video
                                  src={m.media_url}
                                  controls
                                  playsInline
                                  preload="metadata"
                                  style={{
                                    display: "block",
                                    maxWidth: "min(320px,68vw)",
                                    maxHeight: 360,
                                    borderRadius: 16,
                                    background: "#000",
                                  }}
                                />
                              )}
                              {m.body && (
                                <span
                                  style={{
                                    display: "block",
                                    padding: m.media_url
                                      ? "7px 10px 5px"
                                      : 0,
                                  }}
                                >
                                  {renderLinkified(m.body, own)}
                                </span>
                              )}
                            </div>
                            {m.reactions && Object.keys(m.reactions).length > 0 && (
                              <span className="reaction-pill" aria-label={`Reaction: ${Object.values(m.reactions).join(" ")}`} style={{ position: "absolute", bottom: 14, ...(own ? { left: -8 } : { right: -8 }), background: c.panel, border: `1px solid ${c.border}`, borderRadius: 999, padding: "2px 7px", fontSize: 13, lineHeight: 1.25, boxShadow: "0 3px 10px rgba(0,0,0,.14)", zIndex: 3, display: "flex", gap: 2 }}>
                                {Object.values(m.reactions).map((e, ri) => <span key={ri}>{e}</span>)}
                              </span>
                            )}
                            <span
                              style={{
                                color: c.muted,
                                fontSize: 11,
                                marginTop: m.reactions && Object.keys(m.reactions).length > 0 ? 13 : 3,
                              }}
                            >
                              {timeLabel(m.created_at)}
                              {m.edited_at ? " · diedit" : ""}
                              {isLastOwn && m.read_at ? " · Dibaca ✓✓" : ""}
                            </span>
                          </div>
                          {own &&
                            (ownAvatar ? (
                              <img
                                src={ownAvatar}
                                alt=""
                                width={30}
                                height={30}
                                style={{
                                  borderRadius: "50%",
                                  objectFit: "cover",
                                }}
                              />
                            ) : (
                              <span style={{ width: 30 }} />
                            ))}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
              {unreadBelow > 0 && (
                <button
                  onClick={() => scrollToBottom(true)}
                  style={{
                    alignSelf: "center",
                    marginBottom: 8,
                    border: "none",
                    background: c.blue,
                    color: "#fff",
                    borderRadius: 999,
                    padding: "8px 16px",
                    fontWeight: 800,
                    cursor: "pointer",
                    boxShadow: "0 4px 14px rgba(47,107,255,.35)",
                  }}
                >
                  {unreadBelow} pesan baru ↓
                </button>
              )}
              {error && (
                <p
                  role="alert"
                  style={{
                    color: "#dc2626",
                    margin: "0 18px 8px",
                    fontWeight: 700,
                    fontSize: 14,
                  }}
                >
                  {error}
                </p>
              )}
              {replying && !editing && (
                <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "0 14px 10px", padding: "10px 14px", border: `1px solid ${c.border}`, borderLeft: `4px solid ${c.blue}`, borderRadius: 14, background: c.side, fontSize: 13 }}>
                  <div style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
                    <strong>Membalas {replying.sender === "uci" ? "uciiii" : "hapis"}</strong>
                    <div style={{ color: c.muted }}>{replying.body || (replying.media_kind === "video" ? "🎬 Video" : "🖼️ Foto")}</div>
                  </div>
                  <button onClick={() => setReplying(null)} aria-label="Batalkan balasan" style={{ border: "none", background: c.panel, width: 34, height: 34, borderRadius: "50%", cursor: "pointer", fontSize: 16, color: c.text, flexShrink: 0 }}>✕</button>
                </div>
              )}
              {editing && (
                <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "0 14px 10px", padding: "10px 14px", border: `1px solid ${c.border}`, borderLeft: `4px solid ${c.blue}`, borderRadius: 14, background: c.side, fontSize: 13 }}>
                  <div style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
                    <strong>Mengedit pesan</strong>
                    <div style={{ color: c.muted }}>{editing.body || "(caption media)"}</div>
                  </div>
                  <button onClick={() => { setEditing(null); setDraft(""); }} style={{ border: `1px solid ${c.border}`, background: c.panel, borderRadius: 999, padding: "7px 14px", fontWeight: 700, cursor: "pointer", color: c.text }}>Batal</button>
                </div>
              )}
              {pending && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                    margin: "0 14px 10px",
                    padding: 10,
                    border: `1px solid ${c.border}`,
                    borderRadius: 16,
                    background: c.side,
                  }}
                >
                  {pending.kind === "foto" ? (
                    <img
                      src={pending.url}
                      alt=""
                      width={56}
                      height={56}
                      style={{ borderRadius: 12, objectFit: "cover" }}
                    />
                  ) : (
                    <video
                      src={pending.url}
                      width={56}
                      height={56}
                      style={{
                        borderRadius: 12,
                        objectFit: "cover",
                        background: "#000",
                      }}
                    />
                  )}
                  <div
                    style={{
                      flex: 1,
                      minWidth: 0,
                      fontSize: 13,
                      color: c.muted,
                      overflowWrap: "anywhere",
                    }}
                  >
                    {pending.file.name}
                    {uploadPct !== null && (
                      <div style={{ marginTop: 6 }}>
                        <div
                          style={{
                            height: 6,
                            borderRadius: 999,
                            background: c.border,
                            overflow: "hidden",
                          }}
                        >
                          <div
                            style={{
                              height: "100%",
                              width: `${uploadPct}%`,
                              background: c.blue,
                              transition: "width .2s",
                            }}
                          />
                        </div>
                        Mengunggah {uploadPct}%
                      </div>
                    )}
                  </div>
                  <button
                    onClick={() => {
                      URL.revokeObjectURL(pending.url);
                      setPending(null);
                    }}
                    aria-label="Batalkan media"
                    style={{
                      border: "none",
                      background: c.panel,
                      width: 34,
                      height: 34,
                      borderRadius: "50%",
                      cursor: "pointer",
                      fontSize: 16,
                      color: c.text,
                      flexShrink: 0,
                    }}
                  >
                    ✕
                  </button>
                </div>
              )}
              <footer
                style={{
                  display: "flex",
                  gap: 10,
                  alignItems: "flex-end",
                  padding: 14,
                  paddingBottom: "max(14px, env(safe-area-inset-bottom))",
                  borderTop: `1px solid ${c.border}`,
                  flexShrink: 0,
                  background: c.panel,
                }}
              >
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*,video/*"
                  hidden
                  onChange={(e) => {
                    pickFile(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
                <button
                  onClick={() => fileRef.current?.click()}
                  aria-label="Kirim foto atau video"
                  title="Kirim foto atau video"
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: "50%",
                    border: `1px solid ${c.border}`,
                    background: c.panel,
                    fontSize: 24,
                    lineHeight: 1,
                    cursor: "pointer",
                    color: c.muted,
                    flexShrink: 0,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  +
                </button>
                <textarea
                  ref={composerRef}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      send();
                    }
                  }}
                  placeholder="Katakan sesuatu"
                  aria-label="Katakan sesuatu"
                  rows={1}
                  maxLength={2000}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    border: `1px solid ${c.border}`,
                    background: c.input,
                    borderRadius: 14,
                    padding: "13px 16px",
                    color: c.text,
                    fontSize: 16,
                    fontFamily: "inherit",
                    resize: "none",
                    lineHeight: 1.45,
                    boxSizing: "border-box",
                    overflowY: "hidden",
                    maxHeight: 140,
                  }}
                />
                <button
                  onClick={send}
                  disabled={sending || (!editing && !draft.trim() && !pending)}
                  aria-label="Kirim pesan"
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: "50%",
                    border: "none",
                    background: c.blue,
                    color: "#fff",
                    fontSize: 19,
                    cursor: sending ? "default" : "pointer",
                    opacity:
                      sending || (!editing && !draft.trim() && !pending) ? 0.45 : 1,
                    flexShrink: 0,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  ➤
                </button>
              </footer>
            </>
          )}
        </section>
      </div>
      {menu && (
        <div onClick={() => setMenu(null)} onContextMenu={(e) => e.preventDefault()} style={{ position: "fixed", inset: 0, zIndex: 70 }}>
          <div role="menu" onClick={(e) => e.stopPropagation()} style={{ position: "fixed", left: menu.x, top: menu.y, width: 262, background: c.panel, border: `1px solid ${c.border}`, borderRadius: 16, boxShadow: "0 12px 32px rgba(0,0,0,.18)", padding: 6 }}>
            <div style={{ display: "flex", justifyContent: "space-between", padding: "4px 4px 8px", borderBottom: `1px solid ${c.border}`, marginBottom: 6 }}>
              {REACTION_EMOJIS.map((e) => (
                <button key={e} aria-label={`Reaction ${e}`} onClick={() => react(menu.msg, e)} style={{ border: "none", background: role && menu.msg.reactions?.[role] === e ? "rgba(47,107,255,.16)" : "none", borderRadius: "50%", width: 34, height: 34, fontSize: 19, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", padding: 0 }}>{e}</button>
              ))}
            </div>
            <button role="menuitem" onClick={() => { setReplying(menu.msg); setEditing(null); setMenu(null); focusComposer(draft); }} style={{ display: "flex", width: "100%", alignItems: "center", gap: 10, border: "none", background: "none", padding: "11px 12px", borderRadius: 11, fontSize: 15, fontWeight: 700, cursor: "pointer", color: c.text, textAlign: "left" }}>↩️ Balas</button>
            {menu.msg.body && <button role="menuitem" onClick={() => copyText(menu.msg.body, "Teks tersalin")} style={{ display: "flex", width: "100%", alignItems: "center", gap: 10, border: "none", background: "none", padding: "11px 12px", borderRadius: 11, fontSize: 15, fontWeight: 700, cursor: "pointer", color: c.text, textAlign: "left" }}>📋 Salin teks</button>}
            {extractUrls(menu.msg.body).length > 0 && <button role="menuitem" onClick={() => copyText(extractUrls(menu.msg.body).join("\n"), "Link tersalin")} style={{ display: "flex", width: "100%", alignItems: "center", gap: 10, border: "none", background: "none", padding: "11px 12px", borderRadius: 11, fontSize: 15, fontWeight: 700, cursor: "pointer", color: c.text, textAlign: "left" }}>🔗 Salin link</button>}
            {menu.msg.sender === role && (<>
            <button role="menuitem" onClick={() => { const body = menu.msg.body; setEditing(menu.msg); setDraft(body); setMenu(null); focusComposer(body); }} style={{ display: "flex", width: "100%", alignItems: "center", gap: 10, border: "none", background: "none", padding: "11px 12px", borderRadius: 11, fontSize: 15, fontWeight: 700, cursor: "pointer", color: c.text, textAlign: "left" }}>✏️ Edit</button>
            <button role="menuitem" onClick={() => { setConfirmDelete(menu.msg); setMenu(null); }} style={{ display: "flex", width: "100%", alignItems: "center", gap: 10, border: "none", background: "none", padding: "11px 12px", borderRadius: 11, fontSize: 15, fontWeight: 700, cursor: "pointer", color: "#dc2626", textAlign: "left" }}>🗑️ Hapus</button>
            </>)}
          </div>
        </div>
      )}
      {toast && <div role="status" style={{ position: "fixed", left: "50%", bottom: 96, transform: "translateX(-50%)", zIndex: 80, background: "#17181d", color: "#fff", padding: "10px 18px", borderRadius: 999, fontSize: 14, fontWeight: 700, boxShadow: "0 10px 28px rgba(0,0,0,.25)", pointerEvents: "none" }}>{toast}</div>}
      {confirmDelete && (
        <div onClick={() => setConfirmDelete(null)} style={{ position: "fixed", inset: 0, zIndex: 71, background: "rgba(0,0,0,.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
          <div role="alertdialog" aria-label="Hapus pesan" onClick={(e) => e.stopPropagation()} style={{ background: c.panel, borderRadius: 20, padding: 22, maxWidth: 340, width: "100%", textAlign: "center" }}>
            <strong style={{ fontSize: 17 }}>Hapus pesan ini?</strong>
            <p style={{ color: c.muted, lineHeight: 1.6, fontSize: 14 }}>Pesannya hilang untuk kalian berdua{confirmDelete.media_url ? ", termasuk foto/videonya" : ""}. Tidak bisa dibatalkan.</p>
            <div style={{ display: "flex", gap: 10 }}>
              <button onClick={() => setConfirmDelete(null)} style={{ flex: 1, padding: "12px 0", borderRadius: 999, border: `1px solid ${c.border}`, background: c.panel, fontWeight: 800, cursor: "pointer", color: c.text }}>Batal</button>
              <button onClick={() => deleteMessage(confirmDelete)} style={{ flex: 1, padding: "12px 0", borderRadius: 999, border: "none", background: "#dc2626", color: "#fff", fontWeight: 800, cursor: "pointer" }}>Hapus</button>
            </div>
          </div>
        </div>
      )}
      {fullscreen && (
        <button
          onClick={() => setFullscreen(null)}
          aria-label="Tutup foto"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,.92)",
            border: "none",
            cursor: "zoom-out",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
            zIndex: 60,
          }}
        >
          <img
            src={fullscreen}
            alt="Foto layar penuh"
            style={{
              maxWidth: "100%",
              maxHeight: "100%",
              objectFit: "contain",
            }}
          />
        </button>
      )}
      <style>{`@media(max-width:760px){.chat-side{display:none!important}}.chat-skel{display:block;border-radius:22px;background:linear-gradient(100deg,#e3e6ee 40%,#f2f4f9 50%,#e3e6ee 60%);background-size:200% 100%;animation:chat-skel-shimmer 1.4s ease-in-out infinite}.chat-skel-own{background:linear-gradient(100deg,#c9d9ff 40%,#e2ebff 50%,#c9d9ff 60%);background-size:200% 100%}.chat-skel-avatar{width:30px;height:30px;border-radius:50%;flex-shrink:0}.chat-skel-date{width:76px;height:14px;border-radius:99px;margin:8px auto 18px;background:#e3e6ee;animation:chat-skel-shimmer 1.4s ease-in-out infinite}@keyframes chat-skel-shimmer{0%{background-position:120% 0}100%{background-position:-80% 0}}@media(prefers-reduced-motion:reduce){.chat-skel,.chat-skel-date{animation:none}.reaction-pill{animation:none!important}}.reaction-pill{animation:reaction-pop .28s cubic-bezier(.2,1.6,.4,1)}@keyframes reaction-pop{0%{transform:scale(.4)}100%{transform:scale(1)}}.reply-hover-btn{opacity:0;pointer-events:none;transform:scale(.8);transition:opacity .15s,transform .15s}@media(hover:hover) and (pointer:fine){.chat-bubble{user-select:text!important;-webkit-user-select:text!important}.chat-bubble-row:hover .reply-hover-btn,.chat-bubble-row:focus-within .reply-hover-btn{opacity:1;pointer-events:auto;transform:scale(1)}}`}</style>
    </div>
  );
}
