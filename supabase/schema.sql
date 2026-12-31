create extension if not exists pgcrypto;

create table if not exists public.memories (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  image_url text not null,
  media_type text not null default 'image' check (media_type in ('image', 'video')),
  category text not null default 'Hangout',
  uploader text,
  memory_date date not null default current_date,
  is_favorite boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.memories
  alter column memory_date set default current_date;

alter table public.memories
  add column if not exists media_type text not null default 'image'
  check (media_type in ('image', 'video'));

-- Nama penempel kenangan: 'Hapis' atau 'Uci' untuk unggahan mode admin,
-- label anonim untuk unggahan publik, NULL untuk kenangan lama.
alter table public.memories
  add column if not exists uploader text;

-- Varian WebP ringan untuk tampilan web (poster untuk video). image_url tetap file asli
-- (untuk unduhan); display_url kosong berarti tampilkan image_url.
alter table public.memories
  add column if not exists display_url text;

create index if not exists memories_memory_date_idx
  on public.memories (memory_date desc);

alter table public.memories enable row level security;

-- Unggahan kenangan khusus admin (lewat API server dengan service role).
-- Pengunjung hanya boleh membaca; menjalankan ulang file ini TIDAK
-- membuka unggahan publik.
grant select on public.memories to anon, authenticated;
revoke insert, update, delete on public.memories from anon, authenticated;

drop policy if exists "Memories are visible to everyone" on public.memories;
create policy "Memories are visible to everyone"
  on public.memories for select
  using (true);

drop policy if exists "Admins can insert memories" on public.memories;
drop policy if exists "Admins can update memories" on public.memories;
drop policy if exists "Admins can delete memories" on public.memories;
drop policy if exists "Anyone can add memories" on public.memories;
-- Tidak ada policy insert publik: kenangan baru hanya dari mode admin.

create table if not exists public.memory_comments (
  id uuid primary key default gen_random_uuid(),
  memory_id uuid not null references public.memories(id) on delete cascade,
  parent_comment_id uuid,
  author_name text not null default '',
  content text not null,
  created_at timestamptz not null default now(),
  constraint memory_comments_author_name_length
    check (char_length(btrim(author_name)) <= 40),
  constraint memory_comments_content_length
    check (char_length(btrim(content)) between 1 and 500)
);

alter table public.memory_comments
  add column if not exists parent_comment_id uuid;

-- Penanda komentar sudah dikabari ke Telegram Hapis, supaya satu
-- komentar tidak dinotifikasi dua kali. Jalankan baris ini sekali di
-- Supabase SQL Editor; sebelum dijalankan kode memakai dedupe sementara.
alter table public.memory_comments
  add column if not exists telegram_notified_at timestamptz;

create unique index if not exists memory_comments_id_memory_id_idx
  on public.memory_comments (id, memory_id);

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'memory_comments_parent_memory_fk'
      and conrelid = 'public.memory_comments'::regclass
  ) then
    alter table public.memory_comments
      add constraint memory_comments_parent_memory_fk
      foreign key (parent_comment_id, memory_id)
      references public.memory_comments (id, memory_id)
      on delete cascade;
  end if;
end;
$$;

create index if not exists memory_comments_parent_created_idx
  on public.memory_comments (parent_comment_id, created_at)
  where parent_comment_id is not null;

create or replace function public.enforce_memory_comment_reply_parent()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.parent_comment_id is not null and not exists (
    select 1
    from public.memory_comments parent
    where parent.id = new.parent_comment_id
      and parent.memory_id = new.memory_id
  ) then
    raise exception 'Replies must reference a comment on the same memory';
  end if;

  return new;
end;
$$;

drop trigger if exists memory_comments_reply_parent_check
  on public.memory_comments;
create trigger memory_comments_reply_parent_check
  before insert or update of parent_comment_id, memory_id
  on public.memory_comments
  for each row
  execute function public.enforce_memory_comment_reply_parent();

create table if not exists public.memory_likes (
  memory_id uuid not null references public.memories(id) on delete cascade,
  visitor_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (memory_id, visitor_id)
);

alter table public.memory_likes enable row level security;
revoke all on public.memory_likes from anon, authenticated;
grant select, insert, delete on public.memory_likes to service_role;

create index if not exists memory_comments_memory_created_idx
  on public.memory_comments (memory_id, created_at desc);

alter table public.memory_comments enable row level security;

grant select, insert on public.memory_comments to anon, authenticated;
revoke update, delete on public.memory_comments from anon, authenticated;

drop policy if exists "Comments are visible to everyone" on public.memory_comments;
create policy "Comments are visible to everyone"
  on public.memory_comments for select
  to anon, authenticated
  using (true);

drop policy if exists "Anyone can add comments" on public.memory_comments;
create policy "Anyone can add comments"
  on public.memory_comments for insert
  to anon, authenticated
  with check (
    char_length(btrim(author_name)) <= 40
    and char_length(btrim(content)) between 1 and 500
  );

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'memories',
  'memories',
  true,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'memory-videos',
  'memory-videos',
  true,
  52428800,
  array['video/mp4', 'video/webm', 'video/quicktime']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Memory images are public" on storage.objects;
create policy "Memory images are public"
  on storage.objects for select
  using (bucket_id = 'memories');

drop policy if exists "Memory videos are public" on storage.objects;
create policy "Memory videos are public"
  on storage.objects for select
  using (bucket_id = 'memory-videos');

drop policy if exists "Admins can upload memory images" on storage.objects;
drop policy if exists "Anyone can upload memory images" on storage.objects;
-- Tidak ada policy unggah publik ke Storage; media baru masuk lewat
-- mode admin ke R2. Bucket lama hanya cadangan baca.

drop policy if exists "Admins can update memory images" on storage.objects;
drop policy if exists "Admins can delete memory images" on storage.objects;
revoke insert, update, delete on storage.objects from anon, authenticated;

-- Carousel: satu postingan banyak foto. media_items berisi daftar
-- [{"url": "...", "display_url": "..."}]; foto pertama sama dengan
-- image_url/display_url. Kosong untuk postingan lama dan video.
alter table public.memories
  add column if not exists media_items jsonb;

-- Chat beneran khusus Hapis & Uci. Jalankan blok ini sekali di
-- Supabase SQL Editor. Tabel terkunci total dari anon/authenticated:
-- hanya API server (service role) yang boleh membaca/menulis, setelah
-- memeriksa kode Hapis/Uci. Pengunjung biasa tidak bisa mengintip.
create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  sender text not null check (sender in ('hapis', 'uci')),
  body text not null default '' check (char_length(body) <= 2000),
  media_url text,
  media_kind text check (media_kind in ('foto', 'video')),
  constraint chat_messages_isi_check
    check (char_length(btrim(body)) >= 1 or media_url is not null),
  created_at timestamptz not null default now(),
  read_at timestamptz
);

create index if not exists chat_messages_created_idx
  on public.chat_messages (created_at desc);

alter table public.chat_messages enable row level security;
revoke all on public.chat_messages from anon, authenticated;
-- Sengaja tanpa policy apa pun: RLS menolak semua akses anon.

-- Label "diedit" pada chat beneran (jalankan sekali di SQL Editor):
-- alter table public.chat_messages add column if not exists edited_at timestamptz;
-- alter table public.chat_messages add column if not exists reply_to_id uuid references public.chat_messages(id) on delete set null;
-- Reaction emoji pada chat beneran (jalankan sekali di SQL Editor):
-- alter table public.chat_messages add column if not exists reactions jsonb not null default '{}'::jsonb;
