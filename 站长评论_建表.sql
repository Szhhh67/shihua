-- ============================================================
-- 站长专属“喜欢 / 评论”表（owner_picks）
-- 用法：Supabase 控制台 → SQL Editor → 粘贴本文件全部内容 → Run
-- 权限规则：
--   所有人（包括没登录的游客）都能读取，所以评论和喜欢大家都能看到；
--   只有邮箱 1445727353@qq.com 登录后才能新增/修改/删除，
--   这个判断由数据库强制执行，别人改前端代码也绕不过。
-- ============================================================

create table if not exists public.owner_picks (
  show_id    text primary key,                 -- 对应页面里剧集的 id（如 got、tm2734）
  rec        text not null default '',         -- 你的评论 / 推荐语
  liked      boolean not null default true,    -- 是否加入“我的喜欢”（史正航片单）
  updated_at timestamptz not null default now()
);

alter table public.owner_picks enable row level security;

drop policy if exists "owner_picks public read" on public.owner_picks;
create policy "owner_picks public read"
  on public.owner_picks for select
  to anon, authenticated
  using (true);

drop policy if exists "owner_picks admin write" on public.owner_picks;
create policy "owner_picks admin write"
  on public.owner_picks for all
  to authenticated
  using ((auth.jwt() ->> 'email') = '1445727353@qq.com')
  with check ((auth.jwt() ->> 'email') = '1445727353@qq.com');