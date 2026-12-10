import type { Metadata } from "next";
import { Toaster } from "sonner";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Our Little World",
    template: "%s · Our Little World",
  },
  description: "Foto-foto kecil penuh cerita dari dunia Roblox kami.",
  icons: { icon: "/icon.svg" },
  openGraph: {
    title: "Our Little World",
    description: "Foto-foto kecil penuh cerita dari dunia Roblox kami.",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="id">
      <body>
        <main className="site-main">{children}</main>
        <Toaster theme="dark" position="bottom-right" richColors />
        <footer className="site-footer">
          <span>
            Uciii <span aria-hidden="true">✦</span> Hapiss
          </span>
          <span>GG, sampai ketemu di permabaran berikutnya</span>
        </footer>
      </body>
    </html>
  );
}
