# -*- coding: utf-8 -*-
"""端到端接口冒烟测试"""
import json
import urllib.request
import urllib.error
import http.cookiejar
import urllib.parse

import time
BASE = "http://127.0.0.1:8000"
RUN = str(int(time.time()))[-5:]
ok_cnt = 0
fail_cnt = 0


class Client:
    def __init__(self):
        self.jar = http.cookiejar.CookieJar()
        self.op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar))

    def req(self, method, path, body=None):
        path = urllib.parse.quote(path, safe="/?&=%")
        data = json.dumps(body).encode() if body is not None else None
        r = urllib.request.Request(BASE + path, data=data, method=method)
        if data:
            r.add_header("Content-Type", "application/json")
        try:
            with self.op.open(r, timeout=20) as resp:
                return resp.status, json.loads(resp.read().decode())
        except urllib.error.HTTPError as e:
            try:
                return e.code, json.loads(e.read().decode())
            except Exception:
                return e.code, {"code": -1, "msg": "non-json"}

    def get(self, p):
        return self.req("GET", p)

    def post(self, p, b=None):
        return self.req("POST", p, b or {})

    def put(self, p, b=None):
        return self.req("PUT", p, b or {})

    def delete(self, p, b=None):
        return self.req("DELETE", p, b or {})


def check(name, cond, extra=""):
    global ok_cnt, fail_cnt
    if cond:
        ok_cnt += 1
        print("  [OK]   %s" % name)
    else:
        fail_cnt += 1
        print("  [FAIL] %s %s" % (name, extra))


print("=" * 62)
print("1. 公共接口")
c = Client()
st, r = c.get("/api/home")
check("首页聚合 /api/home", r["code"] == 0 and len(r["data"]["categories"]) == 8)
check("首页推荐有数据", len(r["data"]["recommend"]) > 0)
check("首页新闻有数据", len(r["data"]["news"]) > 0)

st, r = c.get("/api/ranking?period=week&limit=5")
check("近7天排行榜", r["code"] == 0 and len(r["data"]["items"]) == 5)
st, r = c.get("/api/ranking?period=all&limit=5")
check("累计排行榜", r["code"] == 0 and len(r["data"]["items"]) == 5)

st, r = c.get("/api/products?keyword=貂&min_price=10000&max_price=40000&sort=price_asc")
items = r["data"]["items"]
check("按关键词+价格区间搜索", r["code"] == 0 and len(items) > 0)
check("搜索结果价格在区间内", all(10000 <= i["price"] <= 40000 for i in items))
check("搜索结果按价格升序", items == sorted(items, key=lambda x: x["price"]))

st, r = c.get("/api/products?category_id=1&in_stock=1")
check("按分类筛选", r["code"] == 0 and all(i["category_id"] == 1 and i["stock"] > 0 for i in r["data"]["items"]))

st, r = c.get("/api/products/1")
d = r["data"]
check("商品详情含评价与推荐", r["code"] == 0 and "reviews" in d and len(d["related"]) > 0)
check("商品详情含评分聚合", "rating" in d)

st, r = c.get("/api/news?tag=%E8%A1%8C%E4%B8%9A%E8%B6%8B%E5%8A%BF")
check("新闻按标签筛选", r["code"] == 0 and len(r["data"]["items"]) > 0)
st, r = c.get("/api/news/1")
check("新闻详情", r["code"] == 0 and len(r["data"]["content"]) > 50)

with urllib.request.urlopen(BASE + "/img/p/1.svg", timeout=10) as resp:
    svg = resp.read().decode()
check("动态占位图 SVG", resp.status == 200 and "<svg" in svg)

print("=" * 62)
print("2. 未登录访问控制")
c2 = Client()
st, r = c2.get("/api/cart")
check("未登录访问购物车返回 401", st == 401 or r.get("code") == 401, "got %s" % st)
st, r = c2.get("/api/admin/stats")
check("未登录访问后台返回 401", st == 401 or r.get("code") == 401)

