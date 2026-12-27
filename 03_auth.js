/* ============================================================
 * 美剧站 · 登录注册 + 收藏 前端模块（Supabase）
 * ------------------------------------------------------------
 * 依赖：同目录 02_supabase-config.js（提供 URL 和 anon key）
 *       同目录 supabase.min.js（本地打包的 supabase-js，避免依赖 CDN）
 * 用法：在页面 </body> 前加两行：
 *   <script src="02_supabase-config.js"></script>
 *   <script type="module" src="03_auth.js"></script>
 *
 * 对外暴露：window.movieAuth
 *   movieAuth.user                     当前用户（未登录为 null）
 *   movieAuth.onChange(fn)             登录状态变化回调
 *   movieAuth.isFav(key)               这部剧是否已收藏
 *   movieAuth.toggleFav(item, btnEl)   切换收藏（item 见下方说明）
 *   movieAuth.openLogin()              打开登录框
 *   movieAuth.logout()                 退出登录
 *   movieAuth.refreshFavs()            重新拉取收藏列表
 *   movieAuth.listFavs()               返回收藏数组
 *   movieAuth.autoBindStars()          自动扫描页面上的收藏按钮并绑定
 * ============================================================ */

/* 这里原本是从 jsDelivr 静态 import：
   import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
   国内网络有时打不开 jsDelivr，所以改成加载同目录的本地 supabase.min.js。
   如果想换回 CDN，把下面 getCreateClient 的内容换回那一行 import 即可。 */
async function getCreateClient() {
  if (window.supabase && window.supabase.createClient) return window.supabase.createClient;
  await new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'supabase.min.js';
    s.onload = resolve;
    s.onerror = () => reject(new Error('supabase.min.js 加载失败'));
    document.head.appendChild(s);
  });
  if (!window.supabase || !window.supabase.createClient) {
    throw new Error('supabase.min.js 已加载，但没有找到 createClient');
  }
  return window.supabase.createClient;
}
const createClient = await getCreateClient();

const supabase = createClient(
  window.SUPABASE_URL,
  window.SUPABASE_ANON_KEY,
  { auth: { persistSession: true, autoRefreshToken: true } }
);

let currentUser = null;
let favSet = new Set();      // 已收藏的 show_key 集合
let favList = [];            // 收藏明细
const listeners = [];
let mode = 'login';          // login | register

/* ============================ 样式 ============================ */
const style = document.createElement('style');
style.textContent = `
#ma-bar{position:static;margin-left:0;display:flex;gap:6px;align-items:center;white-space:nowrap}
#ma-bar button{border:1px solid var(--line,#ddd);border-radius:999px;padding:9px 13px;cursor:pointer;font-size:13px;font-family:inherit;background:var(--card,#fff);color:var(--muted,#666);white-space:nowrap}
#ma-bar button:hover{opacity:.85;border-color:var(--accent,#2f6bff);color:var(--accent,#2f6bff)}
#ma-bar button.main-login{background:var(--accent,#2f6bff);border-color:var(--accent,#2f6bff);color:#fff}
#ma-bar .who{display:none}
#ma-mask{position:fixed;inset:0;background:rgba(0,0,0,.72);z-index:99999;display:none;
  align-items:center;justify-content:center;padding:20px}
#ma-mask.on{display:flex}
#ma-box{width:360px;max-width:100%;background:#181818;border:1px solid #2e2e2e;border-radius:14px;
  padding:26px;color:#eee;font:14px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif}
#ma-box h3{margin:0 0 18px;font-size:19px;color:#fff;font-weight:600}
#ma-box input{width:100%;box-sizing:border-box;margin-bottom:10px;padding:11px 13px;border-radius:9px;
  border:1px solid #383838;background:#0f0f0f;color:#eee;font-size:14px;outline:none}
#ma-box input:focus{border-color:#e50914}
#ma-box .main{width:100%;padding:12px;border:0;border-radius:9px;background:#e50914;color:#fff;
  font-size:15px;cursor:pointer;margin-top:4px}
#ma-box .main:disabled{opacity:.55;cursor:not-allowed}
#ma-box .switch{margin-top:14px;text-align:center;font-size:13px;color:#999}
#ma-box .switch a{color:#e50914;cursor:pointer;text-decoration:none}
#ma-msg{min-height:20px;font-size:13px;color:#ff6b6b;margin-bottom:8px}
#ma-close{position:absolute;right:18px;top:14px;color:#777;cursor:pointer;font-size:20px;line-height:1}

.ma-star{cursor:pointer;user-select:none;transition:transform .12s}
.ma-star:hover{transform:scale(1.12)}
.ma-star.on{color:#ffc107}

@media (max-width:720px){
  #ma-bar{margin-left:auto;gap:5px}
  #favBtn{margin-left:0}
  #ma-bar button{padding:8px 10px;font-size:12px}
}
`;document.head.appendChild(style);

