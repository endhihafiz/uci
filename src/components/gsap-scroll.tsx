"use client";

import { useEffect } from "react";

// Animasi scroll GSAP untuk buku galeri: sampul berparallax, kartu
// polaroid menempel satu-satu saat masuk layar, judul bulan hurufnya
// menari, stiker melayang mengikuti guliran, dan pita progres di atas.
//
// GSAP dimuat sebagai dependensi npm yang dibundle bersama situs
// (bukan CDN luar), jadi tidak ada permintaan jaringan tambahan dan
// CSP tidak perlu dilonggarkan. Pemuatan dinamis membuat bundel awal
// tetap ringan; bila GSAP gagal dimuat, halaman kembali ke kemunculan
// kartu bawaan IntersectionObserver dan semua konten tetap terbaca.
// Lenis sengaja tidak dipakai: scroll sentuh di HP dibiarkan native
// agar lightbox/modal tidak terganggu, kehalusan didapat dari scrub
// ScrollTrigger yang diberi jeda (scrub: 0.6).

type GsapBundle = {
  gsap: typeof import("gsap").gsap;
  ScrollTrigger: typeof import("gsap/ScrollTrigger").ScrollTrigger;
  SplitText: typeof import("gsap/SplitText").SplitText;
};

let bundlePromise: Promise<GsapBundle> | null = null;

function loadGsap(): Promise<GsapBundle> {
  if (!bundlePromise) {
    bundlePromise = Promise.all([
      import("gsap"),
      import("gsap/ScrollTrigger"),
      import("gsap/SplitText"),
    ]).then(([core, scrollTrigger, splitText]) => {
      core.gsap.registerPlugin(scrollTrigger.ScrollTrigger, splitText.SplitText);
      return {
        gsap: core.gsap,
        ScrollTrigger: scrollTrigger.ScrollTrigger,
        SplitText: splitText.SplitText,
      };
    });
  }
  return bundlePromise;
}

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// Cadangan bila GSAP tidak termuat: kemunculan kartu cara lama.
function armFallbackReveal(): () => void {
  if (!("IntersectionObserver" in window)) return () => undefined;
  document.documentElement.classList.add("motion-ready");
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-revealed");
          observer.unobserve(entry.target);
        }
      }
    },
    { rootMargin: "0px 0px -6% 0px", threshold: 0.12 },
  );
  document
    .querySelectorAll<HTMLElement>(".reveal:not(.is-revealed)")
    .forEach((element) => observer.observe(element));
  return () => {
    observer.disconnect();
    document.documentElement.classList.remove("motion-ready");
  };
}

