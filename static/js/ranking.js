/* 销售排行榜 */
(async function () {
  await initPage({ active: 'ranking' });

  let period = param('period', 'month');
  let catId = param('category_id', '');
  $$('#periodSeg button').forEach((b) => b.classList.toggle('on', b.dataset.p === period));

  const cats = await apiGet('/api/categories');
  $('#catChips').innerHTML = `<button class="chip ${catId ? '' : 'on'}" data-id="">全部品类</button>` +
    cats.map((c) => `<button class="chip ${catId === String(c.id) ? 'on' : ''}" data-id="${c.id}">${esc(c.name)}</button>`).join('');

  async function load() {
    $('#rankList').innerHTML = '<div class="skeleton" style="height:560px"></div>';
    const d = await apiGet('/api/ranking?period=' + period + '&limit=30');
    let items = d.items || [];
    if (catId) items = items.filter((p) => String(p.category_id) === catId);
    if (!items.length) { $('#rankList').innerHTML = '<div class="empty"><div class="big">该条件下暂无数据</div></div>'; }
    else {
      const max = Math.max(...items.map((p) => p.sold)) || 1;
      $('#rankList').innerHTML = `<div class="card-block"><div class="bd" style="padding:10px 0">
        ${items.map((p, i) => `
          <a class="rank-item" href="/detail.html?id=${p.id}" style="border:0;border-radius:0;border-bottom:1px solid var(--line-soft);padding:13px 20px">
            <span class="rank-no ${i < 3 ? 'g' + (i + 1) : ''}">${i + 1}</span>
            <img src="${p.image}" alt="" style="width:62px;height:62px">
            <span class="nm" style="min-width:0">
              <span style="font-family:var(--serif);font-size:14.5px">${esc(p.name)}</span><br>
              <span style="color:var(--muted);font-size:12px">${esc(p.category_name || '')} · 库存 ${p.stock} 件 · 评分 ${p.rating || 5}</span>
              <span style="display:block;height:6px;background:var(--bg-soft);border-radius:99px;margin-top:8px;overflow:hidden;max-width:340px">
                <span style="display:block;height:100%;width:${Math.round(p.sold / max * 100)}%;background:linear-gradient(90deg,var(--gold-l),var(--plum-l))"></span>
              </span>
            </span>
            <span class="side" style="min-width:96px">
              <div class="sold">周期内售出 <b>${p.sold}</b> 件</div>
              <div class="price" style="font-size:16px;margin-top:3px">¥${money(p.price)}</div>
            </span>
          </a>`).join('')}
      </div></div>`;
    }

    // 价格分布
    const buckets = [
      { l: '1000 元以下', f: (p) => p.price < 1000 },
      { l: '1000 - 3000 元', f: (p) => p.price >= 1000 && p.price < 3000 },
      { l: '3000 - 10000 元', f: (p) => p.price >= 3000 && p.price < 10000 },
      { l: '10000 元以上', f: (p) => p.price >= 10000 },
    ];
    const totalN = items.length || 1;
    $('#distBox').innerHTML = buckets.map((b) => {
      const c = items.filter(b.f).length;
      return `<div class="hbar"><div class="l"><span>${b.l}</span><b>${c} 款</b></div>
        <div class="track"><div class="fill" style="width:${Math.round(c / totalN * 100)}%"></div></div></div>`;
    }).join('');
  }

  $('#periodSeg').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-p]'); if (!b) return;
    period = b.dataset.p;
    $$('#periodSeg button').forEach((x) => x.classList.toggle('on', x === b));
    load();
  });
  $('#catChips').addEventListener('click', (e) => {
    const b = e.target.closest('.chip'); if (!b) return;
    catId = b.dataset.id;
    $$('#catChips .chip').forEach((x) => x.classList.toggle('on', x === b));
    load();
  });

  await load();
})();
