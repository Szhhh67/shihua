/* ==========================================================
   app.js —— 实话 · 全部逻辑
   流程：输入关键词 → 在 SHOWS 里筛选 → 渲染结果行 → 点开看详情

   ========================================================== */

const $ = (id) => document.getElementById(id);
const input = $('q');
const searchWrap = $('searchWrap');
const list = $('list');
const hero = $('hero');
const countEl = $('count');
const netFilter = $('netFilter');
const eraFilter = $('eraFilter');
const genreFilter = $('genreFilter');
const pickFilter = $('pickFilter');
const sortFilter = $('sortFilter');
const fallback = $('fallback');
const dlg = $('dlg');
const dlgBody = $('dlgBody');
const favBtn = $('favBtn');

/* ---------- 剧库 = 手写的 + 自动生成的 ----------
   window.SHOWS       ：手写的 45 部（带备注、推荐、推荐片单），优先显示
   window.SHOWS_AUTO  ：更新剧库.py 生成的 1000 部，接口一刷新就会被覆盖
   window.RATING_EXTRA：脚本给手写那批补的 IMDb / TMDB 分数
   合并时同名（英文名/中文名/编号）的自动跳过，不让手写的那份被盖掉。 */
const SHOWS = (() => {
  const manual = (window.SHOWS || []).slice();
  const auto = window.SHOWS_AUTO || [];
  const extra = window.RATING_EXTRA || {};

  manual.forEach((s) => {
    const e = extra[s.id];
    if (!e) return;
    if (e.imdb && !s.imdb) s.imdb = e.imdb;
    if (e.tmdb && !s.tmdb) s.tmdb = e.tmdb;
  });

  const seenId = new Set(manual.map((s) => s.id));
  const seenEn = new Set(manual.map((s) => (s.en || '').toLowerCase()).filter(Boolean));
  const seenCn = new Set(manual.map((s) => s.cn).filter(Boolean));

  const merged = manual.slice();
  auto.forEach((s) => {
    const en = (s.en || '').toLowerCase();
    if (seenId.has(s.id) || (en && seenEn.has(en)) || (s.cn && seenCn.has(s.cn))) return;
    seenId.add(s.id);
    if (en) seenEn.add(en);
    if (s.cn) seenCn.add(s.cn);
    merged.push(s);
  });
  return merged;
})();

/* ---------- 评分 ----------
   每部剧可能有一到三个平台的分数：
     手写的：rating = 豆瓣，脚本补了 imdb / tmdb
     自动的：rating = TMDB，imdb 来自 IMDb 数据表
   排序时取这些分里最高的一个。 */
function ratingParts(s) {
  const parts = [];
  if (s.rating) parts.push({ label: s.ratingSrc === 'tmdb' ? 'TMDB' : '豆瓣', value: Number(s.rating) });
  if (s.imdb) parts.push({ label: 'IMDb', value: Number(s.imdb) });
  if (s.tmdb && s.ratingSrc !== 'tmdb') parts.push({ label: 'TMDB', value: Number(s.tmdb) });
  return parts;
}
const fmtScore = (v) => (Math.round(Number(v) * 10) / 10).toFixed(1);
const scoreOf = (s) => {
  const ps = ratingParts(s);
  return ps.length ? Math.max(...ps.map((p) => p.value)) : 0;
};

/* ---------- 推荐片单 ----------
   三个人各推荐几部，合并到每部剧上：
     s.recs      = [{ key, name, rec }, ...]   谁推荐了、说了什么
     s.pick      = 有没有人推荐
     s.recNames  = 推荐人的名字
     s.rec       = 本人（史正航）那句，列表卡片上显示它
   评价内容只从 data.js 读，页面上只展示、不修改。 */
const RECOMMENDERS = window.RECOMMENDERS || [];
const OWNER_KEY = 'szh';

let ownerDbMap = new Map();
let ownerDbLoaded = false;

function getOwnerEntry(id) {
  const basePicks = (RECOMMENDERS.find((p) => p.key === OWNER_KEY) || {}).picks || {};
  const hasBase = Object.prototype.hasOwnProperty.call(basePicks, id);
  const base = { rec: basePicks[id] || '', liked: hasBase };
  if (!ownerDbLoaded || !ownerDbMap.has(id)) return base;
  return ownerDbMap.get(id);
}

