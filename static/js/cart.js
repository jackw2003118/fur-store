/* 购物车 */
(async function () {
  await initPage({ active: '' });

  if (!await Auth.requireLogin()) return;

  const sel = new Set();   // 选中的购物车条目 id
  let inited = false;      // 仅首次加载时默认全选，之后尊重用户的手动选择

  async function load() {
    let d;
    try { d = await apiGet('/api/cart'); }
    catch (e) { $('#cartBox').innerHTML = `<div class="empty"><div class="big">${esc(e.message)}</div></div>`; return; }

    if (!d.items.length) {
      $('#cartBox').innerHTML = `<div class="empty">
          <div class="big">购物车还是空的</div>
          <div>去挑一件心仪的皮草吧，从围巾帽子到整貂大衣都有</div>
          <div style="margin-top:20px;display:flex;gap:10px;justify-content:center">
            <a class="btn btn-primary" href="/products.html">去逛逛</a>
            <a class="btn" href="/ranking.html">看看排行榜</a>
          </div></div>`;
      return;
    }

    const usable = d.items.filter((i) => i.status === 'on' && i.stock > 0);
    if (!inited) { inited = true; usable.forEach((i) => sel.add(i.id)); }
    // 清理已不存在或不可购买的选中项
    const alive = new Set(d.items.map((i) => i.id));
    [...sel].forEach((id) => {
      const it = d.items.find((x) => x.id === id);
      if (!alive.has(id) || !it || it.status !== 'on' || it.stock <= 0) sel.delete(id);
    });

    const rows = d.items.map((i) => {
      const bad = i.status !== 'on' || i.stock <= 0;
      const over = i.quantity > i.stock && i.stock > 0;
      return `<div class="cart-row" data-id="${i.id}">
        <input type="checkbox" class="ck" data-ck ${sel.has(i.id) && !bad ? 'checked' : ''} ${bad ? 'disabled' : ''}>
        <a href="/detail.html?id=${i.product_id}"><img class="thumb" src="${i.image}" alt=""></a>
        <div>
          <a class="nm" href="/detail.html?id=${i.product_id}">${esc(i.name)}</a>
          <div class="sz">尺码：${esc(i.size || '均码')} · 库存 ${i.stock} 件
            ${i.status !== 'on' ? '<span class="tag tag-danger" style="margin-left:6px">已下架</span>' : ''}
            ${i.stock <= 0 ? '<span class="tag tag-warn" style="margin-left:6px">暂时缺货</span>' : ''}
            ${over ? '<span class="tag tag-warn" style="margin-left:6px">超出库存</span>' : ''}</div>
          <div style="margin-top:9px;font-size:13px;color:var(--muted)">单价 <span class="price" style="font-size:14px">¥${money(i.price)}</span></div>
        </div>
        <div class="qty">
          <button data-act="minus">−</button>
          <input data-qty value="${i.quantity}" readonly>
          <button data-act="plus">+</button>
        </div>
        <div class="sum">¥${money(i.subtotal)}</div>
        <div style="text-align:right"><button class="btn btn-sm btn-danger" data-del>删除</button></div>
      </div>`;
    }).join('');

    const chosen = d.items.filter((i) => sel.has(i.id) && i.status === 'on');
    const total = chosen.reduce((s, i) => s + i.subtotal, 0);

    $('#cartBox').innerHTML = `<div class="cart-layout">
      <div>
        <div class="panel" style="display:flex;align-items:center;justify-content:space-between;padding:13px 18px;margin-bottom:14px">
          <label style="display:flex;align-items:center;gap:9px;cursor:pointer;font-size:13.5px">
            <input type="checkbox" class="ck" id="ckAll" ${usable.length && sel.size === usable.length ? 'checked' : ''}> 全选
          </label>
          <button class="btn btn-sm btn-ghost" id="btnClear">清空购物车</button>
        </div>
        ${rows}
      </div>
      <div class="summary-card">
        <h3>订单结算</h3>
        <div class="ln"><span>已选商品</span><b>${chosen.length} 种 / ${chosen.reduce((s, i) => s + i.quantity, 0)} 件</b></div>
        <div class="ln"><span>商品总额</span><b>¥${money(total)}</b></div>
        <div class="ln"><span>运费</span><b style="color:var(--ok)">免运费</b></div>
        <div class="ln total"><span>应付金额</span><b>¥${money(total)}</b></div>
        <button class="btn btn-lg btn-primary btn-block" id="btnCheckout" style="margin-top:16px" ${chosen.length ? '' : 'disabled'}>去结算</button>
        <div style="font-size:11.5px;color:var(--muted);margin-top:12px;line-height:1.8">
          下单后商品库存将被锁定，未支付订单可随时取消并释放库存。</div>
      </div>
    </div>`;

    bind(d);
  }

  function bind(d) {
    const items = d.items;
    $$('[data-ck]').forEach((ck) => ck.onchange = () => {
      const id = Number(ck.closest('.cart-row').dataset.id);
      ck.checked ? sel.add(id) : sel.delete(id);
      load();
    });
    const all = $('#ckAll');
    if (all) all.onchange = () => { sel.clear(); if (all.checked) items.forEach((i) => { if (i.status === 'on' && i.stock > 0) sel.add(i.id); }); load(); };

    $$('.cart-row').forEach((row) => {
      const id = Number(row.dataset.id);
      const item = items.find((x) => x.id === id);
      $('[data-act=minus]', row).onclick = () => changeQty(id, item.quantity - 1);
      $('[data-act=plus]', row).onclick = () => changeQty(id, item.quantity + 1);
      $('[data-del]', row).onclick = async () => {
        if (!await confirmBox('删除商品', `确定要从购物车中移除「${esc(item.name)}」吗？`, { okText: '删除', danger: true })) return;
        await apiDel('/api/cart/' + id);
        sel.delete(id);
        toast('已移除', 'ok');
        refreshCartCount();
        load();
      };
    });

    const clr = $('#btnClear');
    if (clr) clr.onclick = async () => {
      if (!await confirmBox('清空购物车', '将移除购物车中的全部商品，此操作不可撤销。', { okText: '确认清空', danger: true })) return;
      await apiPost('/api/cart/clear');
      sel.clear();
      toast('购物车已清空', 'ok');
      refreshCartCount();
      load();
    };

    const ck = $('#btnCheckout');
    if (ck) ck.onclick = async () => {
      const chosen = items.filter((i) => sel.has(i.id) && i.status === 'on');
      if (!chosen.length) return toast('请先选择要结算的商品', 'err');
      openCheckout(chosen.map((i) => ({
        product_id: i.product_id, quantity: i.quantity, size: i.size,
        name: i.name, price: i.price, image: i.image, cart_id: i.id,
      })), true);
    };
  }

  async function changeQty(id, n) {
    try { await apiPut('/api/cart/' + id, { quantity: n }); refreshCartCount(); load(); }
    catch (e) { toast(e.message, 'err'); }
  }

  await load();
})();

