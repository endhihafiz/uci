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

export type UgcGroups = { today: UgcInfo[]; upcoming: UgcInfo[]; history: UgcInfo[] };

// Hari ini paling atas, lalu tanggal terdekat, yang lewat masuk Histori.
export function groupUgc(items: UgcInfo[], today = todayJakarta()): UgcGroups {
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
