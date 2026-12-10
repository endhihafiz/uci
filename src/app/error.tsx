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
        <span className="eyebrow">A small hiccup</span>
        <h1>We lost our place.</h1>
        <p>The page could not be displayed. Try again, and if it keeps happening, check the app logs.</p>
        <button className="primary-button" onClick={reset} type="button">Try again</button>
      </div>
    </section>
  );
}
