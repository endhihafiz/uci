import { randomUUID } from "node:crypto";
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

export async function POST(request: NextRequest) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  }
  if (!isValidAdminSession(request)) {
    return NextResponse.json({ error: "Mode admin tidak aktif." }, { status: 401 });
  }

  let body: { contentType?: unknown; size?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Format permintaan tidak valid." }, { status: 400 });
  }

  if (
    typeof body.contentType !== "string" ||
    !Object.hasOwn(VIDEO_TYPES, body.contentType) ||
    typeof body.size !== "number" ||
    !Number.isInteger(body.size) ||
    body.size < 1 ||
    body.size > MAX_VIDEO_BYTES
  ) {
    return NextResponse.json(
      { error: "Format video tidak didukung atau ukurannya melebihi 50 MB." },
      { status: 400 },
    );
  }

  const supabase = createAdminSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ error: "Konfigurasi Supabase server belum lengkap." }, { status: 503 });
  }

  const path = `${new Date().getUTCFullYear()}/${randomUUID()}.${VIDEO_TYPES[body.contentType]}`;
  const { data, error } = await supabase.storage
    .from("memory-videos")
    .createSignedUploadUrl(path);

  if (error) {
    return NextResponse.json({ error: `Upload video tidak dapat disiapkan: ${error.message}` }, { status: 500 });
  }

  return NextResponse.json({ path, token: data.token });
}
