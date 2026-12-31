import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { hasSameOrigin } from "@/lib/admin-server";
import { chatRoleFromRequest } from "@/lib/chat-server";
import {
  createR2PresignedPutUrl,
  getR2Config,
  r2PublicUrl,
} from "@/lib/r2-server";

// Presigned URL unggahan foto/video chat beneran. Izinnya dari sesi
// peran chat (Hapis/Uci), bukan mode admin galeri. File masuk bucket
// yang sama di bawah awalan chat/, tipe dan ukuran ikut ditandatangani.

const PHOTO_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/gif": "gif",
};
const VIDEO_TYPES: Record<string, string> = {
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
};
const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;

export async function POST(request: NextRequest) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  }
  if (!chatRoleFromRequest(request)) {
    return NextResponse.json({ error: "Masuk dulu pakai kodenya yaa." }, { status: 401 });
  }
  let body: { contentType?: unknown; size?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Format permintaan tidak valid." }, { status: 400 });
  }
  const contentType = typeof body.contentType === "string" ? body.contentType : "";
  const isPhoto = Object.hasOwn(PHOTO_TYPES, contentType);
  const isVideo = Object.hasOwn(VIDEO_TYPES, contentType);
  const maxBytes = isPhoto ? MAX_PHOTO_BYTES : MAX_VIDEO_BYTES;
  if (
    (!isPhoto && !isVideo) ||
    typeof body.size !== "number" ||
    !Number.isInteger(body.size) ||
    body.size < 1 ||
    body.size > maxBytes
  ) {
    return NextResponse.json(
      {
        error: isVideo
          ? "Videonya kegedean, maks. 100 MB yaa."
          : "Formatnya tidak didukung atau fotonya melebihi 10 MB.",
      },
      { status: 400 },
    );
  }
  const config = getR2Config();
  if (!config) {
    return NextResponse.json(
      { error: "Penyimpanan media belum terhubung." },
      { status: 503 },
    );
  }
  const extension = isPhoto ? PHOTO_TYPES[contentType] : VIDEO_TYPES[contentType];
  const path = `chat/${new Date().getUTCFullYear()}/${randomUUID()}.${extension}`;
  return NextResponse.json({
    path,
    mediaKind: isPhoto ? "foto" : "video",
    mediaUrl: r2PublicUrl(config, path),
    uploadUrl: createR2PresignedPutUrl(
      config,
      path,
      contentType,
      body.size,
      3600,
    ),
  });
}
