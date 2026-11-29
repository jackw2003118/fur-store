# -*- coding: utf-8 -*-
"""按明细行多次退货 — 端到端接口测试

覆盖：部分退货、同一订单多次退货、驳回后再申请、可退数量上限、
全退自动关单、库存销量按行回滚、退货单查询与权限隔离。
"""
import json
import time
import urllib.request
import urllib.error
import urllib.parse
import http.cookiejar

BASE = "http://127.0.0.1:8000"
RUN = str(int(time.time()))[-5:]
ok_cnt = fail_cnt = 0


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


def check(name, cond, extra=""):
    global ok_cnt, fail_cnt
    if cond:
        ok_cnt += 1
        print("  [OK]   %s" % name)
    else:
        fail_cnt += 1
        print("  [FAIL] %s %s" % (name, extra))


print("=" * 62)
print("A. 准备：注册买家、管理员登录、挑选两个有库存的商品")
u = Client()
st, r = u.post("/api/auth/register", {"username": "rf_" + RUN, "password": "abc123",
                                      "nickname": "退货测试", "phone": "13800002222",
                                      "address": "上海市静安区南京西路 100 号"})
if r["code"] != 0:
    st, r = u.post("/api/auth/login", {"username": "rf_" + RUN, "password": "abc123"})
check("买家注册/登录成功", r["code"] == 0, r.get("msg"))

a = Client()
st, r = a.post("/api/auth/login", {"username": "admin", "password": "admin123"})
check("管理员登录成功", r["code"] == 0, r.get("msg"))

st, r = u.get("/api/products?in_stock=1&size=100")
pool = [p for p in r["data"]["items"] if p["stock"] >= 4]
check("找到两个库存充足的商品", len(pool) >= 2, "pool=%d" % len(pool))
p1, p2 = pool[0], pool[1]

st, r = u.get("/api/products/%d" % p1["id"])
s1, sales1 = r["data"]["stock"], r["data"]["sales"]
st, r = u.get("/api/products/%d" % p2["id"])
s2, sales2 = r["data"]["stock"], r["data"]["sales"]

print("=" * 62)
print("B. 下单一笔含两种商品的订单（A×2 + B×1）")
st, r = u.post("/api/orders", {"items": [
    {"product_id": p1["id"], "quantity": 2, "size": "M"},
    {"product_id": p2["id"], "quantity": 1, "size": "L"}],
    "receiver": "退货测试", "phone": "13800002222", "address": "上海市静安区南京西路 100 号"})
check("多商品订单创建成功", r["code"] == 0, r.get("msg"))
oid = r["data"]["id"]
u.post("/api/orders/%d/pay" % oid)

st, r = u.get("/api/orders/%d" % oid)
o = r["data"]
items = {i["product_id"]: i for i in o["items"]}
it1, it2 = items[p1["id"]], items[p2["id"]]
check("订单详情返回两条明细", len(o["items"]) == 2)
check("明细含可退数量", it1["refundable"] == 2 and it2["refundable"] == 1,
      "%s / %s" % (it1["refundable"], it2["refundable"]))
check("初始无退货单", o["refunds"] == [])

print("=" * 62)
print("C. 申请参数校验")
st, r = u.post("/api/orders/%d/refund" % oid,
               {"order_item_id": it1["id"], "quantity": 3, "reason": "超量测试"})
check("超出可退数量被拒", r["code"] != 0, r.get("msg"))
st, r = u.post("/api/orders/%d/refund" % oid,
               {"order_item_id": 99999999, "quantity": 1, "reason": "错误明细"})
check("非本订单的明细被拒", r["code"] != 0, r.get("msg"))
st, r = u.post("/api/orders/%d/refund" % oid,
               {"order_item_id": it1["id"], "quantity": 0, "reason": "零数量"})
check("退货数量为 0 被拒", r["code"] != 0, r.get("msg"))

print("=" * 62)
print("D. 第一次退货：A 商品退 1 件（部分退货）")
st, r = u.post("/api/orders/%d/refund" % oid,
               {"order_item_id": it1["id"], "quantity": 1, "reason": "尺码不合适"})
check("按明细行申请退货成功", r["code"] == 0, r.get("msg"))
rf1 = r["data"]["id"]
check("退货金额取下单快照单价", abs(r["data"]["amount"] - p1["price"]) < 0.01,
      "%s vs %s" % (r["data"]["amount"], p1["price"]))
check("退货单包含编号与数量", bool(r["data"]["refund_no"]) and r["data"]["quantity"] == 1)
order_no = o["order_no"]
rf_no1 = r["data"]["refund_no"]
check("退货单号内嵌所属订单号", rf_no1.startswith("RF-" + order_no + "-"), rf_no1)
check("首张退货单序号为 01", rf_no1 == "RF-" + order_no + "-01", rf_no1)

