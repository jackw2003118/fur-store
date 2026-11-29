/* 我的订单 */
(async function () {
  await initPage({ active: '' });
  if (!await Auth.requireLogin()) return;

  let status = param('status', 'all');
  $$('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.s === status));

  const STATUS_TAG = {
    pending: 'tag-warn', paid: 'tag-info', shipped: 'tag-plum',
    received: 'tag-ok', closed: '',
  };
  const REFUND_TAG = { pending: 'tag-warn', approved: 'tag-ok', rejected: 'tag-danger', cancelled: '' };
  const REFUND_ST = { pending: '退款中', approved: '已退款', rejected: '退款失败', cancelled: '已撤回' };

  async function load() {
    const box = $('#list');
    box.innerHTML = '<div class="skeleton" style="height:320px"></div>';
    let list;
    try { list = await apiGet('/api/orders?status=' + status); }
    catch (e) { box.innerHTML = `<div class="empty"><div class="big">${esc(e.message)}</div></div>`; return; }

    if (!list.length) {
      box.innerHTML = `<div class="empty"><div class="big">暂无相关订单</div>
        <div>去挑一件皮草，下单后可在这里跟踪物流</div>
        <div style="margin-top:18px"><a class="btn btn-primary" href="/products.html">去购物</a></div></div>`;
      return;
    }

    box.innerHTML = list.map((o) => {
      const canReview = o.status === 'received' && o.items.some((i) => !i.reviewed) && o.refund_status !== 'approved';
      // 同一订单同时只允许一张待处理退货单；驳回后可以再次申请
      const canRefund = ['paid', 'shipped', 'received'].includes(o.status) && !o.pending_refund;
      return `<div class="order-card">
        <div class="head">
          <div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap">
            <span>订单号 <span class="no">${esc(o.order_no)}</span></span>
            <span>下单时间 ${fmtDate(o.created_at)}</span>
          </div>
          <div style="display:flex;gap:7px;align-items:center">
            ${o.refund_status ? `<span class="tag ${REFUND_TAG[o.refund_status] || ''}">${esc(o.refund_text)}</span>` : ''}
            <span class="tag ${STATUS_TAG[o.status] || ''}">${esc(o.status_text)}</span>
          </div>
        </div>
        ${o.items.map((i) => `<div class="item">
            <img src="${i.image}" alt="">
            <div class="nm"><a href="/detail.html?id=${i.product_id}">${esc(i.product_name)}</a>
              <div class="q">尺码 ${esc(i.size || '均码')} · 单价 ¥${money(i.price)} · 数量 ${i.quantity}
                ${i.reviewed ? '<span class="tag tag-ok" style="margin-left:6px">已评价</span>' : ''}
                ${i.refunded_qty ? `<span class="tag" style="margin-left:6px">已退 ${i.refunded_qty} 件</span>` : ''}
                ${canRefund && i.refundable > 0 ? `<span style="margin-left:6px;color:var(--gold)">可退 ${i.refundable} 件</span>` : ''}</div>
            </div>
            <div style="margin-left:auto;display:flex;flex-direction:column;align-items:flex-end;gap:8px">
              <div class="price" style="font-size:16px">¥${money(i.price * i.quantity)}</div>
              ${canRefund && i.refundable > 0 ? `<button class="btn btn-sm btn-ghost" data-refund-item="${o.id}:${i.id}">退这件</button>` : ''}
            </div>
          </div>`).join('')}
        ${o.refunds && o.refunds.length ? `<div style="padding:10px 18px;background:var(--gold-bg);font-size:12.5px;line-height:1.9;color:#8a6a34">
            ${o.refunds.map((r) => `<div>退货单 <span class="mono">${esc(r.refund_no)}</span> · ${r.quantity} 件 · ¥${money(r.amount)}
              · <b>${REFUND_ST[r.status] || r.status}</b> · ${fmtDate(r.applied_at)}</div>`).join('')}
          </div>` : ''}
        <div class="foot">
          <div class="tt" style="color:var(--muted);font-size:12.5px">
            收货：${esc(o.receiver)} ${esc(o.phone)}<br>${esc(o.address)}
            ${o.express_no ? `<br>运单号 <span class="mono">${esc(o.express_no)}</span>` : ''}
            ${o.refund_reason ? `<br>退款原因：${esc(o.refund_reason)}` : ''}
          </div>
          <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;justify-content:flex-end">
            <span class="tt">合计 <b>¥${money(o.total_amount)}</b></span>
            <span class="acts" style="display:flex;gap:8px;flex-wrap:wrap">
              ${o.status === 'pending' ? `<button class="btn btn-sm btn-primary" data-pay="${o.id}">立即支付</button>
                 <button class="btn btn-sm" data-cancel="${o.id}">取消订单</button>` : ''}
              ${o.status === 'shipped' ? `<button class="btn btn-sm btn-primary" data-receive="${o.id}">确认收货</button>` : ''}
              ${canRefund && o.items.some((i) => i.refundable > 0) ? `<button class="btn btn-sm" data-refund="${o.id}">申请退货</button>` : ''}
              ${canReview ? `<button class="btn btn-sm btn-gold" data-review="${o.id}">发表评价</button>` : ''}
              <button class="btn btn-sm btn-ghost" data-detail="${o.id}">订单详情</button>
            </span>
          </div>
        </div>
      </div>`;
    }).join('');

    /* --- 事件 --- */
    box.querySelectorAll('[data-pay]').forEach((b) => b.onclick = async () => {
      try { await apiPost('/api/orders/' + b.dataset.pay + '/pay'); toast('支付成功', 'ok'); load(); }
      catch (e) { toast(e.message, 'err'); }
    });
    box.querySelectorAll('[data-cancel]').forEach((b) => b.onclick = async () => {
      if (!await confirmBox('取消订单', '取消后商品库存将被释放，确定继续吗？', { okText: '取消订单', danger: true })) return;
      try { await apiPost('/api/orders/' + b.dataset.cancel + '/cancel'); toast('订单已取消', 'ok'); load(); }
      catch (e) { toast(e.message, 'err'); }
    });
    box.querySelectorAll('[data-receive]').forEach((b) => b.onclick = async () => {
      if (!await confirmBox('确认收货', '请确认已收到商品。确认后订单将完成，可对商品进行评价。', { okText: '确认收货' })) return;
      try { await apiPost('/api/orders/' + b.dataset.receive + '/receive'); toast('已确认收货', 'ok'); load(); }
      catch (e) { toast(e.message, 'err'); }
    });
    box.querySelectorAll('[data-refund]').forEach((b) => b.onclick = () => {
      const o = list.find((x) => x.id === Number(b.dataset.refund));
      refundDialog(o, null, load);
    });
    box.querySelectorAll('[data-refund-item]').forEach((b) => b.onclick = () => {
      const [oid, iid] = b.dataset.refundItem.split(':').map(Number);
      refundDialog(list.find((x) => x.id === oid), iid, load);
    });
    box.querySelectorAll('[data-review]').forEach((b) => b.onclick = async () => {
      const o = list.find((x) => x.id === Number(b.dataset.review));
      reviewDialog(o, load);
    });
    box.querySelectorAll('[data-detail]').forEach((b) => b.onclick = () => {
      const o = list.find((x) => x.id === Number(b.dataset.detail));
      modal({
        title: '订单详情 ' + o.order_no,
        wide: true,
        body: `<table class="tbl"><tbody>
          ${[['订单编号', o.order_no], ['订单状态', o.status_text + (o.refund_status ? ' · ' + o.refund_text : '')],
             ['下单时间', fmtDate(o.created_at)], ['支付时间', fmtDate(o.paid_at)],
             ['发货时间', fmtDate(o.shipped_at)], ['完成时间', fmtDate(o.finished_at)],
             ['运单号', o.express_no || '—'], ['收货人', o.receiver], ['联系电话', o.phone],
             ['收货地址', o.address], ['订单备注', o.remark || '—'], ['订单金额', '¥' + money(o.total_amount)]]
            .map(([k, v]) => `<tr><td style="width:110px;color:var(--muted)">${k}</td><td>${esc(v)}</td></tr>`).join('')}
        </tbody></table>
        ${o.refunds && o.refunds.length ? `<div style="margin-top:16px"><b style="font-size:13px">退货记录（${o.refunds.length} 笔）</b>
          <table class="tbl" style="margin-top:8px">
            <thead><tr><th>退货单号</th><th>数量</th><th>金额</th><th>状态</th><th>申请时间</th></tr></thead>
            <tbody>${o.refunds.map((r) => `<tr><td class="mono">${esc(r.refund_no)}</td><td>${r.quantity}</td>
              <td>¥${money(r.amount)}</td><td>${REFUND_ST[r.status] || r.status}</td>
              <td>${fmtDate(r.applied_at)}</td></tr>`).join('')}</tbody></table></div>` : ''}`,
        footer: '<button class="btn" data-close>关闭</button>',
      }).el.querySelector('[data-close]').onclick = (ev) => ev.target.closest('.modal-mask').remove();
    });
  }

  $('#tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-s]');
    if (!b) return;
    status = b.dataset.s;
    $$('#tabs button').forEach((x) => x.classList.toggle('on', x === b));
    load();
  });

  await load();
})();