/* ============================ 登录条 ============================ */
function buildBar() {
  if (document.getElementById('ma-bar')) return;
  const bar = document.createElement('div');
  bar.id = 'ma-bar';
  const favTarget = document.getElementById('favBtn');
  const inner = document.querySelector('.bar-inner');
  if (inner && favTarget) inner.insertBefore(bar, favTarget);
  else document.body.appendChild(bar);
  renderBar();
}

function renderBar() {
  const bar = document.getElementById('ma-bar');
  if (!bar) return;
  if (currentUser) {
    bar.innerHTML = `
      <span class="who" title="${currentUser.email || ''}">${currentUser.email || '已登录'}</span>
      <button data-act="favs">片单</button>
      <button data-act="logout">退出</button>`;
  } else {
    bar.innerHTML = `
      <button class="main-login" data-act="open">登录</button>`;
  }
  bar.onclick = (e) => {
    const act = e.target.dataset.act;
    if (act === 'open') openLogin();
    if (act === 'logout') logout();
    if (act === 'favs') location.href = '05_我的片单.html';
  };
}

/* ============================ 弹窗 ============================ */
function buildModal() {
  if (document.getElementById('ma-mask')) return;
  const mask = document.createElement('div');
  mask.id = 'ma-mask';
  mask.innerHTML = `
    <div id="ma-box" style="position:relative">
      <span id="ma-close">×</span>
      <h3 id="ma-title">登录</h3>
      <div id="ma-msg"></div>
      <input id="ma-email" type="email" placeholder="邮箱" autocomplete="username">
      <input id="ma-pass"  type="password" placeholder="密码（至少 6 位）" autocomplete="current-password">
      <button class="main" id="ma-submit">登录</button>
      <div class="switch" id="ma-switch">
        还没有账号？<a id="ma-toggle">立即注册</a>
      </div>
    </div>`;
  document.body.appendChild(mask);

  mask.addEventListener('click', (e) => { if (e.target === mask) closeLogin(); });
  document.getElementById('ma-close').onclick = closeLogin;
  document.getElementById('ma-toggle').onclick = () => setMode(mode === 'login' ? 'register' : 'login');
  document.getElementById('ma-submit').onclick = submit;
  document.getElementById('ma-pass').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') submit();
  });
}

function setMode(m) {
  mode = m;
  document.getElementById('ma-title').textContent = m === 'login' ? '登录' : '注册';
  document.getElementById('ma-submit').textContent = m === 'login' ? '登录' : '注册并登录';
  document.getElementById('ma-pass').autocomplete = m === 'login' ? 'current-password' : 'new-password';
  document.getElementById('ma-switch').innerHTML = m === 'login'
    ? '还没有账号？<a id="ma-toggle">立即注册</a>'
    : '已有账号？<a id="ma-toggle">直接登录</a>';
  document.getElementById('ma-toggle').onclick = () => setMode(mode === 'login' ? 'register' : 'login');
  document.getElementById('ma-msg').textContent = '';
}

function openLogin() {
  buildModal();
  setMode('login');
  document.getElementById('ma-mask').classList.add('on');
  setTimeout(() => document.getElementById('ma-email').focus(), 50);
}

function closeLogin() {
  const m = document.getElementById('ma-mask');
  if (m) m.classList.remove('on');
}

async function submit() {
  const email = document.getElementById('ma-email').value.trim();
  const pass  = document.getElementById('ma-pass').value;
  const msg   = document.getElementById('ma-msg');
  const btn   = document.getElementById('ma-submit');

  if (!email || !pass) { msg.textContent = '邮箱和密码都要填'; return; }
  if (pass.length < 6) { msg.textContent = '密码至少 6 位'; return; }

  btn.disabled = true;
  btn.textContent = '请稍候…';
  msg.textContent = '';

  try {
    if (mode === 'login') {
      const { error } = await supabase.auth.signInWithPassword({ email, password: pass });
      if (error) throw error;
    } else {
      const { data, error } = await supabase.auth.signUp({
        email, password: pass,
        options: { data: { username: email.split('@')[0] } }
      });
      if (error) throw error;
      // 如果后台开了"邮箱验证"，此时还没有 session
      if (!data.session) {
        msg.style.color = '#7dd87d';
        msg.textContent = '注册成功，请去邮箱点验证链接后再登录';
        btn.disabled = false;
        btn.textContent = '注册并登录';
        return;
      }
    }
    closeLogin();
    document.getElementById('ma-email').value = '';
    document.getElementById('ma-pass').value = '';
  } catch (err) {
    msg.style.color = '#ff6b6b';
    msg.textContent = translateError(err);
  } finally {
    btn.disabled = false;
    btn.textContent = mode === 'login' ? '登录' : '注册并登录';
  }
}

function translateError(err) {
  const m = (err && err.message) || '操作失败';
  if (m.includes('Invalid login credentials')) return '邮箱或密码错误';
  if (m.includes('already registered'))        return '这个邮箱已经注册过了，直接登录';
  if (m.includes('Email not confirmed'))       return '邮箱还没验证，请先去邮箱点链接';
  if (m.includes('rate limit'))                return '操作太频繁，等一分钟再试';
  if (m.includes('Password should be'))        return '密码至少 6 位';
  return m;
}

