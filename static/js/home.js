/* 首页逻辑 */
(async function () {
  await initPage({ active: 'home' });

  let home;
  try { home = await apiGet('/api/home'); }
  catch (e) { toast('首页数据加载失败：' + e.message, 'err'); return; }

  /* ---- 首屏右上角三张卡 ---- */
  $('#heroCards').innerHTML = (home.banner || []).map((p, i) =>
    `<a class="banner-card" href="/detail.html?id=${p.id}">
       <span class="rk">TOP ${i + 1} 热销</span>
       <img src="${p.image}" alt="${esc(p.name)}" style="margin-top:10px">
       <div class="nm">${esc(p.name)}</div>
       <div class="pr">¥${money(p.price)}</div>
     </a>`).join('');

  /* ---- 首屏数字 ---- */
  const s = home.stats || {};
  $('#heroMetrics').innerHTML = `
    <div><b>${s.products || 0}</b><span>在售款式</span></div>
    <div><b>${s.orders || 0}</b><span>累计订单</span></div>
    <div><b>${s.users || 0}</b><span>注册会员</span></div>
    <div><b>${s.reviews || 0}</b><span>真实评价</span></div>`;

  /* ---- 分类 ---- */
  $('#catStrip').innerHTML = (home.categories || []).map((c) =>
    `<a class="cat-tile" href="/products.html?category_id=${c.id}">
       <img src="${c.cover}" alt="${esc(c.name)}">
       <div><div class="n">${esc(c.name)}</div>
         <div class="c">${c.product_count} 款在售 · ${esc((c.intro || '').slice(0, 12))}</div></div>
     </a>`).join('');

  /* ---- 推荐 ---- */
  $('#recGrid').innerHTML = (home.recommend || []).slice(0, 8).map(productCard).join('');

  /* ---- 排行榜 ---- */
  function paintRank(items) {
    $('#rankList').innerHTML = items.slice(0, 8).map((p, i) =>
      `<a class="rank-item" href="/detail.html?id=${p.id}">
         <span class="rank-no ${i < 3 ? 'g' + (i + 1) : ''}">${i + 1}</span>
         <img src="${p.image}" alt="${esc(p.name)}">
         <span class="nm">${esc(p.name)}<br><span style="color:var(--muted);font-size:12px">${esc(p.category_name || '')} · 评分 ${p.rating || 5}</span></span>
         <span class="side"><div class="sold"><b>${p.sold}</b> 件</div>
           <div class="price" style="font-size:14px">¥${money(p.price)}</div></span>
       </a>`).join('') || '<div class="empty">暂无销售数据</div>';
  }
  paintRank(home.ranking || []);

  $('#rankSeg').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-p]');
    if (!b) return;
    $$('#rankSeg button').forEach((x) => x.classList.remove('on'));
    b.classList.add('on');
    $('#rankList').innerHTML = '<div class="skeleton" style="height:380px"></div>';
    const d = await apiGet('/api/ranking?period=' + b.dataset.p + '&limit=8');
    paintRank(d.items);
  });

  /* ---- 新品 ---- */
  $('#newList').innerHTML = (home.new_products || []).map((p) =>
    `<a class="rank-item" href="/detail.html?id=${p.id}">
       <img src="${p.image}" alt="${esc(p.name)}">
       <span class="nm">${esc(p.name)}<br><span style="color:var(--muted);font-size:12px">${esc(p.category_name || '')}</span></span>
       <span class="side"><div class="price" style="font-size:15px">¥${money(p.price)}</div>
         <div class="sold">${esc(p.color || '').split('/')[0] || ''}</div></span>
     </a>`).join('');

  /* ---- 新闻 ---- */
  const cover = (n) => `<article class="ncard">
      <a class="cover" href="/article.html?id=${n.id}"><img src="${n.cover}" alt=""></a>
      <div class="body">
        <div><span class="tag tag-gold">${esc(n.tag)}</span></div>
        <a class="nm" href="/article.html?id=${n.id}">${esc(n.title)}</a>
        <div class="sm">${esc(n.summary)}</div>
        <div class="mt"><span>${fmtDate(n.created_at)}</span><span>${n.views} 阅读</span></div>
      </div>
    </article>`;
  const list = home.news || [];
  $('#newsGrid').innerHTML =
    (list[0] ? `<article class="ncard feat">
        <a class="cover" href="/article.html?id=${list[0].id}"><img src="${list[0].cover}" alt=""></a>
        <div class="body">
          <div><span class="tag tag-plum">头条</span> <span class="tag tag-gold">${esc(list[0].tag)}</span></div>
          <a class="nm" href="/article.html?id=${list[0].id}">${esc(list[0].title)}</a>
          <div class="sm">${esc(list[0].summary)}</div>
          <div class="mt"><span>${fmtDate(list[0].created_at)}</span><span>${list[0].views} 阅读</span></div>
        </div>
      </article>` : '') + list.slice(1, 5).map(cover).join('');

  /* ---- 服务承诺 ---- */
  const promises = [
    ['溯源可查', '每件貂皮、狐毛商品均标注原料产地，部分支持扫码溯源。'],
    ['7 天无理由', '签收后 7 天内不影响二次销售可退换，运费商城承担。'],
    ['全国联保干洗', '合作 12 城专业洗护机构，订单详情页可直接申请上门取件。'],
    ['正品保障', '所有商品由品牌自营，支持专柜验货与材质检测。'],
  ];
  $('#promises').innerHTML = promises.map(([t, d]) => `
    <div class="panel" style="height:100%">
      <div style="font-family:var(--serif);font-size:16px;color:var(--plum)">${t}</div>
      <div style="font-size:12.5px;color:var(--muted);line-height:1.9;margin-top:9px">${d}</div>
    </div>`).join('');
})();
