import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { hasSameOrigin, isValidAdminSession } from "@/lib/admin-server";
import {
  createR2PresignedPutUrl,
  getR2Config,
  r2PublicUrl,
} from "@/lib/r2-server";

// Presigned URL unggahan video admin ke Cloudflare R2. Tipe dan ukuran
// divalidasi di sini dan ikut ditandatangani.

const MAX_VIDEO_BYTES = 500 * 1024 * 1024;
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

  let body: { contentType?: unknown; size?: unknown; posterForPath?: unknown; playbackForPath?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Format permintaan tidak valid." }, { status: 400 });
  }

  // Poster thumbnail WebP untuk video yang baru saja diunggah: path-nya
  // diturunkan dari path video agar keduanya selalu berpasangan.
  if (typeof body.posterForPath === "string") {
    const match = body.posterForPath.match(
      /^memory-videos\/(\d{4})\/([0-9a-f-]{36})\.(?:mp4|mov|webm)$/i,
    );
    if (
      !match ||
      body.contentType !== "image/webp" ||
      typeof body.size !== "number" ||
      !Number.isInteger(body.size) ||
      body.size < 1 ||
      body.size > 2 * 1024 * 1024
    ) {
      return NextResponse.json({ error: "Data poster video tidak valid." }, { status: 400 });
    }
    const config = getR2Config();
    if (!config) {
      return NextResponse.json({ error: "Penyimpanan video belum terhubung." }, { status: 503 });
    }
    const posterPath = `memory-videos/${match[1]}/poster/${match[2]}.webp`;
    return NextResponse.json({
      path: posterPath,
      uploadUrl: createR2PresignedPutUrl(config, posterPath, body.contentType, body.size),
      imageUrl: r2PublicUrl(config, posterPath),
    });
  }

  // Varian putar ringan (hasil transcode di browser admin): path-nya
  // diturunkan dari path video asli, tanpa kolom database baru.
  // memory-videos/<tahun>/playback/<uuid>.webm|mp4
  if (typeof body.playbackForPath === "string") {
    const match = body.playbackForPath.match(
      /^memory-videos\/(\d{4})\/([0-9a-f-]{36})\.(?:mp4|mov|webm)$/i,
    );
    const ext = body.contentType === "video/mp4" ? "mp4"
      : body.contentType === "video/webm" ? "webm" : null;
    if (
      !match || !ext ||
      typeof body.size !== "number" ||
      !Number.isInteger(body.size) ||
      body.size < 1 ||
      body.size > MAX_VIDEO_BYTES
    ) {
      return NextResponse.json({ error: "Data varian putar video tidak valid." }, { status: 400 });
    }
    const config = getR2Config();
    if (!config) {
      return NextResponse.json({ error: "Penyimpanan video belum terhubung." }, { status: 503 });
    }
    const playbackPath = `memory-videos/${match[1]}/playback/${match[2]}.${ext}`;
    return NextResponse.json({
      path: playbackPath,
      uploadUrl: createR2PresignedPutUrl(config, playbackPath, ext === "mp4" ? "video/mp4" : "video/webm", body.size, 1800),
      imageUrl: r2PublicUrl(config, playbackPath),
    });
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
      { error: "Format video tidak didukung atau ukurannya melebihi 500 MB." },
      { status: 400 },
    );
  }

  const config = getR2Config();
  if (!config) {
    return NextResponse.json(
      { error: "Penyimpanan video belum terhubung." },
      { status: 503 },
    );
  }

  const path = `memory-videos/${new Date().getUTCFullYear()}/${randomUUID()}.${VIDEO_TYPES[body.contentType]}`;
  const uploadUrl = createR2PresignedPutUrl(
    config,
    path,
    body.contentType,
    body.size,
    3600,
  );

  return NextResponse.json({
    path,
    uploadUrl,
    imageUrl: r2PublicUrl(config, path),
  });
}
