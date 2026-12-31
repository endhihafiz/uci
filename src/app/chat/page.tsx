"use client";
import { useCallback, useEffect, useRef, useState } from "react";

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
};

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

export default function ChatPage() {
  const [avatars, setAvatars] = useState<{ hapis?: string; uci?: string }>({});
  const [tab, setTab] = useState<"kenangan" | "live">("kenangan");
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [code, setCode] = useState("");
  const [messages, setMessages] = useState<LiveMessage[]>([]);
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
  const scrollRef = useRef<HTMLDivElement>(null);
  const nearBottomRef = useRef(true);
  const fileRef = useRef<HTMLInputElement>(null);
  const lastCountRef = useRef(0);

  useEffect(() => {
    fetch("/api/roblox-avatars")
      .then((r) => r.json())
      .then((d) => setAvatars(d))
      .catch(() => {});
    fetch("/api/chat-live/session")
      .then((r) => r.json())
      .then((d) => {
        setConfigured(Boolean(d.configured));
        if (d.role) {
          setRole(d.role);
          setTab("live");
        }
      })
      .catch(() => setConfigured(false));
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
        if (data.setup) setSetup(true);
        else if (res.status === 401) setRole(null);
        else setError(data.error || "Pesan gagal dimuat.");
        return;
      }
      setSetup(false);
      setError("");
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
        return next.length === prev.length &&
          next[next.length - 1]?.id === prev[prev.length - 1]?.id &&
          next[next.length - 1]?.read_at === prev[prev.length - 1]?.read_at
          ? prev
          : next;
      });
    } catch {
      // Jaringan sesaat putus: polling berikutnya mencoba lagi.
    }
  }, [scrollToBottom]);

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

  async function login() {
    setError("");
    const res = await fetch("/api/chat-live/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error || "Kodenya salah.");
      return;
    }
    setCode("");
    setRole(data.role);
    lastCountRef.current = 0;
  }

  async function logout() {
    await fetch("/api/chat-live/session", { method: "DELETE" }).catch(() => {});
    setRole(null);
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

  async function send() {
    const text = draft.trim();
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
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.setup) setSetup(true);
        throw new Error(data.error || "Pesan gagal terkirim.");
      }
      setDraft("");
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
        minHeight: "100dvh",
        fontFamily: "var(--font-sans),system-ui,sans-serif",
      }}
    >
      <style>{`.site-footer{display:none!important}.site-main{padding:0!important;max-width:none!important}`}</style>
      <div
        style={{
          display: "flex",
          maxWidth: 1200,
          margin: "0 auto",
          minHeight: "100dvh",
        }}
      >
        <aside
          className="chat-side"
          style={{
            width: 320,
            background: c.side,
            borderRight: `1px solid ${c.border}`,
            padding: 20,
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
            background: c.panel,
            height: "100dvh",
          }}
        >
          <header
            style={{
              display: "flex",
              alignItems: "center",
              gap: 12,
              padding: "14px 18px",
              borderBottom: `1px solid ${c.border}`,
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
            }}
          >
            {tabButton("kenangan", "Kenangan")}
            {tabButton("live", "Chat beneran")}
          </div>

          {tab === "kenangan" ? (
            <>
              <div
                style={{ flex: 1, overflowY: "auto", padding: "22px 18px 30px" }}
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
                  borderTop: `1px solid ${c.border}`,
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
              {configured === false ? (
                <p
                  style={{
                    color: c.muted,
                    maxWidth: 360,
                    lineHeight: 1.6,
                    margin: 0,
                  }}
                >
                  Chat benerannya belum diaktifkan. Nanti kalau sudah, masuk
                  pakai kode rahasiamu yaa.
                </p>
              ) : (
                <>
                  <p
                    style={{
                      color: c.muted,
                      maxWidth: 360,
                      lineHeight: 1.6,
                      margin: 0,
                    }}
                  >
                    Masuk pakai kode rahasiamu. Kode Hapis buat Hapis, kode
                    Uci buat Uci, jangan tertukar yaa.
                  </p>
                  <input
                    type="password"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && login()}
                    placeholder="Kode rahasia"
                    aria-label="Kode rahasia"
                    autoComplete="current-password"
                    style={{
                      width: "min(320px,100%)",
                      padding: "13px 16px",
                      borderRadius: 14,
                      border: `1px solid ${c.border}`,
                      fontSize: 16,
                      textAlign: "center",
                      color: c.text,
                      background: c.input,
                    }}
                  />
                  <button
                    onClick={login}
                    disabled={!code}
                    style={{
                      padding: "12px 28px",
                      borderRadius: 999,
                      border: "none",
                      background: c.blue,
                      color: "#fff",
                      fontWeight: 800,
                      fontSize: 15,
                      cursor: code ? "pointer" : "default",
                      opacity: code ? 1 : 0.5,
                    }}
                  >
                    Masuk chat
                  </button>
                </>
              )}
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
                  overflowY: "auto",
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
                          style={{
                            display: "flex",
                            justifyContent: own ? "flex-end" : "flex-start",
                            alignItems: "flex-end",
                            gap: 8,
                            margin: "6px 0",
                          }}
                        >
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
                            }}
                          >
                            <div
                              style={{
                                background: own ? c.blue : c.bubble,
                                color: own ? "#fff" : c.text,
                                padding: m.media_url ? 6 : "11px 16px",
                                borderRadius: 22,
                                lineHeight: 1.45,
                                overflowWrap: "anywhere",
                                whiteSpace: "pre-wrap",
                              }}
                            >
                              {m.media_url && m.media_kind === "foto" && (
                                <button
                                  onClick={() => setFullscreen(m.media_url)}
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
                                  {m.body}
                                </span>
                              )}
                            </div>
                            <span
                              style={{
                                color: c.muted,
                                fontSize: 11,
                                marginTop: 3,
                              }}
                            >
                              {timeLabel(m.created_at)}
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
                  borderTop: `1px solid ${c.border}`,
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
                    maxHeight: 120,
                  }}
                />
                <button
                  onClick={send}
                  disabled={sending || (!draft.trim() && !pending)}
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
                      sending || (!draft.trim() && !pending) ? 0.45 : 1,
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
      <style>{`@media(max-width:760px){.chat-side{display:none!important}}`}</style>
    </div>
  );
}
