import { NextResponse, type NextRequest } from "next/server";
import { hasSameOrigin } from "@/lib/admin-server";
import {
  chatRoleFromRequest,
  createChatSupabaseClient,
  type ChatRole,
} from "@/lib/chat-server";
import { buildChatMessage, sendTelegramMessage } from "@/lib/telegram-server";
import { deleteR2Object, getR2Config, r2PathFromPublicUrl } from "@/lib/r2-server";

// Pesan chat beneran Hapis & Uci. Semua akses lewat rute ini dengan
// service role; tabelnya terkunci dari anon (lihat supabase/schema.sql).
// Pengirim selalu diambil dari sesi cookie, bukan dari kiriman browser.

const MAX_MESSAGES = 100;
const sendBuckets = new Map<ChatRole, number[]>();
let lastNotifiedAt = 0;

function withinSendLimit(role: ChatRole) {
  const now = Date.now();
  const hits = (sendBuckets.get(role) ?? []).filter((t) => now - t < 60_000);
  if (hits.length >= 30) {
    sendBuckets.set(role, hits);
    return false;
  }
  hits.push(now);
  sendBuckets.set(role, hits);
  return true;
}

function tableMissing(error: { code?: string; message?: string } | null) {
  return Boolean(
    error &&
      (error.code === "42P01" ||
        error.code === "PGRST205" ||
        /chat_messages/.test(error.message ?? "")),
  );
}

