export type UgcInfo = {
  id: string;
  dateLine: string | null;
  eventDate: string | null; // ISO yyyy-mm-dd (WIB)
  timeWib: string | null;
  stock: string | null;
  mission: string | null;
  itemLink: string | null;
  mapLink: string | null;
  imageUrl: string | null;
  raw: string;
  source: string;
  receivedAt: string;
};

// Info pertama dari channel Nadiw (screenshot Hapis, 1 Jan 2027).
// Tampil sebagai cadangan sebelum tabel ugc_infos dibuat / bot tersambung.
export const SEED_UGC: UgcInfo[] = [
  {
    id: "seed-2027-01-01-spurs",
    dateLine: "1 Januari · Sekarang",
    eventDate: "2027-01-01",
    timeWib: null,
    stock: "2.000",
    mission:
      "Spurs Christmas Hat — selesaikan misi harian atau invite 50 teman, kumpulkan lalu pakai 5.000 Matchday Coins buat unlock itemnya",
    itemLink: null,
    mapLink:
      "https://www.roblox.com/games/113342584066139/Spurs-Adventure-Arena-Tottenham-Hotspur",
    imageUrl: "/ugc-spurs.jpg",
    raw: "Sekarang!!! stock 2.000, misi selesaikan misi harian atau invite 50 teman, Spurs Christmas Hat 5.000 Matchday Coins",
    source: "channel-nadiw",
    receivedAt: "2027-01-01T06:18:00.000Z",
  },
  {
    id: "seed-2027-01-02",
    dateLine: "2 Januari",
    eventDate: "2027-01-02",
    timeWib: "06:00",
    stock: "250",
    mission: "AFK 20 menit dapet 10.000 coin, claim ugc di shop pake 10.000 coin",
    itemLink:
      "https://www.roblox.com/catalog?taxonomy=tZsUsd2BqGViQrJ9Vs3Wah&CreatorName=LookUp%21+Labs&salesTypeFilter=1&SortType=3&IncludeNotForSale=",
    mapLink: "https://www.roblox.com/games/135778985517170/Avatar-Outfit-Catalog",
    imageUrl: "/ugc-seed.jpg",
    raw: "2 Januari, stock 250 per ugc, AFK 20 menit dapet 10.000 coin",
    source: "channel-nadiw",
    receivedAt: "2027-01-01T06:26:00.000Z",
  },
];

const BULAN: Record<string, number> = {
  januari: 1, februari: 2, maret: 3, april: 4, mei: 5, juni: 6,
  juli: 7, agustus: 8, september: 9, oktober: 10, november: 11, desember: 12,
};

// Tanggal hari ini di Asia/Jakarta sebagai yyyy-mm-dd.
export function todayJakarta(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
}

// Tanggal acara ISO: dari eventDate, atau ditebak dari dateLine
// ("2 Januari", "Sekarang") memakai tahun tanggal diterima (WIB).
export function ugcEventDate(it: UgcInfo): string | null {
  if (it.eventDate && /^\d{4}-\d{2}-\d{2}$/.test(it.eventDate)) return it.eventDate;
  const received = todayJakarta(new Date(it.receivedAt));
  const line = (it.dateLine ?? "").toLowerCase();
  if (line.includes("sekarang") || line.includes("hari ini")) return received;
  const m = line.match(/(\d{1,2})\s+([a-z]+)/);
  if (m && BULAN[m[2]]) {
    const year = Number(received.slice(0, 4));
    return `${year}-${String(BULAN[m[2]]).padStart(2, "0")}-${String(Number(m[1])).padStart(2, "0")}`;
  }
  return null;
}

export type UgcGroups<T extends UgcInfo = UgcInfo> = { today: T[]; upcoming: T[]; history: T[] };

// Hari ini paling atas, lalu tanggal terdekat, yang lewat masuk Histori.
export function groupUgc<T extends UgcInfo>(items: T[], today = todayJakarta()): UgcGroups<T> {
  const dated = items.map((it) => ({ it, date: ugcEventDate(it) }));
  const byTime = (a: typeof dated[number], b: typeof dated[number]) =>
    (a.it.timeWib ?? "99:99").localeCompare(b.it.timeWib ?? "99:99") ||
    b.it.receivedAt.localeCompare(a.it.receivedAt);
  return {
    today: dated.filter((d) => d.date === today).sort(byTime).map((d) => d.it),
    upcoming: dated.filter((d) => d.date && d.date > today)
      .sort((a, b) => a.date!.localeCompare(b.date!) || byTime(a, b)).map((d) => d.it),
    history: dated.filter((d) => !d.date || d.date < today)
      .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "") || byTime(a, b)).map((d) => d.it),
  };
}

