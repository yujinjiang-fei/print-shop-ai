-- Run in the Supabase SQL Editor for the print-shop project.
-- Private bucket: browser clients cannot list, download or delete files.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'print-shop-inbox',
  'print-shop-inbox',
  false,
  31457280,
  array[
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'text/plain',
    'application/zip',
    'application/octet-stream'
  ]
)
on conflict (id) do update set
  public = false,
  file_size_limit = 31457280,
  allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.print_shop_files (
  path text primary key,
  file_name text not null,
  page_count integer not null default 1 check (page_count between 1 and 10000),
  page_note text not null default '',
  file_size bigint not null check (file_size between 1 and 31457280),
  content_type text not null default 'application/octet-stream',
  date_key date not null,
  created_at timestamptz not null default now(),
  uploaded_at timestamptz,
  status text not null default 'pending' check (status in ('pending', 'uploaded'))
);

alter table public.print_shop_files enable row level security;
revoke all on public.print_shop_files from public, anon, authenticated;

create table if not exists public.print_shop_upload_limits (
  id bigint generated always as identity primary key,
  ip_hash text not null,
  created_at timestamptz not null default now()
);

alter table public.print_shop_upload_limits enable row level security;
revoke all on public.print_shop_upload_limits from public, anon, authenticated;
create index if not exists print_shop_upload_limits_ip_time
  on public.print_shop_upload_limits (ip_hash, created_at desc);

create table if not exists public.print_shop_inbox_failures (
  id bigint generated always as identity primary key,
  ip_hash text not null,
  created_at timestamptz not null default now()
);

alter table public.print_shop_inbox_failures enable row level security;
revoke all on public.print_shop_inbox_failures from public, anon, authenticated;
create index if not exists print_shop_inbox_failures_ip_time
  on public.print_shop_inbox_failures (ip_hash, created_at desc);

grant all on public.print_shop_files, public.print_shop_upload_limits, public.print_shop_inbox_failures to service_role;
grant usage, select on sequence public.print_shop_upload_limits_id_seq, public.print_shop_inbox_failures_id_seq to service_role;
