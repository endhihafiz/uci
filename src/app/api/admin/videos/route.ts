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

async function readJson(request: NextRequest) {
  try {
    return await request.json() as { path?: unknown; title?: unknown; uploader?: unknown };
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

  const imageUrl = supabase.storage.from("memory-videos").getPublicUrl(body.path).data.publicUrl;
  const baseInsert = {
    title: body.title.trim(),
    description: "",
    image_url: imageUrl,
    media_type: "video",
    category: "Hangout",
    is_favorite: false,
  };

  let insertResult = uploader
    ? await supabase
        .from("memories")
        .insert({ ...baseInsert, uploader })
        .select("*")
        .single()
    : await supabase
        .from("memories")
        .insert(baseInsert)
        .select("*")
        .single();

  // Kolom uploader mungkin belum ditambahkan di database; simpan tanpa atribusi
  // daripada menggagalkan unggahan video.
  if (
    insertResult.error &&
    uploader &&
    (insertResult.error.code === "PGRST204" ||
      insertResult.error.code === "42703" ||
      /uploader/i.test(insertResult.error.message ?? ""))
  ) {
    insertResult = await supabase
      .from("memories")
      .insert(baseInsert)
      .select("*")
      .single();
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