st, r = u.post("/api/orders/%d/refund" % oid,
               {"order_item_id": it2["id"], "quantity": 1, "reason": "并发测试"})
check("存在待处理退货单时再次申请被拒", r["code"] != 0, r.get("msg"))

st, r = u.get("/api/orders/%d/refunds" % oid)
check("顾客可查看本单退货单", r["code"] == 0 and len(r["data"]) == 1)
st, r = a.get("/api/admin/refunds?status=pending&size=100")
check("后台退货单列表可见该单", r["code"] == 0 and any(x["id"] == rf1 for x in r["data"]["items"]))

st, r = a.post("/api/admin/refunds/%d" % rf1, {"action": "approve", "note": "同意"})
check("管理员按退货单 ID 审批通过", r["code"] == 0, r.get("msg"))
check("部分退货后订单未关闭", r["data"]["order_closed"] is False and r["data"]["remaining"] == 2,
      str(r.get("data")))

st, r = u.get("/api/orders/%d" % oid)
o = r["data"]
check("订单状态保持已支付", o["status"] == "paid", o["status"])
check("A 行已退 1 件、仍可退 1 件",
      o["items"][0]["refunded_qty"] == 1 and o["items"][0]["refundable"] == 1,
      str([(x["refunded_qty"], x["refundable"]) for x in o["items"]]))
check("B 行未受影响", o["items"][1]["refunded_qty"] == 0 and o["items"][1]["refundable"] == 1)

st, r = u.get("/api/products/%d" % p1["id"])
check("库存按 1 件返还（非整行 2 件）", r["data"]["stock"] == s1 - 1,
      "%s -> %s" % (s1 - 2, r["data"]["stock"]))
check("销量按 1 件回滚", r["data"]["sales"] == sales1 + 1,
      "%s -> %s" % (sales1 + 2, r["data"]["sales"]))

print("=" * 62)
print("E. 第二次退货：换一种商品 B，并测试驳回后再申请")
st, r = u.post("/api/orders/%d/refund" % oid,
               {"order_item_id": it2["id"], "quantity": 1, "reason": "颜色不符"})
check("同一订单可再次申请（换商品）", r["code"] == 0, r.get("msg"))
check("第二张退货单序号递增为 02", r["data"]["refund_no"] == "RF-" + order_no + "-02",
      r["data"]["refund_no"])
rf2 = r["data"]["id"]
st, r = a.post("/api/admin/refunds/%d" % rf2, {"action": "approve"})
check("第二张退货单审批通过", r["code"] == 0 and r["data"]["remaining"] == 1, str(r.get("data")))
st, r = u.get("/api/orders/%d" % oid)
check("两次退货后订单仍未关闭", r["data"]["status"] == "paid", r["data"]["status"])

st, r = u.get("/api/products/%d" % p1["id"])
stock_before_reject = r["data"]["stock"]   # 此时为「基线 - 2 + 1」
st, r = u.post("/api/orders/%d/refund" % oid,
               {"order_item_id": it1["id"], "quantity": 1, "reason": "待驳回"})
check("驳回测试申请提交成功", r["code"] == 0, r.get("msg"))
rf3 = r["data"]["id"]
st, r = a.post("/api/admin/refunds/%d" % rf3, {"action": "reject", "note": "证据不足"})
check("管理员驳回退货单", r["code"] == 0, r.get("msg"))
st, r = u.get("/api/orders/%d" % oid)
check("驳回不改变已退数量", r["data"]["items"][0]["refunded_qty"] == 1,
      str([(x["refunded_qty"], x["refundable"]) for x in r["data"]["items"]]))
st, r = u.get("/api/products/%d" % p1["id"])
check("驳回不回滚库存", r["data"]["stock"] == stock_before_reject,
      "%s -> %s" % (stock_before_reject, r["data"]["stock"]))
st, r = u.post("/api/orders/%d/refund" % oid,
               {"order_item_id": it1["id"], "quantity": 1, "reason": "重新申请"})
check("驳回后可再次申请", r["code"] == 0, r.get("msg"))
rf4 = r["data"]["id"]
check("重新申请生成新的退货单", rf4 != rf3)
check("驳回后重申请仍按序号递增为 04", r["data"]["refund_no"] == "RF-" + order_no + "-04",
      r["data"]["refund_no"])