/* ---------------- 退货申请：一次只针对一种商品 ---------------- */
function refundDialog(order, preselectId, cb) {
  if (!order) return;
  const items = (order.items || []).filter((i) => i.refundable > 0);
  if (!items.length) { toast('该订单已无可退商品', 'err'); return; }
  const byId = Object.fromEntries(items.map((i) => [i.id, i]));
  const reasons = ['尺码不合适', '颜色与预期不符', '商品有瑕疵或压痕', '重复下单', '不再需要', '其他原因'];
  const m = modal({
    title: '申请退货 / 售后',
    body: `<div style="background:var(--gold-bg);border-radius:8px;padding:11px 14px;margin-bottom:15px;font-size:12.5px;color:#8a6a34;line-height:1.8">
        每次申请只针对<b>一种商品</b>，同一订单可分多次退货。提交后商家会在 1—2 个工作日内处理。</div>
      <div class="field"><label>选择要退的商品</label>
        <select class="select" id="rfItem">${items.map((i) => `<option value="${i.id}" ${preselectId === i.id ? 'selected' : ''}>${esc(i.product_name)} · ${esc(i.size || '均码')} · 可退 ${i.refundable} 件</option>`).join('')}</select></div>
      <div class="field"><label>退货数量</label>
        <input class="input" id="rfQty" type="number" min="1" value="1">
        <div id="rfHint" style="font-size:12px;color:var(--muted);margin-top:6px"></div></div>
      <div class="field"><label>退款原因</label>
        <select class="select" id="rfReason">${reasons.map((r) => `<option>${r}</option>`).join('')}</select></div>
      <div class="field"><label>补充说明（选填）</label>
        <textarea class="textarea" id="rfNote" placeholder="可补充具体问题描述，便于客服更快处理"></textarea></div>
      <div style="border-top:1px solid rgba(0,0,0,.08);padding-top:12px;font-size:13px">
        预计退款金额 <b id="rfAmount" style="color:var(--gold);font-size:17px"></b>
        <span style="color:var(--muted);font-size:12px">（按下单时单价计算）</span></div>`,
    footer: `<button class="btn" data-cancel>取消</button><button class="btn btn-primary" data-ok>提交申请</button>`,
  });

  const sel = $('#rfItem', m.el);
  const qtyEl = $('#rfQty', m.el);
  function sync() {
    const it = byId[Number(sel.value)];
    const max = it.refundable;
    qtyEl.max = max;
    let q = Number(qtyEl.value) || 1;
    if (q < 1) q = 1;
    if (q > max) q = max;
    qtyEl.value = q;
    $('#rfHint', m.el).textContent = `该商品共 ${it.quantity} 件，已退 ${it.refunded_qty || 0} 件，本次最多可退 ${max} 件`;
    $('#rfAmount', m.el).textContent = '¥' + money(q * it.price);
  }
  sel.onchange = () => { qtyEl.value = 1; sync(); };
  qtyEl.oninput = sync;
  sync();

  $('[data-cancel]', m.el).onclick = m.close;
  $('[data-ok]', m.el).onclick = async () => {
    const it = byId[Number(sel.value)];
    const q = Number(qtyEl.value);
    if (q < 1 || q > it.refundable) return toast('退货数量超出可退范围', 'err');
    const note = $('#rfNote', m.el).value.trim();
    const reason = $('#rfReason', m.el).value + (note ? '：' + note : '');
    try {
      await apiPost('/api/orders/' + order.id + '/refund', {
        order_item_id: it.id, quantity: q, reason,
      });
      m.close(); toast('退货申请已提交', 'ok'); cb();
    } catch (e) { toast(e.message, 'err'); }
  };
}