/* ============================ 收藏 ============================ */
/* item 结构：
   { key:'怪奇物语', title:'怪奇物语', poster:'https://...', year:'2016', platform:'Netflix', rating:9.2 }
   key 必须唯一且稳定（同一部剧每次传一样的值），建议直接用剧名 */

async function loadFavs() {
  if (!currentUser) { favSet = new Set(); favList = []; return; }
  const { data, error } = await supabase
    .from('favorites')
    .select('show_key,show_title,show_poster,show_year,show_platform,my_rating,created_at')
    .order('created_at', { ascending: false });
  if (error) { console.warn('[fav] 读取收藏失败：', error.message); return; }
  favList = data || [];
  favSet = new Set(favList.map(r => r.show_key));
}

function isFav(key) { return favSet.has(key); }

async function toggleFav(item, btnEl) {
  if (!currentUser) {
    openLogin();
    return false;
  }
  const key = item.key || item.title;
  if (!key) { console.warn('[fav] item 缺少 key'); return false; }

  if (favSet.has(key)) {
    const { error } = await supabase.from('favorites').delete()
      .eq('user_id', currentUser.id).eq('show_key', key);
    if (error) { console.warn(error.message); return isFav(key); }
    favSet.delete(key);
    favList = favList.filter(r => r.show_key !== key);
    if (btnEl) { btnEl.classList.remove('on'); btnEl.textContent = '☆'; btnEl.title = '加入我的片单'; }
    return false;
  } else {
    const { error } = await supabase.from('favorites').insert({
      user_id: currentUser.id,
      show_key: key,
      show_title: item.title || key,
      show_poster: item.poster || null,
      show_year: item.year != null ? String(item.year) : null,
      show_platform: item.platform || null,
      my_rating: item.rating != null ? Number(item.rating) : null
    });
    if (error) { console.warn(error.message); return isFav(key); }
    favSet.add(key);
    favList.unshift({ show_key: key, show_title: item.title || key,
                      show_poster: item.poster || null, show_year: item.year,
                      show_platform: item.platform || null, my_rating: item.rating });
    if (btnEl) { btnEl.classList.add('on'); btnEl.textContent = '★'; btnEl.title = '已在片单里，点击取消'; }
    return true;
  }
}

/* 自动绑定：扫描页面上 class="ma-star" 的元素
   必须带这两个属性：
     data-key   必填，剧的唯一标识
     data-title 选填，展示用
     data-poster / data-year / data-platform / data-rating 选填
   <span class="ma-star" data-key="怪奇物语" data-title="怪奇物语">☆</span>            */
function autoBindStars(root = document) {
  root.querySelectorAll('.ma-star[data-key]').forEach(el => {
    if (el.dataset.bound) return;
    el.dataset.bound = '1';
    const item = {
      key: el.dataset.key,
      title: el.dataset.title || el.dataset.key,
      poster: el.dataset.poster,
      year: el.dataset.year,
      platform: el.dataset.platform,
      rating: el.dataset.rating
    };
    const paint = () => {
      const on = isFav(item.key);
      el.classList.toggle('on', on);
      el.textContent = on ? '★' : '☆';
      el.title = on ? '已在片单里，点击取消' : '加入我的片单';
      el.style.display = 'inline-block';
    };
    paint();
    el.addEventListener('click', async (e) => {
      e.stopPropagation();
      e.preventDefault();
      await toggleFav(item, el);
    });
  });
}

/* ============================ 登录态 ============================ */
function setUser(u) {
  currentUser = u;
  renderBar();
  if (u) {
    loadFavs().then(() => { autoBindStars(); listeners.forEach(fn => fn(u, favSet)); });
  } else {
    favSet = new Set(); favList = [];
    autoBindStars();
    listeners.forEach(fn => fn(null, favSet));
  }
}

async function logout() {
  await supabase.auth.signOut();
  setUser(null);
}

function onChange(fn) { listeners.push(fn); }

/* ============================ 初始化 ============================ */
(async function init() {
  buildBar();
  buildModal();

  const { data: { session } } = await supabase.auth.getSession();
  setUser(session ? session.user : null);

  supabase.auth.onAuthStateChange((_evt, sess) => {
    setUser(sess ? sess.user : null);
  });

  // 已渲染的卡片自动补星标
  autoBindStars();
  // 动态渲染的内容可以自己再调 movieAuth.autoBindStars()
})();

/* ============================ 导出 ============================ */
window.movieAuth = {
  supabase,
  get user() { return currentUser; },
  get favs() { return favList; },
  onChange,
  isFav,
  toggleFav,
  openLogin,
  closeLogin,
  logout,
  refreshFavs: async () => { await loadFavs(); autoBindStars(); },
  listFavs: () => favList.slice(),
  autoBindStars
};
