import "server-only";

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { NextRequest, NextResponse } from "next/server";

// Chat beneran khusus Hapis & Uci. Kode menentukan peran, jadi pengirim
// tidak bisa dipalsukan dari browser. Hapis memakai kode barunya sendiri
// (HAPIS_CHAT_CODE); Uci tetap memakai kode yang biasanya ia pakai
// (ADMIN_ACCESS_CODE), kecuali UCI_CHAT_CODE diisi khusus untuknya.
// Sesi chat TIDAK memberi hak admin/upload.

export type ChatRole = "hapis" | "uci";

export const CHAT_COOKIE = "uci_chat_session";
export const CHAT_SESSION_SECONDS = 60 * 60 * 24 * 30;

export function getChatCodes(): Record<ChatRole, string> | null {
  const hapis = process.env.HAPIS_CHAT_CODE;
  const uci = process.env.UCI_CHAT_CODE || process.env.ADMIN_ACCESS_CODE;
  if (!hapis || hapis.length < 8 || !uci || uci.length < 8) return null;
  return { hapis, uci };
}

export function roleForCode(submitted: string): ChatRole | null {
  const codes = getChatCodes();
  if (!codes || submitted.length > 256) return null;
  const digest = createHash("sha256").update(submitted).digest();
  let matched: ChatRole | null = null;
  // Uci dicek dulu, Hapis terakhir: kalau kode Hapis kebetulan sama dengan
  // kode biasanya Uci, yang masuk dianggap Hapis.
  (["uci", "hapis"] as ChatRole[]).forEach((role) => {
    const expected = createHash("sha256").update(codes[role]).digest();
    if (timingSafeEqual(digest, expected)) matched = role;
  });
  return matched;
}

function sign(role: ChatRole, expiration: string, code: string) {
  return createHmac("sha256", code)
    .update(`uci-chat:${role}:${expiration}`)
    .digest();
}

export function createChatSession(role: ChatRole) {
  const codes = getChatCodes();
  if (!codes) return null;
  const expiration = String(
    Math.floor(Date.now() / 1000) + CHAT_SESSION_SECONDS,
  );
  const signature = sign(role, expiration, codes[role]).toString("base64url");
  return `${role}.${expiration}.${signature}`;
}

export function chatRoleFromRequest(request: NextRequest): ChatRole | null {
  const codes = getChatCodes();
  const token = request.cookies.get(CHAT_COOKIE)?.value;
  if (!codes || !token) return null;
  const [role, expiration, encodedSignature, ...extra] = token.split(".");
  if (
    extra.length ||
    (role !== "hapis" && role !== "uci") ||
    !expiration ||
    !/^\d+$/.test(expiration) ||
    Number(expiration) <= Math.floor(Date.now() / 1000) ||
    Number(expiration) > Math.floor(Date.now() / 1000) + CHAT_SESSION_SECONDS + 60
  ) {
    return null;
  }
  const signature = Buffer.from(encodedSignature ?? "", "base64url");
  const expected = sign(role, expiration, codes[role]);
  return signature.length === expected.length &&
    timingSafeEqual(signature, expected)
    ? role
    : null;
}

export function setChatCookie(
  response: NextResponse,
  value: string,
  maxAge: number,
) {
  response.cookies.set(CHAT_COOKIE, value, {
    httpOnly: true,
    maxAge,
    path: "/api/chat-live",
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
  });
}

export function createChatSupabaseClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
  });
}
