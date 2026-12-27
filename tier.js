/* ==========================================================
   tier.js —— 「看看你的」分档页逻辑
   三件事：
   1. 渲染五个档位 + 下方剧集池
   2. 拖拽（电脑）和点选（手机）把剧集放进档位
   3. 把排好的结果画成一张 PNG，存进相册
   ========================================================== */

const $ = (id) => document.getElementById(id);

/* 剧库 = 手写的 45 部 + 自动生成的 1000 部（和首页同一套合并规则：同名的自动跳过） */
const SHOWS = (() => {
  const manual = (window.SHOWS || []).slice();
  const auto = window.SHOWS_AUTO || [];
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

// 档位从高到低（配色照抄经典 tier list：红 → 橙 → 黄 → 米黄 → 白）
const TIERS = [
  { key: 'hang', name: '夯', color: '#e0180f', ink: '#111111' },
  { key: 'top', name: '顶级', color: '#ff8c00', ink: '#111111' },
  { key: 'above', name: '人上人', color: '#ffe600', ink: '#111111' },
  { key: 'npc', name: 'NPC', color: '#fffde0', ink: '#111111' },
  { key: 'la', name: '拉完了', color: '#ffffff', ink: '#111111' }
];

const LS_KEY = 'meiju.tier.v1';
const byId = new Map(SHOWS.map((s) => [s.id, s]));

// ---------- 状态 ----------
// placed = { hang: ['got', ...], top: [], ... }，没进档位的都在剧集池里
let placed = {};
TIERS.forEach((t) => { placed[t.key] = []; });

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_KEY) || 'null');
    if (!raw || typeof raw !== 'object') return;
    const seen = new Set();
    TIERS.forEach((t) => {
      const arr = Array.isArray(raw[t.key]) ? raw[t.key] : [];
      placed[t.key] = arr.filter((id) => byId.has(id) && !seen.has(id) && seen.add(id));
    });
  } catch (e) {
    console.warn('分档数据读取失败，已重置', e);
  }
}

function save() {
  localStorage.setItem(LS_KEY, JSON.stringify(placed));
}

const placedIds = () => new Set(Object.values(placed).flat());

// ---------- 小工具 ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

// 和首页同一套配色算法，保证同一部剧颜色一致
const PALETTE = [
  ['#2f6bff', '#6b8dff'], ['#ff5c39', '#ff8f6b'], ['#12b886', '#4dd4a8'],
  ['#7048e8', '#9b7bff'], ['#e8590c', '#ffa94d'], ['#1098ad', '#4dabf7'],
  ['#d6336c', '#f783ac'], ['#495057', '#868e96']
];
function posterColors(title) {
  let h = 0;
  for (let i = 0; i < title.length; i++) h = (h * 31 + title.charCodeAt(i)) % 9973;
  return PALETTE[h % PALETTE.length];
}

function miniHTML(show) {
  const name = show.cn || show.en || '?';
  const [a, b] = posterColors(name);
  return `<div class="mini" draggable="true" data-id="${esc(show.id)}" title="${esc(name)}">
    <div class="mini-poster" style="background: linear-gradient(150deg, ${a}, ${b})">
      <span>${esc(name.trim().charAt(0))}</span>
      ${show.poster ? `<img src="${esc(show.poster)}" alt="" loading="lazy"
        referrerpolicy="no-referrer" onerror="this.remove()">` : ''}
    </div>
    <span class="mini-name">${esc(name)}</span>
  </div>`;
}

// ---------- 渲染 ----------
let selectedId = null;   // 手机上点选中的封面
let poolKeyword = '';    // 剧集池搜索词
let poolLimit = 60;      // 池子一次显示多少个