function buildRecs() {
  const map = new Map();
  RECOMMENDERS.forEach((p) => {
    if (p.key === OWNER_KEY) return; // 史正航的推荐改由 getOwnerEntry 动态合并
    Object.entries(p.picks || {}).forEach(([id, text]) => {
      if (!map.has(id)) map.set(id, []);
      map.get(id).push({ key: p.key, name: p.name, rec: text || '' });
    });
  });

  SHOWS.forEach((s) => {
    const own = getOwnerEntry(s.id);
    const list = (map.get(s.id) || []).slice();
    if (own.liked) list.unshift({ key: OWNER_KEY, name: '史正航', rec: own.rec || '' });
    s.ownerRec = own.rec || '';
    s.ownerLiked = own.liked;
    s.recs = list;                  // 用于“片单”筛选：只有勾了喜欢的才进史正航片单
    s.pick = list.length > 0;
    s.recNames = list.map((r) => r.name);
    s.rec = s.ownerRec;             // 卡片上的「…」显示你的评论
    const disp = list.slice();
    if (!own.liked && (s.ownerRec || '').trim()) {
      disp.unshift({ key: OWNER_KEY, name: '史正航', rec: s.ownerRec });
    }
    s.dispRecs = disp;              // 详情弹窗展示用：有评论也展示
  });
}

window.applyOwnerPicksFromDB = function (rows) {
  ownerDbMap = new Map((rows || []).map((r) => [r.show_id, { rec: r.rec || '', liked: !!r.liked }]));
  ownerDbLoaded = true;
  buildRecs();
  if (typeof renderFilters === 'function') renderFilters();
  render();
};
buildRecs();

// 收藏存在浏览器本地
const FAV_KEY = 'meiju.favs';
let favs = new Set();
try {
  favs = new Set(JSON.parse(localStorage.getItem(FAV_KEY) || '[]'));
} catch (e) {
  console.warn('收藏数据损坏，已重置');
}

/* ---------- 分类配置 ----------
   出品方：Apple TV+ / HBO / Netflix 各自独立，其余（AMC、Disney+、
   Prime Video、BBC、CBS、Showtime、Hulu、FOX…）统一归到「其他」。
   年代：按年份十年一档自己算出来，不用手写。 */
const NET_GROUPS = [
  { key: 'apple', label: 'Apple TV+', match: (s) => s.net === 'Apple TV+' },
  { key: 'hbo', label: 'HBO', match: (s) => s.net === 'HBO' },
  { key: 'netflix', label: 'Netflix', match: (s) => (s.net || '').startsWith('Netflix') },
  {
    key: 'other',
    label: '其他',
    match: (s) => s.net !== 'Apple TV+' && s.net !== 'HBO' && !(s.net || '').startsWith('Netflix')
  }
];

// 2019 → '2010'，2024 → '2020'
const eraOf = (show) => String(Math.floor(Number(show.year || 0) / 10) * 10);

// 年代档跟着数据自动长：有多少个年代就显示多少档（旧代码只写到 90 年代）
const ERA_GROUPS = (() => {
  const set = new Set();
  SHOWS.forEach((s) => { const y = Number(s.year) || 0; if (y) set.add(eraOf(s)); });
  return [...set].sort((a, b) => Number(b) - Number(a)).map((k) => ({
    key: k,
    label: Number(k) >= 2000 ? `${k} 年代` : `${k.slice(2, 4)} 年代`,
  }));
})();

/* 类型：自动剧里有两个类型名 TMDB 没翻译（Sci-Fi & Fantasy、War & Politics），
   这里统一成中文；手写的「科幻」并进「科幻奇幻」，免得同一类被分成两个按钮。 */
const GENRE_ALIAS = { 'Sci-Fi & Fantasy': '科幻奇幻', 'War & Politics': '战争政治', '科幻': '科幻奇幻' };
const genreName = (g) => GENRE_ALIAS[g] || g;

const GENRE_GROUPS = (() => {
  const count = new Map();
  SHOWS.forEach((s) => {
    new Set((s.genres || []).map(genreName)).forEach((g) => count.set(g, (count.get(g) || 0) + 1));
  });
  return [...count.entries()].sort((a, b) => b[1] - a[1])
    .map(([name]) => ({ key: name, label: name, match: (s) => (s.genres || []).map(genreName).includes(name) }));
})();

