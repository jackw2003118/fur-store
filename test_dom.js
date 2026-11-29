/* ==========================================================================
   后台看板「分类销售统计」DOM 渲染测试
   --------------------------------------------------------------------------
   用 jsdom 真实加载 admin.html、执行页面脚本、走真实接口取数并渲染，
   再断言关键节点是否正确产出——比截图更能发现问题（截图只能看个大概，
   但这里能捕获 JS 运行时报错、数据结构不匹配、事件绑定失效）。

   运行（需先启动服务，并让 Node 找到 jsdom）：
     NODE_PATH=C:/Users/jackw/.workbuddy/binaries/node/workspace/node_modules \
       C:/Users/jackw/.workbuddy/binaries/node/versions/22.22.2-6/node.exe test_dom.js
   ========================================================================== */
const { JSDOM, CookieJar, VirtualConsole } = require('jsdom');
const BASE = 'http://127.0.0.1:8000';

let ok = 0, fail = 0;
const errors = [];

function check(name, cond, extra) {
  if (cond) { ok++; console.log('  [PASS] ' + name); }
  else { fail++; console.log('  [FAIL] ' + name + (extra ? '  → ' + extra : '')); }
}

/** 把 jsdom 的 XHR 包装成 fetch，这样 cookie 会自动走 jsdom 的 CookieJar */
function makeFetch(win) {
  return function (url, opts = {}) {
    return new Promise((resolve, reject) => {
      const xhr = new win.XMLHttpRequest();
      xhr.open(opts.method || 'GET', url, true);
      const headers = opts.headers || {};
      Object.keys(headers).forEach((k) => xhr.setRequestHeader(k, headers[k]));
      xhr.onload = () => {
        const text = xhr.responseText;
        resolve({
          ok: xhr.status >= 200 && xhr.status < 300,
          status: xhr.status,
          text: () => Promise.resolve(text),
          json: () => Promise.resolve(JSON.parse(text)),
        });
      };
      xhr.onerror = () => reject(new Error('XHR 网络错误: ' + url));
      xhr.send(opts.body == null ? null : opts.body);
    });
  };
}

function waitFor(fn, label, ms = 20000) {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const tick = () => {
      let v = null;
      try { v = fn(); } catch (e) { /* 渲染中可能短暂取不到 */ }
      if (v) return resolve(v);
      if (Date.now() - t0 > ms) return reject(new Error('等待超时：' + label));
      setTimeout(tick, 120);
    };
    tick();
  });
}