/* 结算弹窗（购物车版：下单后清空对应条目） */
async function openCheckout(items, fromCart) {
  const u = Auth.user || {};
  const total = items.reduce((s, i) => s + i.price * i.quantity, 0);
  const addrBox = await initCheckoutAddresses();
  const m = modal({
    wide: true,
    title: '确认订单',
    body: `
      <div style="display:flex;flex-direction:column;gap:12px;margin-bottom:20px;max-height:230px;overflow:auto">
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
        <div class="field full"><label>订单备注</label><input class="input" id="ckRemark" placeholder="选填"></div>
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
    const btn = e.currentTarget; btn.disabled = true;
    try {
      const payload = {
        receiver: $('#ckRecv', m.el).value.trim(),
        phone: $('#ckPhone', m.el).value.trim(),
        address: $('#ckAddr', m.el).value.trim(),
        remark: $('#ckRemark', m.el).value.trim(),
      };
      Object.assign(payload, addrBox.payload(m));
      if (fromCart) payload.cart_ids = items.map((i) => i.cart_id);
      else payload.items = items.map((i) => ({ product_id: i.product_id, quantity: i.quantity, size: i.size }));
      const d = await apiPost('/api/orders', payload);
      await apiPost('/api/orders/' + d.id + '/pay');
      m.close();
      toast('支付成功', 'ok');
      setTimeout(() => location.href = '/orders.html', 700);
    } catch (err) { toast(err.message, 'err'); btn.disabled = false; }
  };
}
