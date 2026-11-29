/* 商品详情 */
(async function () {
  await initPage({ active: 'products' });
  const id = param('id');
  if (!id) { location.href = '/products.html'; return; }

  let p;
  try { p = await apiGet('/api/products/' + id); }
  catch (e) {
    $('#detailBox').innerHTML = `<div class="empty"><div class="big">商品不存在或已下架</div>
      <div><a class="btn btn-primary" href="/products.html">返回商品列表</a></div></div>`;
    return;
  }

  document.title = p.name + ' · 裘韵皮草 FurMall';
  $('#crumb').innerHTML = `<a href="/">首页</a><span>/</span><a href="/products.html">全部商品</a>
     <span>/</span><a href="/products.html?category_id=${p.category_id}">${esc(p.category_name || '')}</a><span>/</span>${esc(p.name)}`;

  const sizes = (p.size_range || '均码').split('/').map((s) => s.trim()).filter(Boolean);
  let size = sizes[0] || '';
  let qty = 1;
  const soldOut = p.stock <= 0;
  const off = p.status !== 'on';

  $('#detailBox').innerHTML = `
  <div class="detail">
    <div class="gallery">
      <div class="main"><img id="mainImg" src="${p.image}" alt="${esc(p.name)}"></div>
      <div class="thumbs" id="thumbs">
        ${(p.images || [p.image]).map((src, i) => `<img src="${src}" class="${i === 0 ? 'on' : ''}" data-src="${src}">`).join('')}
      </div>
    </div>
    <div class="buy">
      <div style="display:flex;gap:8px;margin-bottom:12px">
        <span class="tag tag-plum">${esc(p.category_name || '')}</span>
        ${p.sales > 300 ? '<span class="tag tag-danger">热销榜单品</span>' : ''}
        ${p.stock <= 10 && p.stock > 0 ? '<span class="tag tag-warn">库存紧张</span>' : ''}
      </div>
      <h1>${esc(p.name)}</h1>
      <div class="sub">${esc(p.subtitle || '')}</div>
      <div style="margin-top:12px;display:flex;align-items:center;gap:14px;font-size:13px;color:var(--muted)">
        <span class="stars" style="color:var(--gold)">${stars(p.rating || 5)}</span>
        <span>${p.rating || 5} 分 · ${p.review_count || 0} 条评价</span>
        <span>已售 ${p.sales || 0} 件</span>
      </div>

      <div class="price-box">
        <div class="row1">
          <span class="now"><span class="sym">¥</span>${money(p.price)}</span>
          ${p.origin_price > p.price ? `<span class="price-old" style="font-size:14px">¥${money(p.origin_price)}</span>` : ''}
          ${p.origin_price > p.price ? `<span class="tag tag-danger">省 ¥${money(p.origin_price - p.price)}</span>` : ''}
        </div>
        <div class="row2">
          <span>库存 <b>${p.stock}</b> 件</span>
          <span>材质 <b>${esc((p.material || '').split(' + ')[0])}</b></span>
          <span>发货 <b>下单后 48 小时内</b></span>
        </div>
      </div>

      <div class="spec">
        <div class="k">颜色</div><div>${esc(p.color || '—')}</div>
        <div class="k">尺码</div><div class="sizes" id="sizeBox">
          ${sizes.map((s, i) => `<button class="${i === 0 ? 'on' : ''}" data-s="${esc(s)}">${esc(s)}</button>`).join('')}
        </div>
        <div class="k">数量</div><div>
          <div class="qty">
            <button id="qMinus">−</button><input id="qInput" value="1" readonly><button id="qPlus">+</button>
          </div>
          ${p.stock <= 10 ? `<span style="color:var(--warn);font-size:12px;margin-left:10px">仅剩 ${p.stock} 件</span>` : ''}
        </div>
      </div>

      <div class="buy-actions">
        <button class="btn btn-lg btn-gold" id="btnCart" ${soldOut || off ? 'disabled' : ''}>加入购物车</button>
        <button class="btn btn-lg btn-primary" id="btnBuy" ${soldOut || off ? 'disabled' : ''}>立即购买</button>
      </div>
      ${soldOut ? '<div style="margin-top:12px;color:var(--danger);font-size:13px">该商品暂时缺货，可先加入收藏或关注补货通知</div>' : ''}
      ${off ? '<div style="margin-top:12px;color:var(--danger);font-size:13px">该商品已下架</div>' : ''}

      <div class="assure"><span>正品保障</span><span>7 天无理由退换</span><span>全国联保干洗</span><span>顺丰包邮</span></div>
    </div>
  </div>`;

  /* 图片切换 */
  $('#thumbs').addEventListener('click', (e) => {
    const t = e.target.closest('img[data-src]');
    if (!t) return;
    $('#mainImg').src = t.dataset.src;
    $$('#thumbs img').forEach((x) => x.classList.remove('on'));
    t.classList.add('on');
  });
  /* 尺码 */
  $('#sizeBox').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-s]');
    if (!b) return;
    size = b.dataset.s;
    $$('#sizeBox button').forEach((x) => x.classList.remove('on'));
    b.classList.add('on');
  });
  /* 数量 */
  const setQ = (n) => { qty = Math.max(1, Math.min(p.stock || 1, n)); $('#qInput').value = qty; };
  $('#qMinus').onclick = () => setQ(qty - 1);
  $('#qPlus').onclick = () => setQ(qty + 1);

  const ensure = async () => {
    if (!await Auth.requireLogin()) return false;
    if (Auth.user.status === 'banned') { toast('该账号已被封禁，无法下单', 'err'); return false; }
    return true;
  };

  $('#btnCart').onclick = async () => {
    if (!await ensure()) return;
    try {
      await apiPost('/api/cart', { product_id: p.id, quantity: qty, size });
      toast('已加入购物车', 'ok');
      refreshCartCount();
    } catch (e) { toast(e.message, 'err'); }
  };

  $('#btnBuy').onclick = async () => {
    if (!await ensure()) return;
    openCheckout([{ product_id: p.id, quantity: qty, size, name: p.name, price: p.price, image: p.image }]);
  };

  /* ---------- 详情 / 参数 / 评价 ---------- */
  $('#tabDesc').innerHTML = (p.description || '暂无描述').split('\n').map((x) => `<p>${esc(x)}</p>`).join('');
  $('#specTable').innerHTML = [
    ['商品名称', p.name], ['商品分类', p.category_name || '—'], ['材质', p.material || '—'],
    ['颜色', p.color || '—'], ['可选尺码', p.size_range || '—'], ['当前库存', p.stock + ' 件'],
    ['累计销量', p.sales + ' 件'], ['综合评分', (p.rating || 5) + ' 分'],
    ['上架时间', fmtDate(p.created_at)],
  ].map(([k, v]) => `<tr><td style="width:130px;color:var(--muted)">${esc(k)}</td><td>${esc(v)}</td></tr>`).join('');

  $('#revCount').textContent = p.review_count ? `(${p.review_count})` : '(0)';
  $('#reviewList').innerHTML = (p.reviews || []).length ? p.reviews.map((r) => `
    <div class="review">
      <img class="av" src="${r.avatar}" alt="">
      <div style="flex:1">
        <div class="top"><b>${esc(r.nickname || r.username)}</b>
          <span class="stars">${stars(r.rating)}</span>
          <span style="font-size:11.5px;color:var(--muted)">${fmtDate(r.created_at)}</span></div>
        <div class="txt">${esc(r.content)}</div>
      </div>
    </div>`).join('') : '<div class="empty">还没有评价，购买并确认收货后可以发表第一条评价</div>';

  $('#tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-t]');
    if (!b) return;
    $$('#tabs button').forEach((x) => x.classList.remove('on'));
    b.classList.add('on');
    ['desc', 'spec', 'review'].forEach((t) => $('#tab' + t[0].toUpperCase() + t.slice(1)).classList.toggle('hide', t !== b.dataset.t));
  });

  /* ---------- 同类推荐 ---------- */
  $('#related').innerHTML = (p.related || []).map((x) => productCard({
    ...x, category_name: p.category_name, rating: 5, sales: 0, stock: 20,
  })).join('') || '<div class="empty" style="grid-column:1/-1">暂无同类商品</div>';
})();

