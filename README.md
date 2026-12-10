# Our Little World

Galeri kenangan Roblox bergaya streaming untuk menyimpan foto dan screenshot bersama teman. Dibuat dengan Next.js App Router, TypeScript, Supabase Storage, CSS responsif, dan Lucide.

## Penting tentang akses publik

Situs ini **tidak memakai login pengunjung**. Siapa pun yang memiliki URL dapat melihat foto, mengunggah foto, menulis komentar, dan membalas komentar. Foto di bucket Storage juga bersifat publik. Pengunjung tidak dapat mengubah atau menghapus foto/komentar melalui situs. Nama komentar opsional (maksimum 40 karakter) dan komentar dibatasi 500 karakter.

Ada tombol kunci kecil di bagian atas halaman untuk membuka mode admin menggunakan kode rahasia bersama. Mode ini dapat menghapus foto dan komentar, serta mengunggah video. Form unggah video hanya muncul selama mode admin aktif; video yang tersimpan dapat ditonton pengunjung seperti foto. Jangan unggah foto atau informasi pribadi yang tidak ingin dilihat orang lain.

## 1. Buat proyek Supabase

Buat proyek di Supabase Dashboard. Setelah database siap, buka **SQL Editor**, tempel isi [`supabase/schema.sql`](./supabase/schema.sql), lalu jalankan. Skrip menyiapkan tabel `memories`, `memory_comments` (termasuk relasi balasan komentar), dan `memory_likes`, Row Level Security, serta dua bucket publik: `memories` untuk foto dan `memory-videos` untuk video. Foto dibatasi 10 MB dan format JPEG, PNG, WebP, AVIF, atau GIF; video dibatasi 50 MB dan format MP4, MOV, atau WebM. Unggahan publik hanya diizinkan ke bucket foto; video diunggah menggunakan URL bertanda tangan yang hanya dibuat setelah sesi admin diperiksa. Jika schema lama sudah dipakai, jalankan kembali skrip ini di SQL Editor sebelum deploy versi baru agar tabel likes dan relasi balasan tersedia. Skrip dapat dijalankan ulang; foto serta komentar lama tidak dihapus.

Database menyimpan URL file dan jenis medianya; foto dan video disimpan di Supabase Storage, bukan sebagai BLOB di database.

## 2. Hubungkan Supabase

Salin `.env.example` menjadi `.env.local`, lalu isi nilainya dari **Project Settings → API** pada proyek Supabase:

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project-id.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-supabase-anon-key
```

Untuk mengaktifkan mode admin, tambahkan juga variabel berikut ke `.env.local` dan Vercel Environment Variables:

```env
SUPABASE_SERVICE_ROLE_KEY=your-supabase-service-role-key
ADMIN_ACCESS_CODE=your-long-random-shared-secret
```

Kode admin minimal 8 karakter; kode 8 karakter mudah ditebak, jadi kode acak 32 karakter atau lebih lebih aman. Service-role key dan kode admin hanya digunakan oleh API server; jangan beri awalan `NEXT_PUBLIC_`, jangan masukkan ke kode frontend, dan jangan commit `.env.local`. RLS tetap membatasi akses publik agar hanya dapat membaca dan menambahkan data. Jumlah like dan status like pengunjung disimpan di `memory_likes`; endpoint server mengidentifikasi pengunjung memakai cookie HttpOnly bertanda tangan. Fitur like memerlukan service-role key dan tabel tersebut sudah dibuat lewat schema.

Nilai publik tersebut dimasukkan ke bundle browser pada saat build melalui `next.config.ts`. Jika nilai di Vercel berubah, buat deployment baru agar bundle dibangun ulang.

Jika service-role key atau kode admin belum disetel, mode admin tidak dapat masuk. Pengunjung tetap dapat melihat galeri dan menulis komentar.

## 3. Jalankan secara lokal

Gunakan Node.js 20.9 atau yang lebih baru:

```bash
npm install
npm run dev
```

Buka [http://localhost:3000](http://localhost:3000).

## 4. Unggah foto

Di halaman **Our Little World**, foto unggulan ditampilkan pada hero dan semua foto/video muncul otomatis sebagai deretan kartu yang dapat digulir. Gunakan pencarian untuk menemukan momen, lalu pilih kartu untuk membuka foto/video, membaca atau menulis komentar, dan mengunduh file asli. Form unggah foto tertutup secara default dan dibuka lewat tombol **Tambah foto**. Pilih hingga enam foto sekaligus, isi satu caption (opsional) yang berlaku untuk setiap foto terpilih, lalu pilih **Tambah Foto**. Ukuran dibatasi 10 MB per foto dan format harus berupa JPEG, PNG, WebP, AVIF, atau GIF.

Untuk video, masuk ke mode admin melalui tombol kunci dan kode admin. Form **Tambah video** hanya muncul ketika admin aktif. Pilih satu video MP4, MOV, atau WebM hingga 50 MB dan caption opsional. Setelah diunggah, video terlihat dan dapat diputar oleh pengunjung; pengunjung non-admin tidak mendapat form atau izin untuk mengunggah video.

## 5. GitHub dan Vercel

1. Buat repository GitHub, kemudian jalankan:

   ```bash
   git add .
   git commit -m "Create Uci Roblox photo gallery"
   git branch -M main
   git remote add origin https://github.com/AKUN/REPOSITORY.git
   git push -u origin main
   ```

2. Impor repository tersebut di Vercel.
3. Tambahkan empat variabel (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, dan `ADMIN_ACCESS_CODE`) pada **Project Settings → Environment Variables** di Vercel. Isi URL dan key Supabase dari dashboard proyek; buat kode admin rahasia sendiri.
4. Redeploy agar environment variables berlaku. Jangan commit `.env.local`; file itu sudah diabaikan Git.

## Pemeriksaan

```bash
npm run lint
npm run build
```
