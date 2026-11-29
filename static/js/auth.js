/* 登录 / 注册 */
(async function () {
  await initPage({ active: '' });
  const redirect = param('redirect', '/');

  // 已登录直接跳走
  if (Auth.user) { location.href = redirect; return; }

  function tab(t) {
    const isLogin = t === 'login';
    $('#loginForm').classList.toggle('hide', !isLogin);
    $('#regForm').classList.toggle('hide', isLogin);
    $$('#authTabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
    $('#authTitle').textContent = isLogin ? '欢迎回来' : '创建新账号';
    $('#authSub').textContent = isLogin ? '登录后即可加入购物车、下单与查看订单' : '注册即可享受会员价与售后保障';
  }
  $('#authTabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-t]');
    if (b) tab(b.dataset.t);
  });
  if (param('tab') === 'register') tab('register');

  const go = (msg) => {
    toast(msg, 'ok');
    setTimeout(() => location.href = redirect, 600);
  };

  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = f.querySelector('button');
    btn.disabled = true;
    try {
      const u = await apiPost('/api/auth/login', {
        username: f.username.value.trim(), password: f.password.value,
      });
      go('欢迎回来，' + (u.nickname || u.username));
    } catch (err) {
      toast(err.message, 'err');
      btn.disabled = false;
    }
  });

  $('#regForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    if (f.password.value !== f.password2.value) return toast('两次输入的密码不一致', 'err');
    const btn = f.querySelector('button');
    btn.disabled = true;
    try {
      await apiPost('/api/auth/register', {
        username: f.username.value.trim(), nickname: f.nickname.value.trim(),
        phone: f.phone.value.trim(), email: f.email.value.trim(),
        address: f.address.value.trim(), password: f.password.value,
      });
      go('注册成功，已自动登录');
    } catch (err) {
      toast(err.message, 'err');
      btn.disabled = false;
    }
  });
})();