/* ==========================================================================
   结算弹窗：填写收货信息 → 创建订单 → 支付
   ========================================================================== */
async function openCheckout(items) {
  const u = Auth.user || {};
  const total = items.reduce((s, i) => s + i.price * i.quantity, 0);
  const addrBox = await initCheckoutAddresses();
  const m = modal({
    wide: true,
    title: '确认订单',
    body: `
      <div style="display:flex;flex-direction:column;gap:12px;margin-bottom:20px">
        ${items.map((i) => `<div style="display:flex;gap:13px;align-items:center">
            <img src="${i.image}" style="width:64px;height:64px;border-radius:8px;object-fit:cover">
            <div style="flex:1;font-size:13.5px">${esc(i.name)}<div style="color:var(--muted);font-size:12px;margin-top:4px">尺码 ${esc(i.size || '均码')} · 数量 ${i.quantity}</div></div>
            <div class="price">¥${money(i.price * i.quantity)}</div>
          </div>`).join('')}
      </div>
      ${addrBox.html}
      <div class="form-grid">
        <div class="field"><label>收货人 *</label><input class="input" id="ckRecv" value="${esc(u.nickname || u.username || '')}"></div>
        <div class="field"><label>联系电话 *</label><input class="input" id="ckPhone" value="${esc(u.phone || '')}" placeholder="11 位手机号"></div>
        <div class="field full"><label>收货地址 *</label><input class="input" id="ckAddr" value="${esc(u.address || '')}" placeholder="省 / 市 / 区 + 详细地址"></div>
        <div class="field full"><label>订单备注</label><input class="input" id="ckRemark" placeholder="选填，如：工作日送达"></div>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:baseline;padding-top:14px;border-top:1px solid var(--line)">
        <span style="color:var(--muted);font-size:13px">应付金额</span>
        <b class="price" style="font-size:26px">¥${money(total)}</b>
      </div>`,
    footer: `<button class="btn" data-cancel>取消</button>
             <button class="btn btn-primary" data-submit>提交订单并支付</button>`,
  });

  $('[data-cancel]', m.el).onclick = m.close;
  addrBox.bind(m, u);
  $('[data-submit]', m.el).onclick = async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const payload = {
        items: items.map((i) => ({ product_id: i.product_id, quantity: i.quantity, size: i.size })),
        receiver: $('#ckRecv', m.el).value.trim(),
        phone: $('#ckPhone', m.el).value.trim(),
        address: $('#ckAddr', m.el).value.trim(),
        remark: $('#ckRemark', m.el).value.trim(),
      };
      Object.assign(payload, addrBox.payload(m));
      const d = await apiPost('/api/orders', payload);
      await apiPost('/api/orders/' + d.id + '/pay');
      m.close();
      modal({
        title: '支付成功',
        body: `<div style="text-align:center;padding:8px 0 4px">
            <div style="width:62px;height:62px;border-radius:999px;background:#eaf5ef;color:var(--ok);display:grid;place-items:center;margin:0 auto 16px;font-size:30px">✓</div>
            <div style="font-family:var(--serif);font-size:19px;margin-bottom:8px">订单已提交</div>
            <div style="color:var(--muted);font-size:13px">订单号 <span class="mono">${esc(d.order_no)}</span>，共 ¥${money(d.total_amount)}</div>
            <div style="color:var(--muted);font-size:12.5px;margin-top:10px">商家将在 48 小时内发货，可在「我的订单」中查看物流进度。</div>
          </div>`,
        footer: `<a class="btn" href="/products.html">继续购物</a><a class="btn btn-primary" href="/orders.html">查看我的订单</a>`,
      });
    } catch (err) {
      toast(err.message, 'err');
      btn.disabled = false;
    }
  };
}