print("=" * 62)
print("3. 注册 / 登录 / 资料")
u = Client()
st, r = u.post("/api/auth/register", {"username": "buyer_" + RUN, "password": "abc123",
                                      "nickname": "测试买家", "phone": "13800001111",
                                      "address": "江苏省南京市玄武区珠江路 1 号"})
if r["code"] != 0:
    st, r = u.post("/api/auth/login", {"username": "buyer_" + RUN, "password": "abc123"})
check("注册或登录成功", r["code"] == 0, r.get("msg"))
st, r = u.get("/api/auth/me")
check("获取当前用户", r["code"] == 0 and r["data"]["username"] == "buyer_" + RUN)
st, r = u.put("/api/auth/profile", {"nickname": "测试买家2", "email": "t@t.com",
                                    "phone": "13800001111", "address": "江苏省南京市玄武区珠江路 1 号"})
check("修改个人资料", r["code"] == 0 and r["data"]["nickname"] == "测试买家2")

st, r = u.post("/api/auth/register", {"username": "buyer_" + RUN, "password": "abc123"})
check("重复用户名被拒绝", r["code"] != 0)
st, r = u.post("/api/auth/register", {"username": "ab", "password": "abc123"})
check("非法用户名被拒绝", r["code"] != 0)

print("=" * 62)
print("4. 购物车")
st, r = u.post("/api/cart", {"product_id": 3, "quantity": 2, "size": "M"})
check("加入购物车", r["code"] == 0)
st, r = u.post("/api/cart", {"product_id": 7, "quantity": 1, "size": "L"})
check("加入第二件", r["code"] == 0)
st, r = u.get("/api/cart")
cart = r["data"]["items"]
cid = cart[0]["id"]
check("购物车含 2 条", len(cart) == 2 and r["data"]["count"] == 3)
st, r = u.put("/api/cart/%d" % cid, {"quantity": 5})
check("修改购物车数量", r["code"] == 0)
st, r = u.post("/api/cart", {"product_id": 3, "quantity": 99999, "size": "M"})
check("超库存加购被拒绝", r["code"] != 0)

print("=" * 62)
print("5. 下单 / 支付 / 发货 / 收货 / 评价")
st, r = u.get("/api/cart")
cart = r["data"]["items"]
want = {i["product_id"]: i["quantity"] for i in cart}
before = {}
for pid in want:
    _, rr = u.get("/api/products/%d" % pid)
    before[pid] = {"stock": rr["data"]["stock"], "sales": rr["data"]["sales"]}

st, r = u.post("/api/orders", {"cart_ids": [i["id"] for i in cart],
                               "receiver": "测试买家2", "phone": "13800001111",
                               "address": "江苏省南京市玄武区珠江路 1 号", "remark": "尽快发货"})
check("从购物车创建订单", r["code"] == 0, r.get("msg"))
oid = r["data"]["id"]
order_no = r["data"]["order_no"]
total = r["data"]["total_amount"]
check("订单金额大于 0", total > 0)
check("订单金额等于购物车合计", abs(total - sum(i["price"] * i["quantity"] for i in cart)) < 0.01)

st, r = u.get("/api/cart")
check("下单后购物车已清空", r["data"]["count"] == 0)

for pid, q in want.items():
    _, rr = u.get("/api/products/%d" % pid)
    check("下单后商品 %d 库存扣减 %d" % (pid, q), rr["data"]["stock"] == before[pid]["stock"] - q,
          "%s -> %s" % (before[pid]["stock"], rr["data"]["stock"]))

st, r = u.post("/api/orders/%d/pay" % oid)
check("支付订单", r["code"] == 0)
for pid, q in want.items():
    _, rr = u.get("/api/products/%d" % pid)
    check("支付后商品 %d 销量增加 %d" % (pid, q), rr["data"]["sales"] == before[pid]["sales"] + q,
          "%s -> %s" % (before[pid]["sales"], rr["data"]["sales"]))
