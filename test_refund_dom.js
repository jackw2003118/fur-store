/* ==========================================================================
   退货改造后的前端 DOM 渲染验证
   --------------------------------------------------------------------------
   用 jsdom 真实加载 admin.html#refunds 与 orders.html，执行页面脚本、走真实
   接口取数并渲染，确认新面板与明细行退货入口可用、且无 JS 运行时错误。

   运行（需先启动服务，并让 Node 找到 jsdom）：
     NODE_PATH=C:/Users/jackw/.workbuddy/binaries/node/workspace/node_modules \
       node test_refund_dom.js
   ========================================================================== */
const { JSDOM, CookieJar, VirtualConsole } = require('jsdom');
const BASE = 'http://127.0.0.1:8000';

let ok = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log('  [PASS] ' + name); }
  else { fail++; console.log('  [FAIL] ' + name + (extra ? '  → ' + extra : '')); }
}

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

async function login(username, password) {
  const r = await fetch(BASE + '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const body = await r.json();
  if (body.code !== 0) throw new Error('登录失败: ' + username + ' / ' + body.msg);
  const raw = r.headers.getSetCookie ? r.headers.getSetCookie() : [r.headers.get('set-cookie')];
  return raw.filter(Boolean).map((c) => c.split(';')[0]).join('; ');
}

async function makeDom(page, hash, cookie, errors) {
  const html = await fetch(BASE + page, { headers: { Cookie: cookie } }).then((r) => r.text());
  const jar = new CookieJar();
  jar.setCookieSync(cookie, BASE + '/');
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => errors.push('jsdomError: ' + e.message));
  vc.on('error', (...a) => errors.push('console.error: ' + a.map(String).join(' ')));
  const dom = new JSDOM(html, {
    url: BASE + page + hash,
    runScripts: 'dangerously',
    resources: 'usable',
    cookieJar: jar,
    pretendToBeVisual: true,
    virtualConsole: vc,
    beforeParse(win) { win.fetch = makeFetch(win); },
  });
  return dom;
}

(async () => {
  console.log('='.repeat(66));
  console.log('退货改造 · 前端 DOM 渲染验证');
  console.log('='.repeat(66));

  // ---- 后台退款面板 ----
  console.log('\n1. 管理后台 · 退货单面板');
  const errorsA = [];
  let ac;
  try { ac = await login('admin', 'admin123'); }
  catch (e) { ac = await login('admin', 'admin123'); }
  const domA = await makeDom('/admin.html', '#refunds', ac, errorsA);
  const docA = domA.window.document;
  await waitFor(() => docA.querySelector('#rfStatus'), '退货单面板渲染');
  check('状态筛选器渲染', !!docA.querySelector('#rfStatus'));
  check('关键字搜索框渲染', !!docA.querySelector('#rfKw'));
  check('三项 KPI 渲染', docA.querySelectorAll('#body .kpi').length === 3,
    String(docA.querySelectorAll('#body .kpi').length));
  const kpiText = docA.querySelector('#body .kpis').textContent;
  check('KPI 文案为新口径', /待处理退货单/.test(kpiText) && /每单只针对一种商品/.test(docA.querySelector('#body').textContent));
  const tableA = docA.querySelector('#body table');
  check('表头含退货单号 / 退货商品 / 数量',
    !!tableA && /退货单号/.test(tableA.textContent) && /退货商品/.test(tableA.textContent));
  const rowsA = docA.querySelectorAll('#body tbody tr').length;
  check('待处理退货单列表有数据行', rowsA > 0, 'rows=' + rowsA);
  check('每行含同意 / 拒绝 / 详情操作',
    docA.querySelectorAll('[data-ok]').length > 0 && docA.querySelectorAll('[data-view]').length > 0);
  const noCells = [...docA.querySelectorAll('#body tbody tr td:first-child')];
  const noTexts = noCells.map((td) => td.textContent.trim());
  const orderTexts = [...docA.querySelectorAll('#body tbody tr td:nth-child(2)')]
    .map((td) => td.textContent.trim());
  check('退货单号为 RF-<订单号>-NN 格式',
    noTexts.length > 0 && noTexts.every((t) => /^RF-FM\d+-\d{2,}$/.test(t)),
    noTexts.slice(0, 2).join(' | '));
  check('每行退货单号内嵌同排订单号',
    noTexts.every((t, i) => orderTexts[i] && t.includes(orderTexts[i])),
    noTexts[0] + ' / ' + orderTexts[0]);
  check('订单内序号以粗体突出', noCells.every((td) => !!td.querySelector('b')));
  check('列表内退货单号互不重复', new Set(noTexts).size === noTexts.length);
  check('后台页面执行无 JS 错误', errorsA.length === 0, errorsA.join(' | '));
  domA.window.close();

  // ---- 前台订单页 ----
  console.log('\n2. 我的订单 · 明细行退货入口');
  const errorsU = [];
  const uc = await login('vip_user', '123456');
  // 造一笔可退订单，确保页面上一定有「可退 N 件」
  const pr = await fetch(BASE + '/api/products?in_stock=1&size=100', { headers: { Cookie: uc } }).then((r) => r.json());
  const p = pr.data.items.find((x) => x.stock >= 2);
  const cr = await fetch(BASE + '/api/orders', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: uc },
    body: JSON.stringify({ items: [{ product_id: p.id, quantity: 2, size: 'M' }],
      receiver: 'DOM测试', phone: '13800003333', address: '北京市朝阳区测试路 1 号' }),
  }).then((r) => r.json());
  if (cr.code === 0) await fetch(BASE + '/api/orders/' + cr.data.id + '/pay', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: uc }, body: '{}',
  });

  const domU = await makeDom('/orders.html', '', uc, errorsU);
  const docU = domU.window.document;
  await waitFor(() => docU.querySelector('#list .order-card'), '订单列表渲染');
  const textU = docU.querySelector('#list').textContent;
  check('订单卡片渲染', !!docU.querySelector('#list .order-card'));
  check('明细行显示「可退 N 件」', /可退\s*\d+\s*件/.test(textU), textU.slice(0, 160));
  check('明细行出现「退这件」按钮', docU.querySelectorAll('[data-refund-item]').length > 0,
    String(docU.querySelectorAll('[data-refund-item]').length));
  check('订单卡片出现「申请退货」按钮', docU.querySelectorAll('[data-refund]').length > 0);

  // 点击「退这件」应弹出含商品选择与数量输入的对话框
  docU.querySelector('[data-refund-item]').click();
  await waitFor(() => docU.querySelector('#rfItem'), '退货弹窗渲染');
  check('弹窗含商品选择', !!docU.querySelector('#rfItem'));
  check('弹窗含数量输入', !!docU.querySelector('#rfQty'));
  check('弹窗显示预计退款金额', /¥/.test(docU.querySelector('#rfAmount').textContent));
  check('前台页面执行无 JS 错误', errorsU.length === 0, errorsU.join(' | '));
  domU.window.close();

  console.log('\n' + '='.repeat(66));
  console.log('结果：通过 ' + ok + ' 项，失败 ' + fail + ' 项');
  console.log('='.repeat(66));
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('验证异常:', e.message); process.exit(1); });
