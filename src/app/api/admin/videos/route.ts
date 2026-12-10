import { NextResponse, type NextRequest } from "next/server";
import {
  createAdminSupabaseClient,
  hasSameOrigin,
  isValidAdminSession,
} from "@/lib/admin-server";

const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
const VIDEO_TYPES: Record<string, string> = {
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
};
const VIDEO_PATH_PATTERN = /^\d{4}\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(mp4|mov|webm)$/i;

const UPLOADER_NAMES = new Set(["Hapis", "Uci"]);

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
    return await request.json() as { path?: unknown; title?: unknown; uploader?: unknown; category?: unknown };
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
  const projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!supabase || !projectUrl) {
    return NextResponse.json({ error: "Konfigurasi Supabase server belum lengkap." }, { status: 503 });
  }

  const separator = body.path.lastIndexOf("/");
  const folder = body.path.slice(0, separator);
  const filename = body.path.slice(separator + 1);
  const { data: objects, error: listError } = await supabase.storage
    .from("memory-videos")
    .list(folder, { search: filename, limit: 10 });

  if (listError) {
    return NextResponse.json({ error: `File video gagal diperiksa: ${listError.message}` }, { status: 500 });
  }

  const object = objects?.find((item) => item.name === filename);
  const metadata = object?.metadata as { mimetype?: unknown; size?: unknown } | null;
  const contentType = typeof metadata?.mimetype === "string" ? metadata.mimetype : "";
  const expectedExtension = VIDEO_TYPES[contentType];
  if (
    !object ||
    !expectedExtension ||
    !filename.toLowerCase().endsWith(`.${expectedExtension}`) ||
    typeof metadata?.size !== "number" ||
    metadata.size < 1 ||
    metadata.size > MAX_VIDEO_BYTES
  ) {
    return NextResponse.json(
      { error: "File belum terunggah dengan lengkap, formatnya tidak didukung, atau ukurannya melebihi 50 MB." },
      { status: 400 },
    );
  }

  const uploader =
    typeof body.uploader === "string" && UPLOADER_NAMES.has(body.uploader)
      ? body.uploader
      : null;

  const category = sanitizeCategory(body.category);
  const imageUrl = supabase.storage.from("memory-videos").getPublicUrl(body.path).data.publicUrl;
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
    if (uploader) {
      insertAttempts.push({
        ...baseFields,
        category: attemptCategory,
        uploader,
      });
    }
    insertAttempts.push({ ...baseFields, category: attemptCategory });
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
    const { error: cleanupError } = await supabase.storage.from("memory-videos").remove([body.path]);
    return NextResponse.json(
      {
        error: `Data video gagal disimpan: ${insertError.message}`,
        warning: cleanupError ? `File Storage juga gagal dibersihkan: ${cleanupError.message}` : null,
      },
      { status: 500 },
    );
  }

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
  if (!supabase) {
    return NextResponse.json({ error: "Konfigurasi Supabase server belum lengkap." }, { status: 503 });
  }

  const imageUrl = supabase.storage.from("memory-videos").getPublicUrl(body.path).data.publicUrl;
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

  const { error } = await supabase.storage.from("memory-videos").remove([body.path]);
  if (error) {
    return NextResponse.json({ error: `File video gagal dibersihkan: ${error.message}` }, { status: 500 });
  }
  return NextResponse.json({ deleted: true });
}
