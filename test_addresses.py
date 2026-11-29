# -*- coding: utf-8 -*-
"""地址簿回归测试：CRUD / 默认唯一 / 越权隔离 / 下单快照。

测试账号在运行时自行注册，不依赖数据库中的既有账号。
运行前需先启动服务：python server.py
"""
import http.cookiejar
import json
import time
import urllib.error
import urllib.request

BASE = "http://127.0.0.1:8000"
OK, BAD = [], []


def check(name, cond, extra=""):
    (OK if cond else BAD).append(name)
    print(("  ok   " if cond else " FAIL  ") + name + ("  " + extra if extra else ""))


def client():
    jar = http.cookiejar.CookieJar()
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))


def call(op, path, method="GET", payload=None):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(BASE + path, data=data, method=method,
                                 headers={"Content-Type": "application/json"})
    try:
        with op.open(req, timeout=10) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        return json.loads(e.read().decode("utf-8"))


def signup(op, tag):
    name = "addr_%s_%d" % (tag, int(time.time() * 1000) % 100000000)
    r = call(op, "/api/auth/register", "POST", {
        "username": name, "password": "Test12345", "nickname": "地址测试" + tag,
        "phone": "13012345678", "address": "旧版资料地址 1 号"})
    check(tag + " 注册测试账号", r.get("code") == 0, r.get("msg", ""))
    return name


def new_addr(**kw):
    a = {"label": "家", "receiver": "张三", "phone": "13800138000",
         "province": "浙江省", "city": "杭州市", "district": "西湖区",
         "detail": "文三路 100 号", "is_default": 0}
    a.update(kw)
    return a


def main():
    print("=== 地址簿接口回归 ===")
    a, b = client(), client()
    signup(a, "A")
    signup(b, "B")

    r = call(a, "/api/addresses")
    check("初始地址簿为空", r.get("code") == 0 and r["data"] == [])

    r = call(a, "/api/addresses", "POST", new_addr())
    check("新增首条地址自动设为默认", r.get("code") == 0 and r["data"]["is_default"] == 1, r.get("msg", ""))
    first = r["data"]["id"]
    check("完整地址拼接正确", r["data"]["full_address"] == "浙江省 杭州市 西湖区 文三路 100 号",
          r["data"].get("full_address", ""))

    r = call(a, "/api/addresses", "POST", new_addr(label="公司", receiver="李四", is_default=1))
    check("新增第二条地址", r.get("code") == 0)
    second = r["data"]["id"]
    lst = call(a, "/api/addresses")["data"]
    defaults = [x for x in lst if x["is_default"]]
    check("每个用户只有一个默认地址", len(defaults) == 1 and defaults[0]["id"] == second)
    check("默认地址排在前面", lst[0]["id"] == second)

    r = call(a, "/api/addresses/%d" % first, "PUT", new_addr(label="老家", is_default=1))
    check("编辑并把旧地址设为默认", r.get("code") == 0 and r["data"]["label"] == "老家")
    lst = call(a, "/api/addresses")["data"]
    check("设默认后原默认被取消", not [x for x in lst if x["id"] == second][0]["is_default"])

    r = call(a, "/api/addresses/%d/default" % second, "POST")
    check("单独设置默认地址接口", r.get("code") == 0)
    lst = call(a, "/api/addresses")["data"]
    check("设置默认后仍只有一条默认", len([x for x in lst if x["is_default"]]) == 1)

    r = call(a, "/api/addresses/%d" % second, "DELETE")
    check("删除地址", r.get("code") == 0)
    lst = call(a, "/api/addresses")["data"]
    check("删除后剩余地址自动顶上默认", len(lst) == 1 and lst[0]["id"] == first and lst[0]["is_default"] == 1)

    r = call(a, "/api/addresses", "POST", {"receiver": "", "phone": "13800138000", "detail": "x"})
    check("缺少收货人时拒绝保存", r.get("code") != 0)
    r = call(b, "/api/addresses/%d" % first, "PUT", new_addr())
    check("不能修改他人地址", r.get("code") != 0)
    r = call(b, "/api/addresses/%d" % first, "DELETE")
    check("不能删除他人地址", r.get("code") != 0)
    r = call(b, "/api/addresses/%d/default" % first, "POST")
    check("不能把他人地址设为默认", r.get("code") != 0)

    # 下单快照
    r = call(a, "/api/products")
    data = r["data"]
    items = data["items"] if isinstance(data, dict) and "items" in data else data
    p = next((x for x in items if x.get("status") == "on" and x.get("stock", 0) > 0), None)
    check("取到可购买商品", p is not None)
    if p:
        call(a, "/api/cart", "POST", {"product_id": p["id"], "quantity": 1, "size": "M"})
        target = call(a, "/api/addresses")["data"][0]
        r = call(a, "/api/orders", "POST", {"address_id": target["id"], "remark": "地址簿下单"})
        check("使用地址簿地址下单", r.get("code") == 0, r.get("msg", ""))
        if r.get("code") == 0:
            oid = r["data"]["id"]
            o = call(a, "/api/orders/%d" % oid)["data"]
            check("订单保存收货人快照", o["receiver"] == target["receiver"], o.get("receiver", ""))
            check("订单保存电话快照", o["phone"] == target["phone"], o.get("phone", ""))
            check("订单保存完整地址快照", o["address"] == target["full_address"], o.get("address", ""))
            call(a, "/api/addresses/%d" % target["id"], "DELETE")
            o2 = call(a, "/api/orders/%d" % oid)["data"]
            check("删除地址不影响历史订单", o2["address"] == target["full_address"])

        r = call(a, "/api/orders", "POST", {"address_id": 99999999})
        check("无效地址编号被拒绝", r.get("code") != 0)
        call(a, "/api/cart", "POST", {"product_id": p["id"], "quantity": 1, "size": "M"})
        r = call(a, "/api/orders", "POST", {
            "receiver": "手动收货人", "phone": "13900139000", "address": "手动填写地址 88 号"})
        check("手动填写地址仍可下单", r.get("code") == 0, r.get("msg", ""))

    print("\n通过 %d 项，失败 %d 项" % (len(OK), len(BAD)))
    if BAD:
        print("失败项：" + "、".join(BAD))
        raise SystemExit(1)


if __name__ == "__main__":
    main()