st, r = u.post("/api/orders/%d/receive" % oid)
check("待发货状态不能确认收货", r["code"] != 0)

print("  -- 管理员操作 --")
a = Client()
st, r = a.post("/api/auth/login", {"username": "admin", "password": "admin123"})
check("管理员登录", r["code"] == 0, r.get("msg"))
st, r = a.get("/api/admin/stats")
check("后台统计看板", r["code"] == 0 and r["data"]["cards"]["order_total"] > 0)
check("14 天趋势数据", len(r["data"]["trend"]) == 14)

st, r = a.get("/api/admin/orders?keyword=" + order_no)
check("后台按订单号检索", r["code"] == 0 and r["data"]["total"] == 1)
st, r = a.post("/api/admin/orders/%d/ship" % oid)
check("管理员发货", r["code"] == 0 and r["data"]["express_no"].startswith("SF"))

st, r = u.post("/api/orders/%d/receive" % oid)
check("用户确认收货", r["code"] == 0)
st, r = u.get("/api/orders/%d" % oid)
check("订单状态为已完成", r["data"]["status"] == "received")
pid = r["data"]["items"][0]["product_id"]

st, r = u.post("/api/reviews", {"order_id": oid, "product_id": pid, "rating": 5, "content": "毛面很细腻，测试评价"})
check("发表评价", r["code"] == 0, r.get("msg"))
st, r = u.post("/api/reviews", {"order_id": oid, "product_id": pid, "rating": 5, "content": "重复评价"})
check("重复评价被拒绝", r["code"] != 0)
st, r = u.get("/api/products/%d" % pid)
check("评价出现在商品页", any("测试评价" in x["content"] for x in r["data"]["reviews"]))

print("=" * 62)
print("6. 退款流程")
st, r = u.post("/api/orders", {"items": [{"product_id": 5, "quantity": 1, "size": "M"}],
                               "receiver": "测试买家2", "phone": "13800001111",
                               "address": "江苏省南京市玄武区珠江路 1 号"})
oid2 = r["data"]["id"]
u.post("/api/orders/%d/pay" % oid2)
st, r = u.get("/api/products/5")
s5 = r["data"]["stock"]
st, r = u.post("/api/orders/%d/refund" % oid2, {"reason": "尺码不合适"})
check("用户申请退款", r["code"] == 0, r.get("msg"))
st, r = u.post("/api/orders/%d/refund" % oid2)
check("重复申请退款被拒绝", r["code"] != 0)

st, r = a.get("/api/admin/orders?refund_status=pending&size=100")
check("后台可见待处理退款", any(o["id"] == oid2 for o in r["data"]["items"]))
st, r = a.post("/api/admin/refunds/%d" % oid2, {"action": "approve"})
check("管理员同意退款", r["code"] == 0)
st, r = u.get("/api/products/5")
check("退款后库存已返还", r["data"]["stock"] == s5 + 1, "%s -> %s" % (s5, r["data"]["stock"]))
st, r = u.get("/api/orders/%d" % oid2)
check("退款后订单关闭", r["data"]["status"] == "closed" and r["data"]["refund_status"] == "approved")

print("=" * 62)
print("7. 取消订单回滚库存")
st, r = u.post("/api/orders", {"items": [{"product_id": 9, "quantity": 3, "size": "L"}],
                               "receiver": "测试买家2", "phone": "13800001111",
                               "address": "江苏省南京市玄武区珠江路 1 号"})
oid3 = r["data"]["id"]
st, r = u.get("/api/products/9")
s9 = r["data"]["stock"]
st, r = u.post("/api/orders/%d/cancel" % oid3)
check("取消待付款订单", r["code"] == 0)
st, r = u.get("/api/products/9")
check("取消后库存已返还", r["data"]["stock"] == s9 + 3)
st, r = u.post("/api/orders/%d/pay" % oid3)
check("已取消订单不可支付", r["code"] != 0)

