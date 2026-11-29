/* ==========================================================================
   公共脚本：API 封装、页头页脚、提示、弹窗、通用工具
   ========================================================================== */

/* ------------------------------------------------------------ API */
async function api(path, opts = {}) {
  const cfg = { credentials: 'same-origin', headers: {} };
  if (opts.method && opts.method !== 'GET') {
    cfg.method = opts.method;
    cfg.headers['Content-Type'] = 'application/json';
    cfg.body = JSON.stringify(opts.body || {});
  }
  const res = await fetch(path, cfg);
  let json;
  try { json = await res.json(); } catch (e) { throw new Error('服务响应异常 (' + res.status + ')'); }
  if (json.code !== 0) {
    const err = new Error(json.msg || '请求失败');
    err.status = res.status;
    err.code = json.code;
    throw err;
  }
  return json.data !== undefined ? json.data : json;
}
const apiGet = (p) => api(p);
const apiPost = (p, b) => api(p, { method: 'POST', body: b });
const apiPut = (p, b) => api(p, { method: 'PUT', body: b });
const apiDel = (p, b) => api(p, { method: 'DELETE', body: b });

/* ------------------------------------------------------------ 工具 */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => {
  const v = Number(n || 0);
  return v.toLocaleString('zh-CN', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
};
const Y = (n) => '<span class="sym">¥</span>' + money(n);
const param = (k, d = '') => new URLSearchParams(location.search).get(k) || d;
const setParams = (obj) => {
  const u = new URLSearchParams(location.search);
  Object.entries(obj).forEach(([k, v]) => {
    if (v === '' || v == null) u.delete(k); else u.set(k, v);
  });
  location.search = u.toString();
};
const stars = (n) => {
  const r = Math.round(Number(n) || 0);
  return '★'.repeat(r) + '☆'.repeat(5 - r);
};
const fmtDate = (s) => (s ? String(s).slice(0, 16) : '—');
const qs = (obj) => Object.entries(obj).filter(([, v]) => v !== '' && v != null)
  .map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');

/* ------------------------------------------------------------ 提示 */
function toast(msg, type = '') {
  let box = $('#toast');
  if (!box) { box = document.createElement('div'); box.id = 'toast'; document.body.appendChild(box); }
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => { el.style.transition = '.3s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 300); }, 2400);
}

/* ------------------------------------------------------------ 弹窗 */
function modal({ title = '', body = '', footer = '', wide = false }) {
  const mask = document.createElement('div');
  mask.className = 'modal-mask';
  mask.innerHTML = `<div class="modal ${wide ? 'wide' : ''}">
      <div class="hd"><h3>${esc(title)}</h3><button class="x" type="button">&times;</button></div>
      <div class="bd">${body}</div>
      ${footer ? `<div class="ft">${footer}</div>` : ''}
    </div>`;
  document.body.appendChild(mask);
  const close = () => mask.remove();
  $('.x', mask).onclick = close;
  mask.addEventListener('click', (e) => { if (e.target === mask) close(); });
  return { el: mask, close };
}

function confirmBox(title, text, { okText = '确定', danger = false } = {}) {
  return new Promise((resolve) => {
    const m = modal({
      title,
      body: `<div style="font-size:14px;color:var(--ink-2);line-height:1.9">${text}</div>`,
      footer: `<button class="btn" data-no>取消</button>
               <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-yes>${esc(okText)}</button>`,
    });
    $('[data-no]', m.el).onclick = () => { m.close(); resolve(false); };
    $('[data-yes]', m.el).onclick = () => { m.close(); resolve(true); };
  });
}

/* ------------------------------------------------------------ 结算地址选择
   从地址簿读取常用地址；选中地址后自动填充收货信息，提交时携带 address_id。
   用户也可以选「使用新地址」直接手动填写。 */
async function initCheckoutAddresses() {
  let addrs = [];
  try { addrs = await apiGet('/api/addresses'); } catch (e) { addrs = []; }
  const dft = addrs.find((a) => a.is_default) || addrs[0] || null;
  const optStyle = 'display:flex;gap:9px;align-items:flex-start;padding:9px 11px;border:1px solid var(--line-soft);border-radius:8px;cursor:pointer;font-size:13px';
  const html = addrs.length ? `
    <div style="border:1px solid var(--line-soft);border-radius:10px;padding:11px 13px;margin-bottom:16px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
        <b style="font-size:13px">选择收货地址</b>
        <a href="/profile.html#addresses" target="_blank" style="font-size:12px;color:var(--plum);text-decoration:none">管理地址 →</a>
      </div>
      <div style="display:flex;flex-direction:column;gap:6px;max-height:160px;overflow:auto">
        ${addrs.map((a) => `<label style="${optStyle}">
          <input type="radio" name="ckAddrId" value="${a.id}" style="margin-top:3px" ${dft && dft.id === a.id ? 'checked' : ''}>
          <span style="flex:1">
            <b>${esc(a.label || '收货地址')}</b>
            ${a.is_default ? '<span style="font-size:11px;color:var(--plum);border:1px solid var(--plum);border-radius:4px;padding:0 5px;margin-left:6px">默认</span>' : ''}
            <span style="display:block;color:var(--muted);font-size:12px;margin-top:3px">${esc(a.receiver)} ${esc(a.phone)} · ${esc(a.full_address)}</span>
          </span>
        </label>`).join('')}
        <label style="${optStyle}">
          <input type="radio" name="ckAddrId" value="new" style="margin-top:3px" ${dft ? '' : 'checked'}>
          <span>使用新地址 / 手动填写</span>
        </label>
      </div>
    </div>` : '';

  return {
    html,
    bind(m, u) {
      const apply = () => {
        const r = $('[name=ckAddrId]:checked', m.el);
        if (!r) return;
        const recv = $('#ckRecv', m.el), phone = $('#ckPhone', m.el), addr = $('#ckAddr', m.el);
        if (!recv || !phone || !addr) return;
        if (r.value === 'new') {
          recv.value = u.nickname || u.username || '';
          phone.value = u.phone || '';
          addr.value = '';
        } else {
          const a = addrs.find((x) => String(x.id) === r.value);
          if (a) {
            recv.value = a.receiver;
            phone.value = a.phone;
            addr.value = a.full_address;
          }
        }
      };
      $$('[name=ckAddrId]', m.el).forEach((r) => r.onchange = apply);
      apply();
    },
    payload(m) {
      const r = $('[name=ckAddrId]:checked', m.el);
      return r && r.value !== 'new' ? { address_id: Number(r.value) } : {};
    },
  };
}

/* ------------------------------------------------------------ 登录态 */
const Auth = {
  user: null,
  async load() { try { this.user = await apiGet('/api/auth/me'); } catch (e) { this.user = null; } return this.user; },
  get isLogin() { return !!this.user; },
  get isAdmin() { return !!this.user && this.user.role === 'admin'; },
  async requireLogin() {
    if (!this.user) await this.load();
    if (!this.user) { location.href = '/login.html?redirect=' + encodeURIComponent(location.pathname + location.search); return false; }
    return true;
  },
};

/* ------------------------------------------------------------ 页头 */
let _cartCount = 0;
async function refreshCartCount() {
  if (!Auth.user) { _cartCount = 0; paintCart(); return; }
  try { const d = await apiGet('/api/cart'); _cartCount = d.count; } catch (e) { _cartCount = 0; }
  paintCart();
}
function paintCart() {
  $$('[data-cart-dot]').forEach((el) => {
    if (_cartCount > 0) { el.textContent = _cartCount > 99 ? '99+' : _cartCount; el.classList.remove('hide'); }
    else el.classList.add('hide');
  });
}

function productCard(p) {
  const hot = (p.sold || p.sales || 0) >= 300;
  const isNew = p.created_at && (Date.now() - new Date(p.created_at.replace(/-/g, '/')) < 45 * 864e5);
  const low = p.stock != null && p.stock <= 10;
  return `<a class="pcard" href="/detail.html?id=${p.id}">
    <div class="thumb">
      <img src="${p.image}" alt="${esc(p.name)}" loading="lazy">
      <div class="badges">
        ${hot ? '<span class="badge hot">热销</span>' : ''}
        ${isNew ? '<span class="badge new">新品</span>' : ''}
        ${low ? '<span class="badge">库存紧张</span>' : ''}
      </div>
    </div>
    <div class="body">
      <div class="cat">${esc(p.category_name || '')}</div>
      <div class="nm">${esc(p.name)}</div>
      <div class="sub">${esc(p.subtitle || p.material || '')}</div>
      <div class="meta">
        <span class="price">${Y(p.price)}</span>
        ${p.origin_price > p.price ? `<span class="price-old">${Y(p.origin_price)}</span>` : ''}
      </div>
      <div class="foot">
        <span class="stars">${stars(p.rating || 5)}</span>
        <span>已售 ${p.sold || p.sales || 0} · 库存 ${p.stock != null ? p.stock : '—'}</span>
      </div>
    </div>
  </a>`;
}

async function renderHeader(active = '') {
  const host = $('#app-header');
  if (!host) return;
  const u = Auth.user;
  host.innerHTML = `
  <header class="site-header">
    <div class="wrap hd-top">
      <a class="brand" href="/">
        <div class="mark">裘</div>
        <div><div class="name">裘韵皮草</div><div class="slogan">Fur Mall</div></div>
      </a>
      <nav class="hd-nav">
        <a href="/" class="${active === 'home' ? 'on' : ''}">首页</a>
        <a href="/products.html" class="${active === 'products' ? 'on' : ''}">全部商品</a>
        <a href="/ranking.html" class="${active === 'ranking' ? 'on' : ''}">销售排行</a>
        <a href="/news.html" class="${active === 'news' ? 'on' : ''}">新闻资讯</a>
      </nav>
      <form class="hd-search" id="hdSearch">
        <input type="text" placeholder="搜索皮草名称、材质、颜色…" value="${esc(param('keyword'))}">
        <button type="submit" title="搜索">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
        </button>
      </form>
      <div class="hd-actions">
        <a class="icon-btn" href="/cart.html" title="购物车">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="20" r="1.6"/><circle cx="18" cy="20" r="1.6"/><path d="M2.5 3h2.2l2.4 11.2a1.6 1.6 0 001.6 1.3h8.6a1.6 1.6 0 001.6-1.3L21 7H6"/></svg>
          <span class="dot hide" data-cart-dot>0</span>
        </a>
        <div style="position:relative">
          ${u ? `<div class="who" id="whoBtn"><img src="${u.avatar}" alt=""><span>${esc(u.nickname || u.username)}</span></div>`
              : `<a class="btn btn-sm" href="/login.html?redirect=${encodeURIComponent(location.pathname + location.search)}">登录 / 注册</a>`}
          <div class="menu-pop hide" id="whoMenu" style="right:0">
            ${u ? `
              <div style="padding:10px 12px 12px;border-bottom:1px solid var(--line-soft);margin-bottom:6px">
                <div style="font-size:13.5px;font-weight:600">${esc(u.nickname || u.username)}</div>
                <div style="font-size:11.5px;color:var(--muted)">${u.role === 'admin' ? '管理员账号' : '普通会员'} · ${esc(u.username)}</div>
              </div>
              <a href="/profile.html">个人中心</a>
              <a href="/orders.html">我的订单</a>
              <a href="/profile.html#reviews">我的评价</a>
              ${u.role === 'admin' ? '<a href="/admin.html">进入管理后台</a>' : ''}
              <button id="logoutBtn">退出登录</button>` : '<a href="/login.html">登录</a><a href="/login.html?tab=register">注册新账号</a>'}
          </div>
        </div>
      </div>
    </div>
    <div class="hd-catbar"><div class="wrap" id="catBar"><span class="lbl">分类</span></div></div>
  </header>`;

  $('#hdSearch').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = $('input', e.target).value.trim();
    location.href = '/products.html' + (v ? '?keyword=' + encodeURIComponent(v) : '');
  });
  const whoBtn = $('#whoBtn');
  if (whoBtn) {
    whoBtn.onclick = (e) => { e.stopPropagation(); $('#whoMenu').classList.toggle('hide'); };
    document.addEventListener('click', () => $('#whoMenu') && $('#whoMenu').classList.add('hide'));
  }
  const lb = $('#logoutBtn');
  if (lb) lb.onclick = async () => { await apiPost('/api/auth/logout'); toast('已退出登录', 'ok'); setTimeout(() => location.href = '/', 500); };

  try {
    const cats = await apiGet('/api/categories');
    const bar = $('#catBar');
    cats.forEach((c, i) => {
      if (i === 4) bar.insertAdjacentHTML('beforeend', '<span class="sep"></span>');
      bar.insertAdjacentHTML('beforeend', `<a href="/products.html?category_id=${c.id}">${esc(c.name)}<span style="color:var(--muted);font-size:11px"> ${c.product_count}</span></a>`);
    });
    bar.insertAdjacentHTML('beforeend', '<span class="sep"></span><a href="/products.html?sort=price_asc">低价优选</a><a href="/products.html?in_stock=1">现货直发</a>');
  } catch (e) { /* 忽略 */ }
  refreshCartCount();
}

