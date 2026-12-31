import { NextResponse, type NextRequest } from "next/server";
import {
  ADMIN_COOKIE,
  ADMIN_SESSION_SECONDS,
  createAdminSession,
  getAdminConfiguration,
  hasSameOrigin,
  identityForCode,
  identityFromRequest,
  renewAdminSessionIfNeeded,
  setAdminCookie,
} from "@/lib/admin-server";

export async function GET(request: NextRequest) {
  const identity = identityFromRequest(request);
  const response = NextResponse.json(
    { authorized: identity !== null, identity },
    { headers: { "Cache-Control": "no-store" } },
  );
  renewAdminSessionIfNeeded(request, response);
  return response;
}

// Pembatas tebakan kode admin per IP. In-memory: di serverless tiap
// instance punya hitungannya sendiri, jadi ini memperlambat tebakan,
// bukan pengunci mutlak. Kode admin tetap harus panjang dan acak.
const MAX_FAILED_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000;
const failedAttempts = new Map<string, { count: number; firstAt: number }>();

function clientIp(request: NextRequest): string {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown"
  );
}

function retryAfterSeconds(ip: string): number {
  const entry = failedAttempts.get(ip);
  if (!entry) return 0;
  if (Date.now() - entry.firstAt > WINDOW_MS) {
    failedAttempts.delete(ip);
    return 0;
  }
  if (entry.count < MAX_FAILED_ATTEMPTS) return 0;
  return Math.ceil((entry.firstAt + WINDOW_MS - Date.now()) / 1000);
}

function recordFailure(ip: string) {
  const now = Date.now();
  const entry = failedAttempts.get(ip);
  if (!entry || now - entry.firstAt > WINDOW_MS) {
    failedAttempts.set(ip, { count: 1, firstAt: now });
  } else {
    entry.count += 1;
  }
  if (failedAttempts.size > 1000) {
    for (const [key, value] of failedAttempts) {
      if (now - value.firstAt > WINDOW_MS) failedAttempts.delete(key);
    }
  }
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

  const ip = clientIp(request);
  const retryAfter = retryAfterSeconds(ip);
  if (retryAfter > 0) {
    return NextResponse.json(
      { error: "Terlalu banyak percobaan. Coba lagi nanti." },
      { status: 429, headers: { "Retry-After": String(retryAfter) } },
    );
  }

  let submittedCode: unknown;
  try {
    submittedCode = (await request.json()).code;
  } catch {
    return NextResponse.json({ error: "Format permintaan tidak valid." }, { status: 400 });
  }

  // Satu pintu: kode biasanya masuk sebagai Uci, kode baru sebagai
  // Hapis, dua-duanya admin.
  const identity =
    typeof submittedCode === "string" ? identityForCode(submittedCode) : null;
  const session = identity ? createAdminSession(identity) : null;
  if (!identity || !session) {
    recordFailure(ip);
    return NextResponse.json({ error: "Kode admin salah." }, { status: 401 });
  }

  failedAttempts.delete(ip);

  const response = NextResponse.json({ authorized: true, identity });
  setAdminCookie(response, session, ADMIN_SESSION_SECONDS);
  return response;
}

export async function DELETE(request: NextRequest) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  }

  const response = NextResponse.json({ authorized: false, identity: null });
  setAdminCookie(response, "", 0);
  // Bersihkan juga cookie sesi lama (path /api/admin dan cookie chat
  // terpisah yang sudah tidak dipakai) supaya keluar benar-benar keluar.
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  response.headers.append(
    "Set-Cookie",
    `${ADMIN_COOKIE}=; Path=/api/admin; Max-Age=0; HttpOnly; SameSite=Strict${secure}`,
  );
  response.headers.append(
    "Set-Cookie",
    `uci_chat_session=; Path=/api/chat-live; Max-Age=0; HttpOnly; SameSite=Strict${secure}`,
  );
  return response;
}
