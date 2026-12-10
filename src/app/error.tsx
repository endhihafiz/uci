"use client";

import { useEffect } from "react";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Page rendering failed:", error);
  }, [error]);

  return (
    <section className="login-wrap">
      <div className="login-card">
        <span className="eyebrow">Ada yang terselip</span>
        <h1>Halaman ini terselip entah ke mana.</h1>
        <p>Maaf, halaman ini tidak bisa ditampilkan. Coba buka lagi, ya.</p>
        <button className="primary-button" onClick={reset} type="button">Coba lagi</button>
      </div>
    </section>
  );
}
