import { NextResponse, type NextRequest } from "next/server";
import { hasSameOrigin } from "@/lib/admin-server";
import {
  chatRoleFromRequest,
  createChatSupabaseClient,
  type ChatRole,
} from "@/lib/chat-server";
import { buildChatMessage, sendTelegramMessage } from "@/lib/telegram-server";
import { getR2Config, r2PathFromPublicUrl } from "@/lib/r2-server";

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
  const { data, error } = await supabase
    .from("chat_messages")
    .select("id,sender,body,media_url,media_kind,created_at,read_at")
    .order("created_at", { ascending: false })
    .limit(MAX_MESSAGES);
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
  return NextResponse.json(
    { role, messages: [...(data ?? [])].reverse() },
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
  let payload: { body?: unknown; mediaUrl?: unknown; mediaKind?: unknown };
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
  const { data, error } = await supabase
    .from("chat_messages")
    .insert({ sender: role, body: text, media_url: mediaUrl, media_kind: mediaKind })
    .select("id,sender,body,media_url,media_kind,created_at,read_at")
    .single();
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
