import { NextResponse, type NextRequest } from "next/server";
import {
  createAdminSupabaseClient,
  hasSameOrigin,
  isValidAdminSession,
} from "@/lib/admin-server";
import {
  buildCommentMessage,
  getTelegramConfig,
  sendTelegramMessage,
} from "@/lib/telegram-server";

// Komentar ditulis browser langsung ke Supabase, jadi endpoint ini hanya
// menerima id komentar lalu memeriksa barisnya sendiri di database.
// Isi notifikasi selalu diambil dari database, bukan dari kiriman
// pengunjung, sehingga orang asing tidak bisa memalsukan isi pesan.
//
// Anti-spam berlapis:
// - komentar harus benar-benar ada dan baru dibuat (maks. 15 menit),
// - satu komentar hanya dinotifikasi sekali: klaim atomik lewat kolom
//   telegram_notified_at (lihat supabase/schema.sql); sebelum SQL itu
//   dijalankan, dedupe memakai ingatan server sementara,
// - batas laju per alamat IP dan global,
// - komentar Hapis sendiri saat mode admin aktif tidak dinotifikasi.

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_COMMENT_AGE_MS = 15 * 60 * 1000;

const notifiedInMemory = new Map<string, number>();
const rateBuckets = new Map<string, number[]>();

function withinRateLimit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  const hits = (rateBuckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (hits.length >= limit) {
    rateBuckets.set(key, hits);
    return false;
  }
  hits.push(now);
  rateBuckets.set(key, hits);
  return true;
}

export async function POST(request: NextRequest) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  }
  // Belum dikonfigurasi: diam saja, jangan tandai apa pun.
  const config = getTelegramConfig();
  if (!config?.chatId) {
    return NextResponse.json({ ok: true, notified: false, reason: "belum-dikonfigurasi" });
  }
  // Komentar Hapis sendiri (mode admin aktif di browser yang sama).
  if (isValidAdminSession(request)) {
    return NextResponse.json({ ok: true, notified: false, reason: "komentar-sendiri" });
  }

  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (
    !withinRateLimit(`ip:${ip}`, 10, 60_000) ||
    !withinRateLimit("global", 30, 60_000)
  ) {
    return NextResponse.json({ ok: true, notified: false, reason: "terlalu-sering" });
  }

  let body: { commentId?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Format permintaan tidak valid." }, { status: 400 });
  }
  const commentId = typeof body.commentId === "string" ? body.commentId : "";
  if (!UUID_PATTERN.test(commentId)) {
    return NextResponse.json({ error: "Id komentar tidak valid." }, { status: 400 });
  }

  const supabase = createAdminSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ ok: true, notified: false, reason: "server-belum-lengkap" });
  }

  const { data: comment, error } = await supabase
    .from("memory_comments")
    .select("id,memory_id,parent_comment_id,author_name,content,created_at")
    .eq("id", commentId)
    .maybeSingle();
  if (error || !comment) {
    return NextResponse.json({ ok: true, notified: false, reason: "tidak-ditemukan" });
  }
  const ageMs = Date.now() - new Date(comment.created_at).getTime();
  if (!(ageMs >= -60_000 && ageMs <= MAX_COMMENT_AGE_MS)) {
    return NextResponse.json({ ok: true, notified: false, reason: "bukan-komentar-baru" });
  }

  // Klaim dedupe. Kolom telegram_notified_at mungkin belum ada bila SQL
  // belum dijalankan; dalam hal itu pakai ingatan sementara server.
  let claimedInDatabase = false;
  const claim = await supabase
    .from("memory_comments")
    .update({ telegram_notified_at: new Date().toISOString() })
    .eq("id", commentId)
    .is("telegram_notified_at", null)
    .select("id");
  if (!claim.error) {
    if (!claim.data?.length) {
      return NextResponse.json({ ok: true, notified: false, reason: "sudah-dinotifikasi" });
    }
    claimedInDatabase = true;
  } else {
    const now = Date.now();
    for (const [id, at] of notifiedInMemory) {
      if (now - at > MAX_COMMENT_AGE_MS) notifiedInMemory.delete(id);
    }
    if (notifiedInMemory.has(commentId)) {
      return NextResponse.json({ ok: true, notified: false, reason: "sudah-dinotifikasi" });
    }
    notifiedInMemory.set(commentId, now);
  }

  const { data: memory } = await supabase
    .from("memories")
    .select("title")
    .eq("id", comment.memory_id)
    .maybeSingle();

  const result = await sendTelegramMessage(
    buildCommentMessage({
      authorName: comment.author_name ?? "",
      content: comment.content ?? "",
      memoryTitle: memory?.title ?? null,
      isReply: Boolean(comment.parent_comment_id),
    }),
  );

  if (!result.sent) {
    // Lepaskan klaim supaya percobaan berikutnya masih bisa mengirim.
    if (claimedInDatabase) {
      await supabase
        .from("memory_comments")
        .update({ telegram_notified_at: null })
        .eq("id", commentId);
    } else {
      notifiedInMemory.delete(commentId);
    }
  }
  return NextResponse.json({ ok: true, notified: result.sent, reason: result.reason });
}