// 类型太多，默认只显示前 8 个，点「更多」再展开
const GENRE_TOP = 8;
let genreExpanded = false;

let netSel = '';   // 出品方筛选，空 = 全部
let eraSel = '';   // 年代筛选，空 = 全部
let genreSel = ''; // 类型筛选，空 = 全部
let sortSel = 'default';
let recWho = '';       // 推荐人筛选：'' = 全部，其他 = data.js 里那个人的 key
let favOnly = false;

// ---------- 工具 ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

// 海报色块：按剧名算固定颜色，不用网络图片
const PALETTE = [
  ['#2f6bff', '#6b8dff'], ['#ff5c39', '#ff8f6b'], ['#12b886', '#4dd4a8'],
  ['#7048e8', '#9b7bff'], ['#e8590c', '#ffa94d'], ['#1098ad', '#4dabf7'],
  ['#d6336c', '#f783ac'], ['#495057', '#868e96']
];
function posterStyle(title) {
  let h = 0;
  for (let i = 0; i < title.length; i++) h = (h * 31 + title.charCodeAt(i)) % 9973;
  const [a, b] = PALETTE[h % PALETTE.length];
  return `background: linear-gradient(150deg, ${a}, ${b})`;
}

// 封面块：底下永远是渐变色 + 首字，有 poster 就叠一张图上去。
// 图片加载失败（网络不通 / 链接失效）时把 <img> 自己删掉，露出渐变块，绝不出现破图。
function posterHTML(show, { big = false, star = false } = {}) {
  const name = show.cn || show.en || '?';
  const initial = name.trim().charAt(0);
  const key = show.cn || show.en || show.id || name;
  const title = show.cn || show.en || key;
  const score = scoreOf(show);
  // 03_auth.js 会扫描 .ma-star[data-key]，点击后登录并写入 Supabase 的 favorites 表
  const starHTML = star ? `<span class="ma-star"
        data-key="${esc(key)}"
        data-title="${esc(title)}"
        data-poster="${esc(show.poster || '')}"
        data-year="${esc(show.year || '')}"
        data-platform="${esc(show.net || '')}"${score ? ` data-rating="${esc(score)}"` : ''}>☆</span>` : '';
  return `<div class="poster${big ? ' big' : ''}" style="${posterStyle(name)}">
      <span>${esc(initial)}</span>${show.poster
        ? `<img src="${esc(show.poster)}" alt="${esc(name)} 封面" loading="lazy"
             referrerpolicy="no-referrer" onerror="this.remove()">`
        : ''}${starHTML}
    </div>`;
}

// ---------- 筛选 ----------
function matches(show, q) {
  if (!q) return true;
  const hay = [show.cn, show.en, show.synopsis, show.note, ...(show.genres || []), ...(show.cast || [])]
    .filter(Boolean).join(' ').toLowerCase();
  // 空格分隔的多个关键词，全部命中才算（比如 "hbo 科幻"）
  return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}

const SORT_GROUPS = [
  { key: 'default', label: '默认' },
  { key: 'rating', label: '评分高→低' },
  { key: 'year', label: '年份新→旧' },
  { key: 'name', label: '名称 A→Z' },
];

function results() {
  const q = input.value.trim();
  const list = SHOWS.filter((s) => {
    if (favOnly && !favs.has(s.id)) return false;
    if (netSel) {
      const g = NET_GROUPS.find((x) => x.key === netSel);
      if (g && !g.match(s)) return false;
    }
    if (eraSel && eraOf(s) !== eraSel) return false;
    if (genreSel) {
      const g = GENRE_GROUPS.find((x) => x.key === genreSel);
      if (g && !g.match(s)) return false;
    }
    if (recWho && !(s.recs || []).some((r) => r.key === recWho)) return false;
    return matches(s, q);
  });

  if (sortSel === 'rating') list.sort((a, b) => scoreOf(b) - scoreOf(a));
  else if (sortSel === 'year') list.sort((a, b) => (Number(b.year) || 0) - (Number(a.year) || 0));
  else if (sortSel === 'name') list.sort((a, b) => String(a.cn || '').localeCompare(String(b.cn || ''), 'zh'));
  return list;
}