function render() {
  const used = placedIds();

  // 档位
  $('tiers').innerHTML = TIERS.map((t) => `
    <div class="tier-row" data-tier="${t.key}">
      <div class="tier-label" style="background: ${t.color}; color: ${t.ink}">${t.name}</div>
      <div class="tier-slot" data-tier="${t.key}">
        ${placed[t.key].map((id) => miniHTML(byId.get(id))).join('')}
      </div>
    </div>`).join('');

  // 剧集池：支持搜索，一次只画 60 个，避免 1000 个卡片堆在一个页面上
  const allPool = SHOWS.filter((s) => !used.has(s.id));
  const kw = poolKeyword.trim().toLowerCase();
  const pool = kw
    ? allPool.filter((s) => `${s.cn || ''} ${s.en || ''}`.toLowerCase().includes(kw))
    : allPool;
  const shownPool = pool.slice(0, poolLimit);
  $('pool').innerHTML = shownPool.map(miniHTML).join('');
  $('poolCount').textContent = kw
    ? `找到 ${pool.length} 部 / 共剩 ${allPool.length} 部`
    : `剩 ${allPool.length} 部`;

  const more = $('poolMore');
  const rest = pool.length - shownPool.length;
  more.hidden = rest <= 0;
  more.textContent = `显示更多（还有 ${rest} 部）`;

  // 恢复选中态
  if (selectedId) {
    const el = document.querySelector(`#pool .mini[data-id="${selectedId}"]`);
    if (el) el.classList.add('sel');
    else selectedId = null;
  }
}

// ---------- 移动 ----------
function move(id, tierKey) {
  if (!byId.has(id)) return;

  // 先从所有档位里摘掉
  TIERS.forEach((t) => {
    placed[t.key] = placed[t.key].filter((x) => x !== id);
  });
  // 放到目标档位（tierKey 为 null 就是放回池子）
  if (tierKey && placed[tierKey]) placed[tierKey].push(id);

  selectedId = null;
  save();
  render();
}

// ---------- 拖拽（电脑） ----------
document.addEventListener('dragstart', (e) => {
  const mini = e.target.closest('.mini');
  if (!mini) return;
  e.dataTransfer.setData('text/plain', mini.dataset.id);
  e.dataTransfer.effectAllowed = 'move';
});

$('tiers').addEventListener('dragover', (e) => {
  const row = e.target.closest('.tier-row');
  if (!row) return;
  e.preventDefault();               // 不阻止默认行为就收不到 drop
  row.classList.add('over');
});

$('tiers').addEventListener('dragleave', (e) => {
  const row = e.target.closest('.tier-row');
  if (row && !row.contains(e.relatedTarget)) row.classList.remove('over');
});

$('tiers').addEventListener('drop', (e) => {
  const row = e.target.closest('.tier-row');
  if (!row) return;
  e.preventDefault();
  row.classList.remove('over');
  const id = e.dataTransfer.getData('text/plain');
  if (id) move(id, row.dataset.tier);
});

$('pool').addEventListener('dragover', (e) => { e.preventDefault(); });
$('pool').addEventListener('drop', (e) => {
  e.preventDefault();
  const id = e.dataTransfer.getData('text/plain');
  if (id) move(id, null);          // 拖回池子 = 取消分档
});

// ---------- 点击（手机 / 也支持电脑） ----------
$('tiers').addEventListener('click', (e) => {
  const mini = e.target.closest('.mini');
  if (mini) {                      // 点档位里的封面 → 移出
    move(mini.dataset.id, null);
    return;
  }
  const row = e.target.closest('.tier-row');
  if (row && selectedId) {         // 已选中的封面 → 放进这一档
    move(selectedId, row.dataset.tier);
  }
});

$('pool').addEventListener('click', (e) => {
  const mini = e.target.closest('.mini');
  if (!mini) return;
  const id = mini.dataset.id;
  selectedId = (selectedId === id) ? null : id;   // 再点一次取消
  document.querySelectorAll('.mini.sel').forEach((el) => el.classList.remove('sel'));
  if (selectedId) mini.classList.add('sel');
});

// ---------- 全部放回 ----------
$('btnReset').addEventListener('click', () => {
  if (!confirm('把所有剧集放回下面的池子？当前分档会清空。')) return;
  TIERS.forEach((t) => { placed[t.key] = []; });
  selectedId = null;
  save();
  render();
});

// 剧集池搜索 / 显示更多
$('poolSearch').addEventListener('input', (e) => {
  poolKeyword = e.target.value;
  poolLimit = 60;
  render();
});
$('poolMore').addEventListener('click', () => {
  poolLimit += 60;
  render();
});

/* ==========================================================
   导出图片：用 <canvas> 重新画一遍，而不是截屏
   —— 好处是尺寸固定高清、不依赖屏幕大小；
      封面图跨域加载失败时自动退回色块，保证一定能导出。
   ========================================================== */
