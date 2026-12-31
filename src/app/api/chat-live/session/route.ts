import { NextResponse, type NextRequest } from "next/server";
import { hasSameOrigin } from "@/lib/admin-server";
import {
  CHAT_SESSION_SECONDS,
  chatRoleFromRequest,
  createChatSession,
  getChatCodes,
  roleForCode,
  setChatCookie,
} from "@/lib/chat-server";

// Masuk chat beneran dengan kode Hapis atau kode Uci. Kode menentukan
// peran; sesi ini tidak memberi hak admin sama sekali.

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

export async function GET(request: NextRequest) {
  return NextResponse.json(
    { configured: Boolean(getChatCodes()), role: chatRoleFromRequest(request) },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: NextRequest) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  }
  if (!getChatCodes()) {
    return NextResponse.json(
      { error: "Chat beneran belum diaktifkan." },
      { status: 503 },
    );
  }
  const ip = clientIp(request);
  const retryAfter = retryAfterSeconds(ip);
  if (retryAfter > 0) {
    return NextResponse.json(
      { error: "Terlalu banyak percobaan. Coba lagi nanti yaa." },
      { status: 429, headers: { "Retry-After": String(retryAfter) } },
    );
  }
  let submittedCode: unknown;
  try {
    submittedCode = (await request.json()).code;
  } catch {
    return NextResponse.json({ error: "Format permintaan tidak valid." }, { status: 400 });
  }
  const role = typeof submittedCode === "string" ? roleForCode(submittedCode) : null;
  if (!role) {
    recordFailure(ip);
    return NextResponse.json({ error: "Kodenya salah." }, { status: 401 });
  }
  failedAttempts.delete(ip);
  const session = createChatSession(role);
  if (!session) {
    return NextResponse.json(
      { error: "Chat beneran belum diaktifkan." },
      { status: 503 },
    );
  }
  const response = NextResponse.json({ role });
  setChatCookie(response, session, CHAT_SESSION_SECONDS);
  return response;
}

export async function DELETE(request: NextRequest) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  }
  const response = NextResponse.json({ role: null });
  setChatCookie(response, "", 0);
  return response;
}