// ---------- 渲染：单个结果行 ----------
function rowHTML(s) {
  const faved = favs.has(s.id);

  return `
  <article class="row" data-id="${esc(s.id)}">
    ${posterHTML(s, { star: true })}

    <div class="row-main">
      <div class="row-head">
        <h3>${esc(s.cn)} <span class="en">${esc(s.en)}</span></h3>
        <button class="fav${faved ? ' on' : ''}" data-fav="${esc(s.id)}"
                title="${faved ? '取消收藏' : '收藏'}">★</button>
      </div>

      <p class="meta">
        ${esc(s.year || '')}${s.net ? `<span class="dot">·</span>${esc(s.net)}` : ''}${s.seasons ? `<span class="dot">·</span>${esc(s.seasons)}` : ''}
        ${ratingParts(s).length ? `<span class="dot">·</span><span class="score">★ ${ratingParts(s).map((p) => `${p.label} ${fmtScore(p.value)}`).join(' · ')}</span>` : ''}
        ${(s.genres || []).length ? `<span class="dot">·</span>${esc((s.genres || []).join(' / '))}` : ''}
      </p>

      <p class="syn">${esc(s.synopsis)}</p>
      ${s.rec ? `<p class="rec">「${esc(s.rec)}」</p>` : ''}

      ${s.pick ? `<div class="row-actions">
        <span class="tag pick">${s.recNames.length > 1
          ? `★ ${s.recNames.length} 人推荐`
          : `★ ${esc(s.recNames[0])}推荐`}</span>
      </div>` : ''}
    </div>
  </article>`;
}

// ---------- 分页：一次只画 30 条，免得 1000 个卡片一次塞进页面 ----------
const PAGE_SIZE = 30;
let shown = PAGE_SIZE;

// ---------- 渲染：整页 ----------
function render() {
  const q = input.value.trim();
  const all = results();
  const data = all.slice(0, shown);

  searchWrap.classList.toggle('has-value', q.length > 0);
  favBtn.classList.toggle('on', favOnly);

  list.innerHTML = data.map(rowHTML).join('');
  if (window.movieAuth && window.movieAuth.autoBindStars) window.movieAuth.autoBindStars();
  countEl.innerHTML = q
    ? `“${esc(q)}” 找到 <b>${all.length}</b> 部`
    : `共收录 <b>${all.length}</b> 部`;

  // 还有没画出来的，显示「加载更多」
  const rest = all.length - data.length;
  const loadMore = $('loadMore');
  loadMore.hidden = rest <= 0;
  loadMore.textContent = `加载更多（还有 ${rest} 部）`;

  // 没搜到 → 显示一条提示
  const showFallback = q.length > 0 && all.length === 0;
  fallback.hidden = !showFallback;
  if (showFallback) {
    $('fbQuery').textContent = q;
  }

  // 有输入 / 有筛选时收起首屏大标题，把空间留给结果
  const browsing = q.length > 0 || favOnly || netSel || eraSel || genreSel || recWho;
  hero.hidden = browsing;
}

// 筛选项变了之后回到第一页
function rerender() {
  shown = PAGE_SIZE;
  render();
}