(async () => {
  console.log('='.repeat(66));
  console.log('后台看板 · 分类销售统计 DOM 渲染测试');
  console.log('='.repeat(66));

  // ---- 1. 建立管理员会话 ----
  const lr = await fetch(BASE + '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'admin123' }),
  });
  const raw = lr.headers.getSetCookie ? lr.headers.getSetCookie() : [lr.headers.get('set-cookie')];
  const cookie = raw.filter(Boolean).map((c) => c.split(';')[0]).join('; ');
  console.log('\n1. 会话建立');
  check('获取到会话 Cookie', /session=/.test(cookie), cookie);

  // ---- 2. 加载页面并执行脚本 ----
  const html = await fetch(BASE + '/admin.html', { headers: { Cookie: cookie } }).then((r) => r.text());
  const jar = new CookieJar();
  jar.setCookieSync(cookie, BASE + '/');

  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => errors.push('jsdomError: ' + e.message));
  vc.on('error', (...a) => errors.push('console.error: ' + a.map(String).join(' ')));

  const dom = new JSDOM(html, {
    url: BASE + '/admin.html#dash',
    runScripts: 'dangerously',
    resources: 'usable',
    cookieJar: jar,
    pretendToBeVisual: true,
    virtualConsole: vc,
    beforeParse(win) { win.fetch = makeFetch(win); },
  });
  const doc = dom.window.document;

  console.log('\n2. 页面加载')
  await waitFor(() => doc.querySelector('#body .kpi'), '基础看板渲染');

  // ---- 3. 新面板结构 ----
  console.log('\n3. 「分类销售统计」面板结构');
  const card = await waitFor(() => {
    const el = doc.querySelector('#sbcSeg');
    return el && doc.querySelector('#sbcOut .kpi') ? el : null;
  }, '统计面板渲染');

  check('时间段切换器存在', !!doc.querySelector('#sbcSeg'));
  const segBtns = [...doc.querySelectorAll('#sbcSeg button')];
  check('时间段选项数量为 7', segBtns.length === 7, '实际 ' + segBtns.length);
  check('时间段文案齐全',
    segBtns.map((b) => b.textContent).join(',') === '本日,本周,本月,本季,本年,近三年,自定义',
    segBtns.map((b) => b.textContent).join(','));
  check('默认选中「本月」', (doc.querySelector('#sbcSeg button.on') || {}).textContent === '本月',
    (doc.querySelector('#sbcSeg button.on') || {}).textContent);

  const chips = [...doc.querySelectorAll('#sbcCats button[data-cid]')];
  check('分类 chips 渲染 8 个', chips.length === 8, '实际 ' + chips.length);
  check('分类名称正确', chips.map((c) => c.textContent).join(',') ===
    '貂皮大衣,狐狸毛外套,羊羔毛皮草,貉子毛大衣,皮草马甲,皮草围巾,皮草帽子,皮草手套',
    chips.map((c) => c.textContent).join(','));

  // ---- 4. 数据渲染 ----
  console.log('\n4. 本月数据渲染');
  const rangeText = doc.querySelector('#sbcRange').textContent;
  check('统计区间说明已填充', /\d{4}-\d{2}-\d{2} ~ \d{4}-\d{2}-\d{2}/.test(rangeText), rangeText);
  check('标注了环比基准', /环比基准/.test(rangeText));
  console.log('       区间：' + rangeText.replace(/\s+/g, ' ').trim());

  const kpis = [...doc.querySelectorAll('#sbcOut .kpi')];
  check('KPI 共 4 张', kpis.length === 4, '实际 ' + kpis.length);
  const kpiVals = kpis.map((k) => k.querySelector('.v').textContent.trim());
  check('销售额/销量/订单/客单价均已填充', kpiVals.every((v) => v && v !== '¥NaN' && v !== 'NaN'), kpiVals.join(' | '));
  console.log('       KPI：' + kpiVals.join('  ·  '));

  const bodyRows = [...doc.querySelectorAll('#sbcOut tbody tr')];
  check('明细表 8 行（全部分类）', bodyRows.length === 8, '实际 ' + bodyRows.length);
  check('存在合计行', !!doc.querySelector('#sbcOut tfoot tr'));

  const shares = [...doc.querySelectorAll('#sbcOut tbody tr')].map((tr) =>
    tr.querySelector('td:nth-child(3)').textContent.trim());
  const shareSum = shares.reduce((s, x) => s + parseFloat(x), 0);
  check('销量占比合计约 100%', Math.abs(shareSum - 100) < 1.5, '合计 ' + shareSum.toFixed(1) + '%');

  const bars = [...doc.querySelectorAll('#sbcOut .bars .bar')];
  check('趋势图柱子已渲染', bars.length > 0, '实际 ' + bars.length);
  check('趋势柱有高度', bars.some((b) => /height:\s*\d+px/.test(b.querySelector('i').getAttribute('style'))));

  // ---- 5. 切换时间段 ----
  console.log('\n5. 交互：切换时间段');
  const before = doc.querySelector('#sbcOut .kpi .v').textContent;
  doc.querySelector('#sbcSeg button[data-p="3y"]').click();
  await waitFor(() => {
    const t = doc.querySelector('#sbcRange').textContent;
    return /近三年/.test(t) ? t : null;
  }, '切换到近三年');
  await waitFor(() => doc.querySelector('#sbcOut .kpi .v').textContent !== before, '近三年数据刷新');
  check('点击后切换到「近三年」', /近三年/.test(doc.querySelector('#sbcRange').textContent));
  check('按钮高亮状态已更新',
    (doc.querySelector('#sbcSeg button.on') || {}).dataset.p === '3y',
    (doc.querySelector('#sbcSeg button.on') || {}).dataset.p);
  check('近三年趋势桶数明显多于本月',
    doc.querySelectorAll('#sbcOut .bars .bar').length > 12,
    '实际 ' + doc.querySelectorAll('#sbcOut .bars .bar').length);
  console.log('       近三年区间：' + doc.querySelector('#sbcRange').textContent.replace(/\s+/g, ' ').trim());

  // ---- 6. 自定义时间段 ----
  console.log('\n6. 交互：自定义时间段');
  doc.querySelector('#sbcSeg button[data-p="custom"]').click();
  await waitFor(() => !doc.querySelector('#sbcCustomBar').classList.contains('hide'), '自定义输入区展开');
  check('自定义日期输入区已展开', !doc.querySelector('#sbcCustomBar').classList.contains('hide'));
  check('日期输入框有默认值',
    !!doc.querySelector('#sbcStart').value && !!doc.querySelector('#sbcEnd').value,
    doc.querySelector('#sbcStart').value + ' ~ ' + doc.querySelector('#sbcEnd').value);

  doc.querySelector('#sbcStart').value = '2025-11-01';
  doc.querySelector('#sbcEnd').value = '2026-01-31';
  doc.querySelector('#sbcApply').click();
  await waitFor(() => /2025-11-01/.test(doc.querySelector('#sbcRange').textContent), '应用自定义区间');
  check('自定义区间已生效', /2025-11-01 ~ 2026-01-31/.test(doc.querySelector('#sbcRange').textContent),
    doc.querySelector('#sbcRange').textContent.replace(/\s+/g, ' ').trim());
  console.log('       自定义区间：' + doc.querySelector('#sbcRange').textContent.replace(/\s+/g, ' ').trim());

  // ---- 7. 分类多选 ----
  console.log('\n7. 交互：分类筛选');
  doc.querySelector('#sbcNone').click();
  await waitFor(() => doc.querySelectorAll('#sbcOut tbody tr').length === 8, '清空后恢复全部分类');

  const chipOf = (i) => doc.querySelectorAll('#sbcCats button[data-cid]')[i];
  const chipNode0 = chipOf(0);
  const chipNode1 = chipOf(1);

  chipOf(0).click();
  await waitFor(() => doc.querySelectorAll('#sbcOut tbody tr').length === 1, '选中 1 个分类');
  check('选中单个分类后只剩 1 行', doc.querySelectorAll('#sbcOut tbody tr').length === 1,
    '实际 ' + doc.querySelectorAll('#sbcOut tbody tr').length);
  check('选中分类有高亮', chipOf(0).classList.contains('on'));
  // 回归保护：chips 若每次刷新都被整体重建，外部持有的节点引用会失效，
  // 悬停/焦点状态也会闪烁。这里锁死「节点引用保持稳定」。
  check('chips 节点未被重建（引用稳定）', chipOf(0) === chipNode0 && chipOf(1) === chipNode1);

  chipOf(5).click();
  await waitFor(() => doc.querySelectorAll('#sbcOut tbody tr').length === 2, '选中 2 个分类');
  check('选中两个分类后为 2 行', doc.querySelectorAll('#sbcOut tbody tr').length === 2,
    '实际 ' + doc.querySelectorAll('#sbcOut tbody tr').length);
  check('两个 chip 均高亮', chipOf(0).classList.contains('on') && chipOf(5).classList.contains('on'));

  const filtered = [...doc.querySelectorAll('#sbcOut tbody tr td:first-child')].map((t) => t.textContent);
  check('只返回所选分类', filtered.length === 2 &&
    filtered.every((n) => n === '貂皮大衣' || n === '皮草围巾'), filtered.join(','));
  console.log('       筛选结果：' + filtered.join('  +  '));
  check('「未选择」提示已隐藏', !doc.querySelector('#sbcCats .sbc-note'));

  doc.querySelector('#sbcAll').click();
  await waitFor(() => doc.querySelectorAll('#sbcOut tbody tr').length === 8, '全选');
  check('全选后恢复 8 行', doc.querySelectorAll('#sbcOut tbody tr').length === 8);
  check('全选后所有 chip 高亮',
    [...doc.querySelectorAll('#sbcCats button[data-cid]')].every((b) => b.classList.contains('on')));

  doc.querySelector('#sbcNone').click();
  await waitFor(() => doc.querySelectorAll('#sbcOut tbody tr').length === 8, '清空恢复全部');
  check('清空后「未选择」提示回归', !!doc.querySelector('#sbcCats .sbc-note'));
  check('清空后无 chip 高亮',
    [...doc.querySelectorAll('#sbcCats button[data-cid]')].every((b) => !b.classList.contains('on')));

  // ---- 8. 环比渲染 ----
  console.log('\n8. 环比标签');
  const deltas = [...doc.querySelectorAll('#sbcOut .sbc-delta, #sbcOut .sbc-na')];
  check('存在环比标签', deltas.length > 0, '实际 ' + deltas.length);
  const classes = [...new Set(deltas.map((d) => d.className))];
  check('环比类名合法', classes.every((c) => /sbc-(delta (up|down|flat)|na)/.test(c)), classes.join(' | '));
  console.log('       抽样：' + deltas.slice(0, 4).map((d) => d.textContent).join(' / '));

  // ---- 9. 运行时报错 ----
  console.log('\n9. 运行时报错检查');
  check('页面执行期间无 JS 错误', errors.length === 0, errors.slice(0, 3).join(' ;; '));

  console.log('\n' + '='.repeat(66));
  console.log('结果：通过 ' + ok + ' 项，失败 ' + fail + ' 项');
  console.log('='.repeat(66));

  dom.window.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error('\n测试异常中断：' + e.message);
  process.exit(2);
});