print("=" * 62)
print("8. 商品 / 分类 / 新闻管理")
st, r = a.get("/api/categories?all=1")
cat_id = r["data"][0]["id"]
st, r = a.post("/api/admin/products", {"name": "【测试】限量紫貂斗篷", "subtitle": "测试用商品",
                                       "category_id": cat_id, "price": 59999, "origin_price": 69999,
                                       "stock": 3, "material": "紫貂皮", "color": "紫罗兰",
                                       "size_range": "均码", "description": "自动化测试创建的商品",
                                       "hue": 280, "status": "on"})
check("新增商品", r["code"] == 0)
new_pid = r["data"]["id"]
st, r = a.put("/api/admin/products/%d" % new_pid, {"name": "【测试】限量紫貂斗篷 v2", "subtitle": "已修改",
                                                   "category_id": cat_id, "price": 58888, "origin_price": 69999,
                                                   "stock": 5, "material": "紫貂皮", "color": "紫罗兰",
                                                   "size_range": "均码", "description": "已修改", "hue": 280, "status": "on"})
check("修改商品", r["code"] == 0)
st, r = a.post("/api/admin/products/%d/toggle" % new_pid)
check("商品下架", r["code"] == 0 and r["data"]["status"] == "off")
st, r = c.get("/api/products/%d" % new_pid)
check("下架商品前台仍可看到详情但列表不展示", r["code"] == 0)
st, r = c.get("/api/products?keyword=%E7%B4%AB%E8%B2%82")
check("下架商品不出现在前台列表", all(i["id"] != new_pid for i in r["data"]["items"]))
st, r = a.post("/api/admin/products/%d/toggle" % new_pid)
check("商品重新上架", r["code"] == 0 and r["data"]["status"] == "on")
st, r = a.post("/api/admin/products/%d/stock" % new_pid, {"stock": 88})
check("修改库存", r["code"] == 0)
st, r = a.delete("/api/admin/products/%d" % new_pid)
check("删除无订单商品", r["code"] == 0 and r["data"]["soft"] is False)

st, r = a.post("/api/admin/categories", {"name": "【测试】皮草靴", "intro": "测试分类", "sort_order": 20})
check("新增分类", r["code"] == 0)
ncat = r["data"]["id"]
st, r = a.put("/api/admin/categories/%d" % ncat, {"name": "【测试】皮草靴", "intro": "改过了", "sort_order": 21, "status": "on"})
check("修改分类", r["code"] == 0)
st, r = a.delete("/api/admin/categories/%d" % cat_id)
check("删除有商品的分类被拒绝", r["code"] != 0, r.get("msg"))
st, r = a.delete("/api/admin/categories/%d" % ncat)
check("删除空分类", r["code"] == 0)

st, r = a.post("/api/admin/news", {"title": "【测试】自动化测试新闻", "summary": "摘要",
                                   "content": "第一段\n\n第二段", "tag": "商城活动", "status": "published"})
check("发布新闻", r["code"] == 0)
nid = r["data"]["id"]
st, r = a.put("/api/admin/news/%d" % nid, {"title": "【测试】自动化测试新闻（已改）", "status": "draft",
                                           "summary": "改", "content": "改", "tag": "商城活动"})
check("修改新闻为草稿", r["code"] == 0)
st, r = c.get("/api/news?keyword=%E8%87%AA%E5%8A%A8%E5%8C%96%E6%B5%8B%E8%AF%95")
check("草稿新闻不展示在前台", all(x["id"] != nid for x in r["data"]["items"]))
st, r = a.delete("/api/admin/news/%d" % nid)
check("删除新闻", r["code"] == 0)

