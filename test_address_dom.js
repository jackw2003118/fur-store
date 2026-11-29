/* 结算地址选择组件 DOM 验证（不依赖服务，mock /api/addresses） */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

let ok = 0, bad = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log('  ok   ' + name); }
  else { bad++; console.log(' FAIL  ' + name + (extra ? '  ' + extra : '')); }
}

const ADDRS = [
  { id: 11, label: '家', receiver: '张三', phone: '13800138000',
    province: '浙江省', city: '杭州市', district: '西湖区', detail: '文三路 100 号',
    full_address: '浙江省 杭州市 西湖区 文三路 100 号', is_default: 0 },
  { id: 22, label: '公司', receiver: '李四', phone: '13900139000',
    province: '北京市', city: '北京市', district: '朝阳区', detail: '建国路 8 号',
    full_address: '北京市 北京市 朝阳区 建国路 8 号', is_default: 1 },
];

(async () => {
  console.log('=== 结算地址选择组件 DOM 验证 ===');
  const dom = new JSDOM('<!doctype html><html><body><div id="m"></div></body></html>',
    { url: 'http://127.0.0.1:8000/' });
  const w = dom.window;
  const code = fs.readFileSync(path.join(__dirname, 'static/js/common.js'), 'utf8');
  // 同一词法作用域 + 局部 fetch，避免 eval 内的 fetch 落到 Node 原生实现
  const fetchSrc = 'async () => ({ json: async () => ({ code: 0, data: ' + JSON.stringify(ADDRS) + ' }) })';
  const runner = '(async () => {\nconst fetch = ' + fetchSrc + ';\n' + code +
    '\nreturn await initCheckoutAddresses();\n})()';
  const box = await w.eval(runner);
  check('渲染出地址簿条目', box.html.includes('张三') && box.html.includes('李四'));
  check('默认地址带「默认」标记', box.html.includes('默认'));
  check('提供「使用新地址」选项', box.html.includes('value="new"'));

  const el = w.document.getElementById('m');
  el.innerHTML = box.html + '<input id="ckRecv"><input id="ckPhone"><input id="ckAddr">';
  const m = { el };
  const u = { nickname: '测试用户', phone: '13700137000' };
  box.bind(m, u);
  const recv = w.document.getElementById('ckRecv');
  const phone = w.document.getElementById('ckPhone');
  const addr = w.document.getElementById('ckAddr');
  check('默认地址自动填充收货人', recv.value === '李四', recv.value);
  check('默认地址自动填充电话', phone.value === '13900139000', phone.value);
  check('默认地址自动填充完整地址', addr.value === ADDRS[1].full_address, addr.value);
  check('提交时携带默认地址编号', box.payload(m).address_id === 22);

  const radios = Array.from(el.querySelectorAll('[name=ckAddrId]'));
  const newOpt = radios.find((r) => r.value === 'new');
  newOpt.checked = true;
  newOpt.dispatchEvent(new w.Event('change'));
  check('切换到新地址后收货人回退为昵称', recv.value === '测试用户', recv.value);
  check('切换到新地址后地址栏清空', addr.value === '', addr.value);
  check('新地址不携带 address_id', !('address_id' in box.payload(m)));

  radios[0].checked = true;
  radios[0].dispatchEvent(new w.Event('change'));
  check('切回地址簿后重新回填', recv.value === '张三', recv.value);
  check('切回后携带对应地址编号', box.payload(m).address_id === 11);

  console.log('\n通过 %d 项，失败 %d 项', ok, bad);
  if (bad) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