print("=" * 62)
print("F. 第三次退货：退完最后 1 件，订单自动关闭")
st, r = a.post("/api/admin/refunds/%d" % rf4, {"action": "approve"})
check("最后一张退货单审批通过", r["code"] == 0, r.get("msg"))
check("全部退完后订单关闭", r["data"]["order_closed"] is True and r["data"]["remaining"] == 0,
      str(r.get("data")))
st, r = u.get("/api/orders/%d" % oid)
check("订单状态变为 closed", r["data"]["status"] == "closed", r["data"]["status"])
check("所有明细行均已退完", all(i["refundable"] == 0 for i in r["data"]["items"]))
st, r = u.post("/api/orders/%d/refund" % oid,
               {"order_item_id": it1["id"], "quantity": 1, "reason": "退完再退"})
check("无可退商品时申请被拒", r["code"] != 0, r.get("msg"))

st, r = u.get("/api/orders/%d/refunds" % oid)
approved = [x for x in r["data"] if x["status"] == "approved"]
check("累计 3 张已通过退货单", len(approved) == 3, str(len(approved)))
check("累计退款金额等于 2×A单价 + 1×B单价",
      abs(sum(x["amount"] for x in approved) - (2 * p1["price"] + p2["price"])) < 0.01,
      str(sum(x["amount"] for x in approved)))
st, r = u.get("/api/products/%d" % p1["id"])
check("A 商品库存与销量最终回到基线",
      r["data"]["stock"] == s1 and r["data"]["sales"] == sales1,
      "%s/%s vs %s/%s" % (r["data"]["stock"], r["data"]["sales"], s1, sales1))
st, r = u.get("/api/products/%d" % p2["id"])
check("B 商品库存与销量最终回到基线",
      r["data"]["stock"] == s2 and r["data"]["sales"] == sales2,
      "%s/%s vs %s/%s" % (r["data"]["stock"], r["data"]["sales"], s2, sales2))

print("=" * 62)
print("G. 权限与筛选")
other = Client()
other.post("/api/auth/login", {"username": "vip_user", "password": "123456"})
st, r = other.get("/api/orders/%d/refunds" % oid)
check("他人不能查看本单退货单", r["code"] != 0 or st in (401, 403, 404), str(st))
st, r = other.get("/api/admin/refunds")
check("普通用户访问后台退货单被拒 403", st == 403 or r.get("code") == 403, str(st))
st, r = a.get("/api/admin/refunds?status=approved&size=100")
check("后台按已退款筛选", r["code"] == 0 and all(x["status"] == "approved" for x in r["data"]["items"]))
st, r = a.get("/api/admin/refunds?status=rejected&size=100")
check("后台按驳回筛选", r["code"] == 0 and all(x["status"] == "rejected" for x in r["data"]["items"]))
st, r = a.get("/api/admin/refunds?status=all&size=100")
check("后台可查全部退货单", r["code"] == 0 and r["data"]["total"] >= 4, str(r["data"]["total"]))

print("=" * 62)
print("H. 退货单号规则：内嵌订单号 + 订单内递增序号")
st, r = u.get("/api/orders/%d/refunds" % oid)
mine = r["data"]
check("本订单 4 张退货单号互不相同",
      len({x["refund_no"] for x in mine}) == len(mine) == 4,
      str([x["refund_no"] for x in mine]))
check("每张退货单号都内嵌所属订单号",
      all(x["refund_no"].startswith("RF-" + order_no + "-") for x in mine),
      str([x["refund_no"] for x in mine]))
check("同一订单多次退货序号依次为 01—04",
      sorted(x["refund_no"].rsplit("-", 1)[-1] for x in mine) == ["01", "02", "03", "04"],
      str([x["refund_no"] for x in mine]))
st, r = a.get("/api/admin/refunds?status=all&size=100")
all_rf = r["data"]["items"]
check("后台全部退货单号唯一", len({x["refund_no"] for x in all_rf}) == len(all_rf))
check("后台每张退货单号都内嵌其订单号",
      all(x["refund_no"].startswith("RF-" + x["order_no"] + "-") for x in all_rf),
      str([x["refund_no"] for x in all_rf[:2]]))
check("不同订单不会出现相同退货单号前缀",
      len({x["refund_no"].rsplit("-", 1)[0] for x in all_rf}) == len({x["order_no"] for x in all_rf}))
st, r = a.get("/api/admin/refunds?keyword=" + order_no + "&status=all&size=100")
check("按订单号可检出该订单全部退货单",
      r["code"] == 0 and r["data"]["total"] == 4 and
      all(x["order_no"] == order_no for x in r["data"]["items"]), str(r["data"]["total"]))

print("=" * 62)
print("结果：通过 %d 项，失败 %d 项" % (ok_cnt, fail_cnt))
print("=" * 62)
raise SystemExit(1 if fail_cnt else 0)