function roundRect(ctx, x, y, w, h, r) {
  if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); return; }
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function loadImage(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = new Image();
    // 只有外链才需要 crossOrigin；本地 images/ 是同源，加了反而可能加载失败
    if (/^https?:/i.test(src)) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
    setTimeout(() => resolve(null), 4000);   // 超时就当没有，用色块
  });
}

// 探测一张图能不能安全画进 canvas（本地 file:// 打开时可能被浏览器判定为"污染"）
function canDraw(img) {
  try {
    const t = document.createElement('canvas');
    t.width = t.height = 1;
    const tx = t.getContext('2d');
    tx.drawImage(img, 0, 0, 1, 1);
    tx.getImageData(0, 0, 1, 1);   // 被污染的话这一步会抛异常
    return true;
  } catch (e) {
    return false;
  }
}

async function exportImage() {
  const btn = $('btnExport');
  const oldText = btn.textContent;
  btn.disabled = true;
  btn.textContent = '生成中…';

  try {
    const W = 1080;
    const PAD = 26;
    const LABEL_W = 190;
    const CARD_W = 118;
    const CARD_H = 168;
    const NAME_H = 24;
    const GAP_X = 12;
    const GAP_Y = 14;
    const HEAD = 128;
    const FOOT = 66;
    const MIN_TIER_H = 152;
    const SLOT_GRAY = '#9aa0a6';

    const TABLE_X = PAD;
    const TABLE_W = W - PAD * 2;
    const usable = TABLE_W - LABEL_W - 24;
    const perRow = Math.max(1, Math.floor((usable + GAP_X) / (CARD_W + GAP_X)));

    // 先算每一档的高度和整张图的高度
    const boxes = [];
    let tableH = 0;
    TIERS.forEach((t) => {
      const rows = Math.max(1, Math.ceil(placed[t.key].length / perRow));
      const h = Math.max(MIN_TIER_H, rows * (CARD_H + NAME_H + GAP_Y) + 26);
      boxes.push({ tier: t, y: HEAD + tableH, h });
      tableH += h;
    });
    const H = HEAD + tableH + FOOT;

    // 一次性把要用的封面都加载好
    const wanted = TIERS.flatMap((t) => placed[t.key].map((id) => byId.get(id).poster));
    const imgs = await Promise.all(wanted.map(loadImage));
    const imgMap = new Map();
    wanted.forEach((src, i) => { if (src) imgMap.set(src, imgs[i]); });

    // 先探一次：如果封面不能进 canvas（本地双击打开时会这样），
    // 就整张图改用色块，保证导出一定能成功，而不是报错白屏。
    let imagesUsable = true;
    for (const img of imgMap.values()) {
      if (!img || !canDraw(img)) { imagesUsable = false; break; }
    }
    if (!imagesUsable) imgMap.clear();

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    // 背景
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    // 标题
    ctx.fillStyle = '#14181f';
    ctx.font = '800 44px system-ui, "Microsoft YaHei", sans-serif';
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.fillText('看看你的', PAD, 72);

    ctx.fillStyle = '#6b7686';
    ctx.font = '400 21px system-ui, "Microsoft YaHei", sans-serif';
    ctx.fillText(`我的美剧分级 · ${new Date().toLocaleDateString('zh-CN')}`, PAD, 106);

    // ---- 第一遍：铺底色（右侧灰底 + 左侧色块） ----
    boxes.forEach(({ tier, y, h }) => {
      // 右侧灰色格子
      ctx.fillStyle = SLOT_GRAY;
      ctx.fillRect(TABLE_X + LABEL_W, y, TABLE_W - LABEL_W, h);
      // 左侧档位色块
      ctx.fillStyle = tier.color;
      ctx.fillRect(TABLE_X, y, LABEL_W, h);
      // 档位名（黑字）
      ctx.fillStyle = tier.ink;
      ctx.font = '900 40px system-ui, "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tier.name, TABLE_X + LABEL_W / 2, y + h / 2);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
    });

    // ---- 第二遍：画封面和剧名 ----
    boxes.forEach(({ tier, y, h }) => {
      placed[tier.key].forEach((id, i) => {
        const show = byId.get(id);
        const row = Math.floor(i / perRow);
        const col = i % perRow;
        const x = TABLE_X + LABEL_W + 12 + col * (CARD_W + GAP_X);
        const cy = y + 13 + row * (CARD_H + NAME_H + GAP_Y);

        const img = imgMap.get(show.poster);
        if (img) {
          ctx.save();
          roundRect(ctx, x, cy, CARD_W, CARD_H, 6);
          ctx.clip();
          ctx.drawImage(img, x, cy, CARD_W, CARD_H);
          ctx.restore();
        } else {
          // 没封面 → 色块 + 首字，保证导出永远有内容
          const [c1, c2] = posterColors(show.cn || show.en);
          const grad = ctx.createLinearGradient(x, cy, x + CARD_W, cy + CARD_H);
          grad.addColorStop(0, c1);
          grad.addColorStop(1, c2);
          ctx.fillStyle = grad;
          roundRect(ctx, x, cy, CARD_W, CARD_H, 6);
          ctx.fill();

          ctx.fillStyle = 'rgba(255,255,255,.95)';
          ctx.font = '800 38px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText((show.cn || show.en).charAt(0), x + CARD_W / 2, cy + CARD_H / 2 + 13);
          ctx.textAlign = 'left';
        }

        // 剧名
        ctx.fillStyle = '#1f242c';
        ctx.font = '600 16px system-ui, "Microsoft YaHei", sans-serif';
        const name = show.cn.length > 7 ? `${show.cn.slice(0, 7)}…` : show.cn;
        const tw = ctx.measureText(name).width;
        ctx.fillText(name, x + (CARD_W - tw) / 2, cy + CARD_H + 18);
      });
    });

    // ---- 第三遍：黑网格线（最后画，压在所有内容上面） ----
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 3;
    ctx.strokeRect(TABLE_X, HEAD, TABLE_W, tableH);

    ctx.lineWidth = 2;
    boxes.forEach(({ y }, i) => {
      if (i === 0) return;                    // 第一条就是外框，不用重画
      ctx.beginPath();
      ctx.moveTo(TABLE_X, y);
      ctx.lineTo(TABLE_X + TABLE_W, y);
      ctx.stroke();
    });

    // 竖线：分档位名和格子
    ctx.beginPath();
    ctx.moveTo(TABLE_X + LABEL_W, HEAD);
    ctx.lineTo(TABLE_X + LABEL_W, HEAD + tableH);
    ctx.stroke();

    // 页脚
    ctx.fillStyle = '#9aa4b4';
    ctx.font = '400 19px system-ui, "Microsoft YaHei", sans-serif';
    ctx.fillText('实话 · 看看你的', PAD, H - 24);

    // 输出
    const dataUrl = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `看看你的-${new Date().toISOString().slice(0, 10)}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();

    showPreview(dataUrl, imagesUsable);   // 手机上长按也能存
  } catch (err) {
    console.error(err);
    alert('生成图片失败，可以试试刷新页面再来一次。');
  } finally {
    btn.disabled = false;
    btn.textContent = oldText;
  }
}

// 生成后弹一层预览，方便手机长按保存
function showPreview(url, withCovers) {
  const old = document.querySelector('.preview-mask');
  if (old) old.remove();

  const mask = document.createElement('div');
  mask.className = 'preview-mask';
  mask.innerHTML = `
    <div class="preview-box">
      <p class="preview-tip">手机上没自动保存的话，<b>长按图片 → 存储图像</b></p>
      ${withCovers ? '' : `<p class="preview-tip">这次导出没带封面：直接双击本地文件时浏览器会限制，<b>部署到网上就正常了</b>。</p>`}
      <img src="${url}" alt="看看你的">
      <button type="button" class="chip" id="previewClose">关闭</button>
    </div>`;
  document.body.appendChild(mask);
  mask.addEventListener('click', (e) => {
    if (e.target === mask || e.target.id === 'previewClose') mask.remove();
  });
}

$('btnExport').addEventListener('click', exportImage);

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

// ---------- 启动 ----------load();
render();
console.log(`分档页已加载：${SHOWS.length} 部剧 · ${TIERS.length} 个档位`);
