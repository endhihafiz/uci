import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  env: {
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=()",
          },
          {
            // CSP sengaja longgar pada script/style agar tidak merusak
            // Next.js, tapi mengunci framing, base URI, dan objek.
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
              "style-src 'self' 'unsafe-inline'",
              "img-src 'self' data: blob: https://media.hapis.app https://*.r2.dev https://*.supabase.co https://*.roblox.com https://*.rbxcdn.com",
              "media-src 'self' blob: https://media.hapis.app https://*.r2.dev https://*.supabase.co",
              "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://media.hapis.app https://*.r2.dev https://*.r2.cloudflarestorage.com",
              "font-src 'self' data:",
              "frame-ancestors 'none'",
              "base-uri 'self'",
              "object-src 'none'",
              "form-action 'self'",
            ].join("; "),
          },
        ],
      },
    ];
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**.supabase.co",
        pathname: "/storage/v1/object/public/memories/**",
      },
      {
        // Foto baru tinggal di Cloudflare R2 (alamat publik r2.dev).
        protocol: "https",
        hostname: "**.r2.dev",
        pathname: "/memories/**",
      },
      {
        // Poster thumbnail video di R2.
        protocol: "https",
        hostname: "**.r2.dev",
        pathname: "/memory-videos/**",
      },
      {
        // Domain sendiri untuk bucket R2 yang sama.
        protocol: "https",
        hostname: "media.hapis.app",
        pathname: "/memories/**",
      },
      {
        protocol: "https",
        hostname: "media.hapis.app",
        pathname: "/memory-videos/**",
      },
    ],
  },
};

export default nextConfig;
