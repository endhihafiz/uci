-- Info UGC gratis dari bot WA (channel Nadiw). Jalankan sekali di Supabase SQL Editor.
create table if not exists public.ugc_infos (
  id uuid primary key default gen_random_uuid(),
  date_line text, time_wib text, stock text, mission text,
  item_link text, map_link text, raw text not null,
  source text not null default 'bot',
  received_at timestamptz not null default now()
);
alter table public.ugc_infos enable row level security;
alter table public.ugc_infos add column if not exists image_url text;
alter table public.ugc_infos add column if not exists event_date date;
