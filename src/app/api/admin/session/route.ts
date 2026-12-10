import { timingSafeEqual, createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import {
  ADMIN_SESSION_SECONDS,
  createAdminSession,
  getAdminConfiguration,
  hasSameOrigin,
  isValidAdminSession,
  setAdminCookie,
} from "@/lib/admin-server";

export async function GET(request: NextRequest) {
  return NextResponse.json(
    { authorized: isValidAdminSession(request) },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: NextRequest) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  }

  const config = getAdminConfiguration();
  if (!config) {
    return NextResponse.json(
      { error: "Mode admin belum dikonfigurasi di environment server." },
      { status: 503 },
    );
  }

  let submittedCode: unknown;
  try {
    submittedCode = (await request.json()).code;
  } catch {
    return NextResponse.json({ error: "Format permintaan tidak valid." }, { status: 400 });
  }

  if (typeof submittedCode !== "string" || submittedCode.length > 256) {
    return NextResponse.json({ error: "Kode admin salah." }, { status: 401 });
  }

  const matches = timingSafeEqual(
    createHash("sha256").update(submittedCode).digest(),
    createHash("sha256").update(config.code).digest(),
  );

  if (!matches) {
    return NextResponse.json({ error: "Kode admin salah." }, { status: 401 });
  }

  const response = NextResponse.json({ authorized: true });
  setAdminCookie(response, createAdminSession(config.code), ADMIN_SESSION_SECONDS);
  return response;
}

export async function DELETE(request: NextRequest) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  }

  const response = NextResponse.json({ authorized: false });
  setAdminCookie(response, "", 0);
  return response;
}
