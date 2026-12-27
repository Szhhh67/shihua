-- ============================================================
-- 美剧评分站 · 数据库建表脚本
-- 用法：Supabase 控制台 → SQL Editor → 粘贴全部内容 → Run
-- 只需执行一次；重复执行不会报错（都用了 if not exists / drop policy）
-- ============================================================

-- ---------- 1. 用户资料表（跟登录账号一一对应） ----------
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  username    text,
  created_at  timestamptz not null default now()
);

-- ---------- 2. 收藏表（每个人的私人片单） ----------
create table if not exists public.favorites (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  show_key    text not null,              -- 剧的唯一标识，建议用剧名，如 "怪奇物语"
  show_title  text not null,              -- 展示用标题
  show_poster text,                       -- 海报地址
  show_year   text,                       -- 年份
  show_platform text,                     -- 出品方 / 平台
  my_rating   numeric,                    -- 我给的评分
  created_at  timestamptz not null default now(),
  unique (user_id, show_key)              -- 同一个人同一部剧只能收藏一次
);

create index if not exists favorites_user_idx on public.favorites (user_id, created_at desc);

-- ---------- 3. 开启行级安全（RLS）：核心安全设置 ----------
-- 开启后，数据库会强制"每个人只能读写自己的数据"，即使前端密钥泄露也拿不到别人的收藏
alter table public.profiles  enable row level security;
alter table public.favorites enable row level security;

-- ---------- 4. 访问策略 ----------
drop policy if exists "profile self read"   on public.profiles;
drop policy if exists "profile self update" on public.profiles;
create policy "profile self read"   on public.profiles for select using (auth.uid() = id);
create policy "profile self update" on public.profiles for update using (auth.uid() = id);

drop policy if exists "fav own read"   on public.favorites;
drop policy if exists "fav own insert" on public.favorites;
drop policy if exists "fav own update" on public.favorites;
drop policy if exists "fav own delete" on public.favorites;

create policy "fav own read"   on public.favorites for select using (auth.uid() = user_id);
create policy "fav own insert" on public.favorites for insert with check (auth.uid() = user_id);
create policy "fav own update" on public.favorites for update using (auth.uid() = user_id);
create policy "fav own delete" on public.favorites for delete using (auth.uid() = user_id);

-- ---------- 5. 注册时自动创建资料行 ----------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, username)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1))
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================
-- 执行完可以跳过下面这句，它是用来验证的：
-- select tablename, rowsecurity from pg_tables where schemaname='public';
-- ============================================================