export async function GET(request: NextRequest) {
  const role = chatRoleFromRequest(request);
  if (!role) {
    return NextResponse.json({ error: "Masuk dulu pakai kodenya yaa." }, { status: 401 });
  }
  const supabase = createChatSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Chat beneran belum diaktifkan.", setup: true },
      { status: 503 },
    );
  }
  let { data, error } = (await supabase
    .from("chat_messages")
    .select("id,sender,body,media_url,media_kind,created_at,read_at,edited_at,reply_to_id,reactions")
    .order("created_at", { ascending: false })
    .limit(MAX_MESSAGES)) as { data: Record<string, unknown>[] | null; error: { code?: string; message?: string } | null };
  if (error && /reactions/.test(error.message ?? "")) {
    // Kolom reactions belum ditambah: chat tetap jalan tanpa reaction.
    ({ data, error } = await supabase
      .from("chat_messages")
      .select("id,sender,body,media_url,media_kind,created_at,read_at,edited_at,reply_to_id")
      .order("created_at", { ascending: false })
      .limit(MAX_MESSAGES));
  }
  if (error && /edited_at|reply_to_id/.test(error.message ?? "")) {
    // Kolom edited_at belum ditambah: tetap jalan, label "diedit" menyusul.
    ({ data, error } = await supabase
      .from("chat_messages")
      .select("id,sender,body,media_url,media_kind,created_at,read_at")
      .order("created_at", { ascending: false })
      .limit(MAX_MESSAGES));
  }
  if (error) {
    return NextResponse.json(
      {
        error: tableMissing(error)
          ? "Chat beneran belum diaktifkan."
          : "Pesan gagal dimuat, coba lagi yaa.",
        setup: tableMissing(error),
      },
      { status: tableMissing(error) ? 503 : 500 },
    );
  }
  // Tandai pesan lawan bicara sebagai sudah dibaca.
  const other: ChatRole = role === "hapis" ? "uci" : "hapis";
  await supabase
    .from("chat_messages")
    .update({ read_at: new Date().toISOString() })
    .eq("sender", other)
    .is("read_at", null);
  const rows = [...(data ?? [])].reverse() as Record<string, unknown>[];
  const replyIds = [...new Set(rows.map((r) => r.reply_to_id).filter(Boolean))] as string[];
  if (replyIds.length) {
    const { data: quoted } = await supabase.from("chat_messages")
      .select("id,sender,body,media_url,media_kind").in("id", replyIds);
    const byId = new Map((quoted ?? []).map((q) => [q.id, q]));
    for (const r of rows) r.quoted = r.reply_to_id ? (byId.get(r.reply_to_id as string) ?? null) : null;
  }
  return NextResponse.json(
    { role, messages: rows },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: NextRequest) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  }
  const role = chatRoleFromRequest(request);
  if (!role) {
    return NextResponse.json({ error: "Masuk dulu pakai kodenya yaa." }, { status: 401 });
  }
  if (!withinSendLimit(role)) {
    return NextResponse.json(
      { error: "Pelan-pelan yaa, terlalu cepat ngirimnya." },
      { status: 429 },
    );
  }
  let payload: { body?: unknown; mediaUrl?: unknown; mediaKind?: unknown; replyToId?: unknown };
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Format permintaan tidak valid." }, { status: 400 });
  }
  const text = typeof payload.body === "string" ? payload.body.trim() : "";
  const mediaKind =
    payload.mediaKind === "foto" || payload.mediaKind === "video"
      ? payload.mediaKind
      : null;
  let mediaUrl: string | null = null;
  if (mediaKind) {
    const config = getR2Config();
    const candidate = typeof payload.mediaUrl === "string" ? payload.mediaUrl : "";
    const path = config ? r2PathFromPublicUrl(config, candidate) : null;
    // Hanya file hasil unggahan chat sendiri (awalan chat/) yang diterima.
    if (!path || !path.startsWith("chat/")) {
      return NextResponse.json({ error: "Medianya tidak valid." }, { status: 400 });
    }
    mediaUrl = candidate;
  }
  if ((text.length < 1 && !mediaUrl) || text.length > 2000) {
    return NextResponse.json(
      { error: "Pesannya kosong atau kepanjangan." },
      { status: 400 },
    );
  }
  const supabase = createChatSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Chat beneran belum diaktifkan.", setup: true },
      { status: 503 },
    );
  }
  let replyToId: string | null = null;
  if (typeof payload.replyToId === "string" && payload.replyToId) {
    const { data: target } = await supabase.from("chat_messages")
      .select("id").eq("id", payload.replyToId).maybeSingle();
    if (!target) return NextResponse.json({ error: "Pesan yang dibalas sudah tidak ada." }, { status: 404 });
    replyToId = target.id;
  }
  let { data, error } = await supabase
    .from("chat_messages")
    .insert({ sender: role, body: text, media_url: mediaUrl, media_kind: mediaKind, reply_to_id: replyToId })
    .select("id,sender,body,media_url,media_kind,created_at,read_at")
    .single();
  if (error && /reply_to_id/.test(error.message ?? "")) {
    // Kolom reply_to_id belum ditambah: pesan tetap terkirim tanpa kutipan.
    ({ data, error } = await supabase.from("chat_messages")
      .insert({ sender: role, body: text, media_url: mediaUrl, media_kind: mediaKind })
      .select("id,sender,body,media_url,media_kind,created_at,read_at").single());
  }
  if (error || !data) {
    return NextResponse.json(
      {
        error: tableMissing(error)
          ? "Chat beneran belum diaktifkan."
          : "Pesan gagal terkirim, coba lagi yaa.",
        setup: tableMissing(error),
      },
      { status: tableMissing(error) ? 503 : 500 },
    );
  }
  // Kabari Hapis diam-diam saat Uci chat, maks. sekali per menit
  // supaya rentetan pesan tidak membanjiri. Gagal kabar tidak
  // menggagalkan pengiriman pesan.
  if (role === "uci" && Date.now() - lastNotifiedAt > 60_000) {
    lastNotifiedAt = Date.now();
    await sendTelegramMessage(buildChatMessage(text, mediaKind)).catch(() => null);
  }
  return NextResponse.json({ message: data });
}

async function ownMessage(request: NextRequest, id: unknown) {
  const role = chatRoleFromRequest(request);
  if (!role) return { error: NextResponse.json({ error: "Masuk dulu pakai kodenya yaa." }, { status: 401 }) };
  if (typeof id !== "string" || !id) return { error: NextResponse.json({ error: "Pesan tidak valid." }, { status: 400 }) };
  const supabase = createChatSupabaseClient();
  if (!supabase) return { error: NextResponse.json({ error: "Chat beneran belum diaktifkan.", setup: true }, { status: 503 }) };
  const { data } = await supabase.from("chat_messages").select("id,sender,body,media_url,media_kind").eq("id", id).maybeSingle();
  if (!data) return { error: NextResponse.json({ error: "Pesannya sudah tidak ada." }, { status: 404 }) };
  if (data.sender !== role) return { error: NextResponse.json({ error: "Hanya pesan sendiri yang bisa diubah atau dihapus." }, { status: 403 }) };
  return { role, supabase, message: data };
}

