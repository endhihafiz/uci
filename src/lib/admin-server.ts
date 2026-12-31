import "server-only";

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { NextRequest, NextResponse } from "next/server";

export const ADMIN_COOKIE = "uci_admin_session";
// 400 hari = batas maksimum umur cookie di Chrome. Dipadukan dengan
// perpanjangan geser (sliding renewal) di bawah, sesi yang aktif dipakai
// praktis tidak pernah kedaluwarsa.
export const ADMIN_SESSION_SECONDS = 60 * 60 * 24 * 400;
const SESSION_RENEW_AFTER_SECONDS = 60 * 60 * 24;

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

// Satu pintu masuk untuk berdua, sama-sama admin: kode biasanya
// (ADMIN_ACCESS_CODE) masuk sebagai Uci, kode baru Hapis
// (HAPIS_CHAT_CODE) masuk sebagai Hapis. Identitas dari sesi ini yang
// menentukan atribusi unggahan galeri dan pengirim chat beneran.
export type Identity = "hapis" | "uci";

export function getIdentityCodes(): Record<Identity, string | null> {
  const uci = process.env.ADMIN_ACCESS_CODE;
  const hapis = process.env.HAPIS_CHAT_CODE;
  return {
    uci: uci && uci.length >= 8 ? uci : null,
    hapis: hapis && hapis.length >= 8 ? hapis : null,
  };
}

export function identityForCode(submitted: string): Identity | null {
  if (submitted.length > 256) return null;
  const codes = getIdentityCodes();
  const digest = createHash("sha256").update(submitted).digest();
  let matched: Identity | null = null;
  // Uci dicek dulu, Hapis terakhir: kalau kedua kode kebetulan sama,
  // yang masuk dianggap Hapis. Buat kode Hapis yang benar-benar beda.
  (["uci", "hapis"] as Identity[]).forEach((identity) => {
    const code = codes[identity];
    if (!code) return;
    const expected = createHash("sha256").update(code).digest();
    if (timingSafeEqual(digest, expected)) matched = identity;
  });
  return matched;
}

function signSession(identity: Identity, expiration: string, code: string) {
  return createHmac("sha256", code)
    .update(`uci-admin:${identity}:${expiration}`)
    .digest();
}

export function createAdminSession(identity: Identity) {
  const code = getIdentityCodes()[identity];
  if (!code) return null;
  const expiration = String(Math.floor(Date.now() / 1000) + ADMIN_SESSION_SECONDS);
  const signature = signSession(identity, expiration, code).toString("base64url");
  return `${identity}.${expiration}.${signature}`;
}

// Sesi lama (tanpa identitas) sengaja tidak lagi diterima: keduanya
// masuk sekali lagi lewat pintu yang sama supaya identitasnya jelas.
export function identityFromRequest(request: NextRequest): Identity | null {
  const codes = getIdentityCodes();
  const token = request.cookies.get(ADMIN_COOKIE)?.value;
  if (!token) return null;

  const [identity, expiration, encodedSignature, ...extra] = token.split(".");
  if (
    extra.length ||
    (identity !== "hapis" && identity !== "uci") ||
    !expiration ||
    !/^\d+$/.test(expiration) ||
    Number(expiration) <= Math.floor(Date.now() / 1000) ||
    Number(expiration) > Math.floor(Date.now() / 1000) + ADMIN_SESSION_SECONDS + 60
  ) {
    return null;
  }
  const code = codes[identity];
  if (!code) return null;
  const signature = Buffer.from(encodedSignature ?? "", "base64url");
  const expected = signSession(identity, expiration, code);
  return signature.length === expected.length &&
    timingSafeEqual(signature, expected)
    ? identity
    : null;
}

export function isValidAdminSession(request: NextRequest) {
  return identityFromRequest(request) !== null;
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

// Perpanjangan geser: sesi valid yang umurnya sudah lewat sehari
// diterbitkan ulang dengan masa berlaku 400 hari penuh, jadi selama
// situsnya rutin dibuka tidak perlu login ulang. Keluar (logout) tetap
// menghapus cookie seketika; mengganti kode juga tetap membatalkan sesi
// lama karena tanda tangannya memakai kode itu.
export function renewAdminSessionIfNeeded(
  request: NextRequest,
  response: NextResponse,
) {
  const identity = identityFromRequest(request);
  if (!identity) return;
  const expiration = Number(
    request.cookies.get(ADMIN_COOKIE)?.value.split(".")[1],
  );
  const remaining = expiration - Math.floor(Date.now() / 1000);
  if (remaining > ADMIN_SESSION_SECONDS - SESSION_RENEW_AFTER_SECONDS) return;
  const session = createAdminSession(identity);
  if (session) setAdminCookie(response, session, ADMIN_SESSION_SECONDS);
}

export function setAdminCookie(response: NextResponse, value: string, maxAge: number) {
  response.cookies.set(ADMIN_COOKIE, value, {
    httpOnly: true,
    maxAge,
    path: "/api",
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
  });
}