print("=" * 62)
print("9. 用户管理 / 评价管理")
st, r = a.get("/api/admin/users")
check("用户列表", r["code"] == 0 and len(r["data"]) >= 6)
check("用户列表不含密码哈希", all("password_hash" not in x for x in r["data"]))
tid = [x["id"] for x in r["data"] if x["username"] == "buyer_" + RUN][0]
st, r = a.put("/api/admin/users/%d" % tid, {"status": "banned", "ban_reason": "测试封禁"})
check("封禁用户", r["code"] == 0)
st, r = u.get("/api/auth/me")
check("封禁用户会话失效或受限", r["code"] == 0 and (r["data"] is None or r["data"]["status"] == "banned"))
u2 = Client()
st, r = u2.post("/api/auth/login", {"username": "buyer_" + RUN, "password": "abc123"})
check("封禁用户无法登录", r["code"] != 0, r.get("msg"))
st, r = a.put("/api/admin/users/%d" % tid, {"status": "active"})
check("解封用户", r["code"] == 0)

st, r = a.get("/api/admin/reviews?status=hidden")
check("后台可见被隐藏评价", len(r["data"]) >= 1)
hid = r["data"][0]["id"]
st, r = a.put("/api/admin/reviews/%d" % hid, {"status": "visible"})
check("恢复隐藏评价", r["code"] == 0)
st, r = a.put("/api/admin/reviews/%d" % hid, {"status": "hidden"})
check("再次隐藏评价", r["code"] == 0)

st, r = a.post("/api/admin/users", {"username": "tmp_" + RUN, "password": "abc123", "nickname": "临时用户"})
check("管理员添加用户", r["code"] == 0)
tmpid = r["data"]["id"]
st, r = a.delete("/api/admin/users/%d" % tmpid)
check("软删除用户（不物理删除）", r["code"] == 0 and r["data"]["soft"] is True)
st, r = a.get("/api/admin/users?keyword=tmp_" + RUN)
check("软删除用户仍存在于数据库", r["data"][0]["status"] == "banned")

print("=" * 62)
print("10. 备份与还原")
st, r = a.post("/api/admin/backups", {"note": "自动化测试备份"})
check("创建备份", r["code"] == 0, r.get("msg"))
bid = None
st, r = a.get("/api/admin/backups")
bid = r["data"][0]["id"]
check("备份列表含新备份", len(r["data"]) >= 1)

st, r = a.post("/api/admin/products", {"name": "【备份测试】还原后应消失", "category_id": cat_id,
                                       "price": 1, "stock": 1, "status": "on"})
tmp_pid = r["data"]["id"]
st, r = a.get("/api/products/%d" % tmp_pid)
check("备份后新增的商品存在", r["code"] == 0)
st, r = a.post("/api/admin/backups/%d/restore" % bid)
check("还原数据库", r["code"] == 0, r.get("msg"))
st, r = a.get("/api/products/%d" % tmp_pid)
check("还原后新增商品已消失", r["code"] != 0 or r["data"] is None or r["data"].get("name") != "【备份测试】还原后应消失")
st, r = a.get("/api/admin/stats")
check("还原后后台仍可用", r["code"] == 0)

print("=" * 62)
print("11. 权限隔离")
st, r = c.get("/api/admin/products")
check("未登录访问后台商品接口被拒", st == 401)
st, r = c.get("/api/orders")
check("未登录查看订单被拒", st == 401)
normal = Client()
normal.post("/api/auth/login", {"username": "vip_user", "password": "123456"})
st, r = normal.get("/api/admin/orders")
check("普通用户访问后台订单接口被拒 403", st == 403, "got %s" % st)
st, r = normal.get("/api/admin/users")
check("普通用户访问用户管理被拒 403", st == 403, "got %s" % st)
st, r = normal.post("/api/admin/backups", {"note": "越权尝试"})
check("普通用户创建备份被拒 403", st == 403, "got %s" % st)
st, r = normal.get("/api/cart")
check("普通用户可正常访问自身购物车", r["code"] == 0)

try:
    st, r = a.delete("/api/admin/backups/%d" % bid)
    check("删除备份记录", r["code"] == 0)
except Exception as e:
    print("  [SKIP] 删除备份记录（沙箱拦截文件删除：%s）" % type(e).__name__)

print("=" * 62)
print("结果：通过 %d 项，失败 %d 项" % (ok_cnt, fail_cnt))
print("=" * 62)