function renderFooter() {
  const host = $('#app-footer');
  if (!host) return;
  host.innerHTML = `<footer class="site-footer">
    <div class="wrap">
      <div class="cols">
        <div>
          <div style="display:flex;align-items:center;gap:10px">
            <div class="mark" style="width:36px;height:36px;border-radius:10px;background:linear-gradient(140deg,#7d4055,#471f2c);display:grid;place-items:center;color:#d9bd8c;font-family:var(--serif);font-size:18px">裘</div>
            <div style="color:#fff;font-family:var(--serif);font-size:18px">裘韵皮草</div>
          </div>
          <p class="desc">专注皮草零售与养护服务。所有商品溯源可查，支持 7 天无理由退换与全国联保干洗。</p>
        </div>
        <div><h4>购物指南</h4>
          <a href="/products.html">全部商品</a><a href="/ranking.html">销售排行</a>
          <a href="/products.html?sort=price_asc">低价优选</a><a href="/products.html?in_stock=1">现货直发</a></div>
        <div><h4>我的账户</h4>
          <a href="/login.html">登录 / 注册</a><a href="/cart.html">购物车</a>
          <a href="/orders.html">我的订单</a><a href="/profile.html">个人中心</a></div>
        <div><h4>服务与资讯</h4>
          <a href="/news.html">新闻资讯</a><a href="/news.html?tag=保养课堂">皮草保养</a>
          <a href="/news.html?tag=消费指南">消费指南</a><a href="/admin.html">管理后台</a></div>
      </div>
      <div class="btm">© 2026 裘韵皮草 FurMall · 本站为演示项目，商品与数据均为示例内容</div>
    </div>
  </footer>`;
}

/* ------------------------------------------------------------ 页面初始化 */
async function initPage({ active = '', footer = true } = {}) {
  await Auth.load();
  await renderHeader(active);
  if (footer) renderFooter();
}

/* ------------------------------------------------------------ 分页条 */
function pager(cur, pages, onGo) {
  if (pages <= 1) return '';
  let html = `<button ${cur <= 1 ? 'disabled' : ''} data-p="${cur - 1}">上一页</button>`;
  const list = [];
  for (let i = 1; i <= pages; i++) {
    if (i === 1 || i === pages || Math.abs(i - cur) <= 2) list.push(i);
    else if (list[list.length - 1] !== '...') list.push('...');
  }
  list.forEach((i) => {
    html += i === '...' ? '<button disabled style="border:0;background:none">…</button>'
      : `<button class="${i === cur ? 'on' : ''}" data-p="${i}">${i}</button>`;
  });
  html += `<button ${cur >= pages ? 'disabled' : ''} data-p="${cur + 1}">下一页</button>`;
  const box = document.createElement('div');
  box.className = 'pager';
  box.innerHTML = html;
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-p]');
    if (b && !b.disabled) onGo(Number(b.dataset.p));
  });
  return box;
}
