"use client";

import { useEffect, useRef, useState } from "react";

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

// Lenis yang sedang aktif, dipakai tombol kembali-ke-atas supaya
// meluncurnya memakai penghalus yang sama dengan scroll halaman.
let activeLenis: import("lenis").default | null = null;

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
      .then(([{ gsap, ScrollTrigger, SplitText }, lenisModule]) => {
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
        activeLenis = lenis;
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

        // Pendengar pointer catatan tempel, dibersihkan saat unmount.
        const disposers: Array<() => void> = [];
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

          // --- Catatan kecil kami: catatan tempel ditempel berayun
          // saat terlihat, lalu melayang halus selamanya. Di laptop
          // miring mengikuti kursor (tilt), di HP memantul saat
          // diketuk. Spotlight yang sudah ada tetap bekerja. ---
          const finePointer = window.matchMedia(
            "(hover: hover) and (pointer: fine)",
          ).matches;
          gsap.from(".catatan-intro", {
            y: 26,
            opacity: 0,
            duration: 0.8,
            ease: "power3.out",
            clearProps: "transform,opacity",
            scrollTrigger: {
              trigger: ".catatan-section",
              start: "top 88%",
              once: true,
            },
          });
          gsap.utils
            .toArray<HTMLElement>(".sticky-note")
            .forEach((note, index) => {
              let baseRotation = [-1.4, 1.2, -0.8][index] ?? 0;
              let baseY = index === 1 ? 10 : 0;
              try {
                const matrix = new DOMMatrixReadOnly(
                  getComputedStyle(note).transform,
                );
                if (matrix.is2D) {
                  baseRotation =
                    (Math.atan2(matrix.b, matrix.a) * 180) / Math.PI;
                  baseY = matrix.f;
                }
              } catch {
                // Pakai nilai bawaan di atas.
              }
              gsap.set(note, { transformPerspective: 800 });
              gsap.from(note, {
                y: baseY + 84,
                opacity: 0,
                rotation: baseRotation + (index % 2 ? 9 : -9),
                scale: 0.9,
                duration: 0.9,
                delay: index * 0.16,
                ease: "back.out(1.7)",
                clearProps: "opacity,scale",
                scrollTrigger: {
                  trigger: ".catatan-grid",
                  start: "top 92%",
                  once: true,
                },
                onComplete: () => {
                  gsap.set(note, { y: baseY, rotation: baseRotation });
                  gsap.to(note, {
                    y: baseY - 8,
                    rotation: baseRotation + (index % 2 ? 0.9 : -0.9),
                    duration: 2.3 + index * 0.45,
                    delay: index * 0.3,
                    ease: "sine.inOut",
                    repeat: -1,
                    yoyo: true,
                  });
                },
              });
              const tape = note.querySelector(".tape");
              if (tape) {
                gsap.from(tape, {
                  rotation: index % 2 ? 12 : -12,
                  duration: 0.8,
                  delay: 0.3 + index * 0.16,
                  ease: "back.out(2.4)",
                  clearProps: "transform",
                  scrollTrigger: {
                    trigger: ".catatan-grid",
                    start: "top 92%",
                    once: true,
                  },
                });
              }
              const doodle = note.querySelector(".note-doodle");
              if (doodle) {
                gsap.from(doodle, {
                  scale: 0,
                  rotation: -40,
                  duration: 0.7,
                  delay: 0.55 + index * 0.16,
                  ease: "back.out(2.8)",
                  clearProps: "scale",
                  scrollTrigger: {
                    trigger: ".catatan-grid",
                    start: "top 92%",
                    once: true,
                  },
                  onComplete: () => {
                    gsap.to(doodle, {
                      rotation: index % 2 ? 16 : -16,
                      duration: 1.9 + index * 0.35,
                      ease: "sine.inOut",
                      repeat: -1,
                      yoyo: true,
                    });
                  },
                });
              }
              if (finePointer) {
                const rotationXTo = gsap.quickTo(note, "rotationX", {
                  duration: 0.45,
                  ease: "power3.out",
                });
                const rotationYTo = gsap.quickTo(note, "rotationY", {
                  duration: 0.45,
                  ease: "power3.out",
                });
                const scaleTo = gsap.quickTo(note, "scale", {
                  duration: 0.45,
                  ease: "power3.out",
                });
                const onMove = (event: PointerEvent) => {
                  const rect = note.getBoundingClientRect();
                  const px = (event.clientX - rect.left) / rect.width - 0.5;
                  const py = (event.clientY - rect.top) / rect.height - 0.5;
                  rotationYTo(px * 11);
                  rotationXTo(-py * 9);
                  scaleTo(1.035);
                };
                const onLeave = () => {
                  rotationXTo(0);
                  rotationYTo(0);
                  scaleTo(1);
                };
                note.addEventListener("pointermove", onMove);
                note.addEventListener("pointerleave", onLeave);
                disposers.push(() => {
                  note.removeEventListener("pointermove", onMove);
                  note.removeEventListener("pointerleave", onLeave);
                });
              } else {
                const onTap = () => {
                  gsap.fromTo(
                    note,
                    { scale: 0.96 },
                    {
                      scale: 1,
                      duration: 0.7,
                      ease: "elastic.out(1, 0.4)",
                      overwrite: "auto",
                    },
                  );
                };
                note.addEventListener("pointerdown", onTap);
                disposers.push(() =>
                  note.removeEventListener("pointerdown", onTap),
                );
              }
            });

          // Garis washi di bawah judul bagian: tergambar saat terlihat.
          gsap.utils
            .toArray<HTMLElement>(".heading-underline")
            .forEach((line) => {
              gsap.from(line, {
                scaleX: 0,
                duration: 0.9,
                ease: "power3.out",
                clearProps: "scale",
                scrollTrigger: {
                  trigger: line,
                  start: "top 92%",
                  once: true,
                },
              });
            });

          // Doodle di sekitar catatan & tentang: melayang bergoyang
          // plus parallax halus mengikuti scroll, laju beda-beda.
          gsap.utils
            .toArray<HTMLElement>(".section-doodle")
            .forEach((doodle, index) => {
              gsap.from(doodle, {
                opacity: 0,
                scale: 0.3,
                duration: 0.7,
                delay: index * 0.08,
                ease: "back.out(2.6)",
                clearProps: "opacity,scale",
                scrollTrigger: {
                  trigger: doodle.parentElement ?? doodle,
                  start: "top 90%",
                  once: true,
                },
              });
              gsap.to(doodle, {
                rotation: index % 2 ? 18 : -18,
                duration: 2.1 + index * 0.3,
                ease: "sine.inOut",
                repeat: -1,
                yoyo: true,
              });
              gsap.fromTo(
                doodle,
                { y: 26 + index * 6 },
                {
                  y: -(26 + index * 6),
                  ease: "none",
                  scrollTrigger: {
                    trigger: doodle.parentElement ?? doodle,
                    start: "top bottom",
                    end: "bottom top",
                    scrub: 1.1,
                  },
                },
              );
            });

          // --- Tentang kami: kartu kertas ditempel masuk, stiker
          // nama Hapis ✿ Uci memantul bergiliran. ---
          gsap.from(".tentang-card", {
            y: 72,
            opacity: 0,
            rotation: 2.6,
            duration: 0.95,
            ease: "back.out(1.45)",
            clearProps: "opacity",
            scrollTrigger: {
              trigger: ".tentang-section",
              start: "top 88%",
              once: true,
            },
          });
          gsap.from(".tentang-name", {
            y: 30,
            opacity: 0,
            scale: 0.55,
            duration: 0.7,
            stagger: 0.16,
            ease: "back.out(2.6)",
            clearProps: "opacity,scale",
            scrollTrigger: {
              trigger: ".tentang-names",
              start: "top 96%",
              once: true,
            },
          });

          // --- Footer penutup: nama raksasa hurufnya melompat masuk,
          // lalu bergelombang lembut dan berganti warna bergiliran;
          // bunga samar di belakang berputar mengikuti scroll. ---
          const footerMark =
            document.querySelector<HTMLElement>(".site-footer-mark");
          if (footerMark) {
            gsap.set(footerMark, { xPercent: -50, yPercent: -54, x: 0, y: 0 });
            gsap.fromTo(
              footerMark,
              { rotation: -16 },
              {
                rotation: 16,
                ease: "none",
                scrollTrigger: {
                  trigger: ".site-footer",
                  start: "top bottom",
                  end: "bottom top",
                  scrub: 1.1,
                },
              },
            );
          }
          gsap.from(".site-footer-doodles span", {
            opacity: 0,
            duration: 0.7,
            stagger: 0.09,
            ease: "power2.out",
            clearProps: "opacity",
            scrollTrigger: {
              trigger: ".site-footer",
              start: "top 94%",
              once: true,
            },
          });
          const footerName =
            document.querySelector<HTMLElement>(".site-footer-name");
          if (footerName && !footerName.dataset.gsapSplit) {
            footerName.dataset.gsapSplit = "1";
            const split = new SplitText(footerName, { type: "chars,words" });
            const footerColors = [
              "#b94a5e",
              "#d98a3d",
              "#7d9b76",
              "#453124",
              "#8a7bb8",
              "#c95d7b",
              "#d9a441",
              "#5b8a72",
            ];
            gsap.from(split.chars, {
              y: 64,
              opacity: 0,
              rotation: () => gsap.utils.random(-18, 18),
              duration: 0.8,
              stagger: 0.05,
              ease: "back.out(2)",
              clearProps: "opacity",
              scrollTrigger: {
                trigger: ".site-footer",
                start: "top 94%",
                once: true,
              },
              onComplete: () => {
                gsap.to(split.chars, {
                  y: -7,
                  duration: 1.7,
                  ease: "sine.inOut",
                  repeat: -1,
                  yoyo: true,
                  stagger: { each: 0.09, from: "start" },
                });
                gsap.to(split.chars, {
                  color: (index: number) =>
                    footerColors[index % footerColors.length],
                  duration: 1.4,
                  ease: "sine.inOut",
                  repeat: -1,
                  yoyo: true,
                  stagger: { each: 0.14, from: "start" },
                });
              },
            });
          }
          gsap.from(".site-footer p", {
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
          disposers.forEach((dispose) => dispose());
          document.removeEventListener("click", onAnchorClick);
          gsap.ticker.remove(tick);
          lenis.destroy();
          lenisRef.current = null;
          if (activeLenis === lenis) activeLenis = null;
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
          // Jarak geser memakai piksel tetap, bukan persen lebar baris:
          // rangkaian stiker diulang tiga kali di markup sehingga
          // barisnya jauh lebih lebar dari layar, dan geseran sejauh
          // ini tidak pernah menyisakan ujung kosong di kiri maupun
          // kanan, di HP maupun laptop lebar. (Dulu xPercent 2 ke -22
          // dari baris yang hanya selebar satu rangkaian, jadi di
          // laptop ujung kanannya kosong.)
          const stickerTravel = 460;
          gsap.fromTo(
            ".sticker-row-a",
            { x: 0 },
            {
              x: -stickerTravel,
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
            { x: -stickerTravel },
            {
              x: 0,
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

          // --- Kepala galeri wah: judul "Galeri Kita" di tengah,
          // hurufnya melompat masuk lalu bergelombang lembut dan
          // berganti warna bergiliran, subjudul naik, polaroid mini
          // mengapit berayun masuk lalu melayang, bunga samar di
          // belakang berputar mengikuti scroll. Kartu galeri di
          // bawahnya TIDAK disentuh, tetap tampil langsung. ---
          const galeriTitle =
            document.querySelector<HTMLElement>("#gallery-title");
          if (galeriTitle && !galeriTitle.dataset.gsapSplit) {
            galeriTitle.dataset.gsapSplit = "1";
            const split = new SplitText(galeriTitle, {
              type: "chars,words",
            });
            const galeriColors = [
              "#b94a5e",
              "#d98a3d",
              "#7d9b76",
              "#453124",
              "#8a7bb8",
              "#c95d7b",
              "#d9a441",
              "#5b8a72",
              "#b94a5e",
              "#453124",
            ];
            gsap.from(split.chars, {
              y: 72,
              opacity: 0,
              rotation: () => gsap.utils.random(-18, 18),
              duration: 0.85,
              stagger: 0.055,
              ease: "back.out(2)",
              clearProps: "opacity",
              scrollTrigger: {
                trigger: ".album-heading",
                start: "top 88%",
                once: true,
              },
              onComplete: () => {
                gsap.to(split.chars, {
                  y: -8,
                  duration: 1.8,
                  ease: "sine.inOut",
                  repeat: -1,
                  yoyo: true,
                  stagger: { each: 0.1, from: "start" },
                });
                gsap.to(split.chars, {
                  color: (index: number) =>
                    galeriColors[index % galeriColors.length],
                  duration: 1.5,
                  ease: "sine.inOut",
                  repeat: -1,
                  yoyo: true,
                  stagger: { each: 0.15, from: "start" },
                });
              },
            });
          }
          gsap.from(".album-heading p", {
            y: 30,
            opacity: 0,
            duration: 0.8,
            delay: 0.25,
            ease: "power3.out",
            clearProps: "transform,opacity",
            scrollTrigger: {
              trigger: ".album-heading",
              start: "top 88%",
              once: true,
            },
          });
          gsap.utils
            .toArray<HTMLElement>(".galeri-mini")
            .forEach((mini, index) => {
              const baseRotation = index === 0 ? -8 : 8;
              gsap.from(mini, {
                x: index === 0 ? -90 : 90,
                opacity: 0,
                rotation: baseRotation + (index === 0 ? -14 : 14),
                duration: 0.95,
                delay: 0.2 + index * 0.16,
                ease: "back.out(1.6)",
                clearProps: "opacity",
                scrollTrigger: {
                  trigger: ".album-heading",
                  start: "top 88%",
                  once: true,
                },
                onComplete: () => {
                  gsap.set(mini, { x: 0, rotation: baseRotation });
                  gsap.to(mini, {
                    y: index === 0 ? -10 : 10,
                    rotation: baseRotation + (index === 0 ? 2.4 : -2.4),
                    duration: 2.6 + index * 0.5,
                    ease: "sine.inOut",
                    repeat: -1,
                    yoyo: true,
                  });
                },
              });
            });
          const galeriMark =
            document.querySelector<HTMLElement>(".galeri-mark");
          if (galeriMark) {
            gsap.set(galeriMark, { xPercent: -50, yPercent: -54, x: 0, y: 0 });
            gsap.fromTo(
              galeriMark,
              { rotation: -18 },
              {
                rotation: 18,
                ease: "none",
                scrollTrigger: {
                  trigger: ".album-heading",
                  start: "top bottom",
                  end: "bottom top",
                  scrub: 1.1,
                },
              },
            );
          }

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

// ------------------------------------------------------------------
// Efek pointer dari daftar "10 nama efek" (2026-12-24): magnetic
// button, spotlight card, custom cursor, back to top. Ditulis
// ringan dengan spring requestAnimationFrame, tanpa dependensi
// baru, dan hanya untuk penunjuk presisi (mouse/trackpad) kecuali
// back-to-top yang juga bekerja dengan sentuhan. Galeri TIDAK
// disentuh: kartu polaroid tetap tampil langsung seperti semula,
// spotlight hanya di permukaan terbatas (statistik, catatan
// tempel, polaroid sampul) supaya feed tidak berat lagi.
// ------------------------------------------------------------------

type MagneticTarget = {
  el: HTMLElement;
  x: number;
  y: number;
  vx: number;
  vy: number;
  tx: number;
  ty: number;
};

export function PointerFx({ locked }: { locked: boolean }) {
  const cursorRef = useRef<HTMLSpanElement | null>(null);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const showRef = useRef(false);
  const lockedRef = useRef(locked);
  lockedRef.current = locked;

  // Tombol kembali ke atas: muncul setelah gulir cukup jauh.
  useEffect(() => {
    const onScroll = () => {
      const show = window.scrollY > Math.max(900, window.innerHeight * 1.2);
      if (show !== showRef.current) {
        showRef.current = show;
        setShowBackToTop(show);
      }
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const backToTop = () => {
    if (activeLenis && !prefersReducedMotion()) {
      activeLenis.scrollTo(0, { duration: 1.5 });
    } else {
      window.scrollTo({
        top: 0,
        behavior: prefersReducedMotion() ? "auto" : "smooth",
      });
    }
  };

  // Magnetic button + spotlight card + custom cursor bintang.
  useEffect(() => {
    const finePointer = window.matchMedia(
      "(hover: hover) and (pointer: fine)",
    ).matches;
    if (!finePointer || prefersReducedMotion()) return;

    const targets: MagneticTarget[] = Array.from(
      document.querySelectorAll<HTMLElement>(
        ".add-memory-button, .cover-cta",
      ),
    ).map((el) => ({ el, x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0 }));

    let pointerX = -100;
    let pointerY = -100;
    let cursorX = -100;
    let cursorY = -100;
    let cursorSeen = false;
    let lastSurface: HTMLElement | null = null;
    let raf = 0;

    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" && event.pointerType !== "pen") {
        return;
      }
      pointerX = event.clientX;
      pointerY = event.clientY;
      if (!cursorSeen) {
        cursorSeen = true;
        cursorX = pointerX;
        cursorY = pointerY;
        cursorRef.current?.classList.add("is-visible");
      }

      // Magnetic: tombol tertarik halus saat kursor mendekat.
      // Memakai properti CSS `translate` terpisah dari `transform`
      // supaya tidak bertabrakan dengan denyut scale GSAP dan
      // rotate bawaan tombol.
      for (const target of targets) {
        const rect = target.el.getBoundingClientRect();
        const centerX = rect.left + rect.width / 2 - target.x;
        const centerY = rect.top + rect.height / 2 - target.y;
        const dx = pointerX - centerX;
        const dy = pointerY - centerY;
        const reach = Math.max(rect.width, rect.height) / 2 + 72;
        if (Math.hypot(dx, dy) < reach) {
          target.tx = Math.max(-14, Math.min(14, dx * 0.32));
          target.ty = Math.max(-10, Math.min(10, dy * 0.32));
        } else {
          target.tx = 0;
          target.ty = 0;
        }
      }

      // Spotlight: cahaya lembut mengikuti kursor, hanya di
      // permukaan terbatas — bukan kartu galeri.
      const surface = (event.target as HTMLElement).closest<HTMLElement>(
        ".book-stats, .sticky-note, .cover-polaroid",
      );
      if (surface !== lastSurface) {
        lastSurface?.classList.remove("is-spotlit");
        lastSurface = surface;
      }
      if (surface) {
        surface.classList.add("is-spotlit");
        const rect = surface.getBoundingClientRect();
        surface.classList.add("spotlight-surface");
        surface.style.setProperty(
          "--spot-x",
          `${((pointerX - rect.left) / rect.width) * 100}%`,
        );
        surface.style.setProperty(
          "--spot-y",
          `${((pointerY - rect.top) / rect.height) * 100}%`,
        );
      }

      // Kursor bintang membesar jadi hati di atas elemen klik.
      const clickable = (event.target as HTMLElement).closest(
        "a, button, input, textarea, select, label, [role='button']",
      );
      const cursor = cursorRef.current;
      if (cursor) {
        cursor.classList.toggle("is-clickable", Boolean(clickable));
        cursor.textContent = clickable ? "♥" : "★";
      }
    };

    const onPointerLeaveWindow = () => {
      cursorSeen = false;
      cursorRef.current?.classList.remove("is-visible");
      for (const target of targets) {
        target.tx = 0;
        target.ty = 0;
      }
    };

    const tick = () => {
      // Spring magnetic: mengejar target dengan sedikit pantulan.
      for (const target of targets) {
        target.vx = (target.vx + (target.tx - target.x) * 0.14) * 0.72;
        target.vy = (target.vy + (target.ty - target.y) * 0.14) * 0.72;
        target.x += target.vx;
        target.y += target.vy;
        if (
          Math.abs(target.x) > 0.05 ||
          Math.abs(target.y) > 0.05 ||
          target.tx !== 0 ||
          target.ty !== 0
        ) {
          target.el.style.translate = `${target.x.toFixed(2)}px ${target.y.toFixed(2)}px`;
        } else if (target.el.style.translate) {
          target.el.style.translate = "";
        }
      }
      // Bintang pendamping kursor: mengikuti dengan jeda lembut,
      // kursor bawaan tetap terlihat (tidak diganti total).
      const cursor = cursorRef.current;
      if (cursor && cursorSeen) {
        cursorX += (pointerX - cursorX) * 0.22;
        cursorY += (pointerY - cursorY) * 0.22;
        const tilt = Math.max(
          -28,
          Math.min(28, (pointerX - cursorX) * 0.7),
        );
        cursor.style.transform = `translate3d(${cursorX + 16}px, ${cursorY + 18}px, 0) rotate(${tilt}deg)`;
        cursor.classList.toggle("is-hidden", lockedRef.current);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    document.addEventListener("pointermove", onPointerMove, {
      passive: true,
    });
    document.documentElement.addEventListener(
      "pointerleave",
      onPointerLeaveWindow,
    );
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("pointermove", onPointerMove);
      document.documentElement.removeEventListener(
        "pointerleave",
        onPointerLeaveWindow,
      );
      for (const target of targets) target.el.style.translate = "";
    };
  }, []);

  return (
    <>
      <span aria-hidden="true" className="cursor-star" ref={cursorRef}>
        ★
      </span>
      <button
        aria-hidden={!showBackToTop || locked}
        aria-label="Kembali ke atas"
        className={`back-to-top${showBackToTop && !locked ? " is-visible" : ""}`}
        onClick={backToTop}
        tabIndex={showBackToTop && !locked ? 0 : -1}
        type="button"
      >
        <span aria-hidden="true" className="back-to-top-star">
          ★
        </span>
        <span aria-hidden="true" className="back-to-top-arrow">
          ↑
        </span>
      </button>
    </>
  );
}
