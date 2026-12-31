import { NextResponse, type NextRequest } from "next/server";
import {
  createAdminSupabaseClient,
  hasSameOrigin,
  identityFromRequest,
  isValidAdminSession,
} from "@/lib/admin-server";
import {
  deleteR2Object,
  getR2Config,
  headR2Object,
  r2PublicUrl,
} from "@/lib/r2-server";
import { buildPostMessage, sendTelegramMessage } from "@/lib/telegram-server";

const MAX_VIDEO_BYTES = 500 * 1024 * 1024;
const VIDEO_TYPES: Record<string, string> = {
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
};
const VIDEO_PATH_PATTERN = /^memory-videos\/\d{4}\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(mp4|mov|webm)$/i;


const MAX_CATEGORY_LENGTH = 24;
const DEFAULT_CATEGORY = "Main Bareng";
const LEGACY_CATEGORY = "Hangout";

// Samakan aturan label kategori dengan sisi klien: buang karakter
// kontrol dan kurung siku, rapikan spasi berlebih, batasi 24 karakter.
// Nilai yang tidak valid atau kosong memakai kategori bawaan.
function sanitizeCategory(value: unknown): string {
  if (typeof value !== "string") return DEFAULT_CATEGORY;
  const cleaned = value
    .replace(/[\u0000-\u001f\u007f<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_CATEGORY_LENGTH)
    .trim();
  return cleaned || DEFAULT_CATEGORY;
}

async function readJson(request: NextRequest) {
  try {
    return await request.json() as { path?: unknown; posterPath?: unknown; title?: unknown; uploader?: unknown; category?: unknown };
  } catch {
    return null;
  }
}

function isAdminRequest(request: NextRequest) {
  return hasSameOrigin(request) && isValidAdminSession(request);
}

export async function POST(request: NextRequest) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  }
  if (!isValidAdminSession(request)) {
    return NextResponse.json({ error: "Mode admin tidak aktif." }, { status: 401 });
  }

  const body = await readJson(request);
  if (
    !body ||
    typeof body.path !== "string" ||
    !VIDEO_PATH_PATTERN.test(body.path) ||
    typeof body.title !== "string" ||
    !body.title.trim() ||
    body.title.trim().length > 120
  ) {
    return NextResponse.json({ error: "Data video tidak valid." }, { status: 400 });
  }

  const supabase = createAdminSupabaseClient();
  const r2 = getR2Config();
  if (!supabase || !r2) {
    return NextResponse.json({ error: "Konfigurasi server belum lengkap." }, { status: 503 });
  }

  const filename = body.path.slice(body.path.lastIndexOf("/") + 1);
  let object: { contentType: string; size: number } | null;
  try {
    object = await headR2Object(r2, body.path);
  } catch (error) {
    return NextResponse.json(
      { error: `File video gagal diperiksa: ${error instanceof Error ? error.message : "penyimpanan tidak menjawab"}` },
      { status: 500 },
    );
  }
  const expectedExtension = object ? VIDEO_TYPES[object.contentType] : undefined;
  if (
    !object ||
    !expectedExtension ||
    !filename.toLowerCase().endsWith(`.${expectedExtension}`) ||
    object.size < 1 ||
    object.size > MAX_VIDEO_BYTES
  ) {
    return NextResponse.json(
      { error: "File belum terunggah dengan lengkap, formatnya tidak didukung, atau ukurannya melebihi 500 MB." },
      { status: 400 },
    );
  }

  // Poster thumbnail opsional: harus pasangan persis dari path video ini
  // dan benar-benar ada di penyimpanan sebagai WebP kecil.
  let displayUrl: string | null = null;
  if (typeof body.posterPath === "string" && body.posterPath) {
    const videoMatch = body.path.match(/^memory-videos\/(\d{4})\/([0-9a-f-]{36})\./i);
    const expectedPoster = videoMatch
      ? `memory-videos/${videoMatch[1]}/poster/${videoMatch[2]}.webp`
      : null;
    if (expectedPoster && body.posterPath === expectedPoster) {
      try {
        const poster = await headR2Object(r2, body.posterPath);
        if (
          poster &&
          poster.contentType === "image/webp" &&
          poster.size >= 1 &&
          poster.size <= 2 * 1024 * 1024
        ) {
          displayUrl = r2PublicUrl(r2, body.posterPath);
        }
      } catch {
        displayUrl = null;
      }
    }
  }

  // Atribusi otomatis dari identitas login, bukan pilihan browser.
  const identity = identityFromRequest(request);
  const uploader = identity === "uci" ? "Uci" : identity === "hapis" ? "Hapis" : null;

  const category = sanitizeCategory(body.category);
  const imageUrl = r2PublicUrl(r2, body.path);
  const baseFields = {
    title: body.title.trim(),
    description: "",
    image_url: imageUrl,
    media_type: "video",
    is_favorite: false,
  };

  // Kategori pilihan dicoba lebih dulu; bila database masih menolaknya,
  // mundur ke nilai kategori lama. Kolom uploader juga mungkin belum
  // ditambahkan di database, jadi tiap kategori dicoba dengan dan tanpa
  // atribusi — unggahan video tidak boleh gagal hanya karena labelnya
  // belum bisa disimpan.
  const categoryAttempts =
    category === LEGACY_CATEGORY ? [category] : [category, LEGACY_CATEGORY];
  const insertAttempts: Record<string, unknown>[] = [];
  for (const attemptCategory of categoryAttempts) {
    const variants: Record<string, unknown>[] = [];
    if (uploader) variants.push({ ...baseFields, category: attemptCategory, uploader });
    variants.push({ ...baseFields, category: attemptCategory });
    // Poster dicoba lebih dulu; bila kolom display_url belum ada,
    // percobaan berikutnya tanpa poster tetap menyimpan videonya.
    if (displayUrl) {
      for (const variant of variants) {
        insertAttempts.push({ ...variant, display_url: displayUrl });
      }
    }
    insertAttempts.push(...variants);
  }

  const insertMemory = (payload: Record<string, unknown>) =>
    supabase.from("memories").insert(payload).select("*").single();

  let insertResult = await insertMemory(insertAttempts[0]);
  for (
    let index = 1;
    insertResult.error && index < insertAttempts.length;
    index += 1
  ) {
    insertResult = await insertMemory(insertAttempts[index]);
  }

  const { data: memory, error: insertError } = insertResult;

  if (insertError) {
    let cleanupError: Error | null = null;
    try {
      await deleteR2Object(r2, body.path);
    } catch (error) {
      cleanupError = error instanceof Error ? error : new Error("gagal dibersihkan");
    }
    return NextResponse.json(
      {
        error: `Data video gagal disimpan: ${insertError.message}`,
        warning: cleanupError ? `File juga gagal dibersihkan: ${cleanupError.message}` : null,
      },
      { status: 500 },
    );
  }

  // Kabari Hapis lewat Telegram untuk semua unggahan, termasuk dari
  // Hapis sendiri (permintaan Hapis 2026-12-31).
  await sendTelegramMessage(
    buildPostMessage({
      kind: "video",
      title: body.title.trim(),
      uploader,
    }),
  );
  return NextResponse.json({ memory });
}

