/* 商品列表：筛选 + 搜索 + 排序 + 分页（状态全部同步到 URL） */
(async function () {
  await initPage({ active: 'products' });

  const state = {
    keyword: param('keyword'),
    category_id: param('category_id'),
    min_price: param('min_price'),
    max_price: param('max_price'),
    material: param('material'),
    color: param('color'),
    in_stock: param('in_stock'),
    sort: param('sort', 'default'),
    page: Number(param('page', 1)) || 1,
  };

  $('#fMin').value = state.min_price;
  $('#fMax').value = state.max_price;
  $('#fStock').checked = state.in_stock === '1';
  $$('#sortBar button').forEach((b) => b.classList.toggle('on', b.dataset.s === state.sort));

  /* ---------- 分类 chips ---------- */
  const cats = await apiGet('/api/categories');
  const cur = state.category_id ? state.category_id.split(',') : [];
  $('#fcCat').innerHTML =
    `<button class="chip ${cur.length === 0 ? 'on' : ''}" data-id="">全部</button>` +
    cats.map((c) => `<button class="chip ${cur.includes(String(c.id)) ? 'on' : ''}" data-id="${c.id}">${esc(c.name)} (${c.product_count})</button>`).join('');
  if (state.category_id) {
    const found = cats.find((c) => String(c.id) === state.category_id);
    if (found) {
      $('#pageTitle').textContent = found.name;
      $('#pageDesc').textContent = found.intro || $('#pageDesc').textContent;
      $('#crumb').innerHTML = `<a href="/">首页</a><span>/</span><a href="/products.html">全部商品</a><span>/</span>${esc(found.name)}`;
    }
  }
  if (state.keyword) {
    $('#pageTitle').textContent = '搜索：' + state.keyword;
    $('#crumb').innerHTML = `<a href="/">首页</a><span>/</span><a href="/products.html">全部商品</a><span>/</span>搜索结果`;
  }

  /* ---------- 材质 / 颜色 chips ---------- */
  const f = await apiGet('/api/filters');
  $('#fcMat').innerHTML = f.materials.map((m) =>
    `<button class="chip ${state.material === m ? 'on' : ''}" data-m="${esc(m)}">${esc(m)}</button>`).join('') || '<span style="color:var(--muted);font-size:12px">—</span>';
  $('#fcColor').innerHTML = f.colors.map((c) =>
    `<button class="chip ${state.color === c ? 'on' : ''}" data-c="${esc(c)}">${esc(c)}</button>`).join('') || '<span style="color:var(--muted);font-size:12px">—</span>';

  /* ---------- 事件 ---------- */
  function go(patch, resetPage = true) {
    Object.assign(state, patch);
    if (resetPage) state.page = 1;
    setParams(state);
  }
  $('#fcCat').addEventListener('click', (e) => {
    const b = e.target.closest('.chip'); if (b) go({ category_id: b.dataset.id });
  });
  $('#fcMat').addEventListener('click', (e) => {
    const b = e.target.closest('.chip'); if (b) go({ material: state.material === b.dataset.m ? '' : b.dataset.m });
  });
  $('#fcColor').addEventListener('click', (e) => {
    const b = e.target.closest('.chip'); if (b) go({ color: state.color === b.dataset.c ? '' : b.dataset.c });
  });
  $$('.chip[data-range]').forEach((b) => b.onclick = () => {
    const [a, z] = b.dataset.range.split('-');
    go({ min_price: a, max_price: z });
  });
  $('#btnApply').onclick = () => go({ min_price: $('#fMin').value, max_price: $('#fMax').value });
  $('#fStock').onchange = () => go({ in_stock: $('#fStock').checked ? '1' : '' });
  $('#btnReset').onclick = () => location.href = '/products.html';
  $('#sortBar').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-s]'); if (b) go({ sort: b.dataset.s });
  });

  /* ---------- 拉取列表 ---------- */
  const box = $('#list');
  box.innerHTML = Array.from({ length: 6 }).map(() => '<div class="skeleton" style="height:380px"></div>').join('');
  if (state.keyword) $('#kwTip').innerHTML = `· 关键词「<span style="color:var(--plum)">${esc(state.keyword)}</span>」`;

  let data;
  try { data = await apiGet('/api/products?' + qs({ ...state, size: 9 })); }
  catch (e) { box.innerHTML = `<div class="empty">加载失败：${esc(e.message)}</div>`; return; }

  $('#total').textContent = data.total;
  if (!data.items.length) {
    box.innerHTML = `<div class="empty" style="grid-column:1/-1">
        <div class="big">没有找到符合条件的商品</div>
        <div>换个关键词，或放宽价格区间与筛选条件试试</div>
        <div style="margin-top:18px"><a class="btn btn-primary" href="/products.html">查看全部商品</a></div>
      </div>`;
  } else {
    box.innerHTML = data.items.map(productCard).join('');
  }
  const pg = pager(data.page, data.pages, (p) => go({ page: p }, false));
  if (pg) $('#pagerBox').appendChild(pg);
})();
