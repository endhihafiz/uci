import { NextResponse, type NextRequest } from "next/server";
import {
  createAdminSupabaseClient,
  hasSameOrigin,
  identityFromRequest,
} from "@/lib/admin-server";
import { buildPostMessage, sendTelegramMessage } from "@/lib/telegram-server";

// Simpan baris foto baru. Sementara hanya admin yang bisa mengunggah,
// jadi insert juga lewat sini (bukan langsung dari browser) agar
// pengunjung tidak bisa menambahkan kenangan sendiri.
const R2_IMAGE = /^https:\/\/(?:[a-z0-9-]+\.r2\.dev|media\.hapis\.app)\/memories\//i;
const R2_DISPLAY = /^https:\/\/(?:[a-z0-9-]+\.r2\.dev|media\.hapis\.app)\/memories\/\d{4}\/display\/[0-9a-f-]{36}\.webp$/i;

export async function POST(request: NextRequest) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  }
  const identity = identityFromRequest(request);
  if (!identity) {
    return NextResponse.json({ error: "Mode admin tidak aktif." }, { status: 401 });
  }
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Format permintaan tidak valid." }, { status: 400 });
  }
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 120) : "";
  const category = typeof body.category === "string" ? body.category.trim() : "";
  // Atribusi otomatis dari identitas login, bukan pilihan browser.
  const uploader = identity === "uci" ? "Uci" : "Hapis";
  const imageUrl = typeof body.image_url === "string" ? body.image_url : "";
  const displayUrl = typeof body.display_url === "string" ? body.display_url : null;
  // Carousel: daftar foto satu postingan (tanpa batas jumlah, foto pertama = image_url).
  const rawItems = Array.isArray(body.media_items) ? body.media_items : null;
  const mediaItems = rawItems
    ? rawItems.map((item) => {
        const record = (item ?? {}) as Record<string, unknown>;
        return {
          url: typeof record.url === "string" ? record.url : "",
          display_url:
            typeof record.display_url === "string" ? record.display_url : null,
        };
      })
    : null;
  if (
    !title ||
    category.length < 1 ||
    category.length > 24 ||
    !R2_IMAGE.test(imageUrl) ||
    (displayUrl !== null && !R2_DISPLAY.test(displayUrl)) ||
    (mediaItems !== null &&
      (mediaItems.length < 2 ||
        mediaItems[0].url !== imageUrl ||
        mediaItems.some(
          (item) =>
            !R2_IMAGE.test(item.url) ||
            (item.display_url !== null && !R2_DISPLAY.test(item.display_url)),
        )))
  ) {
    return NextResponse.json({ error: "Data foto tidak valid." }, { status: 400 });
  }
  const supabase = createAdminSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ error: "Mode admin belum terhubung." }, { status: 503 });
  }
  const { error } = await supabase.from("memories").insert({
    title,
    description: "",
    image_url: imageUrl,
    display_url: displayUrl,
    // Hanya dikirim untuk carousel, supaya unggahan satu foto tetap
    // bekerja sebelum kolom media_items ditambahkan di database.
    ...(mediaItems ? { media_items: mediaItems } : {}),
    is_favorite: false,
    category,
    uploader,
  });
  if (error) {
    const needsColumn =
      mediaItems && /media_items/.test(error.message);
    return NextResponse.json(
      {
        error: needsColumn
          ? "Kolom media_items belum ada di database. Jalankan SQL carousel di Supabase dulu, lalu unggah lagi."
          : error.message,
      },
      { status: 500 },
    );
  }
  // Kabari Hapis lewat Telegram untuk semua unggahan, termasuk dari
  // Hapis sendiri (permintaan Hapis 2026-12-31).
  // Gagal kirim tidak menggagalkan unggahan; belum dikonfigurasi = diam.
  await sendTelegramMessage(
    buildPostMessage({
      kind: mediaItems ? "carousel" : "foto",
      title,
      uploader,
      photoCount: mediaItems?.length,
    }),
  );
  return NextResponse.json({ ok: true });
}