export async function DELETE(request: NextRequest) {
  if (!isAdminRequest(request)) {
    return NextResponse.json({ error: "Mode admin tidak aktif atau permintaan tidak valid." }, { status: 401 });
  }

  const body = await readJson(request);
  if (!body || typeof body.path !== "string" || !VIDEO_PATH_PATTERN.test(body.path)) {
    return NextResponse.json({ error: "Lokasi video tidak valid." }, { status: 400 });
  }

  const supabase = createAdminSupabaseClient();
  const r2 = getR2Config();
  if (!supabase || !r2) {
    return NextResponse.json({ error: "Konfigurasi server belum lengkap." }, { status: 503 });
  }

  const imageUrl = r2PublicUrl(r2, body.path);
  const { data: existingMemory, error: findError } = await supabase
    .from("memories")
    .select("id")
    .eq("image_url", imageUrl)
    .maybeSingle();

  if (findError) {
    return NextResponse.json({ error: `Data video gagal diperiksa: ${findError.message}` }, { status: 500 });
  }
  if (existingMemory) {
    return NextResponse.json({ error: "Video sudah tersimpan di album dan tidak dapat dibersihkan melalui endpoint unggah." }, { status: 409 });
  }

  try {
    await deleteR2Object(r2, body.path);
  } catch (error) {
    return NextResponse.json(
      { error: `File video gagal dibersihkan: ${error instanceof Error ? error.message : "penyimpanan tidak menjawab"}` },
      { status: 500 },
    );
  }
  return NextResponse.json({ deleted: true });
}
