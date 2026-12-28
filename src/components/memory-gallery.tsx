"use client";

import Image, { getImageProps } from "next/image";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  CornerDownRight,
  Download,
  Heart,
  Layers,
  ImagePlus,
  KeyRound,
  LogOut,
  MessageCircle,
  Play,
  Plus,
  Star,
  Trash2,
  Upload,
  Video,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import {
  getMissingSupabaseVariables,
  getSupabaseBrowserClient,
} from "@/lib/supabase/client";
import type { Memory, MemoryComment, MemoryMediaItem } from "@/types/memory";

const PAGE_SIZE = 24;
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_VIDEO_SIZE = 50 * 1024 * 1024;
const MAX_FILES = 6;
const IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
]);
const VIDEO_TYPES = new Set(["video/mp4", "video/quicktime", "video/webm"]);

const UPLOADER_CHOICES = ["Hapis", "Uci"] as const;
type UploaderChoice = (typeof UPLOADER_CHOICES)[number];
// Label lucu untuk kenangan yang ditempel tanpa mode admin.
// Cukup ubah satu konstanta ini bila labelnya mau diganti.
const MYSTERY_UPLOADER_LABEL = "Penempel Misterius";

const CATEGORY_CHOICES = [
  "Main Bareng",
  "Foto Bareng",
  "Horor",
  "Momen Lucu",
  "Tempat Bagus",
] as const;
const CUSTOM_CATEGORY = "Lainnya…";
const DEFAULT_CATEGORY = "Main Bareng";
// Nilai kategori lama yang tersimpan di database; ditampilkan sebagai
// "Main Bareng" lewat pemetaan saat tampil, tanpa migrasi data.
const LEGACY_CATEGORY = "Hangout";
const MAX_CATEGORY_LENGTH = 24;

// Bersihkan label kategori bebas: buang karakter kontrol dan kurung siku,
// rapikan spasi berlebih, lalu batasi panjangnya. Kosong berarti bawaan.
function sanitizeCategoryLabel(raw: string): string {
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_CATEGORY_LENGTH)
    .trim();
  return cleaned || DEFAULT_CATEGORY;
}

// URL yang ditampilkan di web: varian WebP ringan bila ada, kalau tidak
// file aslinya. Unduhan selalu mengambil file asli lewat /api/download.
function displayImageUrl(memory: Memory): string {
  return memory.display_url || memory.image_url;
}

// Foto-foto satu postingan. Postingan carousel menyimpan daftarnya di
// media_items; postingan lama/video cukup satu dari image_url.
function memoryPhotos(memory: Memory): MemoryMediaItem[] {
  if (memory.media_type === "image" && Array.isArray(memory.media_items)) {
    const items = memory.media_items.filter(
      (item) => item && typeof item.url === "string" && item.url,
    );
    if (items.length) return items;
  }
  return [{ url: memory.image_url, display_url: memory.display_url ?? null }];
}

// Media diambil langsung dari R2 (lebih cepat, tanpa perantara Vercel).
// Bila jaringan/browser pengunjung memblokir r2.dev, pemutar dan
// penampil layar penuh mundur otomatis ke /api/original (proxy domain
// sendiri) lewat onError, jadi tidak ada yang blank.
function directPlaybackVariantUrls(memory: Memory): string[] {
  try {
    const url = new URL(memory.image_url);
    const match = url.pathname.match(
      /^\/memory-videos\/(\d{4})\/([0-9a-f-]{36})\.[a-z0-9]+$/i,
    );
    if (!match) return [];
    return ["mp4", "webm"].map(
      (ext) => `${url.origin}/memory-videos/${match[1]}/playback/${match[2]}.${ext}`,
    );
  } catch {
    return [];
  }
}

// Tangkap satu frame video (sekitar detik pertama) menjadi gambar WebP
// ringan untuk thumbnail/poster. Kegagalan apa pun berarti tanpa poster.
async function captureVideoPoster(source: Blob | string): Promise<Blob | null> {
  const url = typeof source === "string" ? source : URL.createObjectURL(source);
  const video = document.createElement("video");
  try {
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    if (typeof source === "string") video.crossOrigin = "anonymous";
    video.src = url;
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error("timeout")), 25000);
      const done = () => { window.clearTimeout(timer); resolve(); };
      video.onloadeddata = done;
      video.oncanplay = done;
      video.onerror = () => { window.clearTimeout(timer); reject(new Error("gagal")); };
    });
    if (!video.videoWidth || !video.videoHeight) return null;
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    const candidates = [Math.min(1, duration / 2), 0.1, Math.min(2.5, duration / 3), 0]
      .filter((t, i, arr) => t >= 0 && arr.indexOf(t) === i);
    const scale = Math.min(1, 800 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    for (const target of candidates) {
      if (Math.abs(video.currentTime - target) > 0.05) {
        const seeked = await new Promise<boolean>((resolve) => {
          const timer = window.setTimeout(() => resolve(false), 12000);
          video.onseeked = () => { window.clearTimeout(timer); resolve(true); };
          try { video.currentTime = target; } catch { window.clearTimeout(timer); resolve(false); }
        });
        if (!seeked && target !== 0) continue;
      }
      // Beri browser satu frame untuk benar-benar menggambar hasil seek.
      await new Promise((r) => window.setTimeout(r, 120));
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      // Tolak frame kosong/hitam seragam (seek belum menggambar) dan
      // coba waktu lain; jangan pernah menyimpan thumbnail blank.
      try {
        const sample = context.getImageData(0, 0, canvas.width, canvas.height).data;
        let min = 255, max = 0, sum = 0, n = 0;
        for (let i = 0; i < sample.length; i += 4 * 997) {
          const v = (sample[i] + sample[i + 1] + sample[i + 2]) / 3;
          if (v < min) min = v;
          if (v > max) max = v;
          sum += v; n += 1;
        }
        if (n && max - min < 8 && (sum / n < 12 || sum / n > 243)) continue;
      } catch { /* canvas tainted: tetap coba ekspor di bawah */ }
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/webp", 0.8),
      );
      if (blob && blob.size > 1500) return blob;
    }
    return null;
  } catch {
    return null;
  } finally {
    video.pause();
    video.removeAttribute("src");
    video.load();
    if (typeof source !== "string") URL.revokeObjectURL(url);
  }
}

// Varian putar ringan: video ditranscode di browser admin (canvas +
// MediaRecorder, maks 720p) supaya mulai memutarnya cepat. File asli
// tetap tersimpan untuk unduhan. MP4 dipilih bila browser mendukung
// (Safari), selain itu WebM; pemutar memeriksa dukungan sebelum memakai
// varian dan mundur ke file asli bila tidak cocok. Prosesnya real-time
// (sepanjang durasi video), kegagalan apa pun berarti tanpa varian.
async function createPlaybackVariant(
  source: Blob,
  onProgress?: (ratio: number) => void,
): Promise<Blob | null> {
  const mimeCandidates = [
    "video/mp4;codecs=avc1.640028,mp4a.40.2",
    "video/mp4",
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
  ];
  if (typeof MediaRecorder === "undefined") return null;
  const mimeType = mimeCandidates.find((type) => {
    try { return MediaRecorder.isTypeSupported(type); } catch { return false; }
  });
  if (!mimeType) return null;
  const url = URL.createObjectURL(source);
  const video = document.createElement("video");
  let audioContext: AudioContext | null = null;
  try {
    video.playsInline = true;
    video.preload = "auto";
    video.src = url;
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error("timeout")), 30000);
      video.onloadedmetadata = () => { window.clearTimeout(timer); resolve(); };
      video.onerror = () => { window.clearTimeout(timer); reject(new Error("gagal")); };
    });
    if (!video.videoWidth || !video.videoHeight || !Number.isFinite(video.duration) || video.duration <= 0) {
      return null;
    }
    const scale = Math.min(1, 1280 / video.videoWidth, 720 / video.videoHeight);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(2, Math.round((video.videoWidth * scale) / 2) * 2);
    canvas.height = Math.max(2, Math.round((video.videoHeight * scale) / 2) * 2);
    const context = canvas.getContext("2d");
    if (!context || typeof canvas.captureStream !== "function") return null;
    const stream = canvas.captureStream(30);
    // Suara diambil lewat WebAudio tanpa diteruskan ke speaker, jadi
    // prosesnya senyap di perangkat admin.
    try {
      audioContext = new AudioContext();
      const sourceNode = audioContext.createMediaElementSource(video);
      const destination = audioContext.createMediaStreamDestination();
      sourceNode.connect(destination);
      for (const track of destination.stream.getAudioTracks()) stream.addTrack(track);
    } catch { /* tanpa suara pun varian tetap berguna */ }
    const pixels = canvas.width * canvas.height;
    const videoBitsPerSecond = Math.round(
      Math.min(1_800_000, Math.max(600_000, pixels * 1.6)),
    );
    const recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond,
      audioBitsPerSecond: 96_000,
    });
    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    const stopped = new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
    });
    let drawing = true;
    const draw = () => {
      if (!drawing) return;
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      if (onProgress && video.duration > 0) {
        onProgress(Math.min(1, video.currentTime / video.duration));
      }
      const frameVideo = video as HTMLVideoElement & {
        requestVideoFrameCallback?: (cb: () => void) => void;
      };
      if (frameVideo.requestVideoFrameCallback) {
        frameVideo.requestVideoFrameCallback(draw);
      } else {
        window.requestAnimationFrame(draw);
      }
    };
    recorder.start(1000);
    draw();
    await video.play();
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(
        () => reject(new Error("timeout")),
        (video.duration + 30) * 1000,
      );
      video.onended = () => { window.clearTimeout(timer); resolve(); };
      video.onerror = () => { window.clearTimeout(timer); reject(new Error("gagal")); };
    });
    drawing = false;
    recorder.stop();
    await stopped;
    const blob = new Blob(chunks, { type: mimeType.split(";")[0] });
    return blob.size > 0 ? blob : null;
  } catch {
    return null;
  } finally {
    video.pause();
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
    if (audioContext) void audioContext.close().catch(() => undefined);
  }
}

// Unggah varian putar untuk path video asli tertentu. Mengembalikan
// true bila tersimpan; kegagalan tidak menggagalkan unggahan video.
async function uploadPlaybackVariant(
  originalPath: string,
  variant: Blob,
): Promise<boolean> {
  try {
    const signed = await fetch("/api/admin/videos/upload-url", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contentType: variant.type,
        size: variant.size,
        playbackForPath: originalPath,
      }),
    });
    const result: { path?: string; uploadUrl?: string } = await signed.json();
    if (!signed.ok || !result.uploadUrl) return false;
    const upload = await fetch(result.uploadUrl, {
      method: "PUT",
      headers: {
        "Cache-Control": "public, max-age=31536000, immutable",
        "Content-Type": variant.type,
      },
      body: variant,
    });
    return upload.ok;
  } catch {
    return false;
  }
}

// Sumber putar detail: langsung dari R2 sesuai kualitas pilihan
// (Ringan = varian putar ringan, Asli = file asli). Bila r2.dev
// terblokir di jaringan pengunjung, onError mundur ke proxy
// /api/original untuk kualitas yang sama.
type VideoQuality = "ringan" | "asli";
const VIDEO_QUALITY_KEY = "uci-video-quality";
// Judul kenangan tertentu ditampilkan dengan judul baru pilihan Hapis
// (2026-12-28), tanpa mengubah data aslinya di database.
const TITLE_OVERRIDES = new Map([
  [
    "gaada kiri tanpa kanan",
    "Gaada kiri tanpa kanan, Gaada uciii tanpa haphap😎",
  ],
]);
function withTitleOverride(memory: Memory): Memory {
  const override = TITLE_OVERRIDES.get(memory.title.trim().toLowerCase());
  return override ? { ...memory, title: override } : memory;
}
// Video tertentu selalu diputar kualitas asli, tanpa versi ringan
// (permintaan Hapis 2026-12-28 untuk video ini, judul lama dan baru).
const ORIGINAL_ONLY_VIDEO_TITLES = new Set([
  "gaada kiri tanpa kanan",
  "gaada kiri tanpa kanan, gaada uciii tanpa haphap😎",
]);
function isOriginalOnlyVideo(memory: Memory): boolean {
  return ORIGINAL_ONLY_VIDEO_TITLES.has(memory.title.trim().toLowerCase());
}
const playbackSrcCache = new Map<string, string>();

function formatVideoSize(bytes: number | null): string {
  if (!bytes || bytes <= 0) return "";
  const mb = bytes / (1024 * 1024);
  return ` · ${mb.toFixed(mb < 10 ? 1 : 0).replace(".", ",")} MB`;
}

function DetailVideo({ memory }: { memory: Memory }) {
  const originalOnly = isOriginalOnlyVideo(memory);
  const proxyOriginal = `/api/original?id=${memory.id}`;
  const videoRef = useRef<HTMLVideoElement>(null);
  const resumeRef = useRef<{ time: number; playing: boolean } | null>(null);
  const [quality, setQuality] = useState<VideoQuality>(() => {
    try {
      return window.localStorage.getItem(VIDEO_QUALITY_KEY) === "asli"
        ? "asli"
        : "ringan";
    } catch {
      return "ringan";
    }
  });
  const [sizes, setSizes] = useState<{ ringan: number | null; asli: number | null }>({
    ringan: null,
    asli: null,
  });
  const [variantKnown, setVariantKnown] = useState<boolean | null>(null);

  // Ukuran + keberadaan varian ringan dicek lewat proxy (HEAD),
  // supaya label pill akurat dan Ringan nonaktif bila tak ada varian.
  useEffect(() => {
    let active = true;
    const head = async (url: string) => {
      try {
        const res = await fetch(url, { method: "HEAD" });
        if (!res.ok) return null;
        const len = Number(res.headers.get("content-length"));
        return Number.isFinite(len) && len > 0 ? len : -1;
      } catch {
        return null;
      }
    };
    void (async () => {
      const [ringan, asli] = await Promise.all([
        originalOnly ? Promise.resolve(null) : head(`${proxyOriginal}&variant=playback`),
        head(proxyOriginal),
      ]);
      if (!active) return;
      setVariantKnown(ringan !== null);
      setSizes({
        ringan: ringan && ringan > 0 ? ringan : null,
        asli: asli && asli > 0 ? asli : null,
      });
    })();
    return () => { active = false; };
  }, [proxyOriginal, originalOnly]);

  const effectiveQuality: VideoQuality = originalOnly
    ? "asli"
    : quality === "ringan" && variantKnown === false
      ? "asli"
      : quality;

  const chain = useMemo(() => {
    const tester =
      typeof document !== "undefined" ? document.createElement("video") : null;
    const variants = directPlaybackVariantUrls(memory).filter((url) => {
      if (!tester) return url.endsWith(".mp4");
      const type = url.endsWith(".webm") ? "video/webm" : "video/mp4";
      return tester.canPlayType(type) !== "";
    });
    const list =
      effectiveQuality === "ringan"
        ? [...variants, `${proxyOriginal}&variant=playback`]
        : [memory.image_url, proxyOriginal];
    return list.filter((url, i, arr) => url && arr.indexOf(url) === i);
  }, [memory, proxyOriginal, effectiveQuality]);

  const [index, setIndex] = useState(0);
  const src = chain[Math.min(index, chain.length - 1)];

  const chooseQuality = (next: VideoQuality) => {
    if (originalOnly || next === effectiveQuality) return;
    const video = videoRef.current;
    if (video) {
      resumeRef.current = { time: video.currentTime, playing: !video.paused };
    }
    setIndex(0);
    setQuality(next);
    try { window.localStorage.setItem(VIDEO_QUALITY_KEY, next); } catch { /* abaikan */ }
  };

  return (
    <>
      <video
        aria-label={memory.title}
        className="detail-video"
        controls
        key={`${memory.id}-${effectiveQuality}`}
        onCanPlay={() => playbackSrcCache.set(memory.id, src)}
        onError={() => {
          if (index < chain.length - 1) {
            const video = videoRef.current;
            if (video) {
              resumeRef.current = { time: video.currentTime, playing: !video.paused };
            }
            setIndex(index + 1);
          } else if (effectiveQuality === "ringan") {
            // Varian ringan gagal semua: mundur ke file asli.
            chooseQuality("asli");
          }
        }}
        onLoadedMetadata={(event) => {
          const resume = resumeRef.current;
          if (!resume) return;
          resumeRef.current = null;
          const video = event.currentTarget;
          if (resume.time > 0 && Number.isFinite(video.duration)) {
            video.currentTime = Math.min(resume.time, Math.max(0, video.duration - 0.1));
          }
          if (resume.playing) void video.play().catch(() => {});
        }}
        playsInline
        poster={memory.display_url ? `/api/original?id=${memory.id}&variant=poster` : undefined}
        preload="metadata"
        ref={videoRef}
        src={src}
      />
      {originalOnly ? (
        <div aria-label="Kualitas video" className="video-quality" role="group">
          <span className="video-quality-label">Kualitas</span>
          <span aria-pressed="true" className="video-quality-pill is-active">
            Asli{formatVideoSize(sizes.asli)}
          </span>
        </div>
      ) : (
      <div aria-label="Kualitas video" className="video-quality" role="group">
        <span className="video-quality-label">Kualitas</span>
        <button
          aria-pressed={effectiveQuality === "ringan"}
          className={`video-quality-pill${effectiveQuality === "ringan" ? " is-active" : ""}`}
          disabled={variantKnown === false}
          onClick={() => chooseQuality("ringan")}
          title={variantKnown === false ? "Video ini belum punya versi ringan" : undefined}
          type="button"
        >
          Ringan{formatVideoSize(sizes.ringan)}
        </button>
        <button
          aria-pressed={effectiveQuality === "asli"}
          className={`video-quality-pill${effectiveQuality === "asli" ? " is-active" : ""}`}
          onClick={() => chooseQuality("asli")}
          type="button"
        >
          Asli{formatVideoSize(sizes.asli)}
        </button>
      </div>
      )}
    </>
  );
}