// Edit teks/caption pesan sendiri. Media tidak bisa diganti.
export async function PATCH(request: NextRequest) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  let payload: { id?: unknown; body?: unknown };
  try { payload = await request.json(); } catch { return NextResponse.json({ error: "Format permintaan tidak valid." }, { status: 400 }); }
  const found = await ownMessage(request, payload.id);
  if ("error" in found) return found.error;
  const text = typeof payload.body === "string" ? payload.body.trim() : "";
  if (text.length > 2000 || (text.length < 1 && !found.message.media_url)) {
    return NextResponse.json({ error: "Pesannya kosong atau kepanjangan." }, { status: 400 });
  }
  let { error } = await found.supabase.from("chat_messages")
    .update({ body: text, edited_at: new Date().toISOString() })
    .eq("id", found.message.id).eq("sender", found.role);
  if (error && /edited_at|reply_to_id/.test(error.message ?? "")) {
    ({ error } = await found.supabase.from("chat_messages")
      .update({ body: text }).eq("id", found.message.id).eq("sender", found.role));
  }
  if (error) return NextResponse.json({ error: "Pesan gagal diedit, coba lagi yaa." }, { status: 500 });
  return NextResponse.json({ ok: true });
}

// Hapus pesan sendiri untuk berdua, sekalian file medianya di R2.
export async function DELETE(request: NextRequest) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  let payload: { id?: unknown };
  try { payload = await request.json(); } catch { return NextResponse.json({ error: "Format permintaan tidak valid." }, { status: 400 }); }
  const found = await ownMessage(request, payload.id);
  if ("error" in found) return found.error;
  const { error } = await found.supabase.from("chat_messages")
    .delete().eq("id", found.message.id).eq("sender", found.role);
  if (error) return NextResponse.json({ error: "Pesan gagal dihapus, coba lagi yaa." }, { status: 500 });
  if (found.message.media_url) {
    const config = getR2Config();
    const path = config ? r2PathFromPublicUrl(config, found.message.media_url) : null;
    if (config && path?.startsWith("chat/")) await deleteR2Object(config, path).catch(() => null);
  }
  return NextResponse.json({ ok: true });
}

const REACTION_EMOJIS = ["❤️", "😂", "😮", "😢", "😡", "👍", "🎉"];

// Reaction emoji: satu per orang per pesan, tap yang sama menghapus,
// tap beda mengganti. Identitas dari sesi. Tanpa notifikasi Telegram.
export async function PUT(request: NextRequest) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  const role = chatRoleFromRequest(request);
  if (!role) return NextResponse.json({ error: "Masuk dulu pakai kodenya yaa." }, { status: 401 });
  let payload: { id?: unknown; emoji?: unknown };
  try { payload = await request.json(); } catch { return NextResponse.json({ error: "Format permintaan tidak valid." }, { status: 400 }); }
  if (typeof payload.id !== "string" || !payload.id) return NextResponse.json({ error: "Pesan tidak valid." }, { status: 400 });
  if (typeof payload.emoji !== "string" || !REACTION_EMOJIS.includes(payload.emoji)) {
    return NextResponse.json({ error: "Emojinya tidak valid." }, { status: 400 });
  }
  const supabase = createChatSupabaseClient();
  if (!supabase) return NextResponse.json({ error: "Chat beneran belum diaktifkan.", setup: true }, { status: 503 });
  const { data, error: readError } = await supabase.from("chat_messages")
    .select("id,reactions").eq("id", payload.id).maybeSingle();
  if (readError && /reactions/.test(readError.message ?? "")) {
    return NextResponse.json({ error: "Reaction belum diaktifkan, jalankan SQL-nya dulu yaa.", setup: true }, { status: 503 });
  }
  if (!data) return NextResponse.json({ error: "Pesannya sudah tidak ada." }, { status: 404 });
  const reactions: Record<string, string> = { ...((data.reactions as Record<string, string> | null) ?? {}) };
  if (reactions[role] === payload.emoji) delete reactions[role];
  else reactions[role] = payload.emoji;
  const { error } = await supabase.from("chat_messages")
    .update({ reactions }).eq("id", payload.id);
  if (error) return NextResponse.json({ error: "Reaction-nya gagal, coba lagi yaa." }, { status: 500 });
  return NextResponse.json({ ok: true, reactions });
}