// Efek yang tidak bergantung data: sampul, marquee, stiker, progres,
// latar, dan footer. Dipasang sekali saat halaman dibuka.
export function GsapCoverFx() {
  useEffect(() => {
    if (prefersReducedMotion()) return;
    let cancelled = false;
    let cleanup: (() => void) | undefined;

    loadGsap()
      .then(({ gsap, ScrollTrigger }) => {
        if (cancelled) return;
        const ctx = gsap.context(() => {
          // --- Sambutan sampul: kata judul melompat masuk, polaroid
          // berayun menempel, avatar dan stiker bermunculan. ---
          const intro = gsap.timeline({
            defaults: { ease: "back.out(1.7)" },
          });
          intro
            .from(".scramble-word", {
              y: 34,
              opacity: 0,
              rotation: -3,
              duration: 0.7,
              stagger: 0.09,
              clearProps: "transform,opacity",
            })
            .from(
              ".cover-subtitle, .cover-actions",
              {
                y: 22,
                opacity: 0,
                duration: 0.55,
                stagger: 0.12,
                ease: "power3.out",
                clearProps: "transform,opacity",
              },
              "-=0.35",
            )
            .from(
              ".cover-polaroid-wrap",
              {
                y: 64,
                opacity: 0,
                rotation: 5,
                duration: 0.85,
                ease: "back.out(1.4)",
                clearProps: "opacity",
              },
              "-=0.45",
            )
            .from(
              ".cover-avatar",
              {
                y: 34,
                opacity: 0,
                scale: 0.7,
                duration: 0.55,
                stagger: 0.14,
                clearProps: "opacity,scale",
              },
              "-=0.4",
            )
            .from(
              ".cover-doodle",
              {
                scale: 0,
                opacity: 0,
                rotation: -40,
                duration: 0.5,
                stagger: 0.07,
                clearProps: "opacity",
              },
              "-=0.45",
            );

          // --- Parallax sampul mengikuti guliran: tiap lapisan
          // bergerak dengan laju berbeda, scrub dihaluskan. ---
          const coverScrub = {
            trigger: ".book-cover",
            start: "top top",
            end: "bottom top",
            scrub: 0.6,
          } as const;
          gsap.to(".book-cover-copy", {
            y: -46,
            opacity: 0.35,
            ease: "none",
            scrollTrigger: coverScrub,
          });
          gsap.to(".cover-polaroid-wrap", {
            y: 54,
            rotation: 1.6,
            ease: "none",
            scrollTrigger: coverScrub,
          });
          gsap.to(".cover-avatar-hapis", {
            y: -64,
            rotation: -3,
            ease: "none",
            scrollTrigger: coverScrub,
          });
          gsap.to(".cover-avatar-uci", {
            y: -102,
            rotation: 3,
            ease: "none",
            scrollTrigger: coverScrub,
          });
          gsap.utils
            .toArray<HTMLElement>(".cover-doodle")
            .forEach((doodle, index) => {
              gsap.to(doodle, {
                y: -70 - index * 34,
                rotation: index % 2 ? 160 : -160,
                ease: "none",
                scrollTrigger: coverScrub,
              });
              // Melayang pelan saat sampul diam.
              gsap.to(doodle, {
                yPercent: index % 2 ? 14 : -14,
                duration: 1.8 + index * 0.3,
                ease: "sine.inOut",
                repeat: -1,
                yoyo: true,
              });
            });

          // --- Marquee pita tulisan berjalan di bawah sampul. ---
          gsap.to(".scroll-marquee-track", {
            xPercent: -50,
            duration: 22,
            ease: "none",
            repeat: -1,
          });
          gsap.fromTo(
            ".scroll-marquee",
            { rotation: -1.6 },
            {
              rotation: 1.2,
              ease: "none",
              scrollTrigger: {
                trigger: ".scroll-marquee",
                start: "top bottom",
                end: "bottom top",
                scrub: 0.6,
              },
            },
          );

          // --- Pita progres membaca buku di tepi atas. ---
          gsap.fromTo(
            ".scroll-progress",
            { scaleX: 0 },
            {
              scaleX: 1,
              ease: "none",
              scrollTrigger: {
                start: 0,
                end: "max",
                scrub: 0.3,
              },
            },
          );

          // --- Latar kertas berganti nuansa lembut per bagian. ---
          gsap
            .timeline({
              scrollTrigger: {
                trigger: ".page-wrap",
                start: "top 70%",
                end: "bottom bottom",
                scrub: 0.8,
              },
            })
            .to("body", { backgroundColor: "#f6e7d2", ease: "none" })
            .to("body", { backgroundColor: "#eef0da", ease: "none" })
            .to("body", { backgroundColor: "#f5edd8", ease: "none" });

          // --- Footer pamit dengan lambaian kecil. ---
          gsap.from(".site-footer > *", {
            y: 26,
            opacity: 0,
            rotation: -1.5,
            duration: 0.6,
            stagger: 0.12,
            ease: "back.out(1.6)",
            clearProps: "transform,opacity",
            scrollTrigger: {
              trigger: ".site-footer",
              start: "top 92%",
              once: true,
            },
          });

          // Tombol tambah kenangan berdenyut lembut mengundang ketuk.
          gsap.to(".add-memory-button", {
            scale: 1.045,
            duration: 1.1,
            ease: "sine.inOut",
            repeat: -1,
            yoyo: true,
          });
        });
        cleanup = () => ctx.revert();
        // Tata letak bisa berubah saat foto sampul tiba.
        ScrollTrigger.refresh();
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, []);

  return <div aria-hidden="true" className="scroll-progress" />;
}

// Efek feed: dipasang setelah data pertama tiba (ready), dan dipindai
// ulang bila jumlah kenangan berubah (mis. habis unggah). Kartu yang
// sudah pernah beranimasi ditandai .gsap-done dan tidak diulang.
export function GsapFeedFx({
  ready,
  feedKey,
}: {
  ready: boolean;
  feedKey: number;
}) {
  useEffect(() => {
    if (!ready || prefersReducedMotion()) return;
    let cancelled = false;
    let cleanup: (() => void) | undefined;

    // Sembunyikan kartu yang belum beranimasi sejak awal agar tidak
    // berkedip tampil lalu melompat; kelas dilepas bila GSAP gagal.
    document.documentElement.classList.add("gsap-armed");

    loadGsap()
      .then(({ gsap, ScrollTrigger, SplitText }) => {
        if (cancelled) return;
        const ctx = gsap.context(() => {
          // Judul bagian: kata-katanya melompat masuk bergiliran.
          gsap.utils
            .toArray<HTMLElement>(
              ".album-heading h2, .catatan-section h2, .tentang-section h2",
            )
            .forEach((heading) => {
              if (heading.dataset.gsapSplit) return;
              heading.dataset.gsapSplit = "1";
              const split = new SplitText(heading, { type: "words" });
              gsap.from(split.words, {
                y: 30,
                opacity: 0,
                rotation: -4,
                duration: 0.6,
                stagger: 0.08,
                ease: "back.out(1.8)",
                clearProps: "transform,opacity",
                scrollTrigger: {
                  trigger: heading,
                  start: "top 88%",
                  once: true,
                },
              });
            });

          // Judul bulan: huruf tulisan tangan menari masuk, garis
          // putus-putusnya memanjang mengikuti.
          gsap.utils
            .toArray<HTMLElement>(".feed-month-title > span")
            .forEach((label) => {
              if (label.dataset.gsapSplit) return;
              label.dataset.gsapSplit = "1";
              const split = new SplitText(label, { type: "chars" });
              gsap.from(split.chars, {
                y: 24,
                opacity: 0,
                rotation: () => gsap.utils.random(-14, 14),
                duration: 0.5,
                stagger: 0.035,
                ease: "back.out(2)",
                clearProps: "transform,opacity",
                scrollTrigger: {
                  trigger: label,
                  start: "top 90%",
                  once: true,
                },
              });
            });

          // Kartu polaroid & catatan tempel: naik, miring, lalu
          // menempel lurus bergiliran seperti ditempel ke buku.
          const fresh = gsap.utils.toArray<HTMLElement>(
            ".reveal:not(.gsap-done)",
          );
          if (fresh.length) {
            ScrollTrigger.batch(fresh, {
              start: "top 94%",
              once: true,
              onEnter: (batch) => {
                batch.forEach((element) => {
                  (element as HTMLElement).style.transition = "none";
                });
                // Rotasi relatif (+=/-=) agar kemiringan polaroid
                // bawaan CSS tetap jadi posisi akhirnya.
                gsap.from(batch, {
                  x: (index: number) => (index % 2 ? 46 : -46),
                  y: 64,
                  opacity: 0,
                  scale: 0.94,
                  rotation: (index: number) =>
                    index % 2 ? "+=5" : "-=5",
                  duration: 0.75,
                  stagger: 0.09,
                  ease: "back.out(1.35)",
                  overwrite: true,
                  clearProps: "transform,opacity",
                  onComplete: () => {
                    batch.forEach((element) => {
                      const el = element as HTMLElement;
                      el.classList.add("gsap-done");
                      el.style.removeProperty("transition");
                    });
                  },
                });
                // Selotipnya ikut berayun saat kartu menempel.
                const tapes = batch
                  .map((element) =>
                    (element as HTMLElement).querySelector(".tape"),
                  )
                  .filter(Boolean);
                if (tapes.length) {
                  gsap.fromTo(
                    tapes,
                    { scaleX: 0.4, opacity: 0.4 },
                    {
                      scaleX: 1,
                      opacity: 1,
                      duration: 0.5,
                      stagger: 0.09,
                      delay: 0.18,
                      ease: "back.out(2.2)",
                      clearProps: "scale,opacity",
                    },
                  );
                }
              },
            });
          }

          // Parallax lembut di dalam foto kartu: gambar bergeser
          // pelan berlawanan arah guliran, terasa berlapis.
          gsap.utils
            .toArray<HTMLElement>(".polaroid-media > img")
            .forEach((img) => {
              if (img.dataset.gsapParallax) return;
              img.dataset.gsapParallax = "1";
              gsap.fromTo(
                img,
                { yPercent: -4, scale: 1.09 },
                {
                  yPercent: 4,
                  scale: 1.09,
                  ease: "none",
                  scrollTrigger: {
                    trigger: img.closest(".polaroid") ?? img,
                    start: "top bottom",
                    end: "bottom top",
                    scrub: 0.6,
                  },
                },
              );
            });
        });
        cleanup = () => ctx.revert();
        ScrollTrigger.refresh();
      })
      .catch(() => {
        if (cancelled) return;
        document.documentElement.classList.remove("gsap-armed");
        cleanup = armFallbackReveal();
      });

    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [ready, feedKey]);

  return null;
}