// --- Parser info lengkap dari teks channel (raw) ---
// Satu bubble bisa berisi banyak stok, misi bullet, dan banyak item;
// kartu lama yang tersimpan seadanya dilengkapi ulang dari raw-nya.
export type UgcItem = { name: string; url: string };
export type UgcMission = { text: string; url: string | null };
export type UgcRich = {
  title: string | null; stocks: string[]; missions: UgcMission[];
  items: UgcItem[]; timeWita: string | null; timeWit: string | null;
};
const cleanLine = (s: string) => s.replace(/\*/g, "").trim();
const slugName = (url: string): string | null => {
  const m = url.match(/\/(?:catalog|games|communities)\/\d+\/([^/?#]+)/);
  if (!m) return null;
  try { return decodeURIComponent(m[1]).replace(/[-_]+/g, " ").trim(); }
  catch { return m[1].replace(/[-_]+/g, " "); }
};

export function parseUgcRaw(text: string): UgcRich {
  const links = [...text.matchAll(/https?:\/\/[^\s]+/g)].map((m) => m[0].replace(/[).,]+$/, ""));
  const items = links.filter((l) => /roblox\.com\/catalog\/\d+/i.test(l))
    .map((url) => ({ name: slugName(url) || "Item UGC", url }));
  const mapLink = links.find((l) => l.includes("/games/")) || null;
  const communityLink = links.find((l) => l.includes("/communities/")) || null;
  const stockLine = text.match(/sto[ck]k?\s*:?\s*([^\n]+)/i)?.[1] || "";
  const stocks = [...(stockLine.match(/^\s*([\d][\d.\s|/,]*)/)?.[1] || "").matchAll(/\d{1,3}(?:\.\d{3})+|\d+/g)].map((m) => m[0]);
  const timeOf = (tz: string) =>
    text.match(new RegExp(`(\\d{1,2}[:.]\\d{2})\\s*${tz}\\b`, "i"))?.[1]?.replace(".", ":") || null;
  const missions: UgcMission[] = [];
  const lines = text.split("\n");
  // Header misi bervariasi: "misi:", "misi (htg) :", "mission:", "cara:", "htg:".
  const MISSION_HEADER = /^(?:misi|mission|cara|htg)\b[^:\n]*:\s*(.*)$/i;
  let inMission = false;
  for (const rawLine of lines) {
    const line = cleanLine(rawLine);
    const header = !inMission && line.match(MISSION_HEADER);
    if (header) {
      inMission = true;
      const rest = header[1].trim();
      if (rest && !/https?:\/\//.test(rest)) missions.push({ text: rest, url: null });
      continue;
    }
    if (!inMission) continue;
    if (/^(jam|link|sto[ck]k?|sekarang|besok|hari ini)\b/i.test(line)
      || /^\d{1,2}[:.]\d{2}\s*WI[BT]/i.test(line)
      || /^\d{1,2}\s+(januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember)\b/i.test(line)) break;
    if (!line) continue;
    const url = line.match(/https?:\/\/[^\s]+/)?.[0]?.replace(/[).,]+$/, "") || null;
    const isBullet = /^[-•·*]\s*/.test(line) || /^\d{1,2}[.)]\s+/.test(line);
    const txt = cleanLine(line.replace(/^[-•·*]\s*/, "").replace(/https?:\/\/[^\s]+/g, "")).trim();
    if (!txt) {
      // Baris link saja (mis. komunitas) menempel ke misi sebelumnya.
      if (url && missions.length && !missions[missions.length - 1].url) missions[missions.length - 1].url = url;
    } else if (isBullet || !missions.length) {
      missions.push({ text: txt, url: url || null });
    } else {
      // Sub-baris tanpa bullet (mis. "Cara clip di pc : ...") / lanjutan
      // kalimat menempel ke misi sebelumnya, bukan misi baru.
      const last = missions[missions.length - 1];
      last.text = `${last.text} ${txt}`;
      if (url && !last.url) last.url = url;
    }
  }
  for (const rawLine of lines) {
    const line = cleanLine(rawLine);
    if (/code\s+\S+/i.test(line) && !missions.some((m) => line.includes(m.text.slice(0, 12))))
      missions.push({ text: line, url: null });
  }
  const base = (communityLink && slugName(communityLink)) || (mapLink && slugName(mapLink)) || null;
  const pretty = base
    ? base.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()).replace(/ Avatar Catalog$/i, "")
    : null;
  const title = pretty
    ? (items.length > 1 ? `${pretty} — ${items.length} UGC` : pretty)
    : items.length === 1 ? items[0].name : null;
  return { title, stocks, missions, items, timeWita: timeOf("WITA"), timeWit: timeOf("WIT") };
}

// Lengkapi satu kartu dari raw-nya; field lama jadi cadangan.
export function enrichUgc(it: UgcInfo): UgcInfo & UgcRich {
  const rich = parseUgcRaw(it.raw || "");
  return {
    ...it, ...rich,
    stocks: rich.stocks.length ? rich.stocks : it.stock ? [it.stock] : [],
    missions: rich.missions.length ? rich.missions
      : it.mission ? [{ text: it.mission, url: null }] : [],
  };
}
