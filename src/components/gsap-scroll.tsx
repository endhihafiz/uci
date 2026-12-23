"use client";

import { useEffect, useRef } from "react";

// Animasi scroll GSAP v2 untuk buku galeri: smooth scroll Lenis,
// sampul berparallax berlapis, panggung pinned "Hapis ✿ Uci" dengan
// strip polaroid meluncur horizontal, kartu menempel satu-satu,
// baris stiker bergeser berlawanan arah, dan pita progres di atas.
//
// Kenapa v1 terasa kurang smooth: scroll-nya native tanpa peredam
// dan scrub-nya kecil (0.6), jadi gerakan berhenti persis mengikuti
// jari/roda. Contoh yang disukai Endhito memakai lerp (gerakan
// mengejar posisi scroll dengan jeda halus). v2 meniru rasa itu:
// Lenis menghaluskan roda mouse/trackpad, scrub ScrollTrigger
// diperbesar (1.1) supaya semua efek mengejar dengan lembut,
// termasuk saat scroll sentuh di HP (sentuhan tetap native,
// tidak dilawan Lenis).
//
// GSAP + Lenis dimuat sebagai dependensi npm yang dibundle bersama
// situs (bukan CDN luar), jadi tidak ada permintaan jaringan
// tambahan dan CSP tidak perlu dilonggarkan. Bila gagal dimuat,
// halaman kembali ke kemunculan kartu bawaan IntersectionObserver
// dan semua konten tetap terbaca.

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

