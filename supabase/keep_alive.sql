create table if not exists public.project_heartbeat (
  id integer primary key,
  label text not null default 'keep-alive',
  created_at timestamptz not null default now()
);

insert into public.project_heartbeat (id, label)
values (1, 'keep-alive')
on conflict (id) do nothing;

alter table public.project_heartbeat enable row level security;

drop policy if exists "Allow anon read for keep alive" on public.project_heartbeat;

create policy "Allow anon read for keep alive"
on public.project_heartbeat
for select
to anon
using (true);
