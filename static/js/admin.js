/* ==========================================================================
   管理后台
   ========================================================================== */
(function () {
  const TITLES = {
    dash: '数据看板', products: '商品管理', categories: '分类管理', orders: '订单管理',
    refunds: '退款处理', users: '用户管理', reviews: '评价管理', news: '新闻管理', backup: '备份与还原',
  };
  const ORDER_TAG = { pending: 'tag-warn', paid: 'tag-info', shipped: 'tag-plum', received: 'tag-ok', closed: '' };
  const REFUND_TAG = { pending: 'tag-warn', approved: 'tag-ok', rejected: 'tag-danger', cancelled: '' };
  const body = () => $('#body');

  /* ------------------------------------------------------------ 启动 */
  window.addEventListener('DOMContentLoaded', async () => {
    await Auth.load();
    if (!Auth.user) {
      body().innerHTML = gate('请先登录管理员账号', '当前未检测到登录状态。', '/login.html?redirect=%2Fadmin.html', '去登录');
      return;
    }
    if (Auth.user.role !== 'admin') {
      body().innerHTML = gate('无访问权限', '当前账号「' + Auth.user.username + '」不是管理员，无法进入后台。', '/', '返回前台');
      return;
    }
    $('#myAv').src = Auth.user.avatar;
    $('#myName').textContent = Auth.user.nickname || Auth.user.username;
    $('#whoBtn').onclick = (e) => { e.stopPropagation(); $('#whoMenu').classList.toggle('hide'); };
    document.addEventListener('click', () => $('#whoMenu').classList.add('hide'));
    $('#logoutBtn').onclick = async () => { await apiPost('/api/auth/logout'); location.href = '/'; };
    const tick = () => $('#clock').textContent = new Date().toLocaleString('zh-CN', { hour12: false }).slice(0, 16);
    tick(); setInterval(tick, 30000);

    $('#nav').addEventListener('click', (e) => {
      const a = e.target.closest('a[data-tab]');
      if (!a) return;
      $$('#nav a').forEach((x) => x.classList.remove('on'));
      a.classList.add('on');
      go(a.dataset.tab);
    });

    const t = (location.hash || '#dash').slice(1);
    const tab = TITLES[t] ? t : 'dash';
    $$('#nav a').forEach((x) => x.classList.toggle('on', x.dataset.tab === tab));
    go(tab);
  });

  function gate(title, text, href, btn) {
    return `<div class="empty" style="padding-top:120px">
      <div class="big">${esc(title)}</div><div style="margin-bottom:20px">${esc(text)}</div>
      <a class="btn btn-primary" href="${href}">${esc(btn)}</a></div>`;
  }

  /* 切换面板时重建 #body 节点，避免委托事件重复累积 */
  function resetBody() {
    const old = document.getElementById('body');
    const fresh = old.cloneNode(false);
    fresh.innerHTML = '<div class="skeleton" style="height:420px"></div>';
    old.parentNode.replaceChild(fresh, old);
    return fresh;
  }

  let currentTab = 'dash';

  async function go(tab) {
    currentTab = tab;
    history.replaceState(null, '', '#' + tab);
    $('#tabTitle').textContent = TITLES[tab] || '管理后台';
    resetBody();
    try { await PANES[tab](); }
    catch (e) { body().innerHTML = `<div class="empty"><div class="big">${esc(e.message)}</div></div>`; }
  }

  // 支持浏览器前进/后退与手改地址栏 hash 时切换面板
  window.addEventListener('hashchange', () => {
    const t = (location.hash || '#dash').slice(1);
    if (!TITLES[t] || t === currentTab) return;
    $$('#nav a').forEach((x) => x.classList.toggle('on', x.dataset.tab === t));
    go(t);
  });

  const refresh = () => go(currentTab || 'dash');

  /* ======================================================================
     1. 数据看板
     ====================================================================== */
  async function paneDash() {
    const d = await apiGet('/api/admin/stats');
    const c = d.cards;
    const max = Math.max(...d.trend.map((t) => t.amount), 1);
    const maxCat = Math.max(...d.category_dist.map((x) => x.sales), 1);

    body().innerHTML = `
      <div class="kpis">
        ${kpi('累计销售额', '¥' + money(c.sales_total), `今日 ¥${money(c.sales_today)}`)}
        ${kpi('订单总数', c.order_total, `待发货 <b>${c.order_pending_ship}</b> · 待处理退款 <b>${c.order_refund}</b>`)}
        ${kpi('在售商品', `${c.product_on}`, `已下架 ${c.product_off} · 库存告急 ${c.low_stock}`)}
        ${kpi('注册会员', c.user_total, `已封禁 ${c.user_banned} · 评价 ${c.review_total}`)}
      </div>

      <div class="card-block">
        <div class="hd"><h3>近 14 天销售趋势</h3>
          <span style="font-size:12.5px;color:var(--muted)">按订单创建日期统计已支付及之后状态</span></div>
        <div class="bd">
          <div class="bars">
            ${d.trend.map((t) => `<div class="bar" title="${t.date} 销售额 ¥${money(t.amount)} / ${t.count} 单">
                <em>${t.amount ? Math.round(t.amount / 1000) + 'k' : ''}</em>
                <i style="height:${Math.max(3, t.amount / max * 130)}px"></i>
                <span>${t.date.slice(3)}</span></div>`).join('')}
          </div>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:20px">
        <div class="card-block" style="margin:0">
          <div class="hd"><h3>各品类销量占比</h3></div>
          <div class="bd">
            ${d.category_dist.map((x) => `<div class="hbar">
              <div class="l"><span>${esc(x.name)}</span><b>${x.sales} 件 / ${x.cnt} 款</b></div>
              <div class="track"><div class="fill" style="width:${Math.round(x.sales / maxCat * 100)}%"></div></div>
            </div>`).join('')}
          </div>
        </div>
        <div class="card-block" style="margin:0">
          <div class="hd"><h3>订单状态分布</h3></div>
          <div class="bd">
            ${d.status_dist.map((x) => {
              const tot = d.status_dist.reduce((s, y) => s + y.cnt, 0) || 1;
              return `<div class="hbar">
                <div class="l"><span>${esc(x.text)}</span><b>${x.cnt} 单</b></div>
                <div class="track"><div class="fill" style="width:${Math.round(x.cnt / tot * 100)}%"></div></div>
              </div>`;
            }).join('')}
          </div>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:1.15fr 1fr;gap:20px">
        <div class="card-block" style="margin:0">
          <div class="hd"><h3>最新订单</h3><a class="btn btn-sm" href="#orders" data-jump="orders">查看全部</a></div>
          <div class="bd np"><div class="tbl-wrap"><table class="tbl">
            <thead><tr><th>订单号</th><th>收货人</th><th>金额</th><th>状态</th><th>下单时间</th></tr></thead>
            <tbody>${d.recent_orders.map((o) => `<tr>
              <td class="mono">${esc(o.order_no)}</td><td>${esc(o.receiver)}</td>
              <td class="price">¥${money(o.total_amount)}</td>
              <td><span class="tag ${ORDER_TAG[o.status] || ''}">${esc(o.status_text)}</span></td>
              <td style="color:var(--muted)">${fmtDate(o.created_at)}</td></tr>`).join('')}
            </tbody></table></div></div>
        </div>
        <div class="card-block" style="margin:0">
          <div class="hd"><h3>累计销量 TOP 8</h3></div>
          <div class="bd">
            ${d.hot.map((x, i) => `<div class="hbar">
              <div class="l"><span>${i + 1}. ${esc(x.name)}</span><b>${x.sales} 件</b></div>
              <div class="track"><div class="fill" style="width:${Math.round(x.sales / (d.hot[0].sales || 1) * 100)}%"></div></div>
            </div>`).join('')}
          </div>
        </div>
      </div>

      ${sbcCard()}`;

    $$('[data-jump]').forEach((a) => a.onclick = (e) => {
      e.preventDefault();
      $$('#nav a').forEach((x) => x.classList.toggle('on', x.dataset.tab === a.dataset.jump));
      go(a.dataset.jump);
    });

    initSbc();
  }

  /* ======================================================================
     1.1 分类 × 时间段 销售统计
     ====================================================================== */
  const SBC_PERIODS = [
    ['day', '本日'], ['week', '本周'], ['month', '本月'],
    ['quarter', '本季'], ['year', '本年'], ['3y', '近三年'], ['custom', '自定义'],
  ];
  // 注意用本地时区拼日期：toISOString() 取的是 UTC，东八区凌晨会算成前一天
  const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const sbc = (() => {
    const now = new Date();
    return {
      period: 'month', cats: [], ready: false,
      end: isoDay(now),
      start: isoDay(new Date(now.getTime() - 29 * 86400000)),
    };
  })();

  function sbcCard() {
    return `
    <div class="card-block">
      <div class="hd">
        <h3>分类销售统计</h3>
        <span class="sbc-range" id="sbcRange">加载中…</span>
      </div>
      <div class="bd">
        <div class="sbc-bar">
          <span class="sbc-lab">时间段</span>
          <div class="seg" id="sbcSeg">
            ${SBC_PERIODS.map(([k, t]) =>
              `<button type="button" data-p="${k}" class="${sbc.period === k ? 'on' : ''}">${t}</button>`).join('')}
          </div>
        </div>
        <div class="sbc-bar${sbc.period === 'custom' ? '' : ' hide'}" id="sbcCustomBar">
          <span class="sbc-lab">起止日期</span>
          <input type="date" class="input sbc-date" id="sbcStart" value="${sbc.start}">
          <span class="sbc-tilde">至</span>
          <input type="date" class="input sbc-date" id="sbcEnd" value="${sbc.end}">
          <button type="button" class="btn btn-sm btn-primary" id="sbcApply">应用</button>
        </div>
        <div class="sbc-bar sbc-bar-top">
          <span class="sbc-lab">商品分类</span>
          <div class="sbc-cats" id="sbcCats"></div>
          <div class="sbc-catbtns">
            <button type="button" class="btn btn-sm" id="sbcAll">全选</button>
            <button type="button" class="btn btn-sm" id="sbcNone">清空</button>
          </div>
        </div>
        <div id="sbcOut"><div class="skeleton" style="height:280px"></div></div>
      </div>
    </div>`;
  }

  function initSbc() {
    // 事件委托挂在容器上：容器本身不被重建，chips 反复重绘也不会丢监听
    $('#sbcSeg').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-p]');
      if (!b) return;
      sbc.period = b.dataset.p;
      $$('#sbcSeg button').forEach((x) => x.classList.toggle('on', x === b));
      const custom = sbc.period === 'custom';
      $('#sbcCustomBar').classList.toggle('hide', !custom);
      if (!custom) loadSbc();
    });
    $('#sbcApply').addEventListener('click', () => {
      sbc.start = $('#sbcStart').value;
      sbc.end = $('#sbcEnd').value;
      loadSbc();
    });
    $('#sbcCats').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-cid]');
      if (!b) return;
      const id = Number(b.dataset.cid);
      const i = sbc.cats.indexOf(id);
      if (i >= 0) sbc.cats.splice(i, 1); else sbc.cats.push(id);
      b.classList.toggle('on', sbc.cats.includes(id));   // 先给即时反馈
      loadSbc();
    });
    $('#sbcAll').addEventListener('click', () => {
      sbc.cats = $$('#sbcCats button[data-cid]').map((b) => Number(b.dataset.cid));
      loadSbc();
    });
    $('#sbcNone').addEventListener('click', () => { sbc.cats = []; loadSbc(); });

    loadSbc();
  }

  function sbcDelta(v) {
    if (v === null || v === undefined) {
      return '<span class="sbc-na" title="基期无成交，无法计算环比">—</span>';
    }
    // 基期基数极小时环比会算出几千个百分点，直接显示既无意义又占宽度，
    // 收敛到 ±999% 并把精确值放进 tooltip。
    const txt = v > 999 ? '&gt;999%' : (v < -999 ? '&lt;-999%' : (v > 0 ? '+' : '') + v.toFixed(1) + '%');
    const cls = v > 0 ? 'up' : (v < 0 ? 'down' : 'flat');
    return `<span class="sbc-delta ${cls}" title="精确环比 ${v}%">${txt}</span>`;
  }

  async function loadSbc() {
    const out = $('#sbcOut');
    if (!out) return;
    out.innerHTML = '<div class="skeleton" style="height:280px"></div>';

    const q = { period: sbc.period };
    if (sbc.cats.length) q.categories = sbc.cats.join(',');
    if (sbc.period === 'custom') { q.start = sbc.start; q.end = sbc.end; }

    let d;
    try {
      d = await apiGet('/api/admin/sales-by-category?' + qs(q));
    } catch (err) {
      out.innerHTML = `<div class="empty"><div class="big">${esc(err.message)}</div></div>`;
      return;
    }

    // 请求返回时用户可能已经切走面板，此时容器已从文档中移除，直接放弃渲染
    if (!document.contains(out)) return;

    // 分类 chips：只在分类集合变化时重建，平时只切换选中样式。
    // 每次都整体重建会丢失鼠标悬停/焦点状态，也会让外部持有的节点引用失效。
    const box = $('#sbcCats');
    const sig = d.categories.map((c) => c.id).join(',');
    if (box.dataset.sig !== sig) {
      box.dataset.sig = sig;
      box.innerHTML = d.categories.map((c) =>
        `<button type="button" class="chip" data-cid="${c.id}">${esc(c.name)}</button>`).join('');
    }
    $$('#sbcCats button[data-cid]').forEach((b) =>
      b.classList.toggle('on', sbc.cats.includes(Number(b.dataset.cid))));
    const note = box.querySelector('.sbc-note');
    if (sbc.cats.length) { if (note) note.remove(); }
    else if (!note) { box.insertAdjacentHTML('beforeend', '<span class="sbc-note">未选择时统计全部分类</span>'); }

    $('#sbcRange').textContent =
      `${d.period_text} · ${d.start.slice(0, 10)} ~ ${d.end.slice(0, 10)} · ${d.gran_text}` +
      `　环比基准 ${d.prev_start.slice(0, 10)} ~ ${d.prev_end.slice(0, 10)}`;

    const t = d.total;
    if (!t.orders && !t.qty) {
      out.innerHTML = `<div class="empty" style="padding:48px 0">
        <div class="big">该时间段内没有销售记录</div>
        <div>换一个时间段，或检查是否只勾选了没有成交的分类</div></div>`;
      return;
    }

    const maxTrend = Math.max(...d.trend.map((x) => x.amount), 1);
    const unit = t.orders ? t.amount / t.orders : 0;

    out.innerHTML = `
      <div class="kpis sbc-kpis">
        ${kpi('销售额', '¥' + money(t.amount), `${sbcDelta(t.amount_delta)} 　基期 ¥${money(t.prev_amount)}`)}
        ${kpi('销量', t.qty + ' 件', `${sbcDelta(t.qty_delta)} 　基期 ${t.prev_qty} 件`)}
        ${kpi('成交订单', t.orders + ' 单', `共 ${d.rows.filter((r) => r.qty).length} 个分类有成交`)}
        ${kpi('客单价', '¥' + money(Math.round(unit)), '按销售额 / 成交订单数')}
      </div>

      <div class="sbc-sub">销售趋势（${d.gran_text}）</div>
      <div class="bars">
        ${d.trend.map((x) => `<div class="bar" title="${x.full}　销售额 ¥${money(x.amount)}　销量 ${x.qty} 件">
            <em>${x.amount ? Math.round(x.amount / 1000) + 'k' : ''}</em>
            <i style="height:${Math.max(2, x.amount / maxTrend * 126)}px"></i>
            <span>${x.label}</span></div>`).join('')}
      </div>

      <div class="sbc-sub" style="margin-top:22px">分类明细</div>
      <div class="tbl-wrap"><table class="tbl">
        <thead><tr>
          <th>分类</th><th>销量</th><th>销量占比</th><th>销售额</th><th>销售额占比</th><th>环比</th>
        </tr></thead>
        <tbody>${d.rows.map((r) => `<tr>
          <td class="nm">${esc(r.name)}</td>
          <td>${r.qty} 件</td>
          <td class="sbc-num" style="color:var(--muted)">${r.qty_share}%</td>
          <td class="price">¥${money(r.amount)}</td>
          <td><div class="sbc-share">
            <div class="sbc-share-t"><i style="width:${Math.max(r.amount_share ? 1.5 : 0, r.amount_share)}%"></i></div>
            <span>${r.amount_share}%</span></div></td>
          <td>${sbcDelta(r.amount_delta)}</td></tr>`).join('')}
        </tbody>
        <tfoot><tr>
          <td class="nm">合计</td>
          <td>${t.qty} 件</td><td class="sbc-num">100%</td>
          <td class="price">¥${money(t.amount)}</td><td class="sbc-num">100%</td>
          <td>${sbcDelta(t.amount_delta)}</td>
        </tr></tfoot>
      </table></div>`;
  }
  const kpi = (l, v, d) => `<div class="kpi"><div class="l">${l}</div><div class="v">${v}</div><div class="d">${d}</div></div>`;

  /* ======================================================================
     2. 商品管理
     ====================================================================== */
  const pstate = { keyword: '', category_id: '', status: '', sort: 'default', page: 1 };
  async function paneProducts() {
    const cats = await apiGet('/api/categories?all=1');
    let d = await apiGet('/api/admin/products?' + qs({ ...pstate, size: 10 }));
    if (!d.items.length && pstate.page > 1) { pstate.page = 1; d = await apiGet('/api/admin/products?' + qs({ ...pstate, size: 10 })); }
    body().innerHTML = `
      <div class="card-block"><div class="hd">
        <div class="tool">
          <input class="input" id="pKw" placeholder="搜索商品名称 / 材质 / 颜色" value="${esc(pstate.keyword)}">
          <select class="select" id="pCat"><option value="">全部分类</option>
            ${cats.map((c) => `<option value="${c.id}" ${pstate.category_id == c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
          <select class="select" id="pStatus">
            <option value="">全部状态</option>
            <option value="on" ${pstate.status === 'on' ? 'selected' : ''}>已上架</option>
            <option value="off" ${pstate.status === 'off' ? 'selected' : ''}>已下架</option>
          </select>
          <select class="select" id="pSort">
            <option value="default" ${pstate.sort === 'default' ? 'selected' : ''}>综合排序</option>
            <option value="sales" ${pstate.sort === 'sales' ? 'selected' : ''}>销量优先</option>
            <option value="price_asc" ${pstate.sort === 'price_asc' ? 'selected' : ''}>价格升序</option>
            <option value="price_desc" ${pstate.sort === 'price_desc' ? 'selected' : ''}>价格降序</option>
          </select>
          <button class="btn" id="pSearch">查询</button>
        </div>
        <button class="btn btn-primary" id="pNew">+ 新增商品</button>
      </div>
      <div class="bd np"><div class="tbl-wrap"><table class="tbl">
        <thead><tr><th>商品</th><th>分类</th><th>价格</th><th>库存</th><th>销量</th><th>状态</th><th style="width:230px">操作</th></tr></thead>
        <tbody>${d.items.map((p) => `<tr>
          <td><div style="display:flex;gap:11px;align-items:center">
            <img class="thumb" src="${p.image}" alt="">
            <div><div class="nm">${esc(p.name)}</div>
              <div style="font-size:11.5px;color:var(--muted)">${esc(p.subtitle || '')}</div></div></div></td>
          <td>${esc(p.category_name || '—')}</td>
          <td><div class="price">¥${money(p.price)}</div>
            <div style="font-size:11.5px;color:var(--muted);text-decoration:line-through">¥${money(p.origin_price)}</div></td>
          <td><span class="${p.stock <= 10 ? 'tag tag-warn' : ''}">${p.stock}</span></td>
          <td>${p.sales}</td>
          <td><span class="tag ${p.status === 'on' ? 'tag-ok' : ''}">${p.status === 'on' ? '已上架' : '已下架'}</span></td>
          <td><div class="acts">
            <button class="btn btn-sm" data-edit="${p.id}">编辑</button>
            <button class="btn btn-sm ${p.status === 'on' ? '' : 'btn-gold'}" data-toggle="${p.id}">${p.status === 'on' ? '下架' : '上架'}</button>
            <button class="btn btn-sm" data-stock="${p.id}">改库存</button>
            <button class="btn btn-sm btn-danger" data-del="${p.id}">删除</button>
          </div></td></tr>`).join('')}
        </tbody></table></div>
        <div style="padding:0 19px"><div id="pPager"></div></div></div>
      </div>
      <div style="font-size:12.5px;color:var(--muted);margin-top:-8px">
        共 ${d.total} 件商品。下架后商品将不在前台展示，但历史订单数据保留；已有订单的商品删除时会自动转为下架。</div>`;

    const pg = pager(d.page, d.pages, (p) => { pstate.page = p; paneProducts(); });
    if (pg) $('#pPager').appendChild(pg);

    const collect = () => {
      pstate.keyword = $('#pKw').value.trim();
      pstate.category_id = $('#pCat').value;
      pstate.status = $('#pStatus').value;
      pstate.sort = $('#pSort').value;
      pstate.page = 1;
      paneProducts();
    };
    $('#pSearch').onclick = collect;
    $('#pKw').addEventListener('keydown', (e) => { if (e.key === 'Enter') collect(); });
    $('#pCat').onchange = collect; $('#pStatus').onchange = collect; $('#pSort').onchange = collect;
    $('#pNew').onclick = () => productForm(null, cats);

    body().addEventListener('click', async (e) => {
      const ed = e.target.closest('[data-edit]');
      const tg = e.target.closest('[data-toggle]');
      const st = e.target.closest('[data-stock]');
      const dl = e.target.closest('[data-del]');
      if (ed) productForm(d.items.find((x) => x.id == ed.dataset.edit), cats);
      if (tg) {
        try { const r = await apiPost('/api/admin/products/' + tg.dataset.toggle + '/toggle'); toast(r.msg, 'ok'); refresh(); }
        catch (err) { toast(err.message, 'err'); }
      }
      if (st) {
        const p = d.items.find((x) => x.id == st.dataset.stock);
        const m = modal({
          title: '调整库存 · ' + p.name,
          body: `<div class="field"><label>当前库存 ${p.stock} 件，输入新的库存数量</label>
                   <input class="input" id="newStock" type="number" min="0" value="${p.stock}"></div>
                 <div style="font-size:12.5px;color:var(--muted)">修改库存会实时同步到前台商品详情页与购买校验。</div>`,
          footer: '<button class="btn" data-c>取消</button><button class="btn btn-primary" data-s>保存</button>',
        });
        $('[data-c]', m.el).onclick = m.close;
        $('[data-s]', m.el).onclick = async () => {
          try { await apiPost('/api/admin/products/' + p.id + '/stock', { stock: Number($('#newStock', m.el).value) }); m.close(); toast('库存已更新', 'ok'); refresh(); }
          catch (err) { toast(err.message, 'err'); }
        };
      }
      if (dl) {
        const p = d.items.find((x) => x.id == dl.dataset.del);
        if (!await confirmBox('删除商品', `确定删除「${esc(p.name)}」吗？<br><span style="color:var(--muted);font-size:12.5px">若该商品存在历史订单，系统会自动改为下架以保留订单数据。</span>`, { okText: '删除', danger: true })) return;
        try { const r = await apiDel('/api/admin/products/' + p.id); toast(r.soft ? r.msg : '商品已删除', 'ok'); refresh(); }
        catch (err) { toast(err.message, 'err'); }
      }
    });
  }

  function productForm(p, cats) {
    const isNew = !p;
    const v = (k, d = '') => esc(p ? (p[k] == null ? d : p[k]) : d);
    const m = modal({
      wide: true, title: isNew ? '新增商品' : '编辑商品 · ' + p.name,
      body: `<div class="form-grid">
        <div class="field full"><label>商品名称 *</label><input class="input" id="fName" value="${v('name')}"></div>
        <div class="field full"><label>副标题 / 卖点</label><input class="input" id="fSub" value="${v('subtitle')}" placeholder="如：进口水貂 母貂短毛"></div>
        <div class="field"><label>商品分类</label><select class="select" id="fCat">
          ${cats.map((c) => `<option value="${c.id}" ${p && p.category_id == c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
        <div class="field"><label>上架状态</label><select class="select" id="fStatus">
          <option value="on" ${!p || p.status === 'on' ? 'selected' : ''}>上架销售</option>
          <option value="off" ${p && p.status === 'off' ? 'selected' : ''}>下架</option></select></div>
        <div class="field"><label>售价（元）*</label><input class="input" id="fPrice" type="number" min="0" step="0.01" value="${v('price', '')}"></div>
        <div class="field"><label>原价（元）</label><input class="input" id="fOrigin" type="number" min="0" step="0.01" value="${v('origin_price', '')}"></div>
        <div class="field"><label>库存（件）*</label><input class="input" id="fStock" type="number" min="0" value="${v('stock', 0)}"></div>
        <div class="field"><label>色调（0-359，影响占位图配色）</label><input class="input" id="fHue" type="number" min="0" max="359" value="${v('hue', 20)}"></div>
        <div class="field"><label>材质</label><input class="input" id="fMat" value="${v('material')}" placeholder="如：水貂皮 + 真丝内衬"></div>
        <div class="field"><label>颜色</label><input class="input" id="fColor" value="${v('color')}" placeholder="如：墨黑 / 雾灰"></div>
        <div class="field full"><label>可选尺码（用 / 分隔）</label><input class="input" id="fSize" value="${v('size_range', 'S/M/L/XL')}"></div>
        <div class="field full"><label>商品描述</label><textarea class="textarea" id="fDesc" rows="5">${v('description')}</textarea></div>
      </div>`,
      footer: `<button class="btn" data-c>取消</button><button class="btn btn-primary" data-s>${isNew ? '创建商品' : '保存修改'}</button>`,
    });
    $('[data-c]', m.el).onclick = m.close;
    $('[data-s]', m.el).onclick = async () => {
      const payload = {
        name: $('#fName', m.el).value.trim(), subtitle: $('#fSub', m.el).value.trim(),
        category_id: $('#fCat', m.el).value, status: $('#fStatus', m.el).value,
        price: $('#fPrice', m.el).value, origin_price: $('#fOrigin', m.el).value,
        stock: $('#fStock', m.el).value, hue: $('#fHue', m.el).value,
        material: $('#fMat', m.el).value.trim(), color: $('#fColor', m.el).value.trim(),
        size_range: $('#fSize', m.el).value.trim(), description: $('#fDesc', m.el).value.trim(),
      };
      if (!payload.name) return toast('请填写商品名称', 'err');
      try {
        if (isNew) await apiPost('/api/admin/products', payload);
        else await apiPut('/api/admin/products/' + p.id, payload);
        m.close(); toast(isNew ? '商品已创建' : '商品已保存', 'ok'); refresh();
      } catch (err) { toast(err.message, 'err'); }
    };
  }

  /* ======================================================================
     3. 分类管理
     ====================================================================== */
  async function paneCategories() {
    const cats = await apiGet('/api/categories?all=1');
    body().innerHTML = `
      <div class="card-block"><div class="hd">
        <h3>全部分类（${cats.length}）</h3>
        <button class="btn btn-primary" id="cNew">+ 新增分类</button>
      </div>
      <div class="bd np"><div class="tbl-wrap"><table class="tbl">
        <thead><tr><th>排序</th><th>分类名称</th><th>简介</th><th>商品数</th><th>前台可见</th><th style="width:170px">操作</th></tr></thead>
        <tbody>${cats.map((c) => `<tr>
          <td>${c.sort_order}</td>
          <td class="nm">${esc(c.name)}</td>
          <td style="color:var(--muted);font-size:12.5px">${esc(c.intro || '—')}</td>
          <td>${c.product_count}</td>
          <td><span class="tag ${c.status === 'on' ? 'tag-ok' : ''}">${c.status === 'on' ? '展示中' : '已隐藏'}</span></td>
          <td><div class="acts">
            <button class="btn btn-sm" data-edit="${c.id}">编辑</button>
            <button class="btn btn-sm btn-danger" data-del="${c.id}">删除</button>
          </div></td></tr>`).join('')}</tbody></table></div></div>
      </div>
      <div style="font-size:12.5px;color:var(--muted);margin-top:-8px">
        分类下存在商品时无法删除，请先将商品转移到其他分类或下架处理。</div>`;

    $('#cNew').onclick = () => catForm(null);
    body().addEventListener('click', async (e) => {
      const ed = e.target.closest('[data-edit]');
      const dl = e.target.closest('[data-del]');
      if (ed) catForm(cats.find((x) => x.id == ed.dataset.edit));
      if (dl) {
        const c = cats.find((x) => x.id == dl.dataset.del);
        if (!await confirmBox('删除分类', `确定删除分类「${esc(c.name)}」吗？`, { okText: '删除', danger: true })) return;
        try { await apiDel('/api/admin/categories/' + c.id); toast('分类已删除', 'ok'); refresh(); }
        catch (err) { toast(err.message, 'err'); }
      }
    });
  }

  function catForm(c) {
    const isNew = !c;
    const m = modal({
      title: isNew ? '新增分类' : '编辑分类 · ' + c.name,
      body: `<div class="field"><label>分类名称 *</label><input class="input" id="cName" value="${c ? esc(c.name) : ''}"></div>
        <div class="field"><label>分类简介</label><input class="input" id="cIntro" value="${c ? esc(c.intro || '') : ''}" placeholder="展示在首页分类卡片上"></div>
        <div class="form-grid">
          <div class="field"><label>排序值（越小越靠前）</label><input class="input" id="cSort" type="number" value="${c ? c.sort_order : 99}"></div>
          <div class="field"><label>前台可见</label><select class="select" id="cStatus">
            <option value="on" ${!c || c.status === 'on' ? 'selected' : ''}>展示</option>
            <option value="off" ${c && c.status === 'off' ? 'selected' : ''}>隐藏</option></select></div>
        </div>`,
      footer: `<button class="btn" data-c>取消</button><button class="btn btn-primary" data-s>${isNew ? '创建' : '保存'}</button>`,
    });
    $('[data-c]', m.el).onclick = m.close;
    $('[data-s]', m.el).onclick = async () => {
      const payload = {
        name: $('#cName', m.el).value.trim(), intro: $('#cIntro', m.el).value.trim(),
        sort_order: $('#cSort', m.el).value, status: $('#cStatus', m.el).value,
      };
      if (!payload.name) return toast('请填写分类名称', 'err');
      try {
        if (isNew) await apiPost('/api/admin/categories', payload);
        else await apiPut('/api/admin/categories/' + c.id, payload);
        m.close(); toast('已保存', 'ok'); refresh();
      } catch (err) { toast(err.message, 'err'); }
    };
  }

  /* ======================================================================
     4. 订单管理
     ====================================================================== */
  const ostate = { status: 'all', keyword: '', page: 1 };
  async function paneOrders() {
    let d = await apiGet('/api/admin/orders?' + qs({ ...ostate, size: 10 }));
    if (!d.items.length && ostate.page > 1) { ostate.page = 1; d = await apiGet('/api/admin/orders?' + qs({ ...ostate, size: 10 })); }
    body().innerHTML = `
      <div class="card-block"><div class="hd">
        <div class="tool">
          <input class="input" id="oKw" placeholder="搜索订单号 / 收货人 / 用户名" value="${esc(ostate.keyword)}">
          <select class="select" id="oStatus">
            ${[['all', '全部状态'], ['pending', '待付款'], ['paid', '待发货'], ['shipped', '待收货'], ['received', '已完成'], ['closed', '已关闭']]
        .map(([k, t]) => `<option value="${k}" ${ostate.status === k ? 'selected' : ''}>${t}</option>`).join('')}
          </select>
          <button class="btn" id="oSearch">查询</button>
        </div>
        <span style="font-size:12.5px;color:var(--muted)">共 ${d.total} 笔订单</span>
      </div>
      <div class="bd np"><div class="tbl-wrap"><table class="tbl">
        <thead><tr><th>订单号 / 时间</th><th>买家</th><th>商品</th><th>金额</th><th>状态</th><th>收货信息</th><th style="width:200px">操作</th></tr></thead>
        <tbody>${d.items.map((o) => `<tr>
          <td><div class="mono">${esc(o.order_no)}</div>
            <div style="font-size:11.5px;color:var(--muted)">${fmtDate(o.created_at)}</div></td>
          <td><div class="nm">${esc(o.nickname || o.username)}</div>
            <div style="font-size:11.5px;color:var(--muted)">@${esc(o.username)}</div></td>
          <td>${o.item_count} 件
            <div style="font-size:11.5px;color:var(--muted);max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
              ${esc((o.items[0] || {}).product_name || '')}</div></td>
          <td class="price">¥${money(o.total_amount)}</td>
          <td><span class="tag ${ORDER_TAG[o.status] || ''}">${esc(o.status_text)}</span>
            ${o.refund_status ? `<div style="margin-top:4px"><span class="tag ${REFUND_TAG[o.refund_status]}">${esc(o.refund_text)}</span></div>` : ''}</td>
          <td style="font-size:12px;color:var(--muted);max-width:200px">
            ${esc(o.receiver)} ${esc(o.phone)}<br>${esc((o.address || '').slice(0, 22))}…
            ${o.express_no ? `<br><span class="mono">${esc(o.express_no)}</span>` : ''}</td>
          <td><div class="acts">
            ${o.status === 'paid' ? `<button class="btn btn-sm btn-primary" data-ship="${o.id}">发货</button>` : ''}
            <button class="btn btn-sm" data-edit="${o.id}">修改</button>
            <button class="btn btn-sm" data-view="${o.id}">详情</button>
          </div></td></tr>`).join('')}</tbody></table></div>
        <div style="padding:0 19px"><div id="oPager"></div></div></div>
      </div>`;

    const pg = pager(d.page, d.pages, (p) => { ostate.page = p; paneOrders(); });
    if (pg) $('#oPager').appendChild(pg);

    const collect = () => { ostate.keyword = $('#oKw').value.trim(); ostate.status = $('#oStatus').value; ostate.page = 1; paneOrders(); };
    $('#oSearch').onclick = collect;
    $('#oStatus').onchange = collect;
    $('#oKw').addEventListener('keydown', (e) => { if (e.key === 'Enter') collect(); });

    body().addEventListener('click', async (e) => {
      const sp = e.target.closest('[data-ship]');
      const ed = e.target.closest('[data-edit]');
      const vw = e.target.closest('[data-view]');
      if (sp) {
        const o = d.items.find((x) => x.id == sp.dataset.ship);
        if (!await confirmBox('确认发货', `订单 <b>${esc(o.order_no)}</b> 将标记为「待收货」，系统会自动生成运单号。`, { okText: '确认发货' })) return;
        try { const r = await apiPost('/api/admin/orders/' + o.id + '/ship'); toast('已发货，运单号 ' + r.express_no, 'ok'); refresh(); }
        catch (err) { toast(err.message, 'err'); }
      }
      if (ed) orderForm(d.items.find((x) => x.id == ed.dataset.edit));
      if (vw) orderDetail(d.items.find((x) => x.id == vw.dataset.view));
    });
  }

  function orderForm(o) {
    const m = modal({
      title: '修改订单 · ' + o.order_no,
      body: `<div class="form-grid">
        <div class="field"><label>收货人</label><input class="input" id="oRecv" value="${esc(o.receiver)}"></div>
        <div class="field"><label>联系电话</label><input class="input" id="oPhone" value="${esc(o.phone)}"></div>
        <div class="field full"><label>收货地址</label><input class="input" id="oAddr" value="${esc(o.address)}"></div>
        <div class="field"><label>订单状态</label><select class="select" id="oSt">
          ${[['pending', '待付款'], ['paid', '待发货'], ['shipped', '待收货'], ['received', '已完成'], ['closed', '已关闭']]
        .map(([k, t]) => `<option value="${k}" ${o.status === k ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        <div class="field"><label>运单号</label><input class="input" id="oExp" value="${esc(o.express_no || '')}" placeholder="留空则自动生成"></div>
        <div class="field full"><label>备注</label><input class="input" id="oRemark" value="${esc(o.remark || '')}"></div>
      </div>
      <div style="font-size:12.5px;color:var(--muted);line-height:1.85">
        将状态改为「已关闭」时，若原状态为「待付款」会自动返还占用库存。</div>`,
      footer: `<button class="btn" data-c>取消</button><button class="btn btn-primary" data-s>保存</button>`,
    });
    $('[data-c]', m.el).onclick = m.close;
    $('[data-s]', m.el).onclick = async () => {
      try {
        await apiPut('/api/admin/orders/' + o.id, {
          receiver: $('#oRecv', m.el).value.trim(), phone: $('#oPhone', m.el).value.trim(),
          address: $('#oAddr', m.el).value.trim(), status: $('#oSt', m.el).value,
          express_no: $('#oExp', m.el).value.trim(), remark: $('#oRemark', m.el).value.trim(),
        });
        m.close(); toast('订单已更新', 'ok'); refresh();
      } catch (err) { toast(err.message, 'err'); }
    };
  }

  function orderDetail(o) {
    modal({
      wide: true, title: '订单详情 · ' + o.order_no,
      body: `<div class="tbl-wrap"><table class="tbl"><tbody>
        ${[['订单号', o.order_no], ['买家', (o.nickname || '') + ' @' + o.username], ['订单状态', o.status_text],
       ['退款状态', o.refund_text + (o.refund_reason ? '（' + o.refund_reason + '）' : '')],
       ['下单时间', fmtDate(o.created_at)], ['支付时间', fmtDate(o.paid_at)],
       ['发货时间', fmtDate(o.shipped_at)], ['完成时间', fmtDate(o.finished_at)],
       ['运单号', o.express_no || '—'], ['收货人', o.receiver + ' ' + o.phone],
       ['收货地址', o.address], ['备注', o.remark || '—'], ['订单金额', '¥' + money(o.total_amount)]]
        .map(([k, v]) => `<tr><td style="width:110px;color:var(--muted)">${k}</td><td>${esc(v)}</td></tr>`).join('')}
      </tbody></table></div>
      <div style="margin-top:18px;font-size:13px;font-weight:600;margin-bottom:10px">商品明细</div>
      <div class="tbl-wrap"><table class="tbl">
        <thead><tr><th>商品</th><th>尺码</th><th>单价</th><th>数量</th><th>小计</th></tr></thead>
        <tbody>${o.items.map((i) => `<tr><td>${esc(i.product_name)}</td><td>${esc(i.size || '均码')}</td>
          <td>¥${money(i.price)}</td><td>${i.quantity}</td><td class="price">¥${money(i.price * i.quantity)}</td></tr>`).join('')}</tbody>
      </table></div>`,
      footer: '<button class="btn" data-c>关闭</button>',
    }).el.querySelector('[data-c]').onclick = (ev) => ev.target.closest('.modal-mask').remove();
  }

  /* ======================================================================
     5. 退款处理
     ====================================================================== */
  /* 退货单号 = RF-<订单号>-<序号>：序号加重，一眼可读出「该订单第几次退货」 */
  function refundNoHtml(no) {
    const s = String(no || '');
    const m = s.match(/^(RF-.+)-(\d{2,})$/);
    return m ? esc(m[1]) + '-<b style="color:var(--ink)">' + esc(m[2]) + '</b>' : esc(s);
  }

  async function paneRefunds() {
    let st = paneRefunds.status || 'pending';
    let kw = paneRefunds.keyword || '';
    const [pend, appr, rej] = await Promise.all([
      apiGet('/api/admin/refunds?status=pending&size=1'),
      apiGet('/api/admin/refunds?status=approved&size=1'),
      apiGet('/api/admin/refunds?status=rejected&size=1'),
    ]);
    const d = await apiGet('/api/admin/refunds?status=' + st + '&size=100'
      + (kw ? '&keyword=' + encodeURIComponent(kw) : ''));
    const list = d.items || [];

    body().innerHTML = `
      <div class="kpis" style="grid-template-columns:repeat(3,1fr)">
        ${kpi('待处理退货单', pend.total, '需在 1—2 个工作日内响应')}
        ${kpi('已退款', appr.total, '按明细行回滚库存与销量')}
        ${kpi('退款失败', rej.total, '订单保持原状态')}
      </div>
      <div class="card-block">
        <div class="hd" style="flex-wrap:wrap;gap:10px">
          <h3>退货单（每单只针对一种商品）</h3>
          <div style="display:flex;gap:8px;align-items:center;margin-left:auto">
            <select class="select" id="rfStatus" style="width:auto;min-width:126px">
              ${[['pending', '待处理'], ['approved', '已退款'], ['rejected', '退款失败'], ['all', '全部']]
                .map(([v, t]) => `<option value="${v}" ${v === st ? 'selected' : ''}>${t}</option>`).join('')}
            </select>
            <input class="input" id="rfKw" placeholder="搜索单号 / 订单号 / 买家" value="${esc(kw)}" style="width:220px">
            <button class="btn btn-sm" id="rfSearch">搜索</button>
          </div>
        </div>
        <div class="bd np">${list.length ? `<div class="tbl-wrap"><table class="tbl">
          <thead><tr><th>退货单号</th><th>订单号</th><th>买家</th><th>退货商品</th><th>数量</th><th>金额</th>
            <th>状态</th><th>原因</th><th>申请时间</th><th style="width:180px">操作</th></tr></thead>
          <tbody>${list.map((r) => `<tr>
            <td class="mono" style="font-size:11px">${refundNoHtml(r.refund_no)}</td>
            <td class="mono" style="font-size:11px">${esc(r.order_no)}</td>
            <td>${esc(r.nickname || r.username)}</td>
            <td>${esc(r.product_name)}<div style="color:var(--muted);font-size:12px">${esc(r.size || '均码')} · 单价 ¥${money(r.item_price)}</div></td>
            <td>${r.quantity} 件</td>
            <td class="price">¥${money(r.amount)}</td>
            <td><span class="tag ${REFUND_TAG[r.status] || ''}">${esc(r.status_text)}</span></td>
            <td style="font-size:12.5px;max-width:190px">${esc(r.reason || '—')}</td>
            <td style="color:var(--muted)">${fmtDate(r.applied_at)}</td>
            <td><div class="acts">
              ${r.status === 'pending' ? `<button class="btn btn-sm btn-primary" data-ok="${r.id}">同意</button>
                <button class="btn btn-sm btn-danger" data-no="${r.id}">拒绝</button>` : '<span style="color:var(--muted);font-size:12px">已处理</span>'}
              <button class="btn btn-sm btn-ghost" data-view="${r.id}">详情</button>
            </div></td></tr>`).join('')}</tbody></table></div>`
          : '<div class="empty">当前筛选条件下没有退货单</div>'}</div></div>`;

    $('#rfStatus').onchange = (e) => { paneRefunds.status = e.target.value; paneRefunds.keyword = kw; refresh(); };
    const doSearch = () => { paneRefunds.keyword = $('#rfKw').value.trim(); refresh(); };
    $('#rfSearch').onclick = doSearch;
    $('#rfKw').onkeydown = (e) => { if (e.key === 'Enter') doSearch(); };

    body().onclick = async (e) => {
      const ok = e.target.closest('[data-ok]');
      const no = e.target.closest('[data-no]');
      const vw = e.target.closest('[data-view]');
      const btn = ok || no || vw;
      if (!btn) return;
      const rid = ok ? ok.dataset.ok : no ? no.dataset.no : vw.dataset.view;
      const r = list.find((x) => x.id == rid);
      if (!r) return;
      if (ok) {
        if (!await confirmBox('同意退货',
          `将退还 <b>¥${money(r.amount)}</b>，返还 ${r.quantity} 件「${esc(r.product_name)}」的库存并回滚销量。` +
          `该订单其余商品不受影响，全部退完后订单才会关闭。`, { okText: '确认退款' })) return;
        try {
          const res = await apiPost('/api/admin/refunds/' + r.id, { action: 'approve' });
          toast(res.order_closed ? '退款已处理，订单已关闭' : '退款已处理（部分退货）', 'ok');
          refresh();
        } catch (err) { toast(err.message, 'err'); }
      }
      if (no) {
        if (!await confirmBox('拒绝退货',
          `退货单 <b>${esc(r.refund_no)}</b> 将被标记为「退款失败」，订单与库存保持原状。`,
          { okText: '确认拒绝', danger: true })) return;
        try { await apiPost('/api/admin/refunds/' + r.id, { action: 'reject' }); toast('已拒绝退货申请', 'ok'); refresh(); }
        catch (err) { toast(err.message, 'err'); }
      }
      if (vw) refundDetail(r);
    };
  }

  function refundDetail(r) {
    const pairs = [
      ['退货单号', r.refund_no], ['订单号', r.order_no], ['订单状态', r.order_status_text],
      ['买家', (r.nickname || '') + ' @' + r.username],
      ['退货商品', r.product_name + ' · ' + (r.size || '均码')],
      ['退货数量', r.quantity + ' 件'], ['退款金额', '¥' + money(r.amount)],
      ['退货原因', r.reason || '—'], ['申请时间', fmtDate(r.applied_at)],
      ['审核结果', r.status_text], ['审核时间', fmtDate(r.audited_at)], ['审核备注', r.audit_note || '—'],
    ];
    modal({
      title: '退货单 · ' + r.refund_no, wide: true,
      body: `<div class="tbl-wrap"><table class="tbl"><tbody>
        ${pairs.map(([k, v]) => `<tr><td style="width:110px;color:var(--muted)">${k}</td><td>${esc(v)}</td></tr>`).join('')}
        </tbody></table></div>`,
      footer: '<button class="btn" data-close>关闭</button>',
    }).el.querySelector('[data-close]').onclick = (ev) => ev.target.closest('.modal-mask').remove();
  }

  /* ======================================================================
     6. 用户管理
     ====================================================================== */
  const ustate = { keyword: '', status: '' };
  async function paneUsers() {
    const list = await apiGet('/api/admin/users?' + qs(ustate));
    body().innerHTML = `
      <div class="card-block"><div class="hd">
        <div class="tool">
          <input class="input" id="uKw" placeholder="搜索用户名 / 昵称 / 手机号 / 邮箱" value="${esc(ustate.keyword)}">
          <select class="select" id="uStatus">
            <option value="">全部状态</option>
            <option value="active" ${ustate.status === 'active' ? 'selected' : ''}>正常</option>
            <option value="banned" ${ustate.status === 'banned' ? 'selected' : ''}>已封禁</option>
          </select>
          <button class="btn" id="uSearch">查询</button>
        </div>
        <button class="btn btn-primary" id="uNew">+ 添加用户</button>
      </div>
      <div class="bd np"><div class="tbl-wrap"><table class="tbl">
        <thead><tr><th>用户</th><th>联系方式</th><th>收货地址</th><th>订单 / 消费</th><th>评价</th><th>状态</th><th style="width:250px">操作</th></tr></thead>
        <tbody>${list.map((u) => `<tr>
          <td><div style="display:flex;gap:11px;align-items:center">
            <img class="thumb" src="${u.avatar}" style="border-radius:999px" alt="">
            <div><div class="nm">${esc(u.nickname || u.username)}</div>
              <div style="font-size:11.5px;color:var(--muted)">@${esc(u.username)} · ${u.role === 'admin' ? '管理员' : '会员'} · ${fmtDate(u.created_at).slice(0, 10)}</div></div></div></td>
          <td style="font-size:12.5px">${esc(u.phone || '—')}<br><span style="color:var(--muted)">${esc(u.email || '')}</span></td>
          <td style="font-size:12px;color:var(--muted);max-width:190px">${esc(u.address || '—')}</td>
          <td>${u.order_count} 单<div style="font-size:11.5px;color:var(--muted)">¥${money(u.total_spent)}</div></td>
          <td>${u.review_count}</td>
          <td>${u.status === 'banned'
        ? `<span class="tag tag-danger">已封禁</span><div style="font-size:11px;color:var(--muted);max-width:130px">${esc(u.ban_reason || '')}</div>`
        : '<span class="tag tag-ok">正常</span>'}</td>
          <td><div class="acts">
            ${u.status === 'banned'
        ? `<button class="btn btn-sm btn-gold" data-unban="${u.id}">解封</button>`
        : `<button class="btn btn-sm btn-danger" data-ban="${u.id}">封禁</button>`}
            <button class="btn btn-sm" data-edit="${u.id}">编辑</button>
            <button class="btn btn-sm btn-ghost" data-pwd="${u.id}">重置密码</button>
            <button class="btn btn-sm btn-ghost" data-del="${u.id}">删除</button>
          </div></td></tr>`).join('')}</tbody></table></div></div>
      </div>
      <div style="font-size:12.5px;color:var(--muted);margin-top:-8px">
        封禁与删除均为软处理：用户无法登录，但其历史订单、评价与资金记录全部保留在数据库中。</div>`;

    const collect = () => { ustate.keyword = $('#uKw').value.trim(); ustate.status = $('#uStatus').value; paneUsers(); };
    $('#uSearch').onclick = collect;
    $('#uStatus').onchange = collect;
    $('#uKw').addEventListener('keydown', (e) => { if (e.key === 'Enter') collect(); });
    $('#uNew').onclick = () => userForm(null);

    body().addEventListener('click', async (e) => {
      const ban = e.target.closest('[data-ban]');
      const unban = e.target.closest('[data-unban]');
      const ed = e.target.closest('[data-edit]');
      const pw = e.target.closest('[data-pwd]');
      const dl = e.target.closest('[data-del]');

      if (ban || unban) {
        const u = list.find((x) => x.id == (ban || unban).dataset[ban ? 'ban' : 'unban']);
        if (ban) {
          const reason = await promptBan(u);
          if (reason === null) return;
          try { await apiPut('/api/admin/users/' + u.id, { status: 'banned', ban_reason: reason || '违反平台规定' }); toast('用户已封禁', 'ok'); refresh(); }
          catch (err) { toast(err.message, 'err'); }
        } else {
          try { await apiPut('/api/admin/users/' + u.id, { status: 'active' }); toast('用户已解封', 'ok'); refresh(); }
          catch (err) { toast(err.message, 'err'); }
        }
      }
      if (ed) userForm(list.find((x) => x.id == ed.dataset.edit));
      if (pw) {
        const u = list.find((x) => x.id == pw.dataset.pwd);
        const m = modal({
          title: '重置密码 · ' + (u.nickname || u.username),
          body: `<div class="field"><label>新密码（至少 6 位）</label><input class="input" id="np" type="password"></div>`,
          footer: '<button class="btn" data-c>取消</button><button class="btn btn-primary" data-s>重置</button>',
        });
        $('[data-c]', m.el).onclick = m.close;
        $('[data-s]', m.el).onclick = async () => {
          try { await apiPut('/api/admin/users/' + u.id, { password: $('#np', m.el).value }); m.close(); toast('密码已重置', 'ok'); }
          catch (err) { toast(err.message, 'err'); }
        };
      }
      if (dl) {
        const u = list.find((x) => x.id == dl.dataset.del);
        if (!await confirmBox('删除用户', `确定停用账号 <b>${esc(u.username)}</b> 吗？<br><span style="color:var(--muted);font-size:12.5px">该操作不会从数据库物理删除用户，仅将其标记为已封禁，历史数据完整保留。</span>`, { okText: '停用账号', danger: true })) return;
        try { const r = await apiDel('/api/admin/users/' + u.id); toast(r.msg || '用户已停用', 'ok'); refresh(); }
        catch (err) { toast(err.message, 'err'); }
      }
    });
  }

  function promptBan(u) {
    return new Promise((resolve) => {
      const m = modal({
        title: '封禁用户 · ' + (u.nickname || u.username),
        body: `<div class="field"><label>封禁原因（会展示给该用户）</label>
            <input class="input" id="bReason" value="发布违规内容" placeholder="如：多次发布广告评论"></div>
          <div style="font-size:12.5px;color:var(--muted);line-height:1.85">封禁后该用户无法登录，但账号数据与历史订单、评价不会删除。</div>`,
        footer: '<button class="btn" data-c>取消</button><button class="btn btn-danger" data-s>确认封禁</button>',
      });
      $('[data-c]', m.el).onclick = () => { m.close(); resolve(null); };
      $('[data-s]', m.el).onclick = () => { const v = $('#bReason', m.el).value.trim(); m.close(); resolve(v); };
    });
  }

  function userForm(u) {
    const isNew = !u;
    const m = modal({
      title: isNew ? '添加用户' : '编辑用户 · ' + u.username,
      body: `<div class="form-grid">
        <div class="field"><label>用户名 *</label><input class="input" id="uName" value="${u ? esc(u.username) : ''}" ${u ? 'disabled' : ''}></div>
        <div class="field"><label>昵称</label><input class="input" id="uNick" value="${u ? esc(u.nickname || '') : ''}"></div>
        ${isNew ? `<div class="field"><label>初始密码 *（至少 6 位）</label><input class="input" id="uPwd" type="password"></div>
          <div class="field"><label>角色</label><select class="select" id="uRole">
            <option value="user">普通会员</option><option value="admin">管理员</option></select></div>`
          : '<div class="field"><label>&nbsp;</label><div style="font-size:12.5px;color:var(--muted);padding-top:11px">如需修改密码请使用「重置密码」</div></div><div class="field"><label>角色</label><input class="input" value="' + (u.role === 'admin' ? '管理员' : '普通会员') + '" disabled></div>'}
        <div class="field"><label>手机号</label><input class="input" id="uPhone" value="${u ? esc(u.phone || '') : ''}"></div>
        <div class="field"><label>邮箱</label><input class="input" id="uEmail" value="${u ? esc(u.email || '') : ''}"></div>
        <div class="field full"><label>收货地址</label><input class="input" id="uAddr" value="${u ? esc(u.address || '') : ''}"></div>
      </div>`,
      footer: `<button class="btn" data-c>取消</button><button class="btn btn-primary" data-s>${isNew ? '创建' : '保存'}</button>`,
    });
    $('[data-c]', m.el).onclick = m.close;
    $('[data-s]', m.el).onclick = async () => {
      try {
        if (isNew) {
          await apiPost('/api/admin/users', {
            username: $('#uName', m.el).value.trim(), nickname: $('#uNick', m.el).value.trim(),
            password: $('#uPwd', m.el).value, role: $('#uRole', m.el).value,
            phone: $('#uPhone', m.el).value.trim(), email: $('#uEmail', m.el).value.trim(),
            address: $('#uAddr', m.el).value.trim(),
          });
        } else {
          await apiPut('/api/admin/users/' + u.id, {
            nickname: $('#uNick', m.el).value.trim(), phone: $('#uPhone', m.el).value.trim(),
            email: $('#uEmail', m.el).value.trim(), address: $('#uAddr', m.el).value.trim(),
          });
        }
        m.close(); toast('已保存', 'ok'); refresh();
      } catch (err) { toast(err.message, 'err'); }
    };
  }

  /* ======================================================================
     7. 评价管理
     ====================================================================== */
  const rstate = { status: '', keyword: '' };
  async function paneReviews() {
    const list = await apiGet('/api/admin/reviews?' + qs(rstate));
    body().innerHTML = `
      <div class="card-block"><div class="hd">
        <div class="tool">
          <input class="input" id="rKw" placeholder="搜索评价内容 / 用户 / 商品" value="${esc(rstate.keyword)}">
          <select class="select" id="rStatus">
            <option value="">全部评价</option>
            <option value="visible" ${rstate.status === 'visible' ? 'selected' : ''}>正常展示</option>
            <option value="hidden" ${rstate.status === 'hidden' ? 'selected' : ''}>已隐藏</option>
          </select>
          <button class="btn" id="rSearch">查询</button>
        </div>
        <span style="font-size:12.5px;color:var(--muted)">共 ${list.length} 条</span>
      </div>
      <div class="bd np"><div class="tbl-wrap"><table class="tbl">
        <thead><tr><th>用户</th><th>商品</th><th>评分</th><th>评价内容</th><th>时间</th><th>状态</th><th style="width:170px">操作</th></tr></thead>
        <tbody>${list.map((r) => `<tr>
          <td><div style="display:flex;gap:9px;align-items:center">
            <img class="thumb" src="${r.avatar}" style="width:32px;height:32px;border-radius:999px" alt="">
            <div><div class="nm">${esc(r.nickname || r.username)}</div>
              <div style="font-size:11px;color:var(--muted)">@${esc(r.username)}</div></div></div></td>
          <td style="font-size:12.5px;max-width:200px">${esc(r.product_name)}</td>
          <td><span style="color:var(--gold)">${stars(r.rating)}</span></td>
          <td style="font-size:12.5px;max-width:330px">${esc(r.content)}</td>
          <td style="color:var(--muted);font-size:12px">${fmtDate(r.created_at)}</td>
          <td>${r.status === 'visible' ? '<span class="tag tag-ok">展示中</span>' : '<span class="tag tag-danger">已隐藏</span>'}</td>
          <td><div class="acts">
            ${r.status === 'visible'
        ? `<button class="btn btn-sm btn-danger" data-hide="${r.id}">隐藏</button>`
        : `<button class="btn btn-sm btn-gold" data-show="${r.id}">恢复</button>`}
            <button class="btn btn-sm btn-ghost" data-del="${r.id}">彻底删除</button>
          </div></td></tr>`).join('')}</tbody></table></div></div>
      </div>
      <div style="font-size:12.5px;color:var(--muted);margin-top:-8px">
        隐藏后该评价不再出现在前台商品页，但记录保留；「彻底删除」会从数据库移除且不可恢复。</div>`;

    const collect = () => { rstate.keyword = $('#rKw').value.trim(); rstate.status = $('#rStatus').value; paneReviews(); };
    $('#rSearch').onclick = collect;
    $('#rStatus').onchange = collect;
    $('#rKw').addEventListener('keydown', (e) => { if (e.key === 'Enter') collect(); });

    body().addEventListener('click', async (e) => {
      const hd = e.target.closest('[data-hide]');
      const sh = e.target.closest('[data-show]');
      const dl = e.target.closest('[data-del]');
      try {
        if (hd) { await apiPut('/api/admin/reviews/' + hd.dataset.hide, { status: 'hidden' }); toast('评价已隐藏', 'ok'); refresh(); }
        if (sh) { await apiPut('/api/admin/reviews/' + sh.dataset.show, { status: 'visible' }); toast('评价已恢复展示', 'ok'); refresh(); }
        if (dl) {
          if (!await confirmBox('彻底删除评价', '该评价将从数据库中永久删除，无法恢复。', { okText: '永久删除', danger: true })) return;
          await apiDel('/api/admin/reviews/' + dl.dataset.del, { hard: true });
          toast('评价已删除', 'ok'); refresh();
        }
      } catch (err) { toast(err.message, 'err'); }
    });
  }

  /* ======================================================================
     8. 新闻管理
     ====================================================================== */
  async function paneNews() {
    const list = await apiGet('/api/admin/news');
    body().innerHTML = `
      <div class="card-block"><div class="hd">
        <h3>新闻资讯（${list.length}）</h3>
        <button class="btn btn-primary" id="nNew">+ 发布新闻</button>
      </div>
      <div class="bd np"><div class="tbl-wrap"><table class="tbl">
        <thead><tr><th>封面</th><th>标题</th><th>标签</th><th>作者</th><th>阅读</th><th>状态</th><th>发布时间</th><th style="width:170px">操作</th></tr></thead>
        <tbody>${list.map((n) => `<tr>
          <td><img class="thumb" src="${n.cover}" alt="" style="width:76px;height:46px"></td>
          <td><div class="nm" style="max-width:300px">${esc(n.title)}</div>
            <div style="font-size:11.5px;color:var(--muted);max-width:300px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(n.summary)}</div></td>
          <td><span class="tag tag-gold">${esc(n.tag)}</span></td>
          <td style="font-size:12.5px">${esc(n.author)}</td>
          <td>${n.views}</td>
          <td>${n.status === 'published' ? '<span class="tag tag-ok">已发布</span>' : '<span class="tag tag-warn">草稿</span>'}</td>
          <td style="color:var(--muted);font-size:12px">${fmtDate(n.created_at)}</td>
          <td><div class="acts">
            <button class="btn btn-sm" data-edit="${n.id}">编辑</button>
            <a class="btn btn-sm btn-ghost" href="/article.html?id=${n.id}" target="_blank">预览</a>
            <button class="btn btn-sm btn-danger" data-del="${n.id}">删除</button>
          </div></td></tr>`).join('')}</tbody></table></div></div>
      </div>`;

    $('#nNew').onclick = () => newsForm(null);
    body().addEventListener('click', async (e) => {
      const ed = e.target.closest('[data-edit]');
      const dl = e.target.closest('[data-del]');
      if (ed) newsForm(list.find((x) => x.id == ed.dataset.edit));
      if (dl) {
        const n = list.find((x) => x.id == dl.dataset.del);
        if (!await confirmBox('删除新闻', `确定删除《${esc(n.title)}》吗？`, { okText: '删除', danger: true })) return;
        try { await apiDel('/api/admin/news/' + n.id); toast('已删除', 'ok'); refresh(); }
        catch (err) { toast(err.message, 'err'); }
      }
    });
  }

  function newsForm(n) {
    const isNew = !n;
    const m = modal({
      wide: true, title: isNew ? '发布新闻' : '编辑新闻',
      body: `<div class="field"><label>标题 *</label><input class="input" id="nTitle" value="${n ? esc(n.title) : ''}"></div>
        <div class="form-grid">
          <div class="field"><label>标签</label><input class="input" id="nTag" value="${n ? esc(n.tag) : '行业动态'}" placeholder="行业趋势 / 保养课堂 / 商城活动…"></div>
          <div class="field"><label>作者</label><input class="input" id="nAuthor" value="${n ? esc(n.author) : '商城编辑部'}"></div>
          <div class="field"><label>发布状态</label><select class="select" id="nStatus">
            <option value="published" ${!n || n.status === 'published' ? 'selected' : ''}>立即发布</option>
            <option value="draft" ${n && n.status === 'draft' ? 'selected' : ''}>存为草稿</option></select></div>
          <div class="field"><label>封面色调（0-359）</label><input class="input" id="nHue" type="number" min="0" max="359" value="${n ? n.hue : 20}"></div>
        </div>
        <div class="field"><label>摘要</label><textarea class="textarea" id="nSummary" rows="2">${n ? esc(n.summary) : ''}</textarea></div>
        <div class="field"><label>正文（空行分段，支持 **加粗**）</label>
          <textarea class="textarea" id="nContent" rows="10">${n ? esc(n.content) : ''}</textarea></div>`,
      footer: `<button class="btn" data-c>取消</button><button class="btn btn-primary" data-s>${isNew ? '发布' : '保存'}</button>`,
    });
    $('[data-c]', m.el).onclick = m.close;
    $('[data-s]', m.el).onclick = async () => {
      const payload = {
        title: $('#nTitle', m.el).value.trim(), tag: $('#nTag', m.el).value.trim(),
        author: $('#nAuthor', m.el).value.trim(), status: $('#nStatus', m.el).value,
        hue: $('#nHue', m.el).value, summary: $('#nSummary', m.el).value.trim(),
        content: $('#nContent', m.el).value.trim(),
      };
      if (!payload.title) return toast('请填写新闻标题', 'err');
      try {
        if (isNew) await apiPost('/api/admin/news', payload);
        else await apiPut('/api/admin/news/' + n.id, payload);
        m.close(); toast('已保存', 'ok'); refresh();
      } catch (err) { toast(err.message, 'err'); }
    };
  }

  /* ======================================================================
     9. 备份与还原
     ====================================================================== */
  async function paneBackup() {
    const list = await apiGet('/api/admin/backups');
    body().innerHTML = `
      <div class="kpis" style="grid-template-columns:repeat(3,1fr)">
        ${kpi('数据库备份数', list.length, '建议每日至少备份一次')}
        ${kpi('最近备份', list[0] ? fmtDate(list[0].created_at) : '—', list[0] ? list[0].filename : '暂无备份记录')}
        ${kpi('备份占用', list.reduce((s, x) => s + x.size_kb, 0).toFixed(1) + ' KB', '存储在 data/backups 目录')}
      </div>
      <div class="card-block"><div class="hd">
        <h3>备份记录</h3>
        <button class="btn btn-primary" id="bkNew">立即备份</button>
      </div>
      <div class="bd np">${list.length ? `<div class="tbl-wrap"><table class="tbl">
        <thead><tr><th>文件名</th><th>大小</th><th>备注</th><th>创建时间</th><th style="width:190px">操作</th></tr></thead>
        <tbody>${list.map((b) => `<tr>
          <td class="mono">${esc(b.filename)}</td><td>${b.size_kb} KB</td>
          <td style="font-size:12.5px">${esc(b.note)}</td>
          <td style="color:var(--muted)">${fmtDate(b.created_at)}</td>
          <td><div class="acts">
            <button class="btn btn-sm btn-gold" data-rs="${b.id}">还原到此版本</button>
            <button class="btn btn-sm btn-danger" data-del="${b.id}">删除</button>
          </div></td></tr>`).join('')}</tbody></table></div>`
        : '<div class="empty">还没有备份记录，点击右上角「立即备份」创建第一份备份</div>'}</div></div>

      <div class="card-block"><div class="hd"><h3>安全机制说明</h3></div>
      <div class="bd" style="font-size:13px;line-height:2;color:var(--ink-2)">
        <p style="margin:0 0 10px">· <b>整库快照</b>：备份会完整复制 SQLite 数据库文件（含商品、订单、用户、评价、新闻全部数据），存于服务端 <span class="mono">data/backups/</span> 目录并登记元信息。</p>
        <p style="margin:0 0 10px">· <b>一键还原</b>：还原操作会用所选备份覆盖当前数据库文件，还原完成后所有前台/后台数据立即回到该时间点。</p>
        <p style="margin:0 0 10px">· <b>账号安全</b>：用户密码使用 PBKDF2-SHA256 加盐哈希存储，任何接口都不会返回密码原文。</p>
        <p style="margin:0 0 10px">· <b>权限隔离</b>：所有 <span class="mono">/api/admin/*</span> 接口均校验管理员会话，普通用户访问返回 403。</p>
        <p style="margin:0 0 10px">· <b>数据完整性</b>：订单与商品使用外键约束；已有订单的商品不会被物理删除，只会下架；用户删除为软删除。</p>
        <p style="margin:0">· <b>事务与并发</b>：下单、支付、退款、备份等写操作在单事务内完成，库存扣减带余额校验，避免超卖。</p>
      </div></div>`;

    $('#bkNew').onclick = async (e) => {
      e.currentTarget.disabled = true;
      try { const r = await apiPost('/api/admin/backups', { note: '管理员手动备份' }); toast('备份完成：' + r.filename, 'ok'); refresh(); }
      catch (err) { toast(err.message, 'err'); e.currentTarget.disabled = false; }
    };
    body().addEventListener('click', async (e) => {
      const rs = e.target.closest('[data-rs]');
      const dl = e.target.closest('[data-del]');
      if (rs) {
        const b = list.find((x) => x.id == rs.dataset.rs);
        if (!await confirmBox('还原数据库', `将使用备份 <b>${esc(b.filename)}</b>（${fmtDate(b.created_at)}）覆盖当前数据库。<br>
          <span style="color:var(--danger);font-size:12.5px">当前数据将被该时间点的快照替换，此操作不可撤销。建议先为当前状态做一次备份。</span>`,
          { okText: '确认还原', danger: true })) return;
        try { const r = await apiPost('/api/admin/backups/' + b.id + '/restore'); toast(r.msg, 'ok'); refresh(); }
        catch (err) { toast(err.message, 'err'); }
      }
      if (dl) {
        const b = list.find((x) => x.id == dl.dataset.del);
        if (!await confirmBox('删除备份', `确定删除备份 <b>${esc(b.filename)}</b> 吗？`, { okText: '删除', danger: true })) return;
        try { await apiDel('/api/admin/backups/' + b.id); toast('备份已删除', 'ok'); refresh(); }
        catch (err) { toast(err.message, 'err'); }
      }
    });
  }

  const PANES = {
    dash: paneDash, products: paneProducts, categories: paneCategories, orders: paneOrders,
    refunds: paneRefunds, users: paneUsers, reviews: paneReviews, news: paneNews, backup: paneBackup,
  };
})();
