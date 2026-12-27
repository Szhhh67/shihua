/* ============================================================
 * 04_admin.js —— 站长专属“我的喜欢 / 我的评论”在线编辑
 * 识别邮箱：1445727353@qq.com（前端据此显示编辑框；真正的写入权限
 * 由 Supabase RLS 锁死在同一邮箱，别人即使改前端也写不进数据库）
 * ============================================================ */
(function () {
  const ADMIN_EMAIL = '1445727353@qq.com';
  let curShow = null;

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));

  const css = document.createElement('style');
  css.textContent = `
    .owner-edit{margin-top:14px;padding:14px;border-radius:12px;border:1px solid rgba(229,9,20,.45);background:rgba(229,9,20,.07)}
    .owner-edit h4{margin:0 0 10px;font-size:14px;color:#e50914}
    .owner-edit textarea{width:100%;box-sizing:border-box;min-height:74px;padding:9px 11px;border-radius:8px;border:1px solid rgba(128,128,128,.4);background:rgba(0,0,0,.06);color:inherit;font-size:14px;line-height:1.5;resize:vertical;outline:none;font-family:inherit}
    .owner-edit label{display:flex;align-items:center;gap:8px;margin:10px 0;font-size:13px;cursor:pointer;user-select:none}
    .owner-edit .oe-btn{border:0;border-radius:8px;padding:8px 16px;background:#e50914;color:#fff;font-size:14px;cursor:pointer}
    .owner-edit .oe-btn:disabled{opacity:.55;cursor:not-allowed}
    .owner-edit .oe-msg{margin-left:10px;font-size:12px;opacity:.85}
  `;
  document.head.appendChild(css);

  function isAdmin() {
    const u = window.movieAuth && window.movieAuth.user;
    return !!(u && u.email && u.email.toLowerCase() === ADMIN_EMAIL.toLowerCase());
  }

  async function loadOwnerPicks() {
    const m = window.movieAuth;
    if (!m || !m.supabase) return false;
    const { data, error } = await m.supabase
      .from('owner_picks')
      .select('show_id,rec,liked');
    if (error) {
      console.warn('[owner_picks] 读取失败（可能还没运行建表 SQL）：', error.message);
      return false;
    }
    if (window.applyOwnerPicksFromDB) window.applyOwnerPicksFromDB(data || []);
    return true;
  }

  window.renderOwnerEditor = function (show, slot) {
    if (!slot) return;
    curShow = show;
    if (!slot) return;
    if (!isAdmin()) { slot.innerHTML = ''; return; }

    slot.innerHTML = `
      <div class="owner-edit">
        <h4>🛠 站长编辑（只有你的账号能看到这个框）</h4>
        <textarea id="oe-rec" placeholder="写一句你对这部剧的评论 / 推荐理由，所有访客都能看到…">${esc(show.ownerRec || '')}</textarea>
        <label>
          <input type="checkbox" id="oe-liked" ${show.ownerLiked ? 'checked' : ''}>
          加入“我的喜欢”（进入上方「片单 → ★ 史正航」筛选片单）
        </label>
        <button class="oe-btn" id="oe-save">保存到网站</button>
        <span class="oe-msg" id="oe-msg"></span>
      </div>`;

    const btn = slot.querySelector('#oe-save');
    const msg = slot.querySelector('#oe-msg');
    btn.onclick = async () => {
      const rec = slot.querySelector('#oe-rec').value.trim();
      const liked = slot.querySelector('#oe-liked').checked;
      btn.disabled = true;
      btn.textContent = '保存中…';
      msg.textContent = '';
      try {
        const sb = window.movieAuth.supabase;
        const { error } = await sb.from('owner_picks').upsert({
          show_id: show.id,
          rec: rec,
          liked: liked,
          updated_at: new Date().toISOString()
        }, { onConflict: 'show_id' });
        if (error) throw error;
        await loadOwnerPicks();
        msg.style.color = '#2ea043';
        msg.textContent = '已保存 ✓ 访客刷新即可看到';
      } catch (err) {
        msg.style.color = '#e50914';
        msg.textContent = '保存失败：' + ((err && err.message) || '请检查是否已建表');
      } finally {
        btn.disabled = false;
        btn.textContent = '保存到网站';
      }
    };
  };

  // 等 03_auth.js（module）初始化完成 movieAuth
  const timer = setInterval(async () => {
    if (!window.movieAuth) return;
    clearInterval(timer);
    await loadOwnerPicks();
    window.movieAuth.onChange(() => {
      // 登录 / 退出时，如果弹窗正开着，刷新编辑框的显隐
      const dlg = document.getElementById('dlg');
      const slot = document.getElementById('ownerEditSlot');
      if (dlg && dlg.open && slot && curShow) window.renderOwnerEditor(curShow, slot);
    });
    // 若页面打开时已经登录且弹窗开着
    if (isAdmin()) loadOwnerPicks();
  }, 200);
  setTimeout(() => clearInterval(timer), 20000);
})();