// ---------- 渲染：三个分类筛选条 ----------
function renderFilters() {
  const count = (fn) => SHOWS.filter(fn).length;

  netFilter.innerHTML =
    `<span class="filter-label">出品方</span>` +
    `<button class="chip${netSel === '' ? ' on' : ''}" data-net="">全部<i>${SHOWS.length}</i></button>` +
    NET_GROUPS.map((g) => `
      <button class="chip${netSel === g.key ? ' on' : ''}" data-net="${g.key}">${g.label}<i>${count(g.match)}</i></button>`).join('');

  eraFilter.innerHTML =
    `<span class="filter-label">年代</span>` +
    `<button class="chip${eraSel === '' ? ' on' : ''}" data-era="">全部</button>` +
    ERA_GROUPS.map((g) => {
      const n = count((s) => eraOf(s) === g.key);
      // 没有剧的年代就不显示，免得出现点了没结果的空格子
      return n ? `<button class="chip${eraSel === g.key ? ' on' : ''}" data-era="${g.key}">${g.label}<i>${n}</i></button>` : '';
    }).join('');

  // 类型：默认显示前 8 个，点「更多」展开全部
  const gShown = genreExpanded ? GENRE_GROUPS : GENRE_GROUPS.slice(0, GENRE_TOP);
  // 如果选中的类型不在前 8 里，也要让它露出来
  if (genreSel && !gShown.some((g) => g.key === genreSel)) {
    const cur = GENRE_GROUPS.find((g) => g.key === genreSel);
    if (cur) gShown.unshift(cur);
  }
  genreFilter.innerHTML =
    `<span class="filter-label">类型</span>` +
    `<button class="chip${genreSel === '' ? ' on' : ''}" data-genre="">全部</button>` +
    gShown.map((g) => `
      <button class="chip${genreSel === g.key ? ' on' : ''}" data-genre="${esc(g.key)}">${esc(g.label)}<i>${count(g.match)}</i></button>`).join('') +
    (GENRE_GROUPS.length > GENRE_TOP
      ? `<button class="chip chip-more" data-genre-more="1">${genreExpanded ? '收起' : `更多 +${GENRE_GROUPS.length - GENRE_TOP}`}</button>`
      : '');

  // 排序
  sortFilter.innerHTML =
    `<span class="filter-label">排序</span>` +
    SORT_GROUPS.map((g) => `
      <button class="chip${sortSel === g.key ? ' on' : ''}" data-sort="${g.key}">${g.label}</button>`).join('');

  // 推荐片单：按人分。「全部」= 不限，点了某个人就只看他推的
  const allN = count((s) => s.pick);
  pickFilter.innerHTML =
    `<span class="filter-label">片单</span>` +
    `<button class="chip pick-chip${recWho === '' ? ' on' : ''}" data-rec="">全部<i>${allN}</i></button>` +
    RECOMMENDERS.map((p) => {
      const n = count((s) => (s.recs || []).some((r) => r.key === p.key));
      // 一部都没推荐的人就不显示了，免得点了是空的
      return n ? `<button class="chip pick-chip${recWho === p.key ? ' on' : ''}" data-rec="${p.key}">★ ${esc(p.name)}<i>${n}</i></button>` : '';
    }).join('');
}

// ---------- 详情弹窗 ----------
function openDetail(id) {
  const s = SHOWS.find((x) => x.id === id);
  if (!s) return;

  const faved = favs.has(s.id);

  dlgBody.innerHTML = `
    <div class="dlg-head">
      ${posterHTML(s, { big: true })}
      <div>
        <h2>${esc(s.cn)}</h2>
        <p class="en-line">${esc(s.en)}</p>
        <p class="meta">
          ${esc(s.year || '')}${s.net ? `<span class="dot">·</span>${esc(s.net)}` : ''}${s.seasons ? `<span class="dot">·</span>${esc(s.seasons)}` : ''}
          ${ratingParts(s).length ? `<span class="dot">·</span><span class="score">★ ${ratingParts(s).map((p) => `${p.label} ${fmtScore(p.value)}`).join(' · ')}</span>` : ''}
        </p>
        <p class="meta">${esc((s.genres || []).join(' / '))}</p>
      </div>
    </div>

    <p class="dlg-syn">${esc(s.synopsis)}</p>

    ${(s.cast || []).length ? `<div class="dlg-block">
      <h4>主演</h4>
      <p class="muted">${esc(s.cast.join(' · '))}</p>
    </div>` : ''}

    ${s.note ? `<div class="dlg-block"><h4>站长备注</h4><p class="muted">${esc(s.note)}</p></div>` : ''}

    ${s.dispRecs.length ? `<div class="dlg-block">
      <h4>★ 推荐理由</h4>
      <div id="recBox">
        ${s.dispRecs.map((r) => `<div class="rec-line">
          <span class="rec-who">${esc(r.name)}</span>
          ${r.rec ? `<p class="rec">「${esc(r.rec)}」</p>` : `<p class="rec muted">（还没写评价）</p>`}
        </div>`).join('')}
      </div>
    </div>` : ''}

    <div id="ownerEditSlot"></div>

    <div class="dlg-foot">
      <button class="btn-fav${faved ? ' on' : ''}" data-fav="${esc(s.id)}">
        ${faved ? '★ 已收藏' : '☆ 收藏这部剧'}
      </button>
    </div>
  `;

  // 注意：对已经打开的 <dialog> 再调 showModal() 会抛 InvalidStateError
  if (!dlg.open) dlg.showModal();
  if (window.renderOwnerEditor) window.renderOwnerEditor(s, document.getElementById('ownerEditSlot'));
}
window.openDetailById = (id) => openDetail(id);