// Thumbnail video lama (belum punya poster): frame ditangkap malas saat
// kartu mendekati layar, satu per satu lewat antrean, lalu disimpan di
// memori + localStorage supaya kunjungan berikutnya langsung tampil.
const videoThumbCache = new Map<string, string>();
let videoThumbActive = 0;
const videoThumbWaiters: Array<() => void> = [];

async function captureThumbnailFor(memory: Memory): Promise<Blob | null> {
  // Langsung dari R2 dulu (varian ringan, lalu asli); proxy domain
  // sendiri hanya cadangan bila r2.dev terblokir. Canvas butuh CORS:
  // bila R2 menolak, penangkapan langsung gagal dan proxy mengambil alih.
  const sources = [
    ...directPlaybackVariantUrls(memory),
    memory.image_url,
    `/api/original?id=${memory.id}&variant=playback`,
    `/api/original?id=${memory.id}`,
  ];
  for (const source of sources) {
    const poster = await captureVideoPoster(source);
    if (poster) return poster;
  }
  return null;
}

function queueVideoThumbnail(memory: Memory): Promise<string | null> {
  const memoryId = memory.id;
  const cached = videoThumbCache.get(memoryId);
  if (cached) return Promise.resolve(cached);
  try {
    const stored = window.localStorage.getItem(`uci-video-thumb-${memoryId}`);
    if (stored && stored.startsWith("data:image/") && stored.length > 2000) {
      videoThumbCache.set(memoryId, stored);
      return Promise.resolve(stored);
    }
    if (stored) window.localStorage.removeItem(`uci-video-thumb-${memoryId}`);
  } catch { /* abaikan */ }
  return (async () => {
    if (videoThumbActive >= 2) {
      await new Promise<void>((resolve) => videoThumbWaiters.push(resolve));
    }
    videoThumbActive += 1;
    try {
      const blob = await captureThumbnailFor(memory);
      if (!blob) return null; // kegagalan tidak di-cache, bisa dicoba lagi
      const dataUrl = await new Promise<string | null>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
      if (dataUrl && dataUrl.length > 2000) {
        videoThumbCache.set(memoryId, dataUrl);
        try { window.localStorage.setItem(`uci-video-thumb-${memoryId}`, dataUrl); } catch { /* penuh, abaikan */ }
        return dataUrl;
      }
      return null;
    } finally {
      videoThumbActive -= 1;
      videoThumbWaiters.shift()?.();
    }
  })();
}

function VideoThumbnail({ memory }: { memory: Memory }) {
  const [thumb, setThumb] = useState<string | null>(
    () => memory.display_url || videoThumbCache.get(memory.id) || null,
  );
  const [posterFellBack, setPosterFellBack] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (thumb) return;
    const node = ref.current;
    if (!node) return;
    let cancelled = false;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        void queueVideoThumbnail(memory).then((result) => {
          if (!cancelled && result) setThumb(result);
        });
      },
      { rootMargin: "200px" },
    );
    observer.observe(node);
    return () => { cancelled = true; observer.disconnect(); };
  }, [memory.display_url, memory.id, thumb]);

  return (
    <span className="video-thumb" ref={ref}>
      {thumb ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          alt=""
          className="video-thumb-img"
          onError={() => {
            // Poster R2 langsung terblokir: mundur ke proxy domain sendiri.
            if (!posterFellBack && memory.display_url) {
              setPosterFellBack(true);
              setThumb(`/api/original?id=${memory.id}&variant=poster`);
            } else {
              setThumb(null);
            }
          }}
          src={thumb}
        />
      ) : null}
    </span>
  );
}

// Buat varian tampilan WebP ringan (maks 1600px, kualitas 80) di browser.
// File aslinya tidak disentuh sama sekali. GIF dilewati agar animasinya
// tetap hidup; kegagalan apa pun berarti tampil memakai file asli.
async function createDisplayVariant(file: File): Promise<Blob | null> {
  if (file.type === "image/gif") return null;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    return await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/webp", 0.8),
    );
  } catch {
    return null;
  }
}

function resolveCategory(choice: string, custom: string): string {
  return choice === CUSTOM_CATEGORY
    ? sanitizeCategoryLabel(custom)
    : choice;
}

function displayCategory(
  category: string | null | undefined,
): string | null {
  if (!category) return null;
  return category === LEGACY_CATEGORY ? DEFAULT_CATEGORY : category;
}

function formatCommentTimestamp(timestamp: string) {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "Waktu tidak valid";

  const now = new Date();
  const elapsed = Math.max(0, now.getTime() - date.getTime());
  if (elapsed < 1000) return "baru saja";
  if (elapsed < 60_000) {
    return `${Math.floor(elapsed / 1000)} detik yang lalu`;
  }
  if (elapsed < 3_600_000) {
    return `${Math.floor(elapsed / 60_000)} menit yang lalu`;
  }
  if (elapsed < 86_400_000) {
    return `${Math.floor(elapsed / 3_600_000)} jam yang lalu`;
  }

  const oneYearAgo = new Date(now);
  oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const year = date.getTime() <= oneYearAgo.getTime()
    ? `-${date.getFullYear()}`
    : "";
  return `${day}-${month}${year}`;
}

function memoryDisplayDate(memory: Memory) {
  const match = memory.memory_date?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }
  const created = new Date(memory.created_at);
  return Number.isNaN(created.getTime()) ? null : created;
}

function formatMemoryDate(memory: Memory) {
  const date = memoryDisplayDate(memory);
  if (!date) return "";
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

function memoryMonthLabel(memory: Memory) {
  const date = memoryDisplayDate(memory);
  if (!date) return "Tanggal tidak tercatat";
  return new Intl.DateTimeFormat("id-ID", {
    month: "long",
    year: "numeric",
  }).format(date);
}

const REVEAL_TILTS = ["1.1deg", "-0.9deg", "0.7deg", "-1.2deg"];

function revealStyle(index: number): React.CSSProperties {
  return {
    "--reveal-delay": `${(index % 4) * 70}ms`,
    "--reveal-tilt": REVEAL_TILTS[index % REVEAL_TILTS.length],
  } as React.CSSProperties;
}

// Status like disimpan satu kali di komponen induk (MemoryGallery) dan
// dipakai bersama oleh kartu galeri dan lightbox, supaya keduanya selalu
// menampilkan angka dan status hati yang sama.
type LikeState = {
  count: number;
  liked: boolean;
};

// Catatan sinkronisasi per kenangan, di luar state React agar logika
// optimistic update tidak memicu render ulang.
type LikeSyncEntry = {
  // Status terakhir yang dikonfirmasi server.
  confirmed: LikeState | null;
  // Niat terakhir pengguna yang belum tentu terkonfirmasi server.
  desired: boolean | null;
  // Pump POST/DELETE untuk kenangan ini sedang berjalan.
  inFlight: boolean;
  // GET status awal sedang berjalan.
  loading: boolean;
  // Pengguna sudah menekan tombol suka; hasil GET yang lebih lama dari
  // tekanan itu tidak boleh menimpa tampilan.
  touched: boolean;
};

function getLikeSyncEntry(
  map: Map<string, LikeSyncEntry>,
  memoryId: string,
): LikeSyncEntry {
  let entry = map.get(memoryId);
  if (!entry) {
    entry = {
      confirmed: null,
      desired: null,
      inFlight: false,
      loading: false,
      touched: false,
    };
    map.set(memoryId, entry);
  }
  return entry;
}

// Judul sampul dengan animasi scramble: huruf-huruf berputar acak lalu
// menetap dari kiri ke kanan. Lebar tiap huruf dikunci oleh huruf aslinya
// (ghost tak terlihat) agar tata letak tidak bergeser selama animasi.
// Teks asli tetap terbaca pembaca layar lewat aria-label.
const COVER_TITLE_SEGMENTS = [
  { text: "Buku galeri ", highlight: false },
  { text: "uciii & hapiss", highlight: true },
] as const;
const COVER_TITLE_TEXT = COVER_TITLE_SEGMENTS.map((s) => s.text).join("");
const SCRAMBLE_GLYPHS = "abcdefghijklmnopqrstuvwxyz";

function ScrambleCoverTitle() {
  const [display, setDisplay] = useState<string[]>(() =>
    COVER_TITLE_TEXT.split(""),
  );
  const frameRef = useRef<number | null>(null);
  const runningRef = useRef(false);

  const play = useCallback(() => {
    if (runningRef.current) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    runningRef.current = true;
    const chars = COVER_TITLE_TEXT.split("");
    const start = performance.now();
    const tick = (now: number) => {
      const elapsed = now - start;
      let done = true;
      const next = chars.map((char, index) => {
        if (char === " ") return char;
        // Huruf menetap bergiliran dari kiri; sebelum gilirannya ia
        // berganti-ganti acak, huruf besar tetap huruf besar.
        const settleAt = 250 + index * 55;
        if (elapsed >= settleAt) return char;
        done = false;
        const glyph =
          SCRAMBLE_GLYPHS[Math.floor(Math.random() * SCRAMBLE_GLYPHS.length)];
        return char === char.toUpperCase() ? glyph.toUpperCase() : glyph;
      });
      setDisplay(next);
      if (!done) {
        frameRef.current = requestAnimationFrame(tick);
      } else {
        runningRef.current = false;
        frameRef.current = null;
      }
    };
    frameRef.current = requestAnimationFrame(tick);
  }, []);

  useEffect(() => {
    play();
    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      runningRef.current = false;
    };
  }, [play]);

  let offset = 0;
  return (
    <h1
      aria-label={COVER_TITLE_TEXT}
      className="cover-title"
      onMouseEnter={() => {
        // Putar ulang hanya untuk tetikus/trackpad, bukan sentuhan.
        if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
          play();
        }
      }}
    >
      <span aria-hidden="true">
        {COVER_TITLE_SEGMENTS.flatMap((segment) =>
          // Bungkus tiap kata utuh (nowrap) supaya kata tidak terpotong
          // baris di tengah; spasi antar kata tetap titik pindah baris.
          segment.text.split(/(\s+)/).filter(Boolean).map((word) => {
            const wordOffset = offset;
            offset += word.length;
            if (/^\s+$/.test(word)) return word;
            const wordChars = word.split("").map((char, i) => {
              const shown = display[wordOffset + i] ?? char;
              return (
                <span className="scramble-char" key={wordOffset + i}>
                  <span className="scramble-ghost">{char}</span>
                  <span className="scramble-face">{shown}</span>
                </span>
              );
            });
            return (
              <span
                className={
                  segment.highlight
                    ? "scramble-word cover-highlight"
                    : "scramble-word"
                }
                key={wordOffset}
              >
                {wordChars}
              </span>
            );
          }),
        )}
      </span>
    </h1>
  );
}

function MemoryCardStats({
  memoryId,
  likeCount,
  commentCount,
  onVisible,
}: {
  memoryId: string;
  likeCount: number | undefined;
  commentCount: number | undefined;
  onVisible: (memoryId: string) => void;
}) {
  const rootRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const node = rootRef.current;
    if (!node) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();

        // Angka like dan komentar dibaca dari store bersama milik induk;
        // kartu cukup memberi tahu bahwa ia terlihat agar keduanya dimuat.
        onVisible(memoryId);
      },
      { rootMargin: "240px" },
    );

    observer.observe(node);
    return () => {
      observer.disconnect();
    };
  }, [memoryId, onVisible]);

  return (
    <span className="polaroid-stats" ref={rootRef}>
      <span className="polaroid-stat">
        <Heart aria-hidden="true" size={13} />
        {likeCount !== undefined ? likeCount.toLocaleString("id-ID") : "…"}
      </span>
      <span className="polaroid-stat">
        <MessageCircle aria-hidden="true" size={13} />
        {commentCount !== undefined ? commentCount.toLocaleString("id-ID") : "…"}
      </span>
    </span>
  );
}