// Efek yang tidak bergantung data: Lenis, sampul, marquee, stiker,
// progres, latar, dan footer. Dipasang sekali saat halaman dibuka.
// `locked` = lightbox/dialog terbuka: Lenis berhenti agar halaman
// di belakang tidak ikut bergeser, scroll di dalam dialog tetap
// jalan lewat data-lenis-prevent.
export function GsapCoverFx({ locked }: { locked: boolean }) {
  const lenisRef = useRef<import("lenis").default | null>(null);
  const lockedRef = useRef(locked);
  lockedRef.current = locked;

  useEffect(() => {
    const lenis = lenisRef.current;
    if (!lenis) return;
    if (locked) lenis.stop();
    else lenis.start();
  }, [locked]);

  useEffect(() => {
    if (prefersReducedMotion()) return;
    let cancelled = false;
    let cleanup: (() => void) | undefined;

    Promise.all([loadGsap(), import("lenis")])
      .then(([{ gsap, ScrollTrigger }, lenisModule]) => {
        if (cancelled) return;

        // --- Smooth scroll Lenis, diintegrasikan ke ScrollTrigger
        // lewat ticker GSAP (cara resmi dokumentasi Lenis). ---
        const lenis = new lenisModule.default({
          lerp: 0.09,
          wheelMultiplier: 1,
          // Sentuhan HP dibiarkan native (momentum bawaan sistem);
          // kehalusan efek sentuh datang dari scrub yang besar.
          syncTouch: false,
        });
        lenisRef.current = lenis;
        if (lockedRef.current) lenis.stop();
        lenis.on("scroll", ScrollTrigger.update);
        const tick = (time: number) => lenis.raf(time * 1000);
        gsap.ticker.add(tick);
        gsap.ticker.lagSmoothing(0);

        // Tautan jangkar (#galeri dll) meluncur halus lewat Lenis.
        const onAnchorClick = (event: MouseEvent) => {
          const anchor = (event.target as HTMLElement).closest<HTMLAnchorElement>(
            'a[href^="#"]',
          );
          if (!anchor) return;
          const target = document.querySelector(anchor.hash);
          if (!target) return;
          event.preventDefault();
          lenis.scrollTo(target as HTMLElement, { offset: -64, duration: 1.4 });
        };
        document.addEventListener("click", onAnchorClick);

        const ctx = gsap.context(() => {
          // --- Sambutan sampul: huruf judul melompat masuk satu-satu
          // (scramble hurufnya tetap jalan), polaroid berayun
          // menempel, avatar dan stiker bermunculan. ---
          const intro = gsap.timeline({
            defaults: { ease: "back.out(1.7)" },
          });
          intro
            .from(".scramble-char", {
              y: 46,
              opacity: 0,
              rotation: () => gsap.utils.random(-16, 16),
              duration: 0.65,
              stagger: 0.028,
              clearProps: "transform,opacity",
            })
            .from(
              ".cover-subtitle, .cover-actions",
              {
                y: 26,
                opacity: 0,
                duration: 0.6,
                stagger: 0.12,
                ease: "power3.out",
                clearProps: "transform,opacity",
              },
              "-=0.35",
            )
            .from(
              ".cover-polaroid-wrap",
              {
                y: 90,
                opacity: 0,
                rotation: 7,
                duration: 0.95,
                ease: "back.out(1.35)",
                clearProps: "opacity",
              },
              "-=0.5",
            )
            .from(
              ".cover-avatar",
              {
                y: 44,
                opacity: 0,
                scale: 0.6,
                duration: 0.6,
                stagger: 0.16,
                clearProps: "opacity,scale",
              },
              "-=0.45",
            )
            .from(
              ".cover-doodle",
              {
                scale: 0,
                opacity: 0,
                rotation: -60,
                duration: 0.55,
                stagger: 0.07,
                clearProps: "opacity",
              },
              "-=0.5",
            );

          // --- Parallax sampul mengikuti guliran, lebih berani:
          // tiap lapisan bergerak jauh dengan laju berbeda, dan
          // sampul "menutup" seperti halaman buku saat ditinggalkan.
          const coverScrub = {
            trigger: ".book-cover",
            start: "top top",
            end: "bottom top",
            scrub: 1.1,
          } as const;
          gsap.to(".book-cover-inner", {
            scale: 0.92,
            rotation: -1.1,
            opacity: 0.25,
            ease: "none",
            scrollTrigger: coverScrub,
          });
          gsap.to(".book-cover-copy", {
            y: -90,
            ease: "none",
            scrollTrigger: coverScrub,
          });
          gsap.to(".cover-polaroid-wrap", {
            y: 110,
            rotation: 3,
            ease: "none",
            scrollTrigger: coverScrub,
          });
          gsap.to(".cover-avatar-hapis", {
            y: -130,
            x: -34,
            rotation: -6,
            ease: "none",
            scrollTrigger: coverScrub,
          });
          gsap.to(".cover-avatar-uci", {
            y: -190,
            x: 34,
            rotation: 6,
            ease: "none",
            scrollTrigger: coverScrub,
          });
          gsap.utils
            .toArray<HTMLElement>(".cover-doodle")
            .forEach((doodle, index) => {
              gsap.to(doodle, {
                y: -140 - index * 55,
                rotation: index % 2 ? 300 : -300,
                ease: "none",
                scrollTrigger: coverScrub,
              });
              // Melayang pelan saat sampul diam.
              gsap.to(doodle, {
                yPercent: index % 2 ? 18 : -18,
                duration: 1.8 + index * 0.3,
                ease: "sine.inOut",
                repeat: -1,
                yoyo: true,
              });
            });

          // --- Marquee pita tulisan: berjalan terus, dan kecepatan
          // serta arahnya bereaksi terhadap kecepatan scroll. ---
          const marqueeTween = gsap.to(".scroll-marquee-track", {
            xPercent: -50,
            duration: 20,
            ease: "none",
            repeat: -1,
          });
          gsap.fromTo(
            ".scroll-marquee",
            { rotation: -1.8 },
            {
              rotation: 1.4,
              ease: "none",
              scrollTrigger: {
                trigger: ".scroll-marquee",
                start: "top bottom",
                end: "bottom top",
                scrub: 1.1,
              },
            },
          );
          ScrollTrigger.create({
            start: 0,
            end: "max",
            onUpdate: (self) => {
              const velocity = self.getVelocity();
              const boost = gsap.utils.clamp(
                -6,
                6,
                velocity / -350,
              );
              gsap.to(marqueeTween, {
                timeScale: 1 + Math.abs(boost),
                duration: 0.25,
                overwrite: true,
                onComplete: () => {
                  gsap.to(marqueeTween, {
                    timeScale: 1,
                    duration: 0.9,
                    ease: "power2.out",
                  });
                },
              });
              gsap.to(".scroll-marquee-track", {
                skewX: gsap.utils.clamp(-7, 7, velocity / -260),
                duration: 0.35,
                ease: "power2.out",
                overwrite: "auto",
                onComplete: () => {
                  gsap.to(".scroll-marquee-track", {
                    skewX: 0,
                    duration: 0.6,
                    ease: "power2.out",
                  });
                },
              });
            },
          });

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
                scrub: 0.5,
              },
            },
          );

          // --- Latar kertas berganti nuansa lebih jelas per bagian,
          // mengikuti seluruh perjalanan scroll. ---
          gsap
            .timeline({
              scrollTrigger: {
                trigger: ".page-wrap",
                start: "top 80%",
                end: "bottom bottom",
                scrub: 1.2,
              },
            })
            .to("body", { backgroundColor: "#f3dfc0", ease: "none" })
            .to("body", { backgroundColor: "#e6eccf", ease: "none" })
            .to("body", { backgroundColor: "#f6d9d0", ease: "none" })
            .to("body", { backgroundColor: "#e9e2f2", ease: "none" })
            .to("body", { backgroundColor: "#f5edd8", ease: "none" });

          // --- Footer pamit dengan lambaian kecil. ---
          gsap.from(".site-footer > *", {
            y: 34,
            opacity: 0,
            rotation: -2,
            duration: 0.7,
            stagger: 0.14,
            ease: "back.out(1.6)",
            clearProps: "transform,opacity",
            scrollTrigger: {
              trigger: ".site-footer",
              start: "top 94%",
              once: true,
            },
          });

          // Tombol tambah kenangan berdenyut lembut mengundang ketuk.
          gsap.to(".add-memory-button", {
            scale: 1.05,
            duration: 1.05,
            ease: "sine.inOut",
            repeat: -1,
            yoyo: true,
          });
        });

        cleanup = () => {
          document.removeEventListener("click", onAnchorClick);
          gsap.ticker.remove(tick);
          lenis.destroy();
          lenisRef.current = null;
          ctx.revert();
        };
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

// Efek feed + panggung: dipasang setelah data pertama tiba (ready),
// dipindai ulang bila jumlah kenangan berubah (mis. habis unggah).
// Kartu yang sudah beranimasi ditandai .gsap-done, tidak diulang.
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
          // --- Panggung pinned: kata "Hapis ✿ Uci" hurufnya
          // menyala satu-satu dan strip polaroid meluncur horizontal
          // mengikuti scroll, seperti bagian pinned di contoh. ---
          const track = document.querySelector<HTMLElement>(
            ".showcase-track",
          );
          const showcaseTl = gsap.timeline({
            scrollTrigger: {
              trigger: ".scroll-showcase",
              start: "top top",
              end: "+=150%",
              pin: true,
              anticipatePin: 1,
              scrub: 1.1,
              invalidateOnRefresh: true,
            },
          });
          showcaseTl
            .from(".showcase-eyebrow", {
              y: 24,
              opacity: 0,
              duration: 0.4,
              ease: "power2.out",
            })
            .to(
              ".showcase-letter",
              {
                color: "#453124",
                y: (index: number) => (index % 2 ? -10 : 10),
                rotation: (index: number) => (index % 2 ? 3 : -3),
                duration: 1,
                stagger: 0.14,
                ease: "none",
              },
              0,
            )
            .fromTo(
              ".showcase-track",
              { x: () => window.innerWidth * 0.08 },
              {
                x: () =>
                  track
                    ? -Math.max(
                        0,
                        track.scrollWidth - window.innerWidth * 0.92,
                      )
                    : 0,
                duration: 2.2,
                ease: "none",
              },
              0,
            )
            .to(
              ".showcase-hint",
              { opacity: 0, y: -14, duration: 0.4, ease: "none" },
              0.2,
            )
            .from(
              ".book-stat",
              {
                y: 44,
                opacity: 0,
                rotation: -3,
                duration: 0.6,
                stagger: 0.16,
                ease: "back.out(1.7)",
              },
              0.9,
            );

          // Angka statistik menghitung naik dari data asli.
          gsap.utils
            .toArray<HTMLElement>(".book-stat strong[data-count]")
            .forEach((el) => {
              const target = Number(el.dataset.count ?? 0);
              const counter = { value: 0 };
              gsap.to(counter, {
                value: target,
                duration: 1.6,
                ease: "power2.out",
                scrollTrigger: {
                  trigger: ".book-stats",
                  start: "top 92%",
                  once: true,
                },
                onUpdate: () => {
                  el.textContent = String(Math.round(counter.value));
                },
              });
            });

          // --- Dua baris stiker bergeser horizontal berlawanan arah
          // mengikuti scroll, seperti baris kronik di contoh. ---
          gsap.fromTo(
            ".sticker-row-a",
            { xPercent: 2 },
            {
              xPercent: -22,
              ease: "none",
              scrollTrigger: {
                trigger: ".sticker-rows",
                start: "top bottom",
                end: "bottom top",
                scrub: 1.1,
              },
            },
          );
          gsap.fromTo(
            ".sticker-row-b",
            { xPercent: -22 },
            {
              xPercent: 2,
              ease: "none",
              scrollTrigger: {
                trigger: ".sticker-rows",
                start: "top bottom",
                end: "bottom top",
                scrub: 1.1,
              },
            },
          );

          // Judul bagian: hurufnya melompat masuk bergiliran.
          gsap.utils
            .toArray<HTMLElement>(
              ".album-heading h2, .catatan-section h2, .tentang-section h2",
            )
            .forEach((heading) => {
              if (heading.dataset.gsapSplit) return;
              heading.dataset.gsapSplit = "1";
              const split = new SplitText(heading, { type: "chars,words" });
              gsap.from(split.chars, {
                y: 42,
                opacity: 0,
                rotation: () => gsap.utils.random(-14, 14),
                duration: 0.6,
                stagger: 0.035,
                ease: "back.out(1.9)",
                clearProps: "transform,opacity",
                scrollTrigger: {
                  trigger: heading,
                  start: "top 90%",
                  once: true,
                },
              });
            });

          // Judul bulan: huruf tulisan tangan menari masuk.
          gsap.utils
            .toArray<HTMLElement>(".feed-month-title > span")
            .forEach((label) => {
              if (label.dataset.gsapSplit) return;
              label.dataset.gsapSplit = "1";
              const split = new SplitText(label, { type: "chars" });
              gsap.from(split.chars, {
                y: 32,
                opacity: 0,
                rotation: () => gsap.utils.random(-18, 18),
                duration: 0.55,
                stagger: 0.04,
                ease: "back.out(2.1)",
                clearProps: "transform,opacity",
                scrollTrigger: {
                  trigger: label,
                  start: "top 92%",
                  once: true,
                },
              });
            });

          // Kartu polaroid & catatan tempel: masuk lebih berani dari
          // bawah dan samping, miring, lalu menempel lurus membal.
          const fresh = gsap.utils.toArray<HTMLElement>(
            ".reveal:not(.gsap-done)",
          );
          if (fresh.length) {
            ScrollTrigger.batch(fresh, {
              start: "top 96%",
              once: true,
              onEnter: (batch) => {
                batch.forEach((element) => {
                  (element as HTMLElement).style.transition = "none";
                });
                gsap.from(batch, {
                  x: (index: number) => (index % 2 ? 70 : -70),
                  y: 96,
                  opacity: 0,
                  scale: 0.9,
                  rotation: (index: number) =>
                    index % 2 ? "+=8" : "-=8",
                  duration: 0.95,
                  stagger: 0.12,
                  ease: "back.out(1.45)",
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
                const tapes = batch
                  .map((element) =>
                    (element as HTMLElement).querySelector(".tape"),
                  )
                  .filter(Boolean);
                if (tapes.length) {
                  gsap.fromTo(
                    tapes,
                    { scaleX: 0.3, opacity: 0.3, rotation: -14 },
                    {
                      scaleX: 1,
                      opacity: 1,
                      rotation: 0,
                      duration: 0.6,
                      stagger: 0.12,
                      delay: 0.22,
                      ease: "back.out(2.4)",
                      clearProps: "scale,opacity,rotation",
                    },
                  );
                }
              },
            });
          }

          // Parallax di dalam foto kartu lebih terasa: gambar
          // bergeser berlawanan arah guliran di dalam bingkainya.
          gsap.utils
            .toArray<HTMLElement>(".polaroid-media > img")
            .forEach((img) => {
              if (img.dataset.gsapParallax) return;
              img.dataset.gsapParallax = "1";
              gsap.fromTo(
                img,
                { yPercent: -7, scale: 1.16 },
                {
                  yPercent: 7,
                  scale: 1.16,
                  ease: "none",
                  scrollTrigger: {
                    trigger: img.closest(".polaroid") ?? img,
                    start: "top bottom",
                    end: "bottom top",
                    scrub: 1.1,
                  },
                },
              );
            });

          // Catatan tempel & tentang: paragraf masuk bergiliran.
          gsap.from(".tentang-section p", {
            y: 36,
            opacity: 0,
            duration: 0.8,
            ease: "power3.out",
            clearProps: "transform,opacity",
            scrollTrigger: {
              trigger: ".tentang-section",
              start: "top 88%",
              once: true,
            },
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
