create table if not exists public.profiles (
    id uuid primary key default gen_random_uuid(),
    player_name text not null unique
        check (player_name = upper(trim(player_name)) and char_length(player_name) between 1 and 30),
    avatar text not null default 'avatar_tim'
        check (avatar in ('avatar_tim', 'avatar_nicole')),
    diamonds integer not null default 0 check (diamonds >= 0),
    total_xp integer not null default 0 check (total_xp >= 0),
    challenge_id integer not null default 1 check (challenge_id between 1 and 31),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists profiles_total_xp_idx on public.profiles (total_xp desc);

alter table public.profiles enable row level security;

-- The game has no authentication: players are identified only by name, so the
-- anon role has to read, create and update any profile. Deleting and renaming
-- profiles are not granted.
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to anon;
grant insert (player_name, avatar, diamonds, total_xp, challenge_id) on public.profiles to anon;
grant update (avatar, diamonds, total_xp, challenge_id, updated_at) on public.profiles to anon;

drop policy if exists "anon reads profiles" on public.profiles;
create policy "anon reads profiles" on public.profiles
    for select to anon using (true);

-- New profiles always start from zero.
drop policy if exists "anon creates profiles" on public.profiles;
create policy "anon creates profiles" on public.profiles
    for insert to anon with check (diamonds = 0 and total_xp = 0 and challenge_id = 1);

drop policy if exists "anon updates profiles" on public.profiles;
create policy "anon updates profiles" on public.profiles
    for update to anon using (true) with check (true);