function MemoryLightbox({
  memory,
  neighbors,
  onClose,
  onMove,
  adminMode,
  deletingPhoto,
  onDeletePhoto,
  likeState,
  onEnsureLike,
  onToggleLike,
  onCommentCountChange,
  originalOpen,
  onOriginalOpenChange,
}: {
  memory: Memory;
  neighbors: Memory[];
  onClose: () => void;
  onMove: (direction: -1 | 1) => void;
  adminMode: boolean;
  deletingPhoto: boolean;
  onDeletePhoto: () => void;
  likeState: LikeState | undefined;
  onEnsureLike: (memoryId: string) => void;
  onToggleLike: (memoryId: string) => void;
  onCommentCountChange: (memoryId: string, delta: number) => void;
  originalOpen: boolean;
  onOriginalOpenChange: (open: boolean) => void;
}) {
  const [downloading, setDownloading] = useState(false);
  const photos = memoryPhotos(memory);
  const isCarousel = photos.length > 1;
  const [photoIndex, setPhotoIndex] = useState(0);
  const safePhotoIndex = Math.min(photoIndex, photos.length - 1);
  const currentPhoto = photos[safePhotoIndex];
  const swipeRef = useRef<{ x: number; y: number; swiped: boolean } | null>(null);
  const suppressClickRef = useRef(false);
  const setOriginalOpen = onOriginalOpenChange;
  const [originalLoading, setOriginalLoading] = useState(false);
  const [originalReady, setOriginalReady] = useState(false);
  const [zoom, setZoom] = useState({ scale: 1, x: 0, y: 0 });
  const [comments, setComments] = useState<MemoryComment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(true);
  const [commentsError, setCommentsError] = useState("");
  const [authorName, setAuthorName] = useState("");
  const [commentText, setCommentText] = useState("");
  const [replyText, setReplyText] = useState("");
  const [replyingToId, setReplyingToId] = useState<string | null>(null);
  const [submittingComment, setSubmittingComment] = useState(false);
  const [deletingCommentId, setDeletingCommentId] = useState("");
  const rootComments = useMemo(
    () => comments.filter((comment) => comment.parent_comment_id === null),
    [comments],
  );
  const repliesByParent = useMemo(() => {
    const grouped = new Map<string, MemoryComment[]>();
    for (const comment of comments) {
      if (!comment.parent_comment_id) continue;
      const replies = grouped.get(comment.parent_comment_id) ?? [];
      replies.push(comment);
      grouped.set(comment.parent_comment_id, replies);
    }
    return grouped;
  }, [comments]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const memoryIdRef = useRef(memory.id);
  useEffect(() => {
    memoryIdRef.current = memory.id;
  }, [memory.id]);
  const [shownMemoryId, setShownMemoryId] = useState(memory.id);

  // The lightbox stays mounted while navigating between photos (it is no
  // longer remounted per photo), so reset the per-photo state during
  // render whenever a different photo is shown.
  if (shownMemoryId !== memory.id) {
    setShownMemoryId(memory.id);
    setPhotoIndex(0);
    setDownloading(false);
    setOriginalLoading(false);
    setOriginalReady(false);
    setZoom({ scale: 1, x: 0, y: 0 });
    setComments([]);
    setCommentsLoading(true);
    setCommentsError("");
    setAuthorName("");
    setCommentText("");
    setReplyText("");
    setReplyingToId(null);
    setSubmittingComment(false);
    setDeletingCommentId("");
  }

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [memory.id]);

  // Preload the previous/next photos (the exact renditions the lightbox
  // displays) so navigating swaps instantly, with no blank frame while
  // the next photo is still loading.
  useEffect(() => {
    for (const neighbor of neighbors) {
      if (neighbor.media_type !== "image") continue;
      const { props } = getImageProps({
        alt: "",
        fill: true,
        quality: 90,
        sizes: "(max-width: 620px) calc(100vw - 68px), 524px",
        src: displayImageUrl(neighbor),
      });
      const preloader = new window.Image();
      if (props.srcSet) preloader.srcset = props.srcSet;
      if (props.sizes) preloader.sizes = props.sizes;
      preloader.src = props.src;
      void preloader.decode().catch(() => undefined);
    }
  }, [neighbors]);

  // Status like dibaca dari store bersama milik induk (kartu yang terlihat
  // biasanya sudah memuatnya lebih dulu, jadi angka langsung benar); efek
  // ini hanya memastikan datanya diminta bila belum ada.
  useEffect(() => {
    onEnsureLike(memory.id);
  }, [memory.id, onEnsureLike]);

  useEffect(() => {
    let active = true;

    async function loadComments() {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) {
        setCommentsError(
          "Komentar belum tersedia karena Supabase belum terhubung.",
        );
        setCommentsLoading(false);
        return;
      }

      try {
        const { data, error } = await supabase
          .from("memory_comments")
          .select(
            "id,memory_id,parent_comment_id,author_name,content,created_at",
          )
          .is("parent_comment_id", null)
          .eq("memory_id", memory.id)
          .order("created_at", { ascending: false })
          .limit(50);

        if (!active) return;
        if (error) {
          setCommentsError(error.message);
          return;
        }

        const roots = data as MemoryComment[];
        if (!roots.length) {
          setComments([]);
          return;
        }

        const { data: replies, error: repliesError } = await supabase
          .from("memory_comments")
          .select(
            "id,memory_id,parent_comment_id,author_name,content,created_at",
          )
          .in(
            "parent_comment_id",
            roots.map((comment) => comment.id),
          )
          .eq("memory_id", memory.id)
          .order("created_at", { ascending: true });

        if (!active) return;
        if (repliesError) {
          setComments(roots);
          setCommentsError(`Balasan gagal dimuat: ${repliesError.message}`);
        } else {
          setComments([...roots, ...(replies as MemoryComment[])]);
        }
      } catch (error) {
        if (active) {
          setCommentsError(
            error instanceof Error ? error.message : "Komentar gagal dimuat.",
          );
        }
      } finally {
        if (active) setCommentsLoading(false);
      }
    }

    void Promise.resolve().then(loadComments);
    return () => {
      active = false;
    };
  }, [memory.id]);

  async function deleteComment(comment: MemoryComment) {
    if (!window.confirm("Hapus komentar ini?")) return;
    setDeletingCommentId(comment.id);

    try {
      const response = await fetch(`/api/admin/comments/${comment.id}`, {
        method: "DELETE",
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error || "Komentar gagal dihapus.");

      // Menghapus komentar induk ikut menghapus balasannya (cascade di
      // database), jadi angka di kartu berkurang sejumlah baris yang
      // benar-benar hilang, bukan selalu satu.
      const removedCount = comments.filter(
        (item) =>
          item.id === comment.id ||
          (comment.parent_comment_id === null &&
            item.parent_comment_id === comment.id),
      ).length;
      setComments((current) =>
        current.filter(
          (item) =>
            item.id !== comment.id &&
            (comment.parent_comment_id !== null ||
              item.parent_comment_id !== comment.id),
        ),
      );
      if (removedCount > 0) onCommentCountChange(memory.id, -removedCount);
      toast.success("Komentar dihapus.");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Komentar gagal dihapus.",
      );
    } finally {
      setDeletingCommentId("");
    }
  }

  async function submitComment(
    event: React.FormEvent<HTMLFormElement>,
    parentCommentId: string | null = null,
  ) {
    event.preventDefault();
    const content = (parentCommentId ? replyText : commentText).trim();
    const name = authorName.trim();
    if (!content) {
      toast.error("Tulis komentar terlebih dahulu.");
      return;
    }
    if (content.length > 500 || name.length > 40) {
      toast.error(
        "Nama maksimal 40 karakter dan komentar maksimal 500 karakter.",
      );
      return;
    }

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      toast.error("Supabase belum terhubung.");
      return;
    }

    setSubmittingComment(true);
    try {
      const { data, error } = await supabase
        .from("memory_comments")
        .insert({
          memory_id: memory.id,
          parent_comment_id: parentCommentId,
          author_name: name,
          content,
        })
        .select(
          "id,memory_id,parent_comment_id,author_name,content,created_at",
        )
        .single();

      if (error) {
        toast.error(`Komentar gagal dikirim: ${error.message}`);
      } else {
        const newComment = data as MemoryComment;
        setComments((current) => [...current, newComment]);
        onCommentCountChange(memory.id, 1);
        if (parentCommentId) {
          setReplyText("");
          setReplyingToId(null);
          toast.success("Balasan terkirim.");
        } else {
          setCommentText("");
          toast.success("Komentar terkirim.");
        }
      }
    } catch (error) {
      toast.error(
        error instanceof Error
          ? `Komentar gagal dikirim: ${error.message}`
          : "Komentar gagal dikirim.",
      );
    } finally {
      setSubmittingComment(false);
    }
  }

  function scrollToComments() {
    document
      .getElementById("lightbox-comments")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // Pencet foto untuk membuka kualitas asli (file original di R2, tanpa
  // optimizer) memenuhi layar. Sengaja TIDAK memakai Fullscreen API:
  // di laptop mode itu membuat overlay tampil hitam. Overlay fixed
  // inset-0 saja sudah memenuhi layar di semua perangkat. Versi ringan
  // ditampilkan duluan sebagai penahan supaya tidak pernah hitam kosong,
  // lalu ditukar ke file asli begitu selesai dimuat. Bisa dizoom:
  // cubit dua jari, roda mouse, atau klik/ketuk dua kali; saat zoom,
  // seret untuk menggeser. Pencet sekali (tanpa zoom) atau Esc menutup.
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<{ distance: number; scale: number } | null>(null);
  const dragRef = useRef<{ x: number; y: number; moved: boolean } | null>(
    null,
  );
  const clickTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef(0);

  function clampZoom(scale: number, x: number, y: number) {
    const nextScale = Math.min(5, Math.max(1, scale));
    if (nextScale === 1) return { scale: 1, x: 0, y: 0 };
    const limitX = (window.innerWidth * (nextScale - 1)) / 2;
    const limitY = (window.innerHeight * (nextScale - 1)) / 2;
    return {
      scale: nextScale,
      x: Math.min(limitX, Math.max(-limitX, x)),
      y: Math.min(limitY, Math.max(-limitY, y)),
    };
  }

  // Penahan yang pasti sudah ada di cache browser: rendisi optimizer
  // yang sama dengan yang tampil di lightbox (atau WebP ringan bila
  // ada). Overlay menampilkan ini duluan seketika, jadi tidak pernah
  // hitam kosong sambil menunggu file asli yang besar.
  // File asli diambil langsung dari R2 (lebih cepat). Bila r2.dev
  // terblokir di jaringan pengunjung, onError/preload gagal mundur
  // ke proxy /api/original di domain sendiri. Penahan lewat optimizer.
  const placeholderSrc = `/_next/image?url=${encodeURIComponent(
    currentPhoto.display_url || currentPhoto.url,
  )}&w=1080&q=75`;
  const [originalSrc, setOriginalSrc] = useState(currentPhoto.url);
  useEffect(() => { setOriginalSrc(currentPhoto.url); }, [memory.id, currentPhoto.url]);
  const [overlayImgLoaded, setOverlayImgLoaded] = useState(false);

  function openOriginalQuality() {
    if (memory.media_type === "video" || originalOpen) return;
    setOverlayImgLoaded(false);
    setOriginalOpen(true);
  }

  // Muat file asli di latar begitu overlay dibuka (juga saat dibuka
  // kembali lewat tombol forward browser).
  useEffect(() => {
    if (!originalOpen) return;
    void Promise.resolve().then(() => {
      setZoom({ scale: 1, x: 0, y: 0 });
      setOriginalReady(false);
      setOriginalLoading(true);
    });
    const targetId = memory.id;
    const preloader = new window.Image();
    // Jangan gerbangi penukaran pada decode(): promise itu bisa
    // menolak (EncodingError) untuk gambar lintas-origin tanpa CORS
    // dari r2.dev walaupun gambarnya sendiri termuat baik sebagai
    // <img>. Pakai onload/onerror biasa; kalaupun preload gagal,
    // tetap tukar src overlay ke file asli dan biarkan <img> overlay
    // yang memutuskan (onError-nya mengembalikan penahan + toast).
    preloader.onload = () => {
      if (memoryIdRef.current !== targetId) return;
      setOriginalReady(true);
      setOriginalLoading(false);
    };
    preloader.onerror = () => {
      if (memoryIdRef.current !== targetId) return;
      const proxy = `/api/original?id=${targetId}&index=${safePhotoIndex}`;
      if (originalSrc !== proxy) {
        setOriginalSrc(proxy);
        return;
      }
      setOriginalReady(true);
      setOriginalLoading(false);
    };
    preloader.src = originalSrc;
  }, [originalOpen, memory.id, originalSrc]);

  function closeOriginalQuality() {
    if (clickTimerRef.current) window.clearTimeout(clickTimerRef.current);
    clickTimerRef.current = null;
    pointersRef.current.clear();
    pinchRef.current = null;
    dragRef.current = null;
    setOriginalOpen(false);
    setOriginalLoading(false);
    setOriginalReady(false);
    setOverlayImgLoaded(false);
    setZoom({ scale: 1, x: 0, y: 0 });
  }

  function toggleZoom(clientX: number, clientY: number) {
    setZoom((current) => {
      if (current.scale > 1) return { scale: 1, x: 0, y: 0 };
      const scale = 2.5;
      const offsetX = clientX - window.innerWidth / 2;
      const offsetY = clientY - window.innerHeight / 2;
      return clampZoom(scale, -offsetX * (scale - 1), -offsetY * (scale - 1));
    });
  }

  function onOverlayPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    pointersRef.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    if (pointersRef.current.size === 2) {
      const [a, b] = [...pointersRef.current.values()];
      pinchRef.current = {
        distance: Math.hypot(a.x - b.x, a.y - b.y),
        scale: zoom.scale,
      };
      dragRef.current = null;
    } else {
      dragRef.current = { x: event.clientX, y: event.clientY, moved: false };
    }
  }

  function onOverlayPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (!pointersRef.current.has(event.pointerId)) return;
    const previous = pointersRef.current.get(event.pointerId)!;
    pointersRef.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    if (pointersRef.current.size === 2 && pinchRef.current) {
      const [a, b] = [...pointersRef.current.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchRef.current.distance > 0) {
        const scale =
          pinchRef.current.scale * (distance / pinchRef.current.distance);
        setZoom((current) => clampZoom(scale, current.x, current.y));
      }
      return;
    }
    if (dragRef.current && zoom.scale > 1) {
      const dx = event.clientX - previous.x;
      const dy = event.clientY - previous.y;
      if (Math.abs(event.clientX - dragRef.current.x) > 6 || Math.abs(event.clientY - dragRef.current.y) > 6)
        dragRef.current.moved = true;
      if (dragRef.current.moved)
        setZoom((current) =>
          clampZoom(current.scale, current.x + dx, current.y + dy),
        );
    }
  }

  function onOverlayPointerUp(event: React.PointerEvent<HTMLDivElement>) {
    const wasPinching = pointersRef.current.size >= 2;
    pointersRef.current.delete(event.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current = null;
    if (wasPinching) {
      dragRef.current = null;
      return;
    }
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag || drag.moved) return;
    // Ketuk/klik: dua kali cepat = zoom, sekali = tutup (ditunda
    // sebentar menunggu kemungkinan ketukan kedua). Saat sedang zoom,
    // ketuk sekali tidak menutup supaya tidak sengaja keluar.
    const now = Date.now();
    if (now - lastTapRef.current < 300) {
      lastTapRef.current = 0;
      if (clickTimerRef.current) window.clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
      toggleZoom(event.clientX, event.clientY);
      return;
    }
    lastTapRef.current = now;
    if (zoom.scale > 1) return;
    clickTimerRef.current = window.setTimeout(() => {
      clickTimerRef.current = null;
      closeOriginalQuality();
    }, 300);
  }

  function onOverlayWheel(event: React.WheelEvent<HTMLDivElement>) {
    const factor = Math.exp(-event.deltaY * 0.0015);
    setZoom((current) =>
      clampZoom(current.scale * factor, current.x, current.y),
    );
  }

  async function downloadOriginal() {
    setDownloading(true);
    try {
      // Server mengambilkan file aslinya dari penyimpanan (R2 atau
      // Supabase lama) apa adanya, tanpa kompresi dan format tetap asli.
      const response = await fetch(`/api/download?id=${memory.id}&index=${safePhotoIndex}`);
      if (!response.ok) {
        const result: { error?: string } = await response
          .json()
          .catch(() => ({}));
        throw new Error(result.error || "File gagal diambil.");
      }
      const data = await response.blob();
      const disposition = response.headers.get("content-disposition") ?? "";
      const filename =
        disposition.match(/filename\*=UTF-8''([^;]+)/)?.[1] ??
        disposition.match(/filename="([^"]+)"/)?.[1] ??
        "uci-memory";
      const objectUrl = URL.createObjectURL(data);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = decodeURIComponent(filename);
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      toast.success(
        `${memory.media_type === "video" ? "Video" : "Foto"} berhasil diunduh.`,
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? `${memory.media_type === "video" ? "Video" : "Foto"} gagal diunduh: ${error.message}`
          : "Foto gagal diunduh.",
      );
    } finally {
      setDownloading(false);
    }
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (originalOpen) {
        if (event.key === "Escape") closeOriginalQuality();
        return;
      }
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowLeft") {
        if (isCarousel && safePhotoIndex > 0) setPhotoIndex(safePhotoIndex - 1);
        else onMove(-1);
      }
      if (event.key === "ArrowRight") {
        if (isCarousel && safePhotoIndex < photos.length - 1)
          setPhotoIndex(safePhotoIndex + 1);
        else onMove(1);
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, onMove, originalOpen, isCarousel, safePhotoIndex, photos.length]);

  const liked = likeState?.liked ?? false;

  return (
    <div
      className="lightbox-backdrop lightbox-enter"
      onClick={onClose}
      role="presentation"
    >
      <section
        aria-label={memory.title}
        aria-modal="true"
        className="lightbox lightbox-panel-enter"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
      >
        <div className="detail-head">
          <h2 className="detail-caption">{memory.title}</h2>
          <button
            aria-label="Tutup detail"
            className="detail-close"
            onClick={onClose}
            type="button"
          >
            <X size={20} />
          </button>
        </div>
        <div className="detail-scroll" ref={scrollRef}>
          <div
            aria-label={
              memory.media_type === "video"
                ? undefined
                : "Pencet untuk melihat kualitas asli layar penuh"
            }
            className={`detail-media${
              memory.media_type === "video" ? "" : " is-photo"
            }`}
            onClick={
              memory.media_type === "video"
                ? undefined
                : () => {
                    if (suppressClickRef.current) {
                      suppressClickRef.current = false;
                      return;
                    }
                    openOriginalQuality();
                  }
            }
            onPointerDown={
              isCarousel
                ? (event) => {
                    swipeRef.current = {
                      x: event.clientX,
                      y: event.clientY,
                      swiped: false,
                    };
                  }
                : undefined
            }
            onPointerUp={
              isCarousel
                ? (event) => {
                    const start = swipeRef.current;
                    swipeRef.current = null;
                    if (!start) return;
                    const dx = event.clientX - start.x;
                    const dy = event.clientY - start.y;
                    if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.4) {
                      suppressClickRef.current = true;
                      setPhotoIndex((current) =>
                        Math.min(
                          photos.length - 1,
                          Math.max(0, current + (dx < 0 ? 1 : -1)),
                        ),
                      );
                    }
                  }
                : undefined
            }
            onKeyDown={
              memory.media_type === "video"
                ? undefined
                : (event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      openOriginalQuality();
                    }
                  }
            }
            role={memory.media_type === "video" ? undefined : "button"}
            tabIndex={memory.media_type === "video" ? undefined : 0}
          >
            {memory.media_type === "video" ? (
              <DetailVideo memory={memory} />
            ) : isCarousel ? (
              <>
                <span
                  className="carousel-track"
                  style={{
                    transform: `translateX(-${safePhotoIndex * 100}%)`,
                  }}
                >
                  {photos.map((photo, index) => (
                    <span className="carousel-slide" key={photo.url}>
                      <Image
                        alt={`${memory.title} foto ${index + 1} dari ${photos.length}`}
                        fill
                        preload={index === 0}
                        quality={90}
                        sizes="(max-width: 620px) calc(100vw - 68px), 524px"
                        src={photo.display_url || photo.url}
                      />
                    </span>
                  ))}
                </span>
                <span className="carousel-count">
                  {safePhotoIndex + 1}/{photos.length}
                </span>
                <button
                  aria-label="Foto sebelumnya"
                  className="carousel-arrow carousel-arrow-prev"
                  disabled={safePhotoIndex === 0}
                  onClick={(event) => {
                    event.stopPropagation();
                    setPhotoIndex(Math.max(0, safePhotoIndex - 1));
                  }}
                  type="button"
                >
                  <ArrowLeft size={18} />
                </button>
                <button
                  aria-label="Foto berikutnya"
                  className="carousel-arrow carousel-arrow-next"
                  disabled={safePhotoIndex === photos.length - 1}
                  onClick={(event) => {
                    event.stopPropagation();
                    setPhotoIndex(
                      Math.min(photos.length - 1, safePhotoIndex + 1),
                    );
                  }}
                  type="button"
                >
                  <ArrowRight size={18} />
                </button>
                <span className="carousel-dots">
                  {photos.map((photo, index) => (
                    <button
                      aria-label={`Ke foto ${index + 1}`}
                      aria-current={index === safePhotoIndex}
                      className={`carousel-dot${index === safePhotoIndex ? " is-active" : ""}`}
                      key={photo.url}
                      onClick={(event) => {
                        event.stopPropagation();
                        setPhotoIndex(index);
                      }}
                      type="button"
                    />
                  ))}
                </span>
              </>
            ) : (
              <Image
                alt={memory.title}
                fill
                preload
                quality={90}
                sizes="(max-width: 620px) calc(100vw - 68px), 524px"
                src={displayImageUrl(memory)}
              />
            )}
            {memory.is_favorite && (
              <span className="detail-fav" title="Favorit">
                <Star fill="currentColor" size={13} />
              </span>
            )}
          </div>
          <div className="detail-meta">
            <span>{formatMemoryDate(memory)}</span>
            {memory.uploader ? (
              <span className="detail-pill">dari {memory.uploader}</span>
            ) : null}
            {displayCategory(memory.category) ? (
              <span className="detail-pill">
                {displayCategory(memory.category)}
              </span>
            ) : null}
            {memory.media_type === "video" && <span>Video</span>}
          </div>
          {memory.description && memory.description !== memory.title && (
            <p className="detail-description">{memory.description}</p>
          )}
          <div className="detail-actions">
            <button
              aria-label={liked ? "Batal menyukai kenangan" : "Sukai kenangan"}
              aria-pressed={liked}
              className={`detail-action detail-like${liked ? " is-liked" : ""}`}
              onClick={() => onToggleLike(memory.id)}
              type="button"
            >
              <Heart fill={liked ? "currentColor" : "none"} size={18} />
              <span>
                {likeState ? likeState.count.toLocaleString("id-ID") : "…"}
              </span>
            </button>
            <button
              aria-label={`Lihat komentar, ${comments.length} komentar`}
              className="detail-action"
              onClick={scrollToComments}
              type="button"
            >
              <MessageCircle size={18} />
              <span>{comments.length.toLocaleString("id-ID")}</span>
            </button>
            <button
              aria-label={
                memory.media_type === "video" ? "Unduh video" : "Unduh foto"
              }
              className="detail-action"
              disabled={downloading}
              onClick={() => void downloadOriginal()}
              type="button"
            >
              <Download size={17} />
              <span>{downloading ? "Mengunduh" : "Unduh"}</span>
            </button>
            {adminMode && (
              <button
                aria-label={
                  memory.media_type === "video" ? "Hapus video" : "Hapus foto"
                }
                className="detail-action detail-delete"
                disabled={deletingPhoto}
                onClick={onDeletePhoto}
                type="button"
              >
                <Trash2 size={16} />
                <span>{deletingPhoto ? "Menghapus" : "Hapus"}</span>
              </button>
            )}
          </div>
          {memory.media_type !== "video" && (
            <p className="detail-download-note">
              pencet gambar untuk layar penuh yaww
            </p>
          )}
          <nav aria-label="Navigasi kenangan" className="detail-nav">
            <button
              aria-label="Kenangan sebelumnya"
              className="detail-nav-button"
              onClick={() => onMove(-1)}
              type="button"
            >
              <ArrowLeft size={16} />
              <span>Sebelum</span>
            </button>
            <button
              aria-label="Kenangan berikutnya"
              className="detail-nav-button"
              onClick={() => onMove(1)}
              type="button"
            >
              <span>Berikut</span>
              <ArrowRight size={16} />
            </button>
          </nav>
          <section
            aria-label="Komentar Foto"
            className="detail-comments"
            id="lightbox-comments"
          >
            <h3
              className="detail-comments-title"
              id="lightbox-comments-title"
              tabIndex={-1}
            >
              Komentar <span>{comments.length}</span>
            </h3>
            <div aria-live="polite" className="comment-list">
              {commentsLoading ? (
                <p className="comment-status">Memuat komentar...</p>
              ) : commentsError ? (
                <p className="comment-status comment-error">{commentsError}</p>
              ) : comments.length ? (
                rootComments.map((comment) => {
                  const replies = repliesByParent.get(comment.id) ?? [];
                  return (
                    <article className="comment-item" key={comment.id}>
                      <div className="comment-line">
                        <strong className="comment-who">
                          {comment.author_name.trim() || "Teman"}
                        </strong>
                        <time
                          className="comment-timestamp"
                          dateTime={comment.created_at}
                        >
                          {formatCommentTimestamp(comment.created_at)}
                        </time>
                        {adminMode && (
                          <button
                            aria-label="Hapus komentar"
                            className="comment-delete"
                            disabled={deletingCommentId === comment.id}
                            onClick={() => void deleteComment(comment)}
                            type="button"
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                      <p>{comment.content}</p>
                      <button
                        aria-controls={`reply-form-${comment.id}`}
                        aria-expanded={replyingToId === comment.id}
                        className="comment-reply-toggle"
                        onClick={() => {
                          setReplyingToId((current) =>
                            current === comment.id ? null : comment.id,
                          );
                          setReplyText("");
                        }}
                        type="button"
                      >
                        <CornerDownRight size={13} /> Balas
                      </button>
                      {replies.length > 0 && (
                        <div className="comment-replies">
                          {replies.map((reply) => (
                            <article
                              className="comment-item comment-reply-item"
                              key={reply.id}
                            >
                              <div className="comment-line">
                                <strong className="comment-who">
                                  {reply.author_name.trim() || "Teman"}
                                </strong>
                                <time
                                  className="comment-timestamp"
                                  dateTime={reply.created_at}
                                >
                                  {formatCommentTimestamp(reply.created_at)}
                                </time>
                                {adminMode && (
                                  <button
                                    aria-label="Hapus balasan"
                                    className="comment-delete"
                                    disabled={deletingCommentId === reply.id}
                                    onClick={() => void deleteComment(reply)}
                                    type="button"
                                  >
                                    <Trash2 size={12} />
                                  </button>
                                )}
                              </div>
                              <p>{reply.content}</p>
                            </article>
                          ))}
                        </div>
                      )}
                      {replyingToId === comment.id && (
                        <form
                          className="comment-reply-form"
                          id={`reply-form-${comment.id}`}
                          onSubmit={(event) =>
                            void submitComment(event, comment.id)
                          }
                        >
                          <input
                            aria-label={`Balasan untuk ${comment.author_name.trim() || "Teman"}`}
                            autoFocus
                            className="field"
                            maxLength={500}
                            onChange={(event) =>
                              setReplyText(event.target.value)
                            }
                            placeholder={`Balas ${comment.author_name.trim() || "Teman"}...`}
                            required
                            value={replyText}
                          />
                          <button
                            className="comment-submit comment-submit-small"
                            disabled={submittingComment || !replyText.trim()}
                            type="submit"
                          >
                            Kirim
                          </button>
                        </form>
                      )}
                    </article>
                  );
                })
              ) : (
                <p className="comment-status">
                  Belum ada yang menulis di halaman ini. Jadilah yang pertama!
                </p>
              )}
            </div>
            <form className="comment-form" onSubmit={submitComment}>
              <input
                aria-label="Nama pengomentar (opsional)"
                autoComplete="nickname"
                className="field"
                maxLength={40}
                onChange={(event) => setAuthorName(event.target.value)}
                placeholder="Namamu (opsional)"
                value={authorName}
              />
              <div className="comment-input-row">
                <input
                  aria-label="Tulis komentar"
                  className="field"
                  id="comment-input"
                  maxLength={500}
                  onChange={(event) => setCommentText(event.target.value)}
                  placeholder="Tulis komentar di buku ini..."
                  required
                  value={commentText}
                />
                <button
                  className="comment-submit"
                  disabled={submittingComment || !commentText.trim()}
                  type="submit"
                >
                  Kirim
                </button>
              </div>
            </form>
            <p className="comment-note">
              Komentar bersifat publik. Jangan tulis informasi pribadi.
            </p>
          </section>
        </div>
      </section>
      {originalOpen &&
        memory.media_type !== "video" &&
        createPortal(
        <div
          aria-label={`${memory.title}, kualitas asli layar penuh. Pencet untuk menutup, klik dua kali atau cubit untuk zoom.`}
          className="original-fullscreen"
          onClick={(event) => event.stopPropagation()}
          onPointerDown={onOverlayPointerDown}
          onPointerMove={onOverlayPointerMove}
          onPointerUp={onOverlayPointerUp}
          onPointerCancel={onOverlayPointerUp}
          onWheel={onOverlayWheel}
          role="button"
          tabIndex={0}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              closeOriginalQuality();
            }
          }}
        >
          {/* Versi ringan tampil duluan, ditukar file asli apa adanya
              dari R2 (tanpa optimizer) begitu selesai dimuat. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            alt={memory.title}
            className="original-fullscreen-img"
            draggable={false}
            onLoad={() => setOverlayImgLoaded(true)}
            onError={() => {
              const proxy = `/api/original?id=${memory.id}&index=${safePhotoIndex}`;
              if (originalReady && originalSrc !== proxy) {
                setOriginalSrc(proxy);
                return;
              }
              setOverlayImgLoaded(true);
              if (originalReady) {
                setOriginalReady(false);
                toast.error(
                  "Foto kualitas asli gagal dimuat, yang tampil versi ringannya.",
                );
              }
            }}
            src={originalReady ? originalSrc : placeholderSrc}
            style={{
              transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})`,
            }}
          />
          {(originalLoading || !overlayImgLoaded) && (
            <span className="detail-original-loading" role="status">
              <span className="detail-original-spinner" />
              Memuat kualitas asli...
            </span>
          )}
          <span className="original-fullscreen-hint">
            {zoom.scale > 1
              ? "Seret untuk menggeser · klik dua kali untuk kembali"
              : "Kualitas asli · klik dua kali / cubit untuk zoom · pencet untuk menutup"}
          </span>
        </div>,
        document.body,
        )}
    </div>
  );
}

function UploaderChooser({
  value,
  onChange,
}: {
  value: UploaderChoice;
  onChange: (value: UploaderChoice) => void;
}) {
  return (
    <div className="form-field">
      <span className="form-field-label" id="uploader-label">
        Diunggah oleh
      </span>
      <div aria-labelledby="uploader-label" className="uploader-pills" role="group">
        {UPLOADER_CHOICES.map((choice) => (
          <button
            aria-pressed={value === choice}
            className={`uploader-pill${value === choice ? " is-active" : ""}`}
            key={choice}
            onClick={() => onChange(choice)}
            type="button"
          >
            {choice}
          </button>
        ))}
      </div>
    </div>
  );
}

function CategoryChooser({
  value,
  custom,
  onChange,
  onCustomChange,
}: {
  value: string;
  custom: string;
  onChange: (value: string) => void;
  onCustomChange: (value: string) => void;
}) {
  return (
    <div className="form-field">
      <span className="form-field-label" id="category-label">
        Kategori
      </span>
      <div
        aria-labelledby="category-label"
        className="uploader-pills"
        role="group"
      >
        {[...CATEGORY_CHOICES, CUSTOM_CATEGORY].map((choice) => (
          <button
            aria-pressed={value === choice}
            className={`uploader-pill${value === choice ? " is-active" : ""}`}
            key={choice}
            onClick={() => onChange(choice)}
            type="button"
          >
            {choice}
          </button>
        ))}
      </div>
      {value === CUSTOM_CATEGORY && (
        <input
          aria-label="Kategori buatan sendiri"
          className="field"
          maxLength={MAX_CATEGORY_LENGTH}
          onChange={(event) => onCustomChange(event.target.value)}
          placeholder="Tulis kategorimu sendiri..."
          value={custom}
        />
      )}
    </div>
  );
}

const COVER_ROTATE_MS = 5000;
const COVER_SIZES = "(max-width: 700px) 88vw, 430px";

// Muat + dekode rendisi persis yang ditampilkan polaroid sampul, supaya
// foto pengganti sudah siap sebelum crossfade dimulai (tanpa kedip kosong).
function preloadCoverImage(memory: Memory): Promise<void> {
  const { props } = getImageProps({
    alt: "",
    fill: true,
    sizes: COVER_SIZES,
    src: displayImageUrl(memory),
  });
  const preloader = new window.Image();
  if (props.srcSet) preloader.srcset = props.srcSet;
  if (props.sizes) preloader.sizes = props.sizes;
  preloader.src = props.src;
  return preloader
    .decode()
    .then(() => undefined)
    .catch(() => undefined);
}

// Polaroid sampul. Bila ada minimal dua foto, foto berganti acak dengan
// crossfade halus; selain itu tampil statis persis seperti sebelumnya
// (kenangan terbaru, bisa berupa video). Bingkai, selotip, kemiringan,
// dan parallax tidak disentuh — yang memudar hanya isi dua lapisan slide.
function CoverPolaroid({
  fallback,
  onOpen,
  paused,
  pool,
}: {
  fallback: Memory;
  onOpen: (memory: Memory) => void;
  paused: boolean;
  pool: Memory[];
}) {
  const rotating = pool.length >= 2;
  const poolKey = pool.map((memory) => memory.id).join(",");
  const [slots, setSlots] = useState<(Memory | null)[]>(() => [
    pool[0] ?? fallback,
    null,
  ]);
  const [activeSlot, setActiveSlot] = useState(0);
  const [inView, setInView] = useState(true);
  const [tabVisible, setTabVisible] = useState(
    () => typeof document === "undefined" || !document.hidden,
  );
  const [reducedMotion, setReducedMotion] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const frameRef = useRef<HTMLButtonElement | null>(null);
  const poolRef = useRef(pool);
  const activeSlotRef = useRef(0);
  const slotsRef = useRef(slots);

  // Cerminkan nilai terbaru ke ref setelah render, agar loop rotasi di
  // dalam effect selalu membaca keadaan terkini tanpa render ulang.
  useEffect(() => {
    poolRef.current = pool;
    activeSlotRef.current = activeSlot;
    slotsRef.current = slots;
  });

  // Daftar foto berubah (unggah/hapus): mulai lagi dari foto terbaru.
  const [shownPoolKey, setShownPoolKey] = useState(poolKey);
  if (shownPoolKey !== poolKey) {
    setShownPoolKey(poolKey);
    setSlots([pool[0] ?? fallback, null]);
    setActiveSlot(0);
  }

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = (event: MediaQueryListEvent) =>
      setReducedMotion(event.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    const onVisibility = () => setTabVisible(!document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  useEffect(() => {
    const element = frameRef.current;
    if (!element || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) setInView(entry.isIntersecting);
      },
      { threshold: 0.05 },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [rotating]);

  const canRotate =
    rotating && !reducedMotion && !paused && inView && tabVisible;

  useEffect(() => {
    if (!canRotate) return;
    let cancelled = false;
    let busy = false;
    let flipFrame = 0;

    // Pilih foto berikutnya (tidak pernah yang sedang tampil) dan mulai
    // muat/dekode jauh sebelum waktunya berganti.
    let prepared: { memory: Memory; ready: Promise<void> } | null = null;
    const prepareNext = (excludeId: string | undefined) => {
      const candidates = poolRef.current.filter(
        (memory) => memory.id !== excludeId,
      );
      if (!candidates.length) {
        prepared = null;
        return;
      }
      const pick =
        candidates[Math.floor(Math.random() * candidates.length)];
      prepared = { memory: pick, ready: preloadCoverImage(pick) };
    };

    const currentDisplayed = () =>
      slotsRef.current[activeSlotRef.current] ?? undefined;
    prepareNext(currentDisplayed()?.id);

    const interval = window.setInterval(() => {
      if (busy) return;
      if (!prepared) {
        prepareNext(currentDisplayed()?.id);
        return;
      }
      const next = prepared;
      prepared = null;
      busy = true;
      void next.ready.then(() => {
        if (cancelled) return;
        const hidden = activeSlotRef.current === 0 ? 1 : 0;
        setSlots((previous) => {
          const copy = [...previous];
          copy[hidden] = next.memory;
          return copy;
        });
        // Dua frame jeda: lapisan tersembunyi sempat menggambar foto baru
        // pada opacity 0 dulu, baru crossfade dimulai.
        flipFrame = window.requestAnimationFrame(() => {
          flipFrame = window.requestAnimationFrame(() => {
            busy = false;
            if (cancelled) return;
            setActiveSlot(hidden);
            prepareNext(next.memory.id);
          });
        });
      });
    }, COVER_ROTATE_MS);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      if (flipFrame) window.cancelAnimationFrame(flipFrame);
    };
  }, [canRotate, poolKey]);

  if (!rotating) {
    return (
      <button
        aria-label={`Lihat kenangan: ${fallback.title}`}
        className="cover-polaroid"
        onClick={() => onOpen(fallback)}
        ref={frameRef}
        type="button"
      >
        <span aria-hidden="true" className="tape" />
        <span className="cover-polaroid-media">
          {fallback.media_type === "video" ? (
            <VideoThumbnail memory={fallback} />
          ) : (
            <Image
              alt=""
              fill
              preload
              sizes={COVER_SIZES}
              src={fallback.image_url}
            />
          )}
          {fallback.media_type === "video" && (
            <span className="polaroid-play">
              <Play fill="currentColor" size={20} />
            </span>
          )}
        </span>
        <span className="cover-polaroid-caption">{fallback.title}</span>
        <span className="cover-polaroid-meta">
          <span>{formatMemoryDate(fallback)}</span>
          {fallback.uploader ? (
            <span className="dari-pill">dari {fallback.uploader}</span>
          ) : null}
        </span>
      </button>
    );
  }

  const displayed = slots[activeSlot] ?? pool[0];

  return (
    <button
      aria-label={`Lihat kenangan: ${displayed.title}`}
      className="cover-polaroid"
      onClick={() => onOpen(displayed)}
      ref={frameRef}
      type="button"
    >
      <span aria-hidden="true" className="tape" />
      <span className="cover-polaroid-stack">
        {slots.map((slotMemory, index) =>
          slotMemory ? (
            <span
              aria-hidden={index !== activeSlot}
              className={`cover-slide${index === activeSlot ? " is-active" : ""}`}
              key={index}
            >
              <span className="cover-polaroid-media">
                <Image
                  alt=""
                  fill
                  preload={index === 0}
                  sizes={COVER_SIZES}
                  src={displayImageUrl(slotMemory)}
                />
              </span>
              <span className="cover-polaroid-caption">
                {slotMemory.title}
              </span>
              <span className="cover-polaroid-meta">
                <span>{formatMemoryDate(slotMemory)}</span>
                {slotMemory.uploader ? (
                  <span className="dari-pill">
                    dari {slotMemory.uploader}
                  </span>
                ) : null}
              </span>
            </span>
          ) : null,
        )}
      </span>
    </button>
  );
}

type RobloxAvatars = { hapis: string | null; uci: string | null };

const COVER_AVATAR_FIGURES = [
  { key: "hapis", name: "Hapis", alt: "Avatar Roblox Hapis" },
  { key: "uci", name: "Uci", alt: "Avatar Roblox Uci" },
] as const;

// Stiker avatar Roblox kedua pemilik buku, berdiri di kaki polaroid
// sampul. URL gambar diselesaikan server lewat /api/roblox-avatars agar
// selalu mengikuti pakaian yang sedang dipakai di Roblox. Slot tiap
// figur berukuran tetap sejak awal — saat memuat maupun gagal — supaya
// polaroid dan tata letak sampul tidak bergeser; figur yang gambarnya
// tidak tersedia cukup tidak menggambar apa pun di slotnya.
function CoverAvatars() {
  const [avatars, setAvatars] = useState<RobloxAvatars | null>(null);
  const [broken, setBroken] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    fetch("/api/roblox-avatars")
      .then((response) => (response.ok ? response.json() : null))
      .then((data: RobloxAvatars | null) => {
        if (!cancelled && data) {
          setAvatars({ hapis: data.hapis ?? null, uci: data.uci ?? null });
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div
      aria-label="Avatar Roblox Hapis dan Uci"
      className="cover-avatars"
      role="group"
    >
      {COVER_AVATAR_FIGURES.map((figure) => {
        const url = avatars?.[figure.key] ?? null;
        return (
          <figure
            className={`cover-avatar cover-avatar-${figure.key}`}
            key={figure.key}
          >
            <span className="cover-avatar-media">
              {url && !broken.has(figure.key) ? (
                // Gambar dari CDN Roblox (domain luar): <img> biasa memang
                // disengaja, bukan next/image.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  alt={figure.alt}
                  className="cover-avatar-img"
                  onError={() =>
                    setBroken((previous) =>
                      new Set(previous).add(figure.key),
                    )
                  }
                  src={url}
                />
              ) : null}
            </span>
            <figcaption className="cover-avatar-name">
              {figure.name}
            </figcaption>
          </figure>
        );
      })}
    </div>
  );
}

export function MemoryGallery() {
  const [memories, setMemories] = useState<Memory[]>([]);
  const [selected, setSelected] = useState<Memory | null>(null);
  const [originalOpen, setOriginalOpen] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [showPhotoUpload, setShowPhotoUpload] = useState(false);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoCaption, setVideoCaption] = useState("");
  const [caption, setCaption] = useState("");
  const [uploaderChoice, setUploaderChoice] = useState<UploaderChoice>("Hapis");
  const [categoryChoice, setCategoryChoice] =
    useState<string>(DEFAULT_CATEGORY);
  const [customCategory, setCustomCategory] = useState("");
  const chosenCategory = resolveCategory(categoryChoice, customCategory);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [videoUploadStatus, setVideoUploadStatus] = useState("");
  const [error, setError] = useState("");
  const [configured, setConfigured] = useState(true);
  const [missingVariables, setMissingVariables] = useState<string[]>([]);
  const [adminMode, setAdminMode] = useState(false);
  const [showAdminDialog, setShowAdminDialog] = useState(false);
  const [adminCode, setAdminCode] = useState("");
  const [adminError, setAdminError] = useState("");
  const [adminBusy, setAdminBusy] = useState(false);
  const [deletingPhoto, setDeletingPhoto] = useState(false);
  const coverRef = useRef<HTMLElement | null>(null);
  const featuredMemory = memories[0];
  // Kolam rotasi sampul: foto saja (tanpa video), maksimal 12 terbaru.
  const coverPool = useMemo(
    () =>
      memories
        .filter((memory) => memory.media_type === "image")
        .slice(0, 12),
    [memories],
  );
  const monthGroups = useMemo(() => {
    const groups: { label: string; items: Memory[] }[] = [];
    const byLabel = new Map<string, Memory[]>();
    for (const memory of memories) {
      const label = memoryMonthLabel(memory);
      const existing = byLabel.get(label);
      if (existing) {
        existing.push(memory);
      } else {
        const items = [memory];
        byLabel.set(label, items);
        groups.push({ label, items });
      }
    }
    return groups;
  }, [memories]);

  const previews = useMemo(
    () => files.map((file) => ({ file, url: URL.createObjectURL(file) })),
    [files],
  );
  const videoPreview = useMemo(
    () => (videoFile ? URL.createObjectURL(videoFile) : null),
    [videoFile],
  );

  useEffect(() => {
    return () =>
      previews.forEach((preview) => URL.revokeObjectURL(preview.url));
  }, [previews]);

  useEffect(() => {
    return () => {
      if (videoPreview) URL.revokeObjectURL(videoPreview);
    };
  }, [videoPreview]);

  useEffect(() => {
    if (!showPhotoUpload) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setShowPhotoUpload(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showPhotoUpload]);


  // Halaman selalu dibuka dari sampul: nonaktifkan pemulihan posisi
  // gulir bawaan browser dan mulai dari paling atas pada muatan awal.
  // Navigasi jangkar lewat menu selama halaman terbuka tidak terpengaruh
  // karena effect ini hanya berjalan sekali saat komponen dipasang.
  useEffect(() => {
    if ("scrollRestoration" in window.history) {
      window.history.scrollRestoration = "manual";
    }
    window.scrollTo(0, 0);
  }, []);

  // Navigasi back HP (tombol/gestur Android) menutup bertahap:
  // back sekali menutup layar penuh, back lagi menutup lightbox,
  // back berikutnya baru meninggalkan halaman seperti biasa.
  // Kedalaman lapisan disimpan di history.state.uciLayer
  // (0 = galeri, 1 = lightbox, 2 = layar penuh kualitas asli).
  const historyDepthRef = useRef(0);
  const desiredDepth = originalOpen && selected ? 2 : selected ? 1 : 0;
  const memoriesRef = useRef(memories);
  useEffect(() => {
    memoriesRef.current = memories;
  }, [memories]);

  useEffect(() => {
    // Normalisasi entri awal (mis. setelah reload saat lightbox
    // terbuka) supaya back pertama tidak terasa kosong.
    const state = window.history.state as { uciLayer?: number } | null;
    if (state?.uciLayer) {
      window.history.replaceState(
        { ...state, uciLayer: 0 },
        "",
        window.location.href,
      );
    }
    historyDepthRef.current = 0;

    function onPopState(event: PopStateEvent) {
      const layer =
        (event.state as { uciLayer?: number; uciMemoryId?: string } | null)
          ?.uciLayer ?? 0;
      historyDepthRef.current = layer;
      if (layer >= 1) {
        const memoryId = (
          event.state as { uciMemoryId?: string } | null
        )?.uciMemoryId;
        const memory = memoriesRef.current.find(
          (item) => item.id === memoryId,
        );
        if (memory) setSelected(memory);
      } else {
        setSelected(null);
      }
      setOriginalOpen(layer >= 2);
    }

    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    const current = historyDepthRef.current;
    if (desiredDepth > current) {
      // Buka lapisan baru: satu entri history per lapisan.
      for (let layer = current + 1; layer <= desiredDepth; layer += 1) {
        window.history.pushState(
          {
            ...(window.history.state as object | null),
            uciLayer: layer,
            uciMemoryId: selected?.id,
          },
          "",
          window.location.href,
        );
      }
      historyDepthRef.current = desiredDepth;
    } else if (desiredDepth < current) {
      // Ditutup lewat UI (ketuk/Esc/X/hapus): mundur di history
      // sejauh lapisan yang ditutup supaya tidak ada entri sisa
      // yang membuat back berikutnya terasa kosong. popstate yang
      // menyusul hanya menyelaraskan keadaan yang sudah sama.
      historyDepthRef.current = desiredDepth;
      window.history.go(desiredDepth - current);
    }
    // Pindah foto Sebelum/Berikut tidak mengubah kedalaman,
    // jadi tidak menambah entri history.
  }, [desiredDepth, selected?.id]);

  useEffect(() => {
    let active = true;
    async function checkAdminSession() {
      try {
        const response = await fetch("/api/admin/session", {
          cache: "no-store",
        });
        if (!response.ok)
          throw new Error("Status admin tidak dapat diperiksa.");
        const result: { authorized?: boolean } = await response.json();
        if (active) setAdminMode(result.authorized === true);
      } catch (error) {
        if (active) console.error("Could not check admin session:", error);
      }
    }

    void Promise.resolve().then(checkAdminSession);
    return () => {
      active = false;
    };
  }, []);

  const loadMemories = useCallback(async () => {
    await Promise.resolve();
    setLoading(true);
    setError("");

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setConfigured(false);
      setMissingVariables(getMissingSupabaseVariables());
      setLoading(false);
      return;
    }

    setConfigured(true);
    setMissingVariables([]);
    const allMemories: Memory[] = [];
    try {
      let requestedPage = 0;
      while (true) {
        const { data, error: queryError } = await supabase
          .from("memories")
          .select("*")
          .order("created_at", { ascending: false })
          .range(
            requestedPage * PAGE_SIZE,
            (requestedPage + 1) * PAGE_SIZE - 1,
          );

        if (queryError) {
          setError(queryError.message);
          setMemories(allMemories);
          return;
        }

        const batch = (data as Memory[]).map(withTitleOverride);
        allMemories.push(...batch);
        if (batch.length < PAGE_SIZE) break;
        requestedPage += 1;
      }

      setMemories(allMemories);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Foto-foto tidak dapat dimuat.",
      );
      setMemories(allMemories);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => loadMemories());
  }, [loadMemories]);

  // Poster permanen untuk video lama: saat mode admin aktif, video yang
  // belum punya display_url dibuatkan poster WebP dari varian ringannya,
  // diunggah ke R2, lalu disimpan ke database. Progresnya ditampilkan di
  // panel kecil khusus admin (bukan hanya toast) supaya kegagalan tidak
  // senyap dan bisa dicoba lagi dengan tombol.
  const posterAttemptedRef = useRef<Set<string>>(new Set());
  const posterRunningRef = useRef(false);
  const [posterJob, setPosterJob] = useState<{
    total: number; done: number; made: number; failed: string[]; running: boolean;
  } | null>(null);

  const runPosterJob = useCallback(async (targets: Memory[]) => {
    if (posterRunningRef.current || !targets.length) return;
    posterRunningRef.current = true;
    targets.forEach((m) => posterAttemptedRef.current.add(m.id));
    setPosterJob({ total: targets.length, done: 0, made: 0, failed: [], running: true });
    let made = 0;
    const failed: string[] = [];
    for (const [index, memory] of targets.entries()) {
      try {
        const poster = await captureThumbnailFor(memory);
        if (!poster || poster.type !== "image/webp") throw new Error("frame gagal ditangkap");
        const originalPath = new URL(memory.image_url).pathname.replace(/^\//, "");
        const signed = await fetch("/api/admin/videos/upload-url", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ contentType: "image/webp", size: poster.size, posterForPath: originalPath }),
        });
        const signedResult: { path?: string; uploadUrl?: string; error?: string } = await signed.json();
        if (!signed.ok || !signedResult.path || !signedResult.uploadUrl) {
          throw new Error(signedResult.error || "izin unggah poster ditolak");
        }
        const upload = await fetch(signedResult.uploadUrl, {
          method: "PUT",
          headers: { "Cache-Control": "public, max-age=31536000, immutable", "Content-Type": "image/webp" },
          body: poster,
        });
        if (!upload.ok) throw new Error(`unggah poster gagal (${upload.status})`);
        const saved = await fetch("/api/admin/videos/poster", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ memoryId: memory.id, posterPath: signedResult.path }),
        });
        const savedResult: { displayUrl?: string; error?: string } = await saved.json();
        if (!saved.ok || !savedResult.displayUrl) {
          throw new Error(savedResult.error || "poster gagal disimpan");
        }
        made += 1;
        const displayUrl = savedResult.displayUrl;
        setMemories((current) =>
          current.map((m) => (m.id === memory.id ? { ...m, display_url: displayUrl } : m)),
        );
      } catch (error) {
        failed.push(`${memory.title} (${error instanceof Error ? error.message : "gagal"})`);
      }
      setPosterJob({ total: targets.length, done: index + 1, made, failed: [...failed], running: true });
    }
    posterRunningRef.current = false;
    setPosterJob({ total: targets.length, done: targets.length, made, failed, running: false });
    if (made > 0) toast.success(`Thumbnail ${made} video selesai dibuat.`);
    if (failed.length) toast.error(`Thumbnail ${failed.length} video gagal, lihat panel di kiri bawah.`);
  }, []);

  useEffect(() => {
    if (!adminMode || loading || posterRunningRef.current) return;
    const missing = memories.filter(
      (m) => m.media_type === "video" && !m.display_url && !posterAttemptedRef.current.has(m.id),
    );
    if (missing.length) void runPosterJob(missing);
  }, [adminMode, loading, memories, runPosterJob]);

  const missingPosters = memories.filter(
    (m) => m.media_type === "video" && !m.display_url,
  );

  // --- Store like bersama (kartu + lightbox) dengan optimistic update ---
  // Tampilan (state) selalu mencerminkan niat terakhir pengguna seketika
  // saat tombol ditekan; permintaan ke server berjalan di latar belakang
  // lewat pump per kenangan dan hasilnya merekonsiliasi angka tampilan.
  const [likeStates, setLikeStates] = useState<Map<string, LikeState>>(
    () => new Map(),
  );
  const likeDisplayRef = useRef<Map<string, LikeState>>(new Map());
  const likeSyncRef = useRef<Map<string, LikeSyncEntry>>(new Map());

  const writeLikeDisplay = useCallback(
    (memoryId: string, next: LikeState) => {
      likeDisplayRef.current.set(memoryId, next);
      setLikeStates((current) => {
        const copy = new Map(current);
        copy.set(memoryId, next);
        return copy;
      });
    },
    [],
  );

  const pumpLike = useCallback(
    (memoryId: string) => {
      const entry = getLikeSyncEntry(likeSyncRef.current, memoryId);
      if (entry.inFlight || entry.desired === null) return;
      if (entry.confirmed && entry.desired === entry.confirmed.liked) return;
      entry.inFlight = true;

      void (async () => {
        try {
          // Kirim sampai niat terakhir pengguna terkonfirmasi server;
          // tekanan tombol selama permintaan berjalan cukup memperbarui
          // `desired` dan dilayani putaran berikutnya dalam loop ini.
          while (
            entry.desired !== null &&
            (entry.confirmed === null ||
              entry.desired !== entry.confirmed.liked)
          ) {
            const target = entry.desired;
            const response = await fetch(`/api/memories/${memoryId}/likes`, {
              method: target ? "POST" : "DELETE",
            });
            const result: { count?: number; liked?: boolean; error?: string } =
              await response.json();
            if (!response.ok) {
              throw new Error(result.error || "Like gagal diperbarui.");
            }
            entry.confirmed = {
              count: result.count ?? 0,
              liked: result.liked === true,
            };
            // Rekonsiliasi: pakai angka server, disesuaikan selisih antara
            // niat tampilan saat ini dan status yang baru terkonfirmasi
            // (bila pengguna menekan lagi selagi permintaan berjalan).
            const intent =
              likeDisplayRef.current.get(memoryId)?.liked ??
              entry.confirmed.liked;
            const reconciledCount =
              intent === entry.confirmed.liked
                ? entry.confirmed.count
                : entry.confirmed.count + (intent ? 1 : -1);
            writeLikeDisplay(memoryId, {
              liked: intent,
              count: Math.max(0, reconciledCount),
            });
          }
        } catch (error) {
          // Gagal: kembalikan tampilan ke status terakhir yang dikonfirmasi
          // server agar angka tidak pernah tertinggal salah.
          const fallback = entry.confirmed ?? { count: 0, liked: false };
          entry.desired = fallback.liked;
          writeLikeDisplay(memoryId, fallback);
          toast.error(
            error instanceof Error ? error.message : "Like gagal diperbarui.",
          );
        } finally {
          // Tidak perlu pump ulang di sini: kondisi while di atas selalu
          // diperiksa lagi secara sinkron setelah setiap await, jadi niat
          // yang berubah selagi permintaan berjalan pasti terlayani.
          entry.inFlight = false;
        }
      })();
    },
    [writeLikeDisplay],
  );

  const toggleLike = useCallback(
    (memoryId: string) => {
      const entry = getLikeSyncEntry(likeSyncRef.current, memoryId);
      const current =
        likeDisplayRef.current.get(memoryId) ??
        entry.confirmed ??
        { count: 0, liked: false };
      const nextLiked = !current.liked;
      entry.touched = true;
      entry.desired = nextLiked;
      // Inti perbaikan: status hati dan angka berubah pada frame yang sama
      // dengan tekanan tombol, tanpa menunggu jawaban server.
      writeLikeDisplay(memoryId, {
        liked: nextLiked,
        count: Math.max(0, current.count + (nextLiked ? 1 : -1)),
      });
      pumpLike(memoryId);
    },
    [pumpLike, writeLikeDisplay],
  );

  const ensureLikeState = useCallback(
    (memoryId: string) => {
      const entry = getLikeSyncEntry(likeSyncRef.current, memoryId);
      if (entry.loading || entry.confirmed) return;
      entry.loading = true;

      void (async () => {
        try {
          const response = await fetch(`/api/memories/${memoryId}/likes`, {
            cache: "no-store",
          });
          const result: { count?: number; liked?: boolean; error?: string } =
            await response.json();
          if (!response.ok) {
            throw new Error(result.error || "Status like gagal dimuat.");
          }
          const fetched: LikeState = {
            count: result.count ?? 0,
            liked: result.liked === true,
          };
          if (!entry.touched) {
            entry.confirmed = fetched;
            writeLikeDisplay(memoryId, fetched);
          } else if (!entry.confirmed && !entry.inFlight) {
            // Pengguna sudah menekan tombol sebelum GET selesai: simpan
            // sebagai garis dasar saja, tampilan tetap milik pump.
            entry.confirmed = fetched;
          }
        } catch (error) {
          console.error("Could not load memory likes:", error);
          if (!entry.touched && !likeDisplayRef.current.has(memoryId)) {
            const fallback: LikeState = { count: 0, liked: false };
            entry.confirmed = fallback;
            writeLikeDisplay(memoryId, fallback);
          }
        } finally {
          entry.loading = false;
        }
      })();
    },
    [writeLikeDisplay],
  );

  // --- Store jumlah komentar bersama (kartu + lightbox) ---
  // Angka pada kartu dulu diambil sekali oleh kartu itu sendiri dan tidak
  // pernah diperbarui setelah pengguna berkomentar di lightbox, jadi baru
  // berubah setelah halaman dimuat ulang. Sekarang induk yang menyimpan
  // angkanya, meniru pola store like: kartu memintanya saat terlihat, dan
  // lightbox melapor setiap komentar berhasil ditambah/dihapus, sehingga
  // semua tampilan selalu sepakat tanpa memuat ulang halaman.
  const [commentCounts, setCommentCounts] = useState<Map<string, number>>(
    () => new Map(),
  );
  const commentCountRef = useRef<Map<string, number>>(new Map());
  // epoch bertambah setiap ada komentar ditambah/dihapus; hasil muatan
  // yang dimulai sebelum perubahan itu dibuang agar tidak menimpa angka
  // yang lebih baru.
  const commentCountSyncRef = useRef<
    Map<string, { loading: boolean; epoch: number }>
  >(new Map());

  function getCommentCountSyncEntry(memoryId: string) {
    let entry = commentCountSyncRef.current.get(memoryId);
    if (!entry) {
      entry = { loading: false, epoch: 0 };
      commentCountSyncRef.current.set(memoryId, entry);
    }
    return entry;
  }

  const writeCommentCount = useCallback((memoryId: string, next: number) => {
    commentCountRef.current.set(memoryId, next);
    setCommentCounts((current) => {
      if (current.get(memoryId) === next) return current;
      const copy = new Map(current);
      copy.set(memoryId, next);
      return copy;
    });
  }, []);

  const ensureCommentCount = useCallback(
    (memoryId: string) => {
      const entry = getCommentCountSyncEntry(memoryId);
      if (entry.loading || commentCountRef.current.has(memoryId)) return;
      entry.loading = true;

      void (async () => {
        try {
          // Ulangi pengambilan selama komentar berubah di tengah jalan:
          // hasil yang diambil sebelum perubahan itu bisa basi.
          for (;;) {
            const epochAtStart = entry.epoch;
            let result: number | null = null;
            try {
              const supabase = getSupabaseBrowserClient();
              if (supabase) {
                const { count, error } = await supabase
                  .from("memory_comments")
                  .select("id", { count: "exact", head: true })
                  .eq("memory_id", memoryId);
                if (!error) result = count ?? 0;
              }
            } catch {
              // Angka komentar hanya pelengkap kartu; abaikan bila gagal.
            }
            if (result === null) return;
            if (entry.epoch === epochAtStart) {
              writeCommentCount(memoryId, result);
              return;
            }
            if (commentCountRef.current.has(memoryId)) return;
            // Epoch berubah dan belum ada angka yang ditulis lewat bump:
            // putar sekali lagi untuk mengambil angka terbarunya.
          }
        } finally {
          entry.loading = false;
        }
      })();
    },
    [writeCommentCount],
  );

  const bumpCommentCount = useCallback(
    (memoryId: string, delta: number) => {
      const entry = getCommentCountSyncEntry(memoryId);
      entry.epoch += 1;
      const current = commentCountRef.current.get(memoryId);
      if (current !== undefined) {
        writeCommentCount(memoryId, Math.max(0, current + delta));
      } else {
        // Belum ada angka dasar (mis. lightbox dibuka dari sampul sebelum
        // kartunya terlihat): ambil angka otoritatif terbaru dari server.
        ensureCommentCount(memoryId);
      }
    },
    [ensureCommentCount, writeCommentCount],
  );

  const handleCardVisible = useCallback(
    (memoryId: string) => {
      ensureLikeState(memoryId);
      ensureCommentCount(memoryId);
    },
    [ensureLikeState, ensureCommentCount],
  );

  const moveLightbox = useCallback(
    (direction: -1 | 1) => {
      const index = memories.findIndex((memory) => memory.id === selected?.id);
      if (index < 0 || !memories.length) return;
      setOriginalOpen(false);
      setSelected(
        memories[(index + direction + memories.length) % memories.length],
      );
    },
    [memories, selected],
  );

  async function submitAdminCode(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAdminBusy(true);
    setAdminError("");

    try {
      const response = await fetch("/api/admin/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: adminCode }),
      });
      const result: { error?: string; authorized?: boolean } =
        await response.json();
      if (!response.ok || !result.authorized) {
        throw new Error(result.error || "Kode admin tidak cocok.");
      }

      setAdminMode(true);
      setAdminCode("");
      setShowAdminDialog(false);
      toast.success("Mode admin aktif.");
    } catch (error) {
      setAdminError(
        error instanceof Error ? error.message : "Mode admin gagal dibuka.",
      );
    } finally {
      setAdminBusy(false);
    }
  }

  async function logoutAdmin() {
    setAdminBusy(true);
    try {
      const response = await fetch("/api/admin/session", { method: "DELETE" });
      if (!response.ok) {
        const result: { error?: string } = await response.json();
        throw new Error(result.error || "Gagal keluar dari mode admin.");
      }

      setAdminMode(false);
      setShowAdminDialog(false);
      setVideoFile(null);
      setVideoCaption("");
      toast.success("Mode admin dimatikan.");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Gagal keluar dari mode admin.",
      );
    } finally {
      setAdminBusy(false);
    }
  }

  function closeAdminDialog() {
    setShowAdminDialog(false);
    setAdminCode("");
    setAdminError("");
  }

  async function deleteMemory() {
    if (
      !selected ||
      !window.confirm(`Hapus Foto “${selected.title}” beserta komentarnya?`)
    )
      return;
    setDeletingPhoto(true);

    try {
      const response = await fetch(`/api/admin/memories/${selected.id}`, {
        method: "DELETE",
      });
      const result: { error?: string; warning?: string | null } =
        await response.json();
      if (!response.ok) throw new Error(result.error || "Foto gagal dihapus.");

      setMemories((current) =>
        current.filter((memory) => memory.id !== selected.id),
      );
      setOriginalOpen(false);
      setSelected(null);
      if (result.warning) toast.warning(result.warning);
      else toast.success("Foto dan komentarnya berhasil dihapus.");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Foto gagal dihapus.",
      );
    } finally {
      setDeletingPhoto(false);
    }
  }

  function chooseFiles(event: React.ChangeEvent<HTMLInputElement>) {
    const selectedFiles = Array.from(event.target.files ?? []);
    if (selectedFiles.length > MAX_FILES) {
      toast.error(`Maksimal ${MAX_FILES} foto sekali unggah.`);
      event.target.value = "";
      return;
    }
    const invalid = selectedFiles.find(
      (file) => !IMAGE_TYPES.has(file.type) || file.size > MAX_FILE_SIZE,
    );
    if (invalid) {
      toast.error(
        !IMAGE_TYPES.has(invalid.type)
          ? `${invalid.name} bukan format foto yang didukung.`
          : `${invalid.name} lebih besar dari batas 10 MB.`,
      );
      event.target.value = "";
      return;
    }
    setFiles(selectedFiles);
  }

  function chooseVideo(event: React.ChangeEvent<HTMLInputElement>) {
    const selectedFile = event.target.files?.[0] ?? null;
    if (!selectedFile) return;
    if (!VIDEO_TYPES.has(selectedFile.type)) {
      toast.error("Pilih video MP4, MOV, atau WebM.");
      event.target.value = "";
      return;
    }
    if (selectedFile.size > MAX_VIDEO_SIZE) {
      toast.error("Ukuran video maksimal 50 MB.");
      event.target.value = "";
      return;
    }
    setVideoFile(selectedFile);
  }

  async function uploadVideo(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!adminMode) {
      toast.error("Mode admin diperlukan untuk mengunggah video.");
      return;
    }
    if (!videoFile) {
      toast.error("Pilih video yang ingin diunggah.");
      return;
    }

    const title =
      videoCaption.trim() ||
      videoFile.name.replace(/\.[^.]+$/, "").slice(0, 120) ||
      "Video Roblox";
    let uploadPath = "";
    setUploadingVideo(true);
    setVideoUploadStatus("Mengunggah video asli...");

    try {
      const signedResponse = await fetch("/api/admin/videos/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contentType: videoFile.type,
          size: videoFile.size,
        }),
      });
      const signedResult: { error?: string; path?: string; uploadUrl?: string } =
        await signedResponse.json();
      if (!signedResponse.ok || !signedResult.path || !signedResult.uploadUrl) {
        throw new Error(
          signedResult.error || "Upload video tidak dapat disiapkan.",
        );
      }

      uploadPath = signedResult.path;
      const uploadResponse = await fetch(signedResult.uploadUrl, {
        method: "PUT",
        headers: {
          "Cache-Control": "public, max-age=31536000, immutable",
          "Content-Type": videoFile.type,
        },
        body: videoFile,
      });
      if (!uploadResponse.ok) {
        throw new Error(`Unggahan video ditolak penyimpanan (${uploadResponse.status}).`);
      }

      // Poster thumbnail dari frame video; gagal pun video tetap tersimpan,
      // galeri akan menangkap frame-nya sendiri saat kartu terlihat.
      let posterPath = "";
      try {
        const poster = await captureVideoPoster(videoFile);
        if (poster && poster.type === "image/webp" && poster.size > 0) {
          const posterSigned = await fetch("/api/admin/videos/upload-url", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contentType: "image/webp",
              size: poster.size,
              posterForPath: uploadPath,
            }),
          });
          const posterResult: { path?: string; uploadUrl?: string } =
            await posterSigned.json();
          if (posterSigned.ok && posterResult.path && posterResult.uploadUrl) {
            const posterUpload = await fetch(posterResult.uploadUrl, {
              method: "PUT",
              headers: {
                "Cache-Control": "public, max-age=31536000, immutable",
                "Content-Type": "image/webp",
              },
              body: poster,
            });
            if (posterUpload.ok) posterPath = posterResult.path;
          }
        }
      } catch {
        posterPath = "";
      }

      // Varian putar ringan dari file yang sama; prosesnya real-time
      // sepanjang durasi video dan kegagalannya tidak menggagalkan
      // unggahan. Video kecil dilewati karena aslinya sudah ringan.
      if (videoFile.size > 3 * 1024 * 1024) {
        try {
          setVideoUploadStatus("Membuat versi putar ringan...");
          const variant = await createPlaybackVariant(videoFile, (ratio) => {
            setVideoUploadStatus(
              `Membuat versi putar ringan... ${Math.round(ratio * 100)}%`,
            );
          });
          if (variant && variant.size < videoFile.size * 0.85) {
            setVideoUploadStatus("Mengunggah versi putar ringan...");
            await uploadPlaybackVariant(uploadPath, variant);
          }
        } catch { /* tanpa varian, pemutaran memakai file asli */ }
      }
      setVideoUploadStatus("Menyimpan data video...");

      const saveResponse = await fetch("/api/admin/videos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          path: uploadPath,
          posterPath: posterPath || undefined,
          title,
          uploader: uploaderChoice,
          category: chosenCategory,
        }),
      });
      const saveResult: { error?: string; warning?: string | null } =
        await saveResponse.json();
      if (!saveResponse.ok) {
        const detail = saveResult.warning ? ` ${saveResult.warning}` : "";
        throw new Error(
          `${saveResult.error || "Data video gagal disimpan."}${detail}`,
        );
      }

      setVideoFile(null);
      setVideoCaption("");
      await loadMemories();
      toast.success("Video berhasil ditambahkan.");
    } catch (error) {
      let cleanupMessage = "";
      if (uploadPath) {
        try {
          const cleanupResponse = await fetch("/api/admin/videos", {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ path: uploadPath }),
          });
          if (!cleanupResponse.ok) {
            const cleanupResult: { error?: string } =
              await cleanupResponse.json();
            cleanupMessage = ` File yang belum tercatat mungkin perlu dibersihkan manual: ${cleanupResult.error || "gagal dibersihkan"}`;
          }
        } catch {
          cleanupMessage =
            " File yang belum tercatat mungkin perlu dibersihkan manual di penyimpanan.";
        }
      }
      toast.error(
        `${error instanceof Error ? error.message : "Video gagal diunggah."}${cleanupMessage}`,
      );
    } finally {
      setUploadingVideo(false);
      setVideoUploadStatus("");
    }
  }

  async function uploadPhotos(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Sementara unggahan hanya untuk admin.
    if (!adminMode) {
      toast.error("Unggahan sementara hanya untuk admin.");
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      const missing = getMissingSupabaseVariables();
      toast.error(
        `Supabase belum terhubung. Tambahkan ${missing.join(" dan ")} di Vercel Environment Variables, lalu deploy ulang.`,
      );
      return;
    }
    if (!files.length) {
      toast.error("Pilih foto yang ingin diunggah.");
      return;
    }

    setUploading(true);
    const failures: string[] = [];
    const failedFiles: File[] = [];
    const uploadedItems: MemoryMediaItem[] = [];

    try {
      for (const file of files) {
        // Minta presigned URL ke server, lalu unggah file aslinya
        // langsung ke R2 tanpa kompresi.
        let imageUrl = "";
        let displayUrl: string | null = null;
        try {
          const signedResponse = await fetch("/api/admin/photos/upload-url", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contentType: file.type,
              size: file.size,
              filename: file.name,
            }),
          });
          const signedResult: {
            error?: string;
            path?: string;
            uploadUrl?: string;
            imageUrl?: string;
          } = await signedResponse.json();
          if (!signedResponse.ok || !signedResult.path || !signedResult.uploadUrl || !signedResult.imageUrl) {
            throw new Error(signedResult.error || "Unggahan tidak dapat disiapkan.");
          }
          const uploadResponse = await fetch(signedResult.uploadUrl, {
            method: "PUT",
            headers: {
              "Cache-Control": "public, max-age=31536000, immutable",
              "Content-Type": file.type,
            },
            body: file,
          });
          if (!uploadResponse.ok) {
            throw new Error(
              `Unggahan ditolak penyimpanan (${uploadResponse.status}).`,
            );
          }
          imageUrl = signedResult.imageUrl;

          // Varian WebP ringan untuk tampilan; gagal pun tidak apa-apa,
          // galeri akan menampilkan file aslinya.
          const variant = await createDisplayVariant(file);
          if (variant && variant.size > 0) {
            try {
              const variantSigned = await fetch("/api/admin/photos/upload-url", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  contentType: "image/webp",
                  size: variant.size,
                  displayForPath: signedResult.path,
                }),
              });
              const variantResult: { uploadUrl?: string; imageUrl?: string } =
                await variantSigned.json();
              if (variantSigned.ok && variantResult.uploadUrl && variantResult.imageUrl) {
                const variantUpload = await fetch(variantResult.uploadUrl, {
                  method: "PUT",
                  headers: {
                    "Cache-Control": "public, max-age=31536000, immutable",
                    "Content-Type": "image/webp",
                  },
                  body: variant,
                });
                if (variantUpload.ok) displayUrl = variantResult.imageUrl;
              }
            } catch {
              displayUrl = null;
            }
          }
        } catch (uploadError) {
          failures.push(
            `${file.name}: ${uploadError instanceof Error ? uploadError.message : "gagal diunggah"}`,
          );
          failedFiles.push(file);
          continue;
        }
        uploadedItems.push({ url: imageUrl, display_url: displayUrl });
      }

      // Semua foto yang berhasil menjadi SATU postingan: satu judul,
      // kategori, like, dan komentar. Foto pertama jadi sampul kartu.
      if (uploadedItems.length) {
        const title =
          caption.trim() ||
          files[0].name.replace(/\.[^.]+$/, "").slice(0, 120) ||
          "Screenshot Roblox";
        const insertResponse = await fetch("/api/admin/memories", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title,
            image_url: uploadedItems[0].url,
            display_url: uploadedItems[0].display_url ?? null,
            media_items:
              uploadedItems.length > 1 ? uploadedItems : undefined,
            category: chosenCategory,
            uploader: uploaderChoice,
          }),
        });
        const insertResult: { error?: string } = await insertResponse
          .json()
          .catch(() => ({}));
        if (!insertResponse.ok) {
          failures.push(
            `${insertResult.error ?? "gagal menyimpan foto"} (file mungkin perlu dihapus manual dari penyimpanan)`,
          );
          failedFiles.push(...files);
        }
      }

      if (failures.length) {
        toast.error(
          files.length === 1
            ? `Foto gagal diunggah: ${failures.join(" · ")}`
            : `Sebagian foto gagal diunggah: ${failures.join(" · ")}`,
        );
        setFiles(failedFiles);
      } else {
        toast.success(
          files.length > 1
            ? `${files.length} foto berhasil ditambahkan sebagai satu postingan.`
            : "Foto berhasil ditambahkan.",
        );
        setFiles([]);
        setCaption("");
        setShowPhotoUpload(false);
      }
      await loadMemories();
    } catch (uploadError) {
      toast.error(
        uploadError instanceof Error
          ? uploadError.message
          : "Foto gagal diunggah.",
      );
    } finally {
      setUploading(false);
    }
  }

  const selectedIndex = selected
    ? memories.findIndex((item) => item.id === selected.id)
    : -1;
  const lightboxNeighbors: Memory[] =
    selectedIndex >= 0 && memories.length > 1
      ? Array.from(
          new Map(
            [
              memories[
                (selectedIndex - 1 + memories.length) % memories.length
              ],
              memories[(selectedIndex + 1) % memories.length],
            ].map((item) => [item.id, item] as const),
          ).values(),
        )
      : [];

  return (
    <>
      <header className="book-header">
        <a className="book-wordmark" href="#atas">
          <svg aria-hidden="true" className="book-logo" viewBox="0 0 64 64">
            <g transform="rotate(-6 32 32)">
              <rect
                fill="#fffdf7"
                height="44"
                rx="4"
                stroke="#453124"
                strokeOpacity="0.28"
                width="36"
                x="14"
                y="10"
              />
              <rect fill="#f0c987" height="22" rx="2" width="24" x="20" y="16" />
              <path
                d="M32 19.5 L33.8 24.6 L39.1 24.7 L34.9 27.9 L36.4 33.1 L32 30 L27.6 33.1 L29.1 27.9 L24.9 24.7 L30.2 24.6 Z"
                fill="#dfa021"
                stroke="#453124"
                strokeLinejoin="round"
                strokeOpacity="0.35"
                strokeWidth="1"
              />
              <rect fill="#a58a70" height="3" rx="1.5" width="16" x="24" y="43" />
              <rect
                fill="#e9a8a0"
                fillOpacity="0.92"
                height="7"
                rx="1"
                transform="rotate(-4 32 9)"
                width="16"
                x="24"
                y="5.5"
              />
            </g>
          </svg>
          <span>Our Little World</span>
          <Star
            aria-hidden="true"
            className="wordmark-star"
            fill="currentColor"
            size={15}
          />
        </a>
        <nav aria-label="Navigasi utama" className="book-nav">
          <a className="book-nav-pill" href="#galeri">
            Galeri
          </a>
          <a className="book-nav-pill" href="#catatan">
            Catatan
          </a>
          <a className="book-nav-pill" href="#tentang">
            Tentang kami
          </a>
        </nav>
        <div className="book-actions">
          <button
            aria-expanded={adminMode ? showPhotoUpload : undefined}
            aria-haspopup={adminMode ? "dialog" : undefined}
            className="add-memory-button"
            onClick={() => {
              if (!adminMode) {
                toast("khusus hapis dan uciii😜");
                return;
              }
              setShowPhotoUpload((open) => !open);
            }}
            type="button"
          >
            <Plus aria-hidden="true" size={18} />
            <span>
              Tambah <span className="add-memory-long">kenangan</span>
            </span>
          </button>
          {adminMode ? (
            <button
              aria-label="Keluar dari mode admin"
              className="book-icon-button admin-active"
              disabled={adminBusy}
              onClick={() => void logoutAdmin()}
              title="Keluar dari mode admin"
              type="button"
            >
              <LogOut size={18} />
            </button>
          ) : (
            <button
              aria-label="Buka mode admin"
              className="book-icon-button"
              onClick={() => {
                setAdminError("");
                setShowAdminDialog(true);
              }}
              title="Mode admin"
              type="button"
            >
              <KeyRound size={18} />
            </button>
          )}
        </div>
      </header>

      {adminMode && (posterJob || missingPosters.length > 0) && (
        <aside aria-live="polite" className="poster-job-panel">
          <strong>Thumbnail video</strong>
          {posterJob?.running ? (
            <span>Membuat {posterJob.done + 1} dari {posterJob.total}… jangan tutup tab ini.</span>
          ) : posterJob ? (
            <span>Selesai: {posterJob.made} dibuat{posterJob.failed.length ? `, ${posterJob.failed.length} gagal` : ""}.</span>
          ) : (
            <span>{missingPosters.length} video belum punya thumbnail.</span>
          )}
          {posterJob && !posterJob.running && posterJob.failed.length > 0 && (
            <span className="poster-job-failed">{posterJob.failed.join(" · ")}</span>
          )}
          {!posterJob?.running && missingPosters.length > 0 && (
            <button
              className="poster-job-retry"
              onClick={() => {
                missingPosters.forEach((m) => posterAttemptedRef.current.delete(m.id));
                void runPosterJob(missingPosters);
              }}
              type="button"
            >
              Coba lagi buat thumbnail
            </button>
          )}
          {posterJob && !posterJob.running && missingPosters.length === 0 && (
            <button className="poster-job-retry" onClick={() => setPosterJob(null)} type="button">
              Tutup
            </button>
          )}
        </aside>
      )}

      <section
        aria-label="Sampul buku kenangan"
        className="book-cover"
        id="atas"
        ref={coverRef}
      >
        <span aria-hidden="true" className="cover-doodle doodle-star">★</span>
        <span aria-hidden="true" className="cover-doodle doodle-heart">♥</span>
        <span aria-hidden="true" className="cover-doodle doodle-flower">✿</span>
        <span aria-hidden="true" className="cover-doodle doodle-spark">✦</span>
        <span aria-hidden="true" className="cover-doodle doodle-moon">☾</span>
        <span aria-hidden="true" className="cover-doodle doodle-note">♪</span>
        <div className="book-cover-inner">
          <div className="book-cover-copy">
            <ScrambleCoverTitle />
            <p className="cover-subtitle">
              Semua foto dan video main bareng terkumpul di satu buku. Tinggal
              gulir ke bawah — semua momen tersimpan rapi di sini, lengkap
              dengan tanggal dan cerita di baliknya.
            </p>
            <div className="cover-actions">
              <a className="cover-cta" href="#galeri">
                Lihat galerinya
              </a>
              <span className="cover-note">punya Hapis dan Uci</span>
            </div>
          </div>
          {/* Pembungkus polaroid + avatar: avatar desktop berlabuh pada
              sisi kiri-kanan bingkai (seolah memegang fotonya), jadi
              keduanya harus berbagi kotak acuan yang sama. */}
          <div className="cover-polaroid-wrap">
            {featuredMemory ? (
              <CoverPolaroid
                fallback={featuredMemory}
                onOpen={setSelected}
                paused={
                  selected !== null || showPhotoUpload || showAdminDialog
                }
                pool={coverPool}
              />
            ) : loading ? (
              <div aria-hidden="true" className="cover-polaroid cover-polaroid-loading">
                <span aria-hidden="true" className="tape" />
                <span className="cover-polaroid-media">
                  <span className="album-loading-bar" />
                  <span className="cover-loading-text">
                    Membuka buku kenangan...
                  </span>
                </span>
                <span className="cover-polaroid-caption">{"\u00A0"}</span>
                <span className="cover-polaroid-meta">{"\u00A0"}</span>
              </div>
            ) : (
              <div className="cover-polaroid cover-polaroid-empty">
                <span aria-hidden="true" className="tape" />
                <span className="cover-polaroid-note">
                  Polaroid pertama kalian akan menempel di sini.
                </span>
              </div>
            )}
            <CoverAvatars />
          </div>
        </div>
      </section>

      <div aria-hidden="true" className="scroll-marquee">
        <div className="scroll-marquee-track">
          {[0, 1].map((copy) => (
            <span className="scroll-marquee-chunk" key={copy}>
              foto dulu ✿ main bareng ✿ jangan lupa senyum ✿ tempat bagus
              berhenti dulu ✿ satu foto lagi ✿ simpan di buku ini ✿{" "}
            </span>
          ))}
        </div>
      </div>

      {/* Panggung scroll: kata besar menyala + strip polaroid meluncur
          horizontal mengikuti guliran (pinned scrub ala contoh GSAP). */}
      <section aria-label="Hapis dan Uci" className="scroll-showcase">
        <div className="showcase-pin">
          <span aria-hidden="true" className="showcase-doodle sd-star">★</span>
          <span aria-hidden="true" className="showcase-doodle sd-heart">♥</span>
          <span aria-hidden="true" className="showcase-doodle sd-flower">✿</span>
          <span aria-hidden="true" className="showcase-doodle sd-note">♪</span>
          <span aria-hidden="true" className="showcase-doodle sd-moon">☾</span>
          <span aria-hidden="true" className="showcase-doodle sd-spark">✦</span>
          <p className="showcase-eyebrow">dua teman main, satu buku</p>
          <h2 aria-label="Hapis dan Uci" className="showcase-word">
            {"Hapis ✿ Uci".split("").map((char, index) => (
              <span aria-hidden="true" className="showcase-letter" key={index}>
                {char === " " ? "\u00A0" : char}
              </span>
            ))}
          </h2>
          <div className="showcase-strip" aria-hidden={coverPool.length === 0}>
            <div className="showcase-track">
              {coverPool.slice(0, 8).map((memory, index) => (
                <button
                  aria-label={`Buka foto: ${memory.title}`}
                  className="showcase-card"
                  key={memory.id}
                  onClick={() => setSelected(memory)}
                  style={{ rotate: `${index % 2 ? 2.4 : -2.4}deg` }}
                  type="button"
                >
                  <span aria-hidden="true" className="tape" />
                  <span className="showcase-card-media">
                    <Image
                      alt={memory.title}
                      fill
                      loading="lazy"
                      sizes="(max-width: 620px) 52vw, 260px"
                      src={displayImageUrl(memory)}
                    />
                  </span>
                  <span className="showcase-card-caption">{memory.title}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="book-stats">
            <span className="book-stat">
              <strong data-count={memories.length}>{memories.length}</strong>
              <small>kenangan</small>
            </span>
            <span className="book-stat">
              <strong
                data-count={
                  memories.reduce((total, m) => total + (m.media_type === "image" ? memoryPhotos(m).length : 0), 0)
                }
              >
                {memories.reduce((total, m) => total + (m.media_type === "image" ? memoryPhotos(m).length : 0), 0)}
              </strong>
              <small>foto</small>
            </span>
            <span className="book-stat">
              <strong
                data-count={
                  memories.filter((m) => m.media_type === "video").length
                }
              >
                {memories.filter((m) => m.media_type === "video").length}
              </strong>
              <small>video</small>
            </span>
          </div>
          <p className="showcase-hint">terus gulir, halamannya bergerak sendiri ↓</p>
        </div>
      </section>

      <div className="page-wrap">

      {adminMode && showPhotoUpload && (
        <div
          className="upload-dialog-backdrop"
          onClick={() => setShowPhotoUpload(false)}
          role="presentation"
        >
          <section
            aria-labelledby="upload-title"
            aria-modal="true"
            className="upload-dialog"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
          >
            <div className="upload-dialog-head">
              <h2 id="upload-title">Tempel kenangan baru</h2>
              <button
                aria-label="Tutup formulir"
                className="detail-close"
                onClick={() => setShowPhotoUpload(false)}
                type="button"
              >
                <X size={20} />
              </button>
            </div>
            <form className="upload-form" onSubmit={uploadPhotos}>
              <label className="field-label">
                Caption
                <input
                  className="field"
                  maxLength={120}
                  onChange={(event) => setCaption(event.target.value)}
                  placeholder="misalnya: mabar sampai tengah malam"
                  value={caption}
                />
              </label>
              <CategoryChooser
                custom={customCategory}
                onChange={setCategoryChoice}
                onCustomChange={setCustomCategory}
                value={categoryChoice}
              />
              {adminMode && (
                <UploaderChooser
                  onChange={setUploaderChoice}
                  value={uploaderChoice}
                />
              )}
              <div className="form-field">
                <span className="form-field-label">Foto</span>
                <label className="upload-dropzone">
                  <input
                    accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
                    aria-label="Pilih foto Roblox"
                    multiple
                    onChange={chooseFiles}
                    type="file"
                  />
                  <span className="upload-icon">
                    <ImagePlus size={20} />
                  </span>
                  <span className="upload-label">
                    <strong>
                      {files.length
                        ? `${files.length} foto dipilih`
                        : "Tempel foto Roblox kalian di sini"}
                    </strong>
                    <small>
                      JPG, PNG, WebP, AVIF, GIF · maks. 10 MB per foto · hingga
                      6 foto, banyak foto jadi satu postingan geser
                    </small>
                  </span>
                  <span className="secondary-button">Pilih foto</span>
                </label>
              </div>

              {previews.length > 0 && (
                <div aria-label="Pratinjau foto" className="upload-preview">
                  {previews.map(({ file, url }) => (
                    <div
                      className="upload-preview-item"
                      key={`${file.name}-${file.lastModified}`}
                    >
                      {/* Local preview URLs are intentionally not passed through the remote image optimizer. */}
                      <Image
                        alt={file.name}
                        height={96}
                        src={url}
                        unoptimized
                        width={120}
                      />
                      <span>{file.name}</span>
                    </div>
                  ))}
                </div>
              )}

              <p className="upload-privacy">
                <span className="privacy-dot" /> Foto dapat dilihat publik;
                siapa pun yang punya tautan bisa mengunggah.
              </p>
              <button
                className="upload-submit"
                disabled={uploading}
                type="submit"
              >
                {uploading ? "Menempel..." : "Tempel ke buku"}
              </button>
            </form>
            {adminMode && (
              <form
                className="upload-form video-upload-form"
                onSubmit={uploadVideo}
              >
                <div className="video-upload-head">
                  <span className="eyebrow">Khusus admin</span>
                  <h3>Tambah video</h3>
                </div>
                <label className="field-label">
                  Caption <span>(opsional)</span>
                  <input
                    className="field"
                    maxLength={120}
                    onChange={(event) => setVideoCaption(event.target.value)}
                    placeholder="Tulis caption untuk video ini..."
                    value={videoCaption}
                  />
                </label>
                <CategoryChooser
                  custom={customCategory}
                  onChange={setCategoryChoice}
                  onCustomChange={setCustomCategory}
                  value={categoryChoice}
                />
                <UploaderChooser
                  onChange={setUploaderChoice}
                  value={uploaderChoice}
                />
                <div className="form-field">
                  <span className="form-field-label">Video</span>
                  <label className="upload-dropzone">
                    <input
                      accept="video/mp4,video/quicktime,video/webm"
                      aria-label="Pilih video Roblox"
                      onChange={chooseVideo}
                      type="file"
                    />
                    <span className="upload-icon">
                      <Video size={20} />
                    </span>
                    <span className="upload-label">
                      <strong>
                        {videoFile ? videoFile.name : "Pilih video Roblox"}
                      </strong>
                      <small>
                        MP4, MOV, WebM · maks. 50 MB · hanya terlihat saat mode
                        admin aktif
                      </small>
                    </span>
                    <span className="secondary-button">Pilih video</span>
                  </label>
                </div>
                {videoPreview && (
                  <video
                    aria-label="Pratinjau video"
                    className="admin-video-preview"
                    controls
                    playsInline
                    preload="metadata"
                    src={videoPreview}
                  />
                )}
                <p className="upload-privacy">
                  <span className="privacy-dot" /> Video dapat ditonton publik
                  setelah ditambahkan.
                </p>
                <button
                  className="primary-button upload-video-submit"
                  disabled={uploadingVideo || !videoFile}
                  type="submit"
                >
                  <Upload size={15} />{" "}
                  {uploadingVideo
                    ? videoUploadStatus || "Mengunggah..."
                    : "Simpan video"}
                </button>
              </form>
            )}
          </section>
        </div>
      )}

      <section
        aria-labelledby="gallery-title"
        className="album-section"
        id="galeri"
      >
        <div className="album-heading">
          <span aria-hidden="true" className="galeri-mark">✿</span>
          <span aria-hidden="true" className="section-doodle doodle-galeri-a">★</span>
          <span aria-hidden="true" className="section-doodle doodle-galeri-b">♥</span>
          <span aria-hidden="true" className="section-doodle doodle-galeri-c">✿</span>
          <span aria-hidden="true" className="section-doodle doodle-galeri-d">♪</span>
          {coverPool.slice(0, 2).map((memory, index) => (
            <button
              aria-label={`Buka foto: ${memory.title}`}
              className={`galeri-mini galeri-mini-${index === 0 ? "a" : "b"}`}
              key={memory.id}
              onClick={() => setSelected(memory)}
              type="button"
            >
              <span aria-hidden="true" className="tape" />
              <span className="galeri-mini-media">
                <Image
                  alt={memory.title}
                  fill
                  loading="lazy"
                  sizes="150px"
                  src={displayImageUrl(memory)}
                />
              </span>
              <span className="galeri-mini-caption">{memory.title}</span>
            </button>
          ))}
          <div className="album-heading-inner">
            <h2 id="gallery-title">Galeri Kita</h2>
            <div aria-hidden="true" className="heading-underline underline-galeri" />
            <p>
              Urutan dari yang paling baru. Ketuk foto untuk melihatnya besar
              dan membaca komentarnya.
            </p>
          </div>
        </div>

        {!configured ? (
          <div className="gallery-message">
            <p>
              Supabase belum terhubung. Variabel{" "}
              <code>{missingVariables.join(" dan ") || "Supabase"}</code> belum
              tersedia pada build ini. Tambahkan di{" "}
              <strong>Vercel → Project Settings → Environment Variables</strong>
              , lalu buat deployment baru. <code>.env.local</code> hanya dipakai
              untuk lokal.
            </p>
          </div>
        ) : error ? (
          <div className="gallery-message">
            <p>Foto tidak dapat dimuat: {error}</p>
          </div>
        ) : loading ? (
          <>
            <div
              aria-live="polite"
              className="album-loading album-loading-slim"
              role="status"
            >
              <span className="album-loading-bar" />
              Membuka buku kenangan...
            </div>
            <div aria-hidden="true" className="polaroid-grid skeleton-grid">
              {Array.from({ length: 6 }, (_, index) => (
                <div className="polaroid skeleton-card" key={index}>
                  <span aria-hidden="true" className="tape" />
                  <span className="polaroid-media skeleton-media" />
                  <span className="skeleton-line skeleton-line-caption" />
                  <span className="skeleton-line skeleton-line-meta" />
                </div>
              ))}
            </div>
          </>
        ) : memories.length ? (
          monthGroups.map((group) => (
              <div className="feed-month" key={group.label}>
                <h3 className="feed-month-title">
                  <span>{group.label}</span>
                </h3>
                <div className="polaroid-grid">
                  {group.items.map((memory, index) => (
                    <button
                      aria-label={`Buka ${memory.media_type === "video" ? "video" : "foto"}: ${memory.title}`}
                      className="polaroid reveal"
                      key={memory.id}
                      onClick={() => setSelected(memory)}
                      style={revealStyle(index)}
                      type="button"
                    >
                      <span aria-hidden="true" className="tape" />
                      <span className="polaroid-media">
                        {memory.media_type === "video" ? (
                          <VideoThumbnail memory={memory} />
                        ) : (
                          <Image
                            alt={memory.title}
                            fill
                            loading="lazy"
                            sizes="(max-width: 620px) 46vw, (max-width: 1000px) 31vw, 300px"
                            src={displayImageUrl(memory)}
                          />
                        )}
                        {memory.media_type === "video" && (
                          <span className="polaroid-play">
                            <Play fill="currentColor" size={18} />
                          </span>
                        )}
                        {memory.is_favorite && (
                          <span className="polaroid-fav" title="Favorit">
                            <Star fill="currentColor" size={12} />
                          </span>
                        )}
                        {memoryPhotos(memory).length > 1 && (
                          <span
                            className="polaroid-carousel-badge"
                            title={`${memoryPhotos(memory).length} foto`}
                          >
                            <Layers size={12} />
                            1/{memoryPhotos(memory).length}
                          </span>
                        )}
                      </span>
                      <span className="polaroid-caption">
                        <strong>{memory.title}</strong>
                        {memory.description &&
                        memory.description !== memory.title ? (
                          <small>{memory.description}</small>
                        ) : null}
                      </span>
                      <span className="polaroid-meta">
                        <span className="polaroid-stamp">
                          {formatMemoryDate(memory)}
                        </span>
                        {memory.uploader ? (
                          <span className="dari-pill">
                            dari {memory.uploader}
                          </span>
                        ) : null}
                        <MemoryCardStats
                          commentCount={commentCounts.get(memory.id)}
                          likeCount={likeStates.get(memory.id)?.count}
                          memoryId={memory.id}
                          onVisible={handleCardVisible}
                        />
                      </span>
                      {displayCategory(memory.category) ? (
                        <span className="polaroid-tag">
                          {displayCategory(memory.category)}
                        </span>
                      ) : null}
                    </button>
                  ))}
                </div>
              </div>
            ))
        ) : (
          <div className="album-empty">
            <Camera size={24} />
            <strong>Bukunya masih kosong.</strong>
            <span>Tempel foto pertama kalian lewat tombol tambah di kanan atas.</span>
          </div>
        )}
      </section>

      <section
        aria-labelledby="catatan-title"
        className="catatan-section"
        id="catatan"
      >
        <span aria-hidden="true" className="section-doodle doodle-catatan-a">★</span>
        <span aria-hidden="true" className="section-doodle doodle-catatan-b">♥</span>
        <span aria-hidden="true" className="section-doodle doodle-catatan-c">♪</span>
        <h2 id="catatan-title">Catatan kecil kami</h2>
        <div aria-hidden="true" className="heading-underline underline-catatan" />
        <p className="catatan-intro">
          Hal-hal kecil yang ingin kami ingat, selain foto-fotonya.
        </p>
        <div className="catatan-grid">
          <article className="sticky-note note-yellow reveal" style={revealStyle(0)}>
            <span aria-hidden="true" className="tape" />
            <span aria-hidden="true" className="note-doodle">★</span>
            <h3>Aturan tidak tertulis</h3>
            <p>
              Setiap main bareng, minimal satu foto. Biar buku ini makin
              tebal halamannya.
            </p>
          </article>
          <article className="sticky-note note-pink reveal" style={revealStyle(1)}>
            <span aria-hidden="true" className="tape" />
            <span aria-hidden="true" className="note-doodle">♥</span>
            <h3>Pengingat penting</h3>
            <p>
              Kalau ada tempat bagus, berhenti dulu. Foto dulu, jalan-jalan
              lagi kemudian.
            </p>
          </article>
          <article className="sticky-note note-sage reveal" style={revealStyle(2)}>
            <span aria-hidden="true" className="tape" />
            <span aria-hidden="true" className="note-doodle">✿</span>
            <h3>Penyebab foto gagal</h3>
            <p>
              Salah pose, ketutup pohon, atau ada yang iseng lewat di depan
              kamera.
            </p>
          </article>
        </div>
      </section>

      {/* Rangkaian stiker diulang tiga kali supaya barisnya jauh lebih
          lebar dari layar terlebar sekalipun; kalau hanya sekali, di
          laptop barisnya berhenti sebelum ujung kanan dan menyisakan
          ruang kosong saat digeser mengikuti scroll. */}
      <div aria-hidden="true" className="sticker-rows">
        <div className="sticker-row sticker-row-a">
          {Array.from({ length: 3 }, () => [
            "★", "foto dulu", "♥", "main bareng", "✿", "satu foto lagi", "♪", "jangan lupa senyum", "☾", "tempat bagus", "✦", "simpan di buku ini",
          ])
            .flat()
            .map((item, index) => (
              <span className="sticker-chip" key={index}>{item}</span>
            ))}
        </div>
        <div className="sticker-row sticker-row-b">
          {Array.from({ length: 3 }, () => [
            "✿", "pose dulu", "★", "ketutup pohon", "♥", "salah pose", "✦", "foto gagal pun lucu", "♪", "mabar lagi", "☾", "buku makin tebal",
          ])
            .flat()
            .map((item, index) => (
              <span className="sticker-chip" key={index}>{item}</span>
            ))}
        </div>
      </div>

      <section
        aria-labelledby="tentang-title"
        className="tentang-section"
        id="tentang"
      >
        <span aria-hidden="true" className="section-doodle doodle-tentang-a">✿</span>
        <span aria-hidden="true" className="section-doodle doodle-tentang-b">☾</span>
        <span aria-hidden="true" className="section-doodle doodle-tentang-c">★</span>
        <span aria-hidden="true" className="section-doodle doodle-tentang-d">♥</span>
        <div className="tentang-card">
          <span aria-hidden="true" className="tape tentang-tape" />
          <h2 id="tentang-title">Tentang kami</h2>
          <div aria-hidden="true" className="heading-underline underline-tentang" />
          <p>
            Galeri kecil milik Hapis dan Uci, dua teman main yang sering foto
            bareng di dalam game. Karena bingung mau kirim ke mana, foto dan
            videonya dikumpulkan di sini, dan orang lain boleh ikut melihat.
          </p>
          <div aria-hidden="true" className="tentang-names">
            <span className="tentang-name name-hapis">Hapis</span>
            <span className="tentang-flower">✿</span>
            <span className="tentang-name name-uci">Uci</span>
          </div>
        </div>
      </section>
      </div>

      {selected && (
        <MemoryLightbox
          adminMode={adminMode}
          deletingPhoto={deletingPhoto}
          likeState={likeStates.get(selected.id)}
          memory={selected}
          neighbors={lightboxNeighbors}
          onClose={() => {
            setOriginalOpen(false);
            setSelected(null);
          }}
          onOriginalOpenChange={setOriginalOpen}
          originalOpen={originalOpen}
          onCommentCountChange={bumpCommentCount}
          onDeletePhoto={() => void deleteMemory()}
          onEnsureLike={ensureLikeState}
          onMove={moveLightbox}
          onToggleLike={toggleLike}
        />
      )}
      {showAdminDialog && (
        <div
          className="admin-dialog-backdrop"
          onClick={closeAdminDialog}
          role="presentation"
        >
          <section
            aria-labelledby="admin-dialog-title"
            aria-modal="true"
            className="admin-dialog"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
          >
            <button
              aria-label="Tutup dialog admin"
              className="admin-dialog-close"
              onClick={closeAdminDialog}
              type="button"
            >
              <X size={16} />
            </button>
            <span className="eyebrow">
              <KeyRound size={13} /> Akses terbatas
            </span>
            <h2 id="admin-dialog-title">Mode admin</h2>
            <p>Khusus apis dan uciiiii😋</p>
            <form className="admin-code-form" onSubmit={submitAdminCode}>
              <input
                autoComplete="current-password"
                autoFocus
                className="field"
                maxLength={256}
                onChange={(event) => setAdminCode(event.target.value)}
                placeholder="Kode admin"
                required
                type="password"
                value={adminCode}
              />
              {adminError && (
                <p className="admin-code-error" role="alert">
                  {adminError}
                </p>
              )}
              <button
                className="primary-button"
                disabled={adminBusy}
                type="submit"
              >
                <KeyRound size={14} /> {adminBusy ? "Memeriksa..." : "Masuk"}
              </button>
            </form>
            <p className="admin-code-note">
              uciuciuciuciii
            </p>
          </section>
        </div>
      )}
    </>
  );
}