/* ---------------- 评价 ---------------- */
function reviewDialog(order, cb) {
  const pending = order.items.filter((i) => !i.reviewed);
  if (!pending.length) { toast('该订单商品均已评价', 'err'); return; }
  let idx = 0;
  let rating = 5;

  const render = () => {
    const it = pending[idx];
    return `<div style="display:flex;gap:13px;align-items:center;margin-bottom:16px">
        <img src="${it.image}" style="width:60px;height:60px;border-radius:8px;object-fit:cover">
        <div style="font-size:13.5px">${esc(it.product_name)}
          <div style="color:var(--muted);font-size:12px;margin-top:4px">第 ${idx + 1} / ${pending.length} 件</div></div>
      </div>
      <div class="field"><label>评分</label>
        <div id="starRow" style="font-size:26px;color:var(--gold);letter-spacing:4px;cursor:pointer">
          ${[1, 2, 3, 4, 5].map((i) => `<span data-r="${i}">${i <= rating ? '★' : '☆'}</span>`).join('')}
        </div></div>
      <div class="field"><label>评价内容</label>
        <textarea class="textarea" id="rvText" placeholder="说说这次的穿着体验，比如毛面手感、版型、保暖性…">${''}</textarea>
        <div class="chips" style="margin-top:9px">
          ${['毛面细腻不扎人', '版型显瘦', '保暖性很好', '颜色和图片一致', '物流很快'].map((t) => `<button class="chip" data-fill="${t}">${t}</button>`).join('')}
        </div></div>`;
  };

  const m = modal({
    title: '发表评价',
    body: `<div id="rvBody">${render()}</div>`,
    footer: `<button class="btn" data-cancel>取消</button><button class="btn btn-primary" data-ok>提交评价</button>`,
  });

  function bindBody() {
    const row = $('#starRow', m.el);
    row.onclick = (e) => {
      const s = e.target.closest('span[data-r]'); if (!s) return;
      rating = Number(s.dataset.r);
      $$('#starRow span', m.el).forEach((x) => x.textContent = Number(x.dataset.r) <= rating ? '★' : '☆');
    };
    $$('[data-fill]', m.el).forEach((b) => b.onclick = () => {
      const t = $('#rvText', m.el);
      t.value = t.value ? t.value + '，' + b.dataset.fill : b.dataset.fill;
    });
  }
  bindBody();

  $('[data-cancel]', m.el).onclick = m.close;
  $('[data-ok]', m.el).onclick = async () => {
    const content = $('#rvText', m.el).value.trim();
    if (!content) return toast('请填写评价内容', 'err');
    try {
      await apiPost('/api/reviews', {
        order_id: order.id, product_id: pending[idx].product_id, rating, content,
      });
      idx++;
      if (idx < pending.length) {
        rating = 5;
        $('#rvBody', m.el).innerHTML = render();
        bindBody();
        toast('已提交，继续评价下一件', 'ok');
      } else {
        m.close(); toast('评价已提交，感谢反馈', 'ok'); cb();
      }
    } catch (e) { toast(e.message, 'err'); }
  };
}
