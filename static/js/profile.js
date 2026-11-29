/* 个人中心：资料 / 改密 / 我的评价 */
(async function () {
  await initPage({ active: '' });
  if (!await Auth.requireLogin()) return;

  const u = Auth.user;

  /* ---------- 侧栏 ---------- */
  let orders = [], reviews = [];
  try { [orders, reviews] = await Promise.all([apiGet('/api/orders'), apiGet('/api/reviews/mine')]); } catch (e) {}

  const spent = orders.filter((o) => ['paid', 'shipped', 'received'].includes(o.status))
    .reduce((s, o) => s + o.total_amount, 0);
  $('#sideCard').innerHTML = `
    <img class="av" src="${u.avatar}" alt="">
    <div class="nm">${esc(u.nickname || u.username)}</div>
    <div class="un">@${esc(u.username)} · ${u.role === 'admin' ? '管理员' : '普通会员'}</div>
    <div style="font-size:11.5px;color:var(--muted);margin-top:6px">注册于 ${fmtDate(u.created_at).slice(0, 10)}</div>
    <div class="stat-mini">
      <div><b>${orders.length}</b><span>订单</span></div>
      <div><b>${reviews.length}</b><span>评价</span></div>
      <div><b>¥${money(spent)}</b><span>消费</span></div>
    </div>
    <div class="side-nav">
      <a href="#" class="on" data-tab="info">账户资料</a>
      <a href="#" data-tab="security">密码安全</a>
      <a href="#" data-tab="addresses">收货地址</a>
      <a href="#" data-tab="reviews">我的评价</a>
      <a href="/orders.html">我的订单</a>
      <a href="/cart.html">购物车</a>
      ${u.role === 'admin' ? '<a href="/admin.html">管理后台</a>' : ''}
      <a href="#" id="logout2">退出登录</a>
    </div>`;

  $('#logout2').onclick = async (e) => {
    e.preventDefault();
    await apiPost('/api/auth/logout');
    toast('已退出登录', 'ok');
    setTimeout(() => location.href = '/', 500);
  };

  /* ---------- 右侧面板 ---------- */
  const panes = {
    info: () => `
      <div class="card-block">
        <div class="hd"><h3>账户资料</h3><span style="font-size:12.5px;color:var(--muted)">此处为旧版单地址，推荐在「收货地址」中维护多个常用地址</span></div>
        <div class="bd">
          <div class="form-grid">
            <div class="field"><label>用户名（不可修改）</label><input class="input" value="${esc(u.username)}" disabled></div>
            <div class="field"><label>昵称</label><input class="input" id="pNick" value="${esc(u.nickname)}"></div>
            <div class="field"><label>手机号</label><input class="input" id="pPhone" value="${esc(u.phone)}" placeholder="用于接收物流通知"></div>
            <div class="field"><label>邮箱</label><input class="input" id="pEmail" value="${esc(u.email)}"></div>
            <div class="field full"><label>默认收货地址</label><input class="input" id="pAddr" value="${esc(u.address)}" placeholder="省 / 市 / 区 + 详细地址"></div>
          </div>
          <button class="btn btn-primary" id="saveInfo" style="margin-top:6px">保存修改</button>
        </div>
      </div>`,
    security: () => `
      <div class="card-block">
        <div class="hd"><h3>密码安全</h3></div>
        <div class="bd" style="max-width:420px">
          <div class="field"><label>当前密码</label><input class="input" id="oldPwd" type="password"></div>
          <div class="field"><label>新密码（至少 6 位）</label><input class="input" id="newPwd" type="password"></div>
          <div class="field"><label>确认新密码</label><input class="input" id="newPwd2" type="password"></div>
          <button class="btn btn-primary" id="savePwd">更新密码</button>
          <div style="font-size:12px;color:var(--muted);margin-top:14px;line-height:1.9">
            密码使用 PBKDF2 加盐哈希存储，服务端不保存明文。修改密码后当前会话仍然有效。</div>
        </div>
      </div>`,
    reviews: () => `
      <div class="card-block">
        <div class="hd"><h3>我的评价</h3><span style="font-size:12.5px;color:var(--muted)">共 ${reviews.length} 条</span></div>
        <div class="bd np">
          ${reviews.length ? reviews.map((r) => `
            <div class="review" style="padding:16px 19px">
              <img class="av" src="${u.avatar}" alt="">
              <div style="flex:1">
                <div class="top">
                  <b>${esc(r.product_name)}</b>
                  <span class="stars">${stars(r.rating)}</span>
                  ${r.status === 'hidden' ? '<span class="tag tag-danger">已被管理员隐藏</span>' : ''}
                </div>
                <div class="txt">${esc(r.content)}</div>
                <div class="tm">${fmtDate(r.created_at)} · <a href="/detail.html?id=${r.product_id}" style="color:var(--plum)">查看商品</a></div>
              </div>
            </div>`).join('') : '<div class="empty">还没有发表过评价</div>'}
        </div>
      </div>`,
    addresses: () => `
      <div class="card-block">
        <div class="hd"><h3>收货地址</h3>
          <button class="btn btn-sm btn-primary" id="addAddr">+ 新增地址</button></div>
        <div class="bd" id="addrList"><div class="skeleton" style="height:140px"></div></div>
      </div>`,
  };

  async function renderAddresses() {
    const host = $('#addrList');
    if (!host) return;
    let list = [];
    try { list = await apiGet('/api/addresses'); }
    catch (e) { host.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
    if (!list.length) {
      host.innerHTML = '<div class="empty">还没有保存收货地址，点击右上角「新增地址」添加</div>';
      return;
    }
    const badge = '<span style="font-size:11px;color:var(--plum);border:1px solid var(--plum);border-radius:4px;padding:0 5px;margin-left:4px">默认</span>';
    host.innerHTML = list.map((a) => `
      <div style="border:1px solid var(--line-soft);border-radius:10px;padding:13px 15px;margin-bottom:10px">
        <div style="display:flex;align-items:center;gap:7px;margin-bottom:6px">
          <b style="font-size:14px">${esc(a.label || '收货地址')}</b>
          ${a.is_default ? badge : ''}
          <span style="margin-left:auto;display:flex;gap:6px">
            ${a.is_default ? '' : `<button class="btn btn-sm btn-ghost" data-def="${a.id}">设为默认</button>`}
            <button class="btn btn-sm btn-ghost" data-edit="${a.id}">编辑</button>
            <button class="btn btn-sm btn-danger" data-del="${a.id}">删除</button>
          </span>
        </div>
        <div style="font-size:13.5px">${esc(a.receiver)} · ${esc(a.phone)}</div>
        <div style="font-size:12.5px;color:var(--muted);margin-top:3px">${esc(a.full_address)}</div>
      </div>`).join('');

    $$('[data-edit]', host).forEach((b) => b.onclick = () => {
      const a = list.find((x) => x.id === Number(b.dataset.edit));
      if (a) addrForm(a);
    });
    $$('[data-def]', host).forEach((b) => b.onclick = async () => {
      try { await apiPost('/api/addresses/' + b.dataset.def + '/default'); toast('已设为默认', 'ok'); renderAddresses(); }
      catch (e) { toast(e.message, 'err'); }
    });
    $$('[data-del]', host).forEach((b) => b.onclick = async () => {
      const a = list.find((x) => x.id === Number(b.dataset.del));
      if (!await confirmBox('删除地址', `确定删除「${esc(a ? a.label || '收货地址' : '')}」吗？已有订单的收货信息不会改变。`,
        { okText: '删除', danger: true })) return;
      try { await apiDel('/api/addresses/' + b.dataset.del); toast('地址已删除', 'ok'); renderAddresses(); }
      catch (e) { toast(e.message, 'err'); }
    });
  }

  function addrForm(a) {
    const m = modal({
      title: a ? '编辑收货地址' : '新增收货地址',
      body: `<div class="form-grid">
        <div class="field"><label>地址标签</label><input class="input" id="afLabel" value="${esc(a ? a.label : '')}" placeholder="家 / 公司"></div>
        <div class="field"><label>设为默认地址</label><label style="display:flex;align-items:center;gap:7px;height:40px"><input type="checkbox" id="afDefault" ${a && a.is_default ? 'checked' : ''}> 下单时优先使用</label></div>
        <div class="field"><label>收货人 *</label><input class="input" id="afRecv" value="${esc(a ? a.receiver : (u.nickname || u.username || ''))}"></div>
        <div class="field"><label>联系电话 *</label><input class="input" id="afPhone" value="${esc(a ? a.phone : (u.phone || ''))}"></div>
        <div class="field"><label>省 / 直辖市</label><input class="input" id="afProv" value="${esc(a ? a.province : '')}"></div>
        <div class="field"><label>市</label><input class="input" id="afCity" value="${esc(a ? a.city : '')}"></div>
        <div class="field"><label>区 / 县</label><input class="input" id="afDist" value="${esc(a ? a.district : '')}"></div>
        <div class="field full"><label>详细地址 *</label><input class="input" id="afDetail" value="${esc(a ? a.detail : '')}" placeholder="街道、门牌号、楼层等"></div>
      </div>`,
      footer: `<button class="btn" data-cancel>取消</button>
               <button class="btn btn-primary" data-save>保存地址</button>`,
    });
    $('[data-cancel]', m.el).onclick = m.close;
    $('[data-save]', m.el).onclick = async (e) => {
      const payload = {
        label: $('#afLabel', m.el).value.trim(),
        receiver: $('#afRecv', m.el).value.trim(),
        phone: $('#afPhone', m.el).value.trim(),
        province: $('#afProv', m.el).value.trim(),
        city: $('#afCity', m.el).value.trim(),
        district: $('#afDist', m.el).value.trim(),
        detail: $('#afDetail', m.el).value.trim(),
        is_default: $('#afDefault', m.el).checked,
      };
      e.currentTarget.disabled = true;
      try {
        if (a) await apiPut('/api/addresses/' + a.id, payload);
        else await apiPost('/api/addresses', payload);
        m.close();
        toast('地址已保存', 'ok');
        renderAddresses();
      } catch (err) { toast(err.message, 'err'); e.currentTarget.disabled = false; }
    };
  }

  function show(t) {
    $('#main').innerHTML = panes[t]();
    $$('.side-nav a[data-tab]').forEach((a) => a.classList.toggle('on', a.dataset.tab === t));
    if (t === 'info') bindInfo();
    if (t === 'security') bindPwd();
    if (t === 'addresses') {
      renderAddresses();
      $('#addAddr').onclick = () => addrForm(null);
    }
    history.replaceState(null, '', '#' + t);
  }

  function bindInfo() {
    $('#saveInfo').onclick = async (e) => {
      e.currentTarget.disabled = true;
      try {
        const d = await apiPut('/api/auth/profile', {
          nickname: $('#pNick').value.trim(), email: $('#pEmail').value.trim(),
          phone: $('#pPhone').value.trim(), address: $('#pAddr').value.trim(),
        });
        Auth.user = d;
        toast('资料已保存', 'ok');
        await renderHeader('');
      } catch (err) { toast(err.message, 'err'); }
      e.currentTarget.disabled = false;
    };
  }

  function bindPwd() {
    $('#savePwd').onclick = async (e) => {
      const a = $('#newPwd').value, b = $('#newPwd2').value;
      if (a !== b) return toast('两次输入的新密码不一致', 'err');
      e.currentTarget.disabled = true;
      try {
        await apiPut('/api/auth/password', { old_password: $('#oldPwd').value, new_password: a });
        toast('密码已更新', 'ok');
        $('#oldPwd').value = $('#newPwd').value = $('#newPwd2').value = '';
      } catch (err) { toast(err.message, 'err'); }
      e.currentTarget.disabled = false;
    };
  }

  document.addEventListener('click', (e) => {
    const a = e.target.closest('.side-nav a[data-tab]');
    if (a) { e.preventDefault(); show(a.dataset.tab); }
  });

  show((location.hash || '#info').slice(1) in panes ? (location.hash || '#info').slice(1) : 'info');
})();
