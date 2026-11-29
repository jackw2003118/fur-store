/* 新闻列表 */
(async function () {
  await initPage({ active: 'news' });

  const state = {
    tag: param('tag'),
    keyword: param('keyword'),
    page: Number(param('page', 1)) || 1,
  };
  $('#nkw').value = state.keyword;

  function go(patch, reset = true) {
    Object.assign(state, patch);
    if (reset) state.page = 1;
    setParams(state);
  }

  $('#newsSearch').addEventListener('submit', (e) => {
    e.preventDefault();
    go({ keyword: $('#nkw').value.trim() });
  });

  async function load() {
    const box = $('#list');
    box.innerHTML = ['', '', ''].map(() => '<div class="skeleton" style="height:320px"></div>').join('');
    let d;
    try { d = await apiGet('/api/news?' + qs({ ...state, size: 9 })); }
    catch (e) { box.innerHTML = `<div class="empty" style="grid-column:1/-1">${esc(e.message)}</div>`; return; }

    $('#tagBar').innerHTML = `<button data-tag="" class="${state.tag ? '' : 'on'}">全部</button>` +
      (d.tags || []).map((t) => `<button data-tag="${esc(t)}" class="${state.tag === t ? 'on' : ''}">${esc(t)}</button>`).join('');

    if (!d.items.length) {
      box.innerHTML = '<div class="empty" style="grid-column:1/-1"><div class="big">没有找到相关资讯</div><div>换个关键词试试</div></div>';
    } else {
      box.innerHTML = d.items.map((n) => `
        <article class="ncard">
          <a class="cover" href="/article.html?id=${n.id}"><img src="${n.cover}" alt="" loading="lazy"></a>
          <div class="body">
            <div><span class="tag tag-gold">${esc(n.tag)}</span></div>
            <a class="nm" href="/article.html?id=${n.id}">${esc(n.title)}</a>
            <div class="sm">${esc(n.summary)}</div>
            <div class="mt"><span>${fmtDate(n.created_at)}</span><span>${n.views} 阅读</span></div>
          </div>
        </article>`).join('');
    }
    $('#pagerBox').innerHTML = '';
    const pg = pager(d.page, d.pages, (p) => go({ page: p }, false));
    if (pg) $('#pagerBox').appendChild(pg);
  }

  $('#tagBar').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tag]');
    if (b) go({ tag: b.dataset.tag });
  });

  await load();
})();