// ---------- 深浅色 ----------
const themeBtn = $('themeBtn');

function applyTheme(t) {
  document.documentElement.setAttribute('data-theme', t);
  if (themeBtn) themeBtn.textContent = t === 'dark' ? '☀️' : '🌙';
}

applyTheme(document.documentElement.getAttribute('data-theme') || 'light');

if (themeBtn) {
  themeBtn.addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    try { localStorage.setItem('meiju.theme', next); } catch (e) {}
  });
}

// ---------- 事件 ----------
input.addEventListener('input', rerender);
$('clear').addEventListener('click', () => {
  input.value = '';
  input.focus();
  rerender();
});

$('favBtn').addEventListener('click', () => {
  favOnly = !favOnly;
  rerender();
});

// 出品方筛选
netFilter.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-net]');
  if (!b) return;
  netSel = b.dataset.net;
  renderFilters();
  rerender();
});

// 年代筛选
eraFilter.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-era]');
  if (!b) return;
  eraSel = b.dataset.era;
  renderFilters();
  rerender();
});

// 类型筛选
genreFilter.addEventListener('click', (e) => {
  if (e.target.closest('button[data-genre-more]')) {
    genreExpanded = !genreExpanded;
    renderFilters();
    return;
  }
  const b = e.target.closest('button[data-genre]');
  if (!b) return;
  genreSel = b.dataset.genre;
  renderFilters();
  rerender();
});

// 排序
sortFilter.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-sort]');
  if (!b) return;
  sortSel = b.dataset.sort;
  renderFilters();
  rerender();
});

// 推荐片单：按人筛（点同一个人第二次就取消）
pickFilter.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-rec]');
  if (!b) return;
  recWho = b.dataset.rec;
  renderFilters();
  rerender();
});

$('loadMore').addEventListener('click', () => {
  shown += PAGE_SIZE;
  render();
});

// 结果区：收藏按钮 / 点行打开详情
list.addEventListener('click', (e) => {
  const favBtnEl = e.target.closest('[data-fav]');
  if (favBtnEl) {
    toggleFav(favBtnEl.dataset.fav);
    return;
  }
  const row = e.target.closest('.row');
  if (row) openDetail(row.dataset.id);
});

// 弹窗内：收藏 / 关闭
dlgBody.addEventListener('click', (e) => {
  const f = e.target.closest('[data-fav]');
  if (f) {
    toggleFav(f.dataset.fav);
    openDetail(f.dataset.fav); // 重开一次刷新按钮状态
  }
});
$('dlgClose').addEventListener('click', () => dlg.close());
dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });

function toggleFav(id) {
  favs.has(id) ? favs.delete(id) : favs.add(id);
  localStorage.setItem(FAV_KEY, JSON.stringify([...favs]));
  render();
}

// 键盘：/ 聚焦搜索，Esc 关弹窗
document.addEventListener('keydown', (e) => {
  if (e.key === '/' && document.activeElement !== input) {
    e.preventDefault();
    input.focus();
  }
  if (e.key === 'Escape' && dlg.open) dlg.close();
});

// ---------- 首屏热门词 ----------
$('hot').innerHTML = '<span class="hot-label">热门：</span>' +
  ['权力的游戏', '火线', '流人', '黑帮领地', '怪奇物语']
    .map((t) => `<button class="chip" data-q="${t}">${t}</button>`).join('');

$('hot').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-q]');
  if (!b) return;
  input.value = b.dataset.q;
  render();
  window.scrollTo({ top: 0, behavior: 'smooth' });
});

// ---------- 启动 ----------
renderFilters();
render();
console.log(`剧库已加载：${SHOWS.length} 部剧`);