"use client";

import { useEffect, useRef } from "react";

// Animasi scroll GSAP v2 untuk buku galeri: smooth scroll Lenis,
// sampul berparallax berlapis, panggung pinned "Hapis ✿ Uci" dengan
// strip polaroid meluncur horizontal, galeri tampil langsung,
// baris stiker bergeser berlawanan arah.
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
// semua konten tetap terbaca dan galeri tampil apa adanya.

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

// Galeri tampil langsung seperti semula (permintaan Endhito
// 2026-12-23: "bagian galerinya munculnya jadi lama, kayanya
// bagian galerinya seperti semula aja"). Kartu polaroid TIDAK
// disembunyikan menunggu animasi reveal, tidak ada stagger, dan
// tidak ada parallax per foto di dalam kartu. Bila GSAP gagal
// dimuat pun galeri tetap tampil apa adanya.
function ensureGalleryVisible(): void {
  document.documentElement.classList.remove("gsap-armed", "motion-ready");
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
            scale: 0.96,
            rotation: -0.6,
            opacity: 0.62,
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

  // Pita progres oranye di tepi atas dihapus atas permintaan
  // Endhito (2026-12-23); tidak diganti indikator lain.
  return null;
}

// Efek panggung + stiker + judul catatan/tentang: dipasang setelah
// data pertama tiba (ready), dipindai ulang bila jumlah kenangan
// berubah (mis. habis unggah). Galeri sendiri tampil langsung
// seperti semula, tanpa animasi kemunculan.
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

    // Galeri tidak disembunyikan: kartu tampil segera seperti semula.
    ensureGalleryVisible();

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
          // Kata raksasa terbaca jelas sejak awal (warna dasar di CSS
          // cukup pekat), lalu hurufnya menyala warna-warni mengikuti
          // scroll. Pin dipendekkan dan ruangnya diisi stiker besar
          // yang bergerak, statistik tampil sejak awal — tidak ada
          // layar krem kosong/pudar di peralihan ini.
          const letterColors = [
            "#b94a5e",
            "#d98a3d",
            "#7d9b76",
            "#453124",
            "#8a7bb8",
            "#c95d7b",
            "#d9a441",
            "#5b8a72",
            "#b94a5e",
            "#d98a3d",
            "#453124",
          ];
          const showcaseTl = gsap.timeline({
            scrollTrigger: {
              trigger: ".scroll-showcase",
              start: "top top",
              end: "+=115%",
              pin: true,
              anticipatePin: 1,
              scrub: 1,
              invalidateOnRefresh: true,
            },
          });
          showcaseTl
            .fromTo(
              ".showcase-eyebrow",
              { y: 16, opacity: 0.65, rotation: -3 },
              {
                y: 0,
                opacity: 1,
                rotation: -1,
                duration: 0.35,
                ease: "power2.out",
                immediateRender: false,
              },
              0,
            )
            .to(
              ".showcase-letter",
              {
                color: (index: number) =>
                  letterColors[index % letterColors.length],
                y: (index: number) => (index % 2 ? -12 : 12),
                rotation: (index: number) => (index % 2 ? 4 : -4),
                scale: 1.07,
                duration: 0.85,
                stagger: 0.07,
                ease: "none",
              },
              0,
            )
            .fromTo(
              ".showcase-track",
              { x: () => window.innerWidth * 0.05 },
              {
                x: () =>
                  track
                    ? -Math.max(
                        0,
                        track.scrollWidth - window.innerWidth * 0.94,
                      )
                    : 0,
                duration: 1.7,
                ease: "none",
              },
              0,
            )
            .to(
              ".showcase-card",
              {
                y: (index: number) => (index % 2 ? 16 : -16),
                duration: 1.7,
                stagger: 0.05,
                ease: "none",
              },
              0,
            )
            .to(
              ".showcase-doodle",
              {
                y: (index: number) => -70 - index * 26,
                rotation: (index: number) => (index % 2 ? 220 : -220),
                duration: 1.7,
                stagger: 0.04,
                ease: "none",
              },
              0,
            )
            .fromTo(
              ".book-stat",
              { y: 28, opacity: 0.8, scale: 0.94 },
              {
                y: 0,
                opacity: 1,
                scale: 1,
                duration: 0.5,
                stagger: 0.1,
                ease: "back.out(1.7)",
                immediateRender: false,
              },
              0.18,
            )
            .to(
              ".showcase-hint",
              { opacity: 0, y: -14, duration: 0.3, ease: "none" },
              1.25,
            );
          // Stiker showcase melayang pelan saat diam.
          gsap.utils
            .toArray<HTMLElement>(".showcase-doodle")
            .forEach((doodle, index) => {
              gsap.to(doodle, {
                yPercent: index % 2 ? 22 : -22,
                duration: 1.7 + index * 0.28,
                ease: "sine.inOut",
                repeat: -1,
                yoyo: true,
              });
            });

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
                  trigger: ".scroll-showcase",
                  start: "top 78%",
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
              ".catatan-section h2, .tentang-section h2",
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

          // Judul bulan tampil langsung seperti semula, tanpa
          // SplitText yang menahan kemunculannya.

          // Kartu polaroid galeri & catatan tempel tampil segera
          // seperti semula: tanpa reveal GSAP, tanpa stagger, tanpa
          // parallax foto di dalam kartu. Inilah perbaikan keluhan
          // "galerinya munculnya jadi lama" — sebelumnya semua kartu
          // disembunyikan (opacity 0) lalu dimunculkan bergiliran
          // 0,95 dtk + jeda 0,12 dtk per kartu, sehingga kartu yang
          // sudah di layar pun kosong ±1-2 detik.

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
        ensureGalleryVisible();
      });

    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [ready, feedKey]);

  return null;
}
