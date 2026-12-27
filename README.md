# 实话

搜一部美剧，看中文资料、评分和推荐。

静态站点：HTML + CSS + JavaScript 手写，无框架、无构建步骤。
默认完全在浏览器本地使用；需要的话，可以接入 Supabase 做“登录 + 云端片单”。

## 功能

- **搜索**：中英文名、演员、类型、简介都能搜；空格分词（如 `hbo 犯罪`）
- **1026 部剧库**：45 部手写 + 981 部 TMDB 自动生成（去重后），共 97 家出品方
- **双平台评分**：手写剧显示豆瓣 + IMDb + TMDB，自动剧显示 TMDB + IMDb
- **分页加载**：一次渲染 30 条，「加载更多」逐批出现
- **出品方标注**：年份后面直接显示 HBO、Apple TV+ 这类信息
- **分类筛选**：出品方（Apple TV+ / HBO / Netflix / 其他）+ 年代（自动生成所有年代）+ 类型（默认前 8 个，点「更多」展开全部），可叠加
- **排序**：默认 / 评分高→低 / 年份新→旧 / 名称 A→Z
- **三人推荐**：史正航 / 肖鹏 / 哈力木拉提各推几部、各写一句短评，可按人筛选
- **看看你的**：分档页（夯 / 顶级 / 人上人 / NPC / 拉完了），全库 1026 部可搜索、拖拽分档、导出 PNG 存手机
- **没收录提示**：搜不到时给一句提示，不出现空白页
- **详情弹窗**：简介、主演、备注、推荐理由
- **收藏**：标题旁的小星星 + 顶部「★ 收藏」筛选，默认存在浏览器本地
- **云片单（可选）**：登录后，海报右上角的星标可以把剧存进云端；在「我的片单」页查看，换设备登录同一邮箱也能看到
- **深色模式**：右上角一键切换，记住选择
- **响应式**：手机 / 平板 / 桌面

## 本地打开

双击 `index.html` 可以看页面；如果要测试登录和云片单，建议在网站目录里运行：

```bash
python -m http.server 8000
```

然后打开 `http://localhost:8000`。`file://` 直接双击时，浏览器可能会拦截 Supabase 的登录请求。

## 登录 / 云片单（可选）

1. 在 [Supabase](https://supabase.com/) 新建一个免费项目。
2. 在 SQL Editor 里执行 `01_数据库建表.sql`，创建 `profiles` / `favorites` 表并开启 RLS。
3. Authentication → Sign In / Providers → Email：确认邮箱登录开启，把 **Confirm email** 关掉（方便邮箱+密码直接登录）。
4. Authentication → URL Configuration：Site URL 填 `https://szh676767.netlify.app`，Redirect URLs 加 `https://szh676767.netlify.app/**`。
5. Project Settings → API 复制 **Project URL** 和 **anon / publishable key**，填进 `02_supabase-config.js` 的 `SUPABASE_URL` / `SUPABASE_ANON_KEY`。
6. 重新上传网站。登录后海报星标和「我的片单」就会生效。

未登录时网站仍可正常查剧；本地收藏（标题旁星星）也仍然可用。云片单和本地收藏是两套独立数据。
只填 anon / publishable key；**不要**把 service_role / secret key 写进网页。

## 目录结构

```
index.html     首页结构
style.css      首页样式（配色集中在 :root 变量）
data.js        ★ 手写数据：45 部剧 + 三人推荐
shows.auto.js  ★ 自动生成：981 部剧库 + 手写剧的 IMDb/TMDB 分数（别手改）
app.js         首页逻辑：合并剧库、搜索、筛选、排序、分页、收藏、弹窗

tier.html      「看看你的」分档页
tier.css       分档页样式（黑框表格）
tier.js        分档页逻辑：合并全库、搜索、拖拽分档、本地存档、导出 PNG

01_数据库建表.sql      Supabase 建表脚本（profiles / favorites，不进部署包）
02_supabase-config.js  ★ 填 Supabase URL 和 anon key
03_auth.js             登录/注册 + 云片单模块（首页和我的片单页共用）
05_我的片单.html       登录后查看云端片单（可选页面）
supabase.min.js        本地打包的 supabase-js（03_auth.js 自动加载）
```

站点主体是手写 HTML/CSS/JS；登录和云片单由 `03_auth.js` + `supabase.min.js` 提供。
不填 `02_supabase-config.js` 时，页面照旧可以本地查剧和用本地收藏。

## 剧库自动更新

`shows.auto.js` 是脚本生成的（`../_work/更新剧库.py`），从 TMDB 拉 1000 部剧的中文资料 + IMDb 评分。**不要手改这个文件，重跑脚本会覆盖**；想加自己的剧、改评价，还是改 `data.js`。

脚本里有 API key，**不是网站文件，别一起上传**。

## 加一部剧

编辑 `data.js` 里的 `window.SHOWS` 数组，复制一段改字段即可。详见 [说明.md](说明.md)。


## 部署

Netlify Drop 拖拽，或连接本仓库自动部署（Build command 留空，Publish directory 留空）。

## 免责声明

本站只做影视资料展示，不存储、不分发任何视频文件，不提供下载或播放服务。

剧集资料和评分会随时间变化，仅供参考。

This product uses the TMDB API but is not endorsed or certified by TMDB.
