import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { NextRequest, NextResponse } from "next/server";

export const ADMIN_COOKIE = "uci_admin_session";
export const ADMIN_SESSION_SECONDS = 60 * 60 * 24 * 7;

export function getAdminConfiguration() {
  const code = process.env.ADMIN_ACCESS_CODE;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!code || code.length < 8 || !url || !serviceKey) return null;
  return { code, url, serviceKey };
}

export function createAdminSupabaseClient() {
  const config = getAdminConfiguration();
  if (!config) return null;

  return createClient(config.url, config.serviceKey, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
  });
}

function signSession(expiration: string, code: string) {
  return createHmac("sha256", code).update(`uci-admin:${expiration}`).digest();
}

export function createAdminSession(code: string) {
  const expiration = String(Math.floor(Date.now() / 1000) + ADMIN_SESSION_SECONDS);
  const signature = signSession(expiration, code).toString("base64url");
  return `${expiration}.${signature}`;
}

export function isValidAdminSession(request: NextRequest) {
  const config = getAdminConfiguration();
  const token = request.cookies.get(ADMIN_COOKIE)?.value;
  if (!config || !token) return false;

  const [expiration, encodedSignature, ...extra] = token.split(".");
  if (
    extra.length ||
    !expiration ||
    !/^\d+$/.test(expiration) ||
    Number(expiration) <= Math.floor(Date.now() / 1000) ||
    Number(expiration) > Math.floor(Date.now() / 1000) + ADMIN_SESSION_SECONDS + 60
  ) {
    return false;
  }

  const signature = Buffer.from(encodedSignature ?? "", "base64url");
  const expected = signSession(expiration, config.code);
  return signature.length === expected.length && timingSafeEqual(signature, expected);
}

export function hasSameOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin) return false;

  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

export function setAdminCookie(response: NextResponse, value: string, maxAge: number) {
  response.cookies.set(ADMIN_COOKIE, value, {
    httpOnly: true,
    maxAge,
    path: "/api/admin",
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
  });
}
