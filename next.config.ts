import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  env: {
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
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
