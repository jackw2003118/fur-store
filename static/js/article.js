/* 新闻详情 */
(async function () {
  await initPage({ active: 'news' });
  const id = param('id');
  if (!id) { location.href = '/news.html'; return; }

  let n;
  try { n = await apiGet('/api/news/' + id); }
  catch (e) {
    $('#article').innerHTML = `<div class="empty"><div class="big">文章不存在</div>
      <div><a class="btn btn-primary" href="/news.html">返回资讯列表</a></div></div>`;
    return;
  }
  document.title = n.title + ' · 裘韵皮草 FurMall';
  $('#crumb').innerHTML = `<a href="/">首页</a><span>/</span><a href="/news.html">新闻资讯</a>
     <span>/</span><a href="/news.html?tag=${encodeURIComponent(n.tag)}">${esc(n.tag)}</a>`;

  const md = (t) => String(t || '').split(/\n{2,}/).filter((x) => x.trim())
    .map((p) => '<p>' + esc(p).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\n/g, '<br>') + '</p>').join('');

  $('#article').innerHTML = `
    <h1 style="font-size:32px;line-height:1.4">${esc(n.title)}</h1>
    <div style="display:flex;gap:16px;align-items:center;color:var(--muted);font-size:12.5px;margin:16px 0 24px">
      <span class="tag tag-gold">${esc(n.tag)}</span>
      <span>${esc(n.author)}</span><span>${fmtDate(n.created_at)}</span><span>${n.views} 阅读</span>
    </div>
    <img src="${n.cover}" alt="" style="width:100%;border-radius:14px;border:1px solid var(--line);aspect-ratio:16/9;object-fit:cover">
    <div class="prose" style="margin-top:26px;font-size:15.5px;line-height:2.1">
      <p style="font-size:16px;color:var(--ink);background:#fff;border-left:3px solid var(--gold);padding:14px 18px;border-radius:0 10px 10px 0">
        ${esc(n.summary)}</p>
      ${md(n.content)}
    </div>
    <div style="display:flex;gap:10px;margin-top:34px;padding-top:22px;border-top:1px solid var(--line)">
      <a class="btn btn-primary" href="/products.html">去看看商品</a>
      <a class="btn" href="/news.html">返回资讯列表</a>
    </div>`;

  $('#side').innerHTML = `
    <div class="card-block">
      <div class="hd"><h3>相关阅读</h3></div>
      <div class="bd" style="padding:8px 0">
        ${(n.related || []).map((r) => `<a href="/article.html?id=${r.id}" style="display:block;padding:11px 18px;border-bottom:1px solid var(--line-soft)">
            <div style="font-size:13.5px;line-height:1.6">${esc(r.title)}</div>
            <div style="font-size:11.5px;color:var(--muted);margin-top:5px">${fmtDate(r.created_at)} · ${esc(r.tag)}</div>
          </a>`).join('') || '<div class="empty" style="padding:30px">暂无</div>'}
      </div>
    </div>
    <div class="panel" style="margin-top:18px;background:linear-gradient(135deg,#5b2b3b,#471f2c);border:0;color:#fff">
      <div style="font-family:var(--serif);font-size:17px;color:var(--gold-l)">冬季选购指南</div>
      <div style="font-size:12.5px;color:rgba(255,255,255,.72);line-height:1.9;margin-top:9px">
        不确定选哪一款？先看看真实成交排行榜，或者按预算筛选。</div>
      <a class="btn btn-sm" href="/ranking.html" style="margin-top:14px;background:#fff;color:var(--plum);border:0">查看排行榜</a>
    </div>`;
})();
