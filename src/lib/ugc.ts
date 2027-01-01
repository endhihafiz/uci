export type UgcInfo = {
  id: string;
  dateLine: string | null;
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
    id: "seed-2027-01-02",
    dateLine: "2 Januari",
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
