# -*- coding: utf-8 -*-
"""皮草商城 FurMall — 后端服务（Flask + SQLite）

启动:  python server.py            → http://127.0.0.1:8000
"""
import os
import re
import json
import random
import calendar
from datetime import datetime, timedelta
from functools import wraps

from flask import Flask, request, jsonify, session, send_from_directory, g, Response
from werkzeug.exceptions import HTTPException
from werkzeug.security import generate_password_hash, check_password_hash

import db as DB

APP_DIR = os.path.dirname(os.path.abspath(__file__))
STATIC_DIR = os.path.join(APP_DIR, "static")

app = Flask(__name__, static_folder=None)
app.secret_key = os.environ.get("SECRET_KEY") or "furmall-secret-key-2026-change-me-in-production"
app.config["JSON_AS_ASCII"] = False
app.config["PERMANENT_SESSION_LIFETIME"] = timedelta(days=7)
# 开发期禁用静态资源强缓存，改动 CSS/JS 后刷新即可生效
app.config["SEND_FILE_MAX_AGE_DEFAULT"] = 0


# ==========================================================================
# 基础工具
# ==========================================================================
def ok(data=None, **kw):
    # 始终保留 data 字段（未登录等场景为 null），
    # 避免前端把整个响应体误当成业务数据
    payload = {"code": 0, "msg": "ok", "data": data}
    payload.update(kw)
    return jsonify(payload)


def fail(msg="请求失败", code=1, status=200):
    return jsonify({"code": code, "msg": msg}), status


def rows(cur):
    return [dict(r) for r in cur.fetchall()]


def one(cur):
    r = cur.fetchone()
    return dict(r) if r else None


def body():
    return request.get_json(silent=True) or {}


class ApiError(Exception):
    def __init__(self, msg, code=1, status=200):
        self.msg, self.code, self.status = msg, code, status


@app.errorhandler(ApiError)
def _handle_api_error(e):
    return fail(e.msg, e.code, e.status)


@app.errorhandler(HTTPException)
def _handle_http_error(e):
    """404 / 405 这类协议级错误必须单独处理。

    下面的 Exception 兜底处理器会把 HTTPException 一并吞掉，
    导致浏览器请求 /favicon.ico 这类 404 被当作"服务器内部错误"打印整段堆栈，
    控制台刷满红色报错，看起来像启动失败。
    """
    code = e.code or 500
    if request.path.startswith("/api/"):
        return jsonify({"code": code, "msg": e.name}), code
    return e


@app.errorhandler(Exception)
def _handle_any_error(e):
    import traceback
    traceback.print_exc()
    return fail("服务器内部错误: %s" % e, 500, 500)


@app.before_request
def _before():
    g.db = DB.connect()


@app.teardown_request
def _teardown(exc):
    conn = getattr(g, "db", None)
    if conn is not None:
        conn.close()


def current_user():
    uid = session.get("uid")
    if not uid:
        return None
    return one(g.db.execute("SELECT * FROM users WHERE id=?", (uid,)))


def login_required(fn):
    @wraps(fn)
    def wrapper(*a, **kw):
        u = current_user()
        if not u:
            raise ApiError("请先登录", 401, 401)
        if u["status"] == "banned":
            session.clear()
            raise ApiError("该账号已被封禁，请联系管理员", 403, 403)
        g.user = u
        return fn(*a, **kw)
    return wrapper


def admin_required(fn):
    @wraps(fn)
    def wrapper(*a, **kw):
        u = current_user()
        if not u:
            raise ApiError("请先登录", 401, 401)
        if u["role"] != "admin":
            raise ApiError("需要管理员权限", 403, 403)
        g.user = u
        return fn(*a, **kw)
    return wrapper


def paginate(items, page, size):
    page = max(1, int(page or 1))
    size = max(1, min(100, int(size or 12)))
    total = len(items)
    return items[(page - 1) * size: page * size], total, page, size


def gen_order_no(conn):
    base = "FM" + datetime.now().strftime("%Y%m%d%H%M%S")
    for i in range(50):
        no = base + "%02d" % random.randint(0, 99)
        if not one(conn.execute("SELECT id FROM orders WHERE order_no=?", (no,))):
            return no
    return base + str(random.randint(1000, 9999))


# ==========================================================================
# 图片：动态生成 SVG 占位图（狐狸毛纹理 / 大衣剪影）
# ==========================================================================
def _fur_svg(hue, seed, kind="product"):
    h1, h2 = hue % 360, (hue + 26) % 360
    h3 = (hue + 200) % 360
    noise_seed = seed % 9999
    if kind == "product":
        art = """
  <clipPath id="clipCoat">
    <path d="M232,168 L368,168 C380,168 388,177 389,189 L410,500 C412,520 396,534 376,534 L224,534
             C204,534 188,520 190,500 L211,189 C212,177 220,168 232,168 Z"/>
    <g transform="translate(178,246) rotate(-13)"><rect x="-40" y="-88" width="80" height="180" rx="36"/></g>
    <g transform="translate(422,246) rotate(13)"><rect x="-40" y="-88" width="80" height="180" rx="36"/></g>
  </clipPath>
  <linearGradient id="coat" x1="0" y1="0" x2="0.6" y2="1">
    <stop offset="0" stop-color="hsl(H1,30%,72%)"/>
    <stop offset="0.5" stop-color="hsl(H2,26%,58%)"/>
    <stop offset="1" stop-color="hsl(H1,24%,46%)"/>
  </linearGradient>
  <radialGradient id="glow" cx="0.5" cy="0.36" r="0.62">
    <stop offset="0" stop-color="#ffffff" stop-opacity="0.62"/>
    <stop offset="1" stop-color="#ffffff" stop-opacity="0"/>
  </radialGradient>
""".replace("H1", str(h1)).replace("H2", str(h2))
        body = """
  <rect width="600" height="600" fill="url(#bg)"/>
  <rect width="600" height="600" filter="url(#fur)" opacity="0.55"/>
  <ellipse cx="300" cy="470" rx="168" ry="26" fill="hsl(H3,20%,40%)" opacity="0.14"/>
  <g>
    <g transform="translate(178,246) rotate(-13)"><rect x="-40" y="-88" width="80" height="180" rx="36" fill="url(#coat)"/></g>
    <g transform="translate(422,246) rotate(13)"><rect x="-40" y="-88" width="80" height="180" rx="36" fill="url(#coat)"/></g>
    <path d="M232,168 L368,168 C380,168 388,177 389,189 L410,500 C412,520 396,534 376,534 L224,534
             C204,534 188,520 190,500 L211,189 C212,177 220,168 232,168 Z" fill="url(#coat)"/>
    <path d="M300,168 L389,189 L410,500 C412,520 396,534 376,534 L300,534 Z" fill="#1a1010" opacity="0.10"/>
    <path d="M262,168 L300,250 L338,168 L320,160 L300,212 L280,160 Z" fill="#ffffff" opacity="0.42"/>
    <rect x="196" y="322" width="208" height="14" rx="7" fill="#ffffff" opacity="0.30"/>
    <g clip-path="url(#clipCoat)"><rect width="600" height="600" filter="url(#fur2)" opacity="0.5"/></g>
  </g>
  <rect width="600" height="600" fill="url(#glow)"/>
""".replace("H3", str(h3))
    elif kind == "news":
        art = """
  <linearGradient id="coat" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="hsl(H1,34%,64%)"/><stop offset="1" stop-color="hsl(H2,30%,44%)"/>
  </linearGradient>
""".replace("H1", str(h1)).replace("H2", str(h2))
        body = """
  <rect width="800" height="450" fill="url(#bg)"/>
  <rect width="800" height="450" filter="url(#fur)" opacity="0.5"/>
  <circle cx="640" cy="120" r="150" fill="#fff" opacity="0.14"/>
  <circle cx="150" cy="360" r="110" fill="#fff" opacity="0.10"/>
  <rect x="90" y="150" width="330" height="20" rx="10" fill="#fff" opacity="0.55"/>
  <rect x="90" y="196" width="470" height="14" rx="7" fill="#fff" opacity="0.34"/>
  <rect x="90" y="228" width="400" height="14" rx="7" fill="#fff" opacity="0.28"/>
  <rect x="90" y="260" width="250" height="14" rx="7" fill="#fff" opacity="0.22"/>
""".replace("H2", str(h2)).replace("H1", str(h1))
    else:  # avatar
        art = """
  <linearGradient id="coat" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="hsl(H1,52%,68%)"/><stop offset="1" stop-color="hsl(H2,48%,44%)"/>
  </linearGradient>
""".replace("H1", str(h1)).replace("H2", str(h2))
        body = '<rect width="200" height="200" fill="url(#coat)"/>'

    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" width="600" height="600">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="hsl({h1},30%,95%)"/>
      <stop offset="1" stop-color="hsl({h2},24%,85%)"/>
    </linearGradient>
    <filter id="fur" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.9 0.02" numOctaves="4" seed="{noise_seed}"/>
      <feColorMatrix type="saturate" values="0"/>
      <feComponentTransfer><feFuncA type="linear" slope="0.30"/></feComponentTransfer>
    </filter>
    <filter id="fur2" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="1.4 0.03" numOctaves="3" seed="{noise_seed + 7}"/>
      <feColorMatrix type="saturate" values="0"/>
      <feComponentTransfer><feFuncA type="linear" slope="0.34"/></feComponentTransfer>
    </filter>
    <linearGradient id="bg2" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="hsl({h1},30%,95%)"/><stop offset="1" stop-color="hsl({h2},24%,85%)"/>
    </linearGradient>
    <linearGradient id="coatFallback" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="hsl({h1},34%,64%)"/><stop offset="1" stop-color="hsl({h2},30%,44%)"/>
    </linearGradient>
    {art}
  </defs>
  {body}
</svg>"""


@app.route("/img/p/<int:pid>.svg")
def img_product(pid):
    row = one(g.db.execute("SELECT hue FROM products WHERE id=?", (pid,)))
    hue = row["hue"] if row else (pid * 37) % 360
    return Response(_fur_svg(hue, pid * 13 + 5, "product"), mimetype="image/svg+xml",
                    headers={"Cache-Control": "public, max-age=86400"})


@app.route("/img/n/<int:nid>.svg")
def img_news(nid):
    row = one(g.db.execute("SELECT hue FROM news WHERE id=?", (nid,)))
    hue = row["hue"] if row else (nid * 53) % 360
    return Response(_fur_svg(hue, nid * 29 + 3, "news"), mimetype="image/svg+xml",
                    headers={"Cache-Control": "public, max-age=86400"})


@app.route("/img/a/<seed>.svg")
def img_avatar(seed):
    h = sum(ord(c) for c in str(seed)) * 7 % 360
    return Response(_fur_svg(h, sum(ord(c) for c in str(seed)), "avatar"),
                    mimetype="image/svg+xml", headers={"Cache-Control": "public, max-age=86400"})


# 站点图标：酒红底 + 香槟金大衣剪影，与前端设计系统取同一套色值
FAVICON_SVG = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
<rect width="64" height="64" rx="14" fill="#5b2b3b"/>
<path d="M32 34 L27 25 L20 29 L20 53 L44 53 L44 29 L37 25 Z" fill="#d9bd8c"/>
<rect x="20" y="41" width="24" height="3" fill="#5b2b3b" opacity="0.5"/>
</svg>"""


@app.route("/favicon.ico")
@app.route("/img/favicon.svg")
def favicon():
    """浏览器默认会请求 /favicon.ico，不处理就会变成 404 刷屏。"""
    return Response(FAVICON_SVG, mimetype="image/svg+xml",
                    headers={"Cache-Control": "public, max-age=604800"})


# ==========================================================================
# 认证
# ==========================================================================
USERNAME_RE = re.compile(r"^[A-Za-z0-9_\u4e00-\u9fa5]{3,20}$")


@app.route("/api/auth/register", methods=["POST"])
def register():
    d = body()
    username = (d.get("username") or "").strip()
    password = d.get("password") or ""
    if not USERNAME_RE.match(username):
        raise ApiError("用户名需为 3-20 位字母、数字、下划线或中文")
    if len(password) < 6:
        raise ApiError("密码至少 6 位")
    if one(g.db.execute("SELECT id FROM users WHERE username=?", (username,))):
        raise ApiError("该用户名已被注册")
    cur = g.db.execute(
        """INSERT INTO users(username,password_hash,nickname,email,phone,address,role,status,created_at)
           VALUES(?,?,?,?,?,?, 'user','active',?)""",
        (username, generate_password_hash(password), d.get("nickname") or username,
         d.get("email", ""), d.get("phone", ""), d.get("address", ""), DB.now()))
    g.db.commit()
    uid = cur.lastrowid
    session.permanent = True
    session["uid"] = uid
    return ok({"id": uid, "username": username, "nickname": d.get("nickname") or username, "role": "user"})


@app.route("/api/auth/login", methods=["POST"])
def login():
    d = body()
    username = (d.get("username") or "").strip()
    password = d.get("password") or ""
    u = one(g.db.execute("SELECT * FROM users WHERE username=?", (username,)))
    if not u or not check_password_hash(u["password_hash"], password):
        raise ApiError("用户名或密码错误")
    if u["status"] == "banned":
        raise ApiError("该账号已被封禁：%s" % (u["ban_reason"] or "违反平台规定"))
    session.permanent = True
    session["uid"] = u["id"]
    return ok(_public_user(u))


@app.route("/api/auth/logout", methods=["POST"])
def logout():
    session.clear()
    return ok()


@app.route("/api/auth/me")
def me():
    u = current_user()
    if not u:
        return ok(None)
    return ok(_public_user(u))


def _public_user(u):
    return {
        "id": u["id"], "username": u["username"], "nickname": u["nickname"],
        "email": u["email"], "phone": u["phone"], "address": u["address"],
        "role": u["role"], "status": u["status"], "created_at": u["created_at"],
        "avatar": "/img/a/%s.svg" % u["username"],
    }


@app.route("/api/auth/profile", methods=["PUT"])
@login_required
def update_profile():
    d = body()
    fields = ["nickname", "email", "phone", "address"]
    vals = [(d.get(f) or "").strip() for f in fields]
    g.db.execute("UPDATE users SET nickname=?,email=?,phone=?,address=? WHERE id=?",
                 (*vals, g.user["id"]))
    g.db.commit()
    return ok(_public_user(current_user()))


@app.route("/api/auth/password", methods=["PUT"])
@login_required
def change_password():
    d = body()
    if not check_password_hash(g.user["password_hash"], d.get("old_password") or ""):
        raise ApiError("原密码不正确")
    new = d.get("new_password") or ""
    if len(new) < 6:
        raise ApiError("新密码至少 6 位")
    g.db.execute("UPDATE users SET password_hash=? WHERE id=?",
                 (generate_password_hash(new), g.user["id"]))
    g.db.commit()
    return ok()


# ==========================================================================
# 收货地址簿
#   地址簿只负责「维护常用地址」；订单仍保留 receiver/phone/address 快照，
#   这样日后用户改地址或删地址，都不会改写历史订单的收货信息。
# ==========================================================================
ADDR_FIELDS = ("label", "receiver", "phone", "province", "city", "district", "detail")


def _addr_text(a):
    """把结构化地址拼成订单快照用的完整地址文本。"""
    return " ".join(str(a.get(f) or "").strip() for f in ("province", "city", "district", "detail")
                    if str(a.get(f) or "").strip())


def _addr_view(a):
    d = dict(a)
    d["full_address"] = _addr_text(a)
    return d


def _addr_input(d):
    v = {f: (d.get(f) or "").strip() for f in ADDR_FIELDS}
    if not v["receiver"]:
        raise ApiError("请填写收货人")
    if not v["phone"]:
        raise ApiError("请填写联系电话")
    if not v["detail"]:
        raise ApiError("请填写详细地址")
    return v


def _clear_addr_default(conn, uid, except_id=None):
    if except_id is None:
        conn.execute("UPDATE addresses SET is_default=0 WHERE user_id=?", (uid,))
    else:
        conn.execute("UPDATE addresses SET is_default=0 WHERE user_id=? AND id<>?", (uid, except_id))


@app.route("/api/addresses", methods=["GET"])
@login_required
def address_list():
    rs = rows(g.db.execute(
        "SELECT * FROM addresses WHERE user_id=? ORDER BY is_default DESC, id DESC",
        (g.user["id"],)))
    return ok([_addr_view(a) for a in rs])


@app.route("/api/addresses", methods=["POST"])
@login_required
def address_create():
    d = body()
    v = _addr_input(d)
    uid = g.user["id"]
    has_any = one(g.db.execute("SELECT id FROM addresses WHERE user_id=? LIMIT 1", (uid,)))
    want_default = bool(d.get("is_default")) or not has_any
    if want_default:
        _clear_addr_default(g.db, uid)
    cur = g.db.execute(
        """INSERT INTO addresses(user_id,label,receiver,phone,province,city,district,detail,is_default,created_at)
           VALUES(?,?,?,?,?,?,?,?,?,?)""",
        (uid, v["label"], v["receiver"], v["phone"], v["province"], v["city"],
         v["district"], v["detail"], 1 if want_default else 0, DB.now()))
    g.db.commit()
    return ok(_addr_view(one(g.db.execute("SELECT * FROM addresses WHERE id=?", (cur.lastrowid,)))))


@app.route("/api/addresses/<int:aid>", methods=["PUT"])
@login_required
def address_update(aid):
    uid = g.user["id"]
    a = one(g.db.execute("SELECT * FROM addresses WHERE id=? AND user_id=?", (aid, uid)))
    if not a:
        raise ApiError("地址不存在", 404, 404)
    d = body()
    v = _addr_input(d)
    want_default = bool(d.get("is_default"))
    if want_default:
        _clear_addr_default(g.db, uid, except_id=aid)
    elif a["is_default"]:
        # 取消唯一的默认地址时，自动把另一条顶上，避免出现「没有默认地址」
        other = one(g.db.execute(
            "SELECT id FROM addresses WHERE user_id=? AND id<>? ORDER BY id LIMIT 1", (uid, aid)))
        if other:
            _clear_addr_default(g.db, uid)
            g.db.execute("UPDATE addresses SET is_default=1 WHERE id=?", (other["id"],))
    g.db.execute(
        """UPDATE addresses SET label=?,receiver=?,phone=?,province=?,city=?,district=?,detail=?,is_default=?
           WHERE id=? AND user_id=?""",
        (v["label"], v["receiver"], v["phone"], v["province"], v["city"], v["district"],
         v["detail"], 1 if want_default else 0, aid, uid))
    g.db.commit()
    return ok(_addr_view(one(g.db.execute("SELECT * FROM addresses WHERE id=?", (aid,)))))


@app.route("/api/addresses/<int:aid>", methods=["DELETE"])
@login_required
def address_delete(aid):
    uid = g.user["id"]
    a = one(g.db.execute("SELECT * FROM addresses WHERE id=? AND user_id=?", (aid, uid)))
    if not a:
        raise ApiError("地址不存在", 404, 404)
    g.db.execute("DELETE FROM addresses WHERE id=? AND user_id=?", (aid, uid))
    if a["is_default"]:
        other = one(g.db.execute(
            "SELECT id FROM addresses WHERE user_id=? ORDER BY id LIMIT 1", (uid,)))
        if other:
            g.db.execute("UPDATE addresses SET is_default=1 WHERE id=?", (other["id"],))
    g.db.commit()
    return ok()


@app.route("/api/addresses/<int:aid>/default", methods=["POST"])
@login_required
def address_set_default(aid):
    uid = g.user["id"]
    if not one(g.db.execute("SELECT id FROM addresses WHERE id=? AND user_id=?", (aid, uid))):
        raise ApiError("地址不存在", 404, 404)
    _clear_addr_default(g.db, uid)
    g.db.execute("UPDATE addresses SET is_default=1 WHERE id=?", (aid,))
    g.db.commit()
    return ok(_addr_view(one(g.db.execute("SELECT * FROM addresses WHERE id=?", (aid,)))))


# ==========================================================================
# 分类
# ==========================================================================
@app.route("/api/categories")
def categories():
    include_off = request.args.get("all") == "1"
    sql = """SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id=c.id AND p.status='on') AS product_count
             FROM categories c"""
    if not include_off:
        sql += " WHERE c.status='on'"
    sql += " ORDER BY c.sort_order, c.id"
    return ok(rows(g.db.execute(sql)))


# ==========================================================================
# 商品
# ==========================================================================
PRODUCT_SORT = {
    "default": "p.sort_weight DESC, p.id DESC",
    "sales": "p.sales DESC",
    "price_asc": "p.price ASC",
    "price_desc": "p.price DESC",
    "new": "p.created_at DESC, p.id DESC",
    "rating": "p.rating DESC",
}


def _product_query(include_off=False):
    args = request.args
    where, params = [], []
    if not include_off:
        where.append("p.status='on'")
    else:
        st = args.get("status")
        if st in ("on", "off"):
            where.append("p.status=?")
            params.append(st)
    cid = args.get("category_id")
    if cid:
        ids = [x for x in str(cid).split(",") if x.strip().isdigit()]
        if ids:
            where.append("p.category_id IN (%s)" % ",".join("?" * len(ids)))
            params += [int(x) for x in ids]
    kw = (args.get("keyword") or "").strip()
    if kw:
        where.append("(p.name LIKE ? OR p.subtitle LIKE ? OR p.material LIKE ? OR p.color LIKE ? OR p.description LIKE ?)")
        params += ["%%%s%%" % kw] * 5
    for key, op, col in (("min_price", ">=", "p.price"), ("max_price", "<=", "p.price")):
        v = args.get(key)
        if v not in (None, ""):
            try:
                where.append("%s %s ?" % (col, op))
                params.append(float(v))
            except ValueError:
                pass
    material = (args.get("material") or "").strip()
    if material:
        where.append("p.material LIKE ?")
        params.append("%%%s%%" % material)
    color = (args.get("color") or "").strip()
    if color:
        where.append("p.color LIKE ?")
        params.append("%%%s%%" % color)
    if args.get("in_stock") == "1":
        where.append("p.stock > 0")
    sql = """SELECT p.*, c.name AS category_name,
                    (SELECT ROUND(AVG(rating),1) FROM reviews r WHERE r.product_id=p.id AND r.status='visible') AS rating,
                    (SELECT COUNT(*) FROM reviews r WHERE r.product_id=p.id AND r.status='visible') AS review_count
             FROM products p LEFT JOIN categories c ON c.id=p.category_id"""
    if where:
        sql += " WHERE " + " AND ".join(where)
    sort = PRODUCT_SORT.get(args.get("sort"), PRODUCT_SORT["default"])
    sql += " ORDER BY " + sort
    # p.sort_weight 为虚拟排序字段：近 30 天真实成交数量（替代不存在的表列）
    sql = sql.replace("p.sort_weight", "(SELECT COUNT(*) FROM order_items oi JOIN orders o ON o.id=oi.order_id "
                                      "WHERE oi.product_id=p.id AND o.status IN ('paid','shipped','received') "
                                      "AND o.created_at >= datetime('now','-30 day'))")
    return sql, params


@app.route("/api/products")
def product_list():
    sql, params = _product_query()
    all_rows = rows(g.db.execute(sql, params))
    for r in all_rows:
        r["image"] = "/img/p/%d.svg" % r["id"]
    items, total, page, size = paginate(all_rows, request.args.get("page"), request.args.get("size"))
    return ok({"items": items, "total": total, "page": page, "size": size,
               "pages": (total + size - 1) // size if size else 1})


@app.route("/api/products/<int:pid>")
def product_detail(pid):
    r = one(g.db.execute(
        """SELECT p.*, c.name AS category_name,
                  (SELECT ROUND(AVG(rating),1) FROM reviews r WHERE r.product_id=p.id AND r.status='visible') AS rating,
                  (SELECT COUNT(*) FROM reviews r WHERE r.product_id=p.id AND r.status='visible') AS review_count
           FROM products p LEFT JOIN categories c ON c.id=p.category_id WHERE p.id=?""", (pid,)))
    if not r:
        raise ApiError("商品不存在", 404, 404)
    r["image"] = "/img/p/%d.svg" % pid
    r["images"] = ["/img/p/%d.svg" % pid] * 3
    r["reviews"] = rows(g.db.execute(
        """SELECT r.*, u.nickname, u.username FROM reviews r JOIN users u ON u.id=r.user_id
           WHERE r.product_id=? AND r.status='visible' ORDER BY r.id DESC LIMIT 20""", (pid,)))
    for rv in r["reviews"]:
        rv["avatar"] = "/img/a/%s.svg" % rv["username"]
    r["related"] = rows(g.db.execute(
        """SELECT id,name,price,subtitle,hue FROM products
           WHERE category_id=? AND id<>? AND status='on' ORDER BY sales DESC LIMIT 4""",
        (r["category_id"], pid)))
    for x in r["related"]:
        x["image"] = "/img/p/%d.svg" % x["id"]
    return ok(r)


@app.route("/api/products/<int:pid>/reviews")
def product_reviews(pid):
    rv = rows(g.db.execute(
        """SELECT r.*, u.nickname, u.username FROM reviews r JOIN users u ON u.id=r.user_id
           WHERE r.product_id=? AND r.status='visible' ORDER BY r.id DESC""", (pid,)))
    for r in rv:
        r["avatar"] = "/img/a/%s.svg" % r["username"]
    return ok(rv)


@app.route("/api/filters")
def filters():
    """前端筛选面板用的候选值"""
    mats = set()
    cols = set()
    for r in g.db.execute("SELECT material, color FROM products WHERE status='on'"):
        for m in (r["material"] or "").replace("，", "+").split("+"):
            if m.strip():
                mats.add(m.strip())
        for c in (r["color"] or "").replace("，", "/").split("/"):
            if c.strip():
                cols.add(c.strip())
    return ok({"materials": sorted(mats), "colors": sorted(cols)})


# ==========================================================================
# 排行榜 / 推荐 / 新闻  (首页)
# ==========================================================================
def _ranking(period, limit):
    if period == "week":
        days = 7
    elif period == "month":
        days = 30
    elif period == "season":
        days = 90
    else:
        days = None
    if days:
        sql = """SELECT p.id,p.name,p.subtitle,p.price,p.origin_price,p.hue,p.stock,
                        c.name AS category_name,
                        SUM(oi.quantity) AS sold,
                        COALESCE((SELECT ROUND(AVG(rating),1) FROM reviews r WHERE r.product_id=p.id AND r.status='visible'),5) AS rating
                 FROM order_items oi
                 JOIN orders o ON o.id=oi.order_id
                 JOIN products p ON p.id=oi.product_id
                 LEFT JOIN categories c ON c.id=p.category_id
                 WHERE o.created_at >= datetime('now', ?) AND o.status IN ('paid','shipped','received')
                 GROUP BY p.id ORDER BY sold DESC LIMIT ?"""
        rs = rows(g.db.execute(sql, ("-%d day" % days, limit)))
        if len(rs) < limit:
            seen = {r["id"] for r in rs}
            extra = rows(g.db.execute(
                """SELECT p.id,p.name,p.subtitle,p.price,p.origin_price,p.hue,p.stock,p.sales AS sold,
                          c.name AS category_name,
                          COALESCE((SELECT ROUND(AVG(rating),1) FROM reviews r WHERE r.product_id=p.id AND r.status='visible'),5) AS rating
                   FROM products p LEFT JOIN categories c ON c.id=p.category_id
                   WHERE p.status='on' ORDER BY p.sales DESC LIMIT ?""", (limit * 2,)))
            for e in extra:
                if len(rs) >= limit:
                    break
                if e["id"] not in seen:
                    rs.append(e)
    else:
        rs = rows(g.db.execute(
            """SELECT p.id,p.name,p.subtitle,p.price,p.origin_price,p.hue,p.stock,p.sales AS sold,
                      c.name AS category_name,
                      COALESCE((SELECT ROUND(AVG(rating),1) FROM reviews r WHERE r.product_id=p.id AND r.status='visible'),5) AS rating
               FROM products p LEFT JOIN categories c ON c.id=p.category_id
               WHERE p.status='on' ORDER BY p.sales DESC LIMIT ?""", (limit,)))
    for r in rs:
        r["image"] = "/img/p/%d.svg" % r["id"]
    return rs


@app.route("/api/ranking")
def ranking():
    period = request.args.get("period", "month")
    limit = int(request.args.get("limit", 10))
    return ok({"period": period, "items": _ranking(period, limit)})


@app.route("/api/recommend")
def recommend():
    limit = int(request.args.get("limit", 6))
    return ok(_ranking(request.args.get("period", "month"), limit))


@app.route("/api/home")
def home():
    cats = rows(g.db.execute(
        """SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id=c.id AND p.status='on') AS product_count
           FROM categories c WHERE c.status='on' ORDER BY c.sort_order, c.id"""))
    for c in cats:
        c["cover"] = "/img/p/%d.svg" % (c["id"] * 3 + 1)
    banner = _ranking("month", 4)
    rec = _ranking("month", 8)
    rank = _ranking("month", 8)
    new_products = rows(g.db.execute(
        """SELECT p.*, c.name AS category_name FROM products p LEFT JOIN categories c ON c.id=p.category_id
           WHERE p.status='on' ORDER BY p.created_at DESC, p.id DESC LIMIT 4"""))
    for p in new_products:
        p["image"] = "/img/p/%d.svg" % p["id"]
    news = rows(g.db.execute(
        "SELECT id,title,summary,tag,author,views,created_at FROM news WHERE status='published' ORDER BY created_at DESC LIMIT 4"))
    for n in news:
        n["cover"] = "/img/n/%d.svg" % n["id"]
    stats = one(g.db.execute(
        """SELECT (SELECT COUNT(*) FROM products WHERE status='on') AS products,
                  (SELECT COUNT(*) FROM users WHERE role='user' AND status='active') AS users,
                  (SELECT COUNT(*) FROM orders) AS orders,
                  (SELECT COUNT(*) FROM reviews WHERE status='visible') AS reviews"""))
    return ok({"categories": cats, "banner": banner, "recommend": rec, "ranking": rank,
               "new_products": new_products, "news": news, "stats": stats})


@app.route("/api/news")
def news_list():
    kw = (request.args.get("keyword") or "").strip()
    tag = (request.args.get("tag") or "").strip()
    sql = "SELECT id,title,summary,tag,author,hue,views,created_at FROM news WHERE status='published'"
    params = []
    if kw:
        sql += " AND (title LIKE ? OR summary LIKE ? OR content LIKE ?)"
        params += ["%%%s%%" % kw] * 3
    if tag:
        sql += " AND tag=?"
        params.append(tag)
    sql += " ORDER BY created_at DESC"
    rs = rows(g.db.execute(sql, params))
    for n in rs:
        n["cover"] = "/img/n/%d.svg" % n["id"]
    items, total, page, size = paginate(rs, request.args.get("page"), request.args.get("size") or 8)
    return ok({"items": items, "total": total, "page": page,
               "pages": (total + size - 1) // size if size else 1,
               "tags": [r["tag"] for r in g.db.execute("SELECT DISTINCT tag FROM news WHERE status='published'")]})


@app.route("/api/news/<int:nid>")
def news_detail(nid):
    n = one(g.db.execute("SELECT * FROM news WHERE id=?", (nid,)))
    if not n:
        raise ApiError("新闻不存在", 404, 404)
    g.db.execute("UPDATE news SET views=views+1 WHERE id=?", (nid,))
    g.db.commit()
    n["cover"] = "/img/n/%d.svg" % nid
    n["related"] = rows(g.db.execute(
        "SELECT id,title,created_at,tag FROM news WHERE id<>? AND status='published' ORDER BY created_at DESC LIMIT 5", (nid,)))
    return ok(n)


# ==========================================================================
# 购物车
# ==========================================================================
@app.route("/api/cart")
@login_required
def cart_list():
    rs = rows(g.db.execute(
        """SELECT ci.id, ci.product_id, ci.quantity, ci.size, ci.created_at,
                  p.name, p.price, p.stock, p.status, p.subtitle, p.hue
           FROM cart_items ci JOIN products p ON p.id=ci.product_id
           WHERE ci.user_id=? ORDER BY ci.id DESC""", (g.user["id"],)))
    for r in rs:
        r["image"] = "/img/p/%d.svg" % r["product_id"]
        r["subtotal"] = round(r["price"] * r["quantity"], 2)
    total = round(sum(r["subtotal"] for r in rs if r["status"] == "on"), 2)
    return ok({"items": rs, "total": total, "count": sum(r["quantity"] for r in rs)})


@app.route("/api/cart", methods=["POST"])
@login_required
def cart_add():
    d = body()
    pid = int(d.get("product_id") or 0)
    qty = max(1, int(d.get("quantity") or 1))
    size = (d.get("size") or "").strip()
    p = one(g.db.execute("SELECT * FROM products WHERE id=?", (pid,)))
    if not p:
        raise ApiError("商品不存在")
    if p["status"] != "on":
        raise ApiError("该商品已下架")
    exist = one(g.db.execute(
        "SELECT * FROM cart_items WHERE user_id=? AND product_id=? AND size=?", (g.user["id"], pid, size)))
    new_qty = qty + (exist["quantity"] if exist else 0)
    if new_qty > p["stock"]:
        raise ApiError("库存不足，当前仅剩 %d 件" % p["stock"])
    if exist:
        g.db.execute("UPDATE cart_items SET quantity=? WHERE id=?", (new_qty, exist["id"]))
    else:
        g.db.execute("INSERT INTO cart_items(user_id,product_id,quantity,size,created_at) VALUES(?,?,?,?,?)",
                     (g.user["id"], pid, qty, size, DB.now()))
    g.db.commit()
    cnt = one(g.db.execute("SELECT COALESCE(SUM(quantity),0) AS c FROM cart_items WHERE user_id=?",
                           (g.user["id"],)))["c"]
    return ok({"count": cnt})


@app.route("/api/cart/<int:cid>", methods=["PUT"])
@login_required
def cart_update(cid):
    d = body()
    qty = int(d.get("quantity") or 1)
    item = one(g.db.execute("SELECT * FROM cart_items WHERE id=? AND user_id=?", (cid, g.user["id"])))
    if not item:
        raise ApiError("购物车条目不存在")
    p = one(g.db.execute("SELECT stock FROM products WHERE id=?", (item["product_id"],)))
    if qty < 1:
        raise ApiError("数量至少为 1")
    if qty > p["stock"]:
        raise ApiError("库存不足，当前仅剩 %d 件" % p["stock"])
    g.db.execute("UPDATE cart_items SET quantity=? WHERE id=?", (qty, cid))
    g.db.commit()
    return ok()


@app.route("/api/cart/<int:cid>", methods=["DELETE"])
@login_required
def cart_delete(cid):
    g.db.execute("DELETE FROM cart_items WHERE id=? AND user_id=?", (cid, g.user["id"]))
    g.db.commit()
    return ok()


@app.route("/api/cart/clear", methods=["POST"])
@login_required
def cart_clear():
    g.db.execute("DELETE FROM cart_items WHERE user_id=?", (g.user["id"],))
    g.db.commit()
    return ok()


# ==========================================================================
# 订单
# ==========================================================================
ORDER_STATUS_TEXT = {"pending": "待付款", "paid": "待发货", "shipped": "待收货",
                     "received": "已完成", "closed": "已关闭"}
REFUND_TEXT = {"": "无", "pending": "退款中", "approved": "已退款",
               "rejected": "退款失败", "cancelled": "已撤回"}


def _refunded_qty(it):
    """兼容尚未升级的旧库行对象"""
    return it["refunded_qty"] if "refunded_qty" in it.keys() else 0


def _decorate_order_items(o):
    """给订单挂上明细，并计算每行还能退几件"""
    items = rows(g.db.execute("SELECT * FROM order_items WHERE order_id=? ORDER BY id", (o["id"],)))
    for it in items:
        it["image"] = "/img/p/%d.svg" % it["product_id"]
        it["refundable"] = max(0, it["quantity"] - _refunded_qty(it))
    o["items"] = items
    o["item_count"] = sum(i["quantity"] for i in items)
    return o


def _order_full(oid, user_id=None):
    sql = "SELECT * FROM orders WHERE id=?"
    params = [oid]
    if user_id:
        sql += " AND user_id=?"
        params.append(user_id)
    o = one(g.db.execute(sql, params))
    if not o:
        return None
    o["status_text"] = ORDER_STATUS_TEXT.get(o["status"], o["status"])
    o["refund_text"] = REFUND_TEXT.get(o["refund_status"], o["refund_status"])
    _decorate_order_items(o)
    o["refunds"] = rows(g.db.execute(
        """SELECT r.*, oi.product_name, oi.size FROM refunds r
           JOIN order_items oi ON oi.id=r.order_item_id
           WHERE r.order_id=? ORDER BY r.id DESC""", (oid,)))
    for r in o["refunds"]:
        r["status_text"] = REFUND_TEXT.get(r["status"], r["status"])
    return o


@app.route("/api/orders", methods=["GET"])
@login_required
def order_list():
    status = request.args.get("status")
    sql = "SELECT * FROM orders WHERE user_id=?"
    params = [g.user["id"]]
    if status and status != "all":
        if status == "refund":
            sql += " AND (refund_status<>'' OR id IN (SELECT order_id FROM refunds))"
        else:
            sql += " AND status=?"
            params.append(status)
    sql += " ORDER BY id DESC"
    rs = rows(g.db.execute(sql, params))
    # 一次性取回所有订单的退货单，避免逐单查询
    refund_map = {o["id"]: [] for o in rs}
    if refund_map:
        ph = ",".join("?" * len(refund_map))
        for r in rows(g.db.execute(
                """SELECT id,order_id,refund_no,status,quantity,amount,applied_at
                   FROM refunds WHERE order_id IN (%s) ORDER BY id DESC""" % ph,
                list(refund_map))):
            refund_map[r["order_id"]].append(r)
    for o in rs:
        o["status_text"] = ORDER_STATUS_TEXT.get(o["status"], o["status"])
        o["refund_text"] = REFUND_TEXT.get(o["refund_status"], o["refund_status"])
        _decorate_order_items(o)
        o["refunds"] = refund_map[o["id"]]
        o["pending_refund"] = any(r["status"] == "pending" for r in o["refunds"])
    return ok(rs)


@app.route("/api/orders/<int:oid>")
@login_required
def order_detail(oid):
    o = _order_full(oid, g.user["id"] if g.user["role"] != "admin" else None)
    if not o:
        raise ApiError("订单不存在", 404, 404)
    return ok(o)


def _create_order(items, receiver, phone, address, remark, conn, user_id):
    """items: [(product_id, quantity, size)]"""
    if not items:
        raise ApiError("请选择要购买的商品")
    total = 0.0
    prepared = []
    for pid, qty, size in items:
        p = one(conn.execute("SELECT * FROM products WHERE id=?", (pid,)))
        if not p:
            raise ApiError("商品不存在 (id=%s)" % pid)
        if p["status"] != "on":
            raise ApiError("商品「%s」已下架" % p["name"])
        qty = max(1, int(qty))
        if p["stock"] < qty:
            raise ApiError("商品「%s」库存不足，仅剩 %d 件" % (p["name"], p["stock"]))
        total += p["price"] * qty
        prepared.append((p, qty, size))
    total = round(total, 2)
    order_no = gen_order_no(conn)
    cur = conn.execute(
        """INSERT INTO orders(order_no,user_id,total_amount,status,receiver,phone,address,remark,created_at)
           VALUES(?,?,?,'pending',?,?,?,?,?)""",
        (order_no, user_id, total, receiver, phone, address, remark, DB.now()))
    oid = cur.lastrowid
    for p, qty, size in prepared:
        conn.execute("""INSERT INTO order_items(order_id,product_id,product_name,size,price,quantity)
                        VALUES(?,?,?,?,?,?)""", (oid, p["id"], p["name"], size, p["price"], qty))
        conn.execute("UPDATE products SET stock=stock-? WHERE id=?", (qty, p["id"]))
    return oid, order_no, total


@app.route("/api/orders", methods=["POST"])
@login_required
def order_create():
    d = body()
    conn = g.db
    # 优先使用地址簿中的地址；无论哪种方式，最终都把收货信息快照写入 orders
    addr_id = d.get("address_id")
    if addr_id not in (None, "", 0, "0"):
        try:
            addr_id = int(addr_id)
        except (TypeError, ValueError):
            raise ApiError("收货地址编号无效")
        a = one(conn.execute("SELECT * FROM addresses WHERE id=? AND user_id=?",
                             (addr_id, g.user["id"])))
        if not a:
            raise ApiError("收货地址不存在", 404, 404)
        receiver, phone, address = a["receiver"], a["phone"], _addr_text(a)
    else:
        receiver = (d.get("receiver") or g.user["nickname"] or g.user["username"]).strip()
        phone = (d.get("phone") or g.user["phone"] or "").strip()
        address = (d.get("address") or g.user["address"] or "").strip()
    if not receiver or not phone or not address:
        raise ApiError("请填写完整的收货人、电话与地址")
    if d.get("items"):   # 立即购买
        items = [(int(i["product_id"]), int(i.get("quantity", 1)), i.get("size", "")) for i in d["items"]]
    else:                # 从购物车下单
        cids = d.get("cart_ids")
        sql = """SELECT ci.product_id, ci.quantity, ci.size FROM cart_items ci
                 JOIN products p ON p.id=ci.product_id WHERE ci.user_id=? AND p.status='on'"""
        params = [g.user["id"]]
        if cids:
            ids = [int(x) for x in cids]
            sql += " AND ci.id IN (%s)" % ",".join("?" * len(ids))
            params += ids
        rows_ = rows(conn.execute(sql, params))
        items = [(r["product_id"], r["quantity"], r["size"]) for r in rows_]
        if not items:
            raise ApiError("购物车中没有可结算的商品")
    oid, order_no, total = _create_order(items, receiver, phone, address, d.get("remark", ""), conn, g.user["id"])
    if d.get("cart_ids"):
        ids = [int(x) for x in d["cart_ids"]]
        conn.execute("DELETE FROM cart_items WHERE user_id=? AND id IN (%s)" % ",".join("?" * len(ids)),
                     tuple([g.user["id"]] + ids))
    else:
        for pid, qty, size in items:
            conn.execute("DELETE FROM cart_items WHERE user_id=? AND product_id=? AND size=?",
                         (g.user["id"], pid, size))
    conn.commit()
    return ok({"id": oid, "order_no": order_no, "total_amount": total})


@app.route("/api/orders/<int:oid>/pay", methods=["POST"])
@login_required
def order_pay(oid):
    o = one(g.db.execute("SELECT * FROM orders WHERE id=? AND user_id=?", (oid, g.user["id"])))
    if not o:
        raise ApiError("订单不存在", 404, 404)
    if o["status"] != "pending":
        raise ApiError("当前订单状态不可支付")
    g.db.execute("UPDATE orders SET status='paid', paid_at=? WHERE id=?", (DB.now(), oid))
    for it in g.db.execute("SELECT product_id, quantity FROM order_items WHERE order_id=?", (oid,)):
        g.db.execute("UPDATE products SET sales=sales+? WHERE id=?", (it["quantity"], it["product_id"]))
    g.db.commit()
    return ok({"order_no": o["order_no"], "status": "paid"})


@app.route("/api/orders/<int:oid>/cancel", methods=["POST"])
@login_required
def order_cancel(oid):
    o = one(g.db.execute("SELECT * FROM orders WHERE id=? AND user_id=?", (oid, g.user["id"])))
    if not o:
        raise ApiError("订单不存在", 404, 404)
    if o["status"] not in ("pending", "paid"):
        raise ApiError("该订单已发货，无法取消，可申请退款")
    for it in rows(g.db.execute("SELECT product_id, quantity, refunded_qty FROM order_items WHERE order_id=?", (oid,))):
        # 已退货的部分库存早已返还，不能重复回滚
        qty = it["quantity"] - _refunded_qty(it)
        if qty <= 0:
            continue
        g.db.execute("UPDATE products SET stock=stock+? WHERE id=?", (qty, it["product_id"]))
        if o["status"] == "paid":
            g.db.execute("UPDATE products SET sales=MAX(sales-?,0) WHERE id=?", (qty, it["product_id"]))
    g.db.execute("UPDATE orders SET status='closed' WHERE id=?", (oid,))
    g.db.commit()
    return ok()


@app.route("/api/orders/<int:oid>/receive", methods=["POST"])
@login_required
def order_receive(oid):
    o = one(g.db.execute("SELECT * FROM orders WHERE id=? AND user_id=?", (oid, g.user["id"])))
    if not o:
        raise ApiError("订单不存在", 404, 404)
    if o["status"] != "shipped":
        raise ApiError("仅待收货订单可以确认收货")
    g.db.execute("UPDATE orders SET status='received', finished_at=? WHERE id=?", (DB.now(), oid))
    g.db.commit()
    return ok()


@app.route("/api/orders/<int:oid>/refund", methods=["POST"])
@login_required
def order_refund(oid):
    """按明细行申请退货：一次只针对一种商品，同一订单可多次申请。

    请求体 {order_item_id, quantity, reason}。为兼容旧调用，未传
    order_item_id 时自动选择首条仍可退的明细行，quantity 缺省为全部可退数量。
    """
    d = body()
    o = one(g.db.execute("SELECT * FROM orders WHERE id=? AND user_id=?", (oid, g.user["id"])))
    if not o:
        raise ApiError("订单不存在", 404, 404)
    if o["status"] not in ("paid", "shipped", "received"):
        raise ApiError("当前订单状态不可申请退款")
    if one(g.db.execute("SELECT id FROM refunds WHERE order_id=? AND status='pending'", (oid,))):
        raise ApiError("该订单已有待处理的退货申请")

    items = rows(g.db.execute("SELECT * FROM order_items WHERE order_id=? ORDER BY id", (oid,)))
    item_id = int(d.get("order_item_id") or 0)
    if item_id:
        it = next((x for x in items if x["id"] == item_id), None)
        if not it:
            raise ApiError("该订单中不存在此商品明细")
    else:
        it = next((x for x in items if x["quantity"] - _refunded_qty(x) > 0), None)
        if not it:
            raise ApiError("该订单商品已全部退完")
    refundable = it["quantity"] - _refunded_qty(it)
    raw_qty = d.get("quantity")
    try:
        qty = refundable if raw_qty in (None, "") else int(raw_qty)
    except (TypeError, ValueError):
        raise ApiError("退货数量必须是整数")
    if qty < 1 or qty > refundable:
        raise ApiError("该商品可退 %d 件，请填写 1—%d 之间的数量" % (refundable, refundable))
    reason = (d.get("reason") or "用户申请退款").strip()
    amount = round(qty * it["price"], 2)   # 取下单快照价，不取当前售价
    no = DB.gen_refund_no(g.db, oid)
    cur = g.db.execute(
        """INSERT INTO refunds(refund_no,order_id,order_item_id,user_id,
                               quantity,amount,status,reason,applied_at)
           VALUES(?,?,?,?,?,?,'pending',?,?)""",
        (no, oid, it["id"], g.user["id"], qty, amount, reason, DB.now()))
    # orders 上的旧字段降级为冗余汇总，业务判断一律以 refunds 表为准
    g.db.execute("UPDATE orders SET refund_status='pending', refund_reason=? WHERE id=?", (reason, oid))
    g.db.commit()
    return ok({"id": cur.lastrowid, "refund_no": no, "quantity": qty, "amount": amount})


@app.route("/api/orders/<int:oid>/refunds", methods=["GET"])
@login_required
def order_refunds(oid):
    """顾客查看某笔订单的全部退货单"""
    o = one(g.db.execute("SELECT id FROM orders WHERE id=? AND user_id=?", (oid, g.user["id"])))
    if not o:
        raise ApiError("订单不存在", 404, 404)
    rs = rows(g.db.execute(
        """SELECT r.*, oi.product_name, oi.size, oi.price AS item_price
           FROM refunds r JOIN order_items oi ON oi.id=r.order_item_id
           WHERE r.order_id=? ORDER BY r.id DESC""", (oid,)))
    for r in rs:
        r["status_text"] = REFUND_TEXT.get(r["status"], r["status"])
    return ok(rs)


@app.route("/api/reviews", methods=["POST"])
@login_required
def review_create():
    d = body()
    oid = int(d.get("order_id") or 0)
    pid = int(d.get("product_id") or 0)
    rating = max(1, min(5, int(d.get("rating") or 5)))
    content = (d.get("content") or "").strip()
    o = one(g.db.execute("SELECT * FROM orders WHERE id=? AND user_id=?", (oid, g.user["id"])))
    if not o or o["status"] != "received":
        raise ApiError("仅已完成订单可以评价")
    it = one(g.db.execute("SELECT * FROM order_items WHERE order_id=? AND product_id=?", (oid, pid)))
    if not it:
        raise ApiError("该订单中不存在此商品")
    if it["reviewed"]:
        raise ApiError("该商品已评价过")
    if not content:
        raise ApiError("请填写评价内容")
    g.db.execute("""INSERT INTO reviews(user_id,product_id,order_id,rating,content,status,created_at)
                    VALUES(?,?,?,?,?,'visible',?)""", (g.user["id"], pid, oid, rating, content, DB.now()))
    g.db.execute("UPDATE order_items SET reviewed=1 WHERE id=?", (it["id"],))
    g.db.commit()
    return ok()


@app.route("/api/reviews/mine")
@login_required
def my_reviews():
    rs = rows(g.db.execute(
        """SELECT r.*, p.name AS product_name FROM reviews r JOIN products p ON p.id=r.product_id
           WHERE r.user_id=? ORDER BY r.id DESC""", (g.user["id"],)))
    for r in rs:
        r["image"] = "/img/p/%d.svg" % r["product_id"]
    return ok(rs)


# ==========================================================================
# 管理后台
# ==========================================================================
@app.route("/api/admin/stats")
@admin_required
def admin_stats():
    c = g.db
    total_sales = one(c.execute(
        "SELECT COALESCE(SUM(total_amount),0) AS s FROM orders WHERE status IN ('paid','shipped','received')"))["s"]
    today = one(c.execute(
        "SELECT COALESCE(SUM(total_amount),0) AS s, COUNT(*) AS n FROM orders "
        "WHERE date(created_at)=date('now','localtime')"))["s"]
    cards = {
        "product_total": one(c.execute("SELECT COUNT(*) AS v FROM products"))["v"],
        "product_on": one(c.execute("SELECT COUNT(*) AS v FROM products WHERE status='on'"))["v"],
        "product_off": one(c.execute("SELECT COUNT(*) AS v FROM products WHERE status='off'"))["v"],
        "low_stock": one(c.execute("SELECT COUNT(*) AS v FROM products WHERE stock<=10"))["v"],
        "user_total": one(c.execute("SELECT COUNT(*) AS v FROM users WHERE role='user'"))["v"],
        "user_banned": one(c.execute("SELECT COUNT(*) AS v FROM users WHERE status='banned'"))["v"],
        "order_total": one(c.execute("SELECT COUNT(*) AS v FROM orders"))["v"],
        "order_pending_ship": one(c.execute("SELECT COUNT(*) AS v FROM orders WHERE status='paid'"))["v"],
        "order_refund": one(c.execute("SELECT COUNT(*) AS v FROM refunds WHERE status='pending'"))["v"],
        "sales_total": round(total_sales, 2),
        "sales_today": round(today, 2),
        "review_total": one(c.execute("SELECT COUNT(*) AS v FROM reviews WHERE status='visible'"))["v"],
        "review_hidden": one(c.execute("SELECT COUNT(*) AS v FROM reviews WHERE status='hidden'"))["v"],
        "news_total": one(c.execute("SELECT COUNT(*) AS v FROM news"))["v"],
        "category_total": one(c.execute("SELECT COUNT(*) AS v FROM categories"))["v"],
    }
    trend = []
    for i in range(13, -1, -1):
        d = (datetime.now() - timedelta(days=i)).strftime("%Y-%m-%d")
        r = one(c.execute(
            """SELECT COALESCE(SUM(total_amount),0) AS amount, COUNT(*) AS cnt FROM orders
               WHERE date(created_at)=? AND status IN ('paid','shipped','received')""", (d,)))
        trend.append({"date": d[5:], "amount": round(r["amount"], 2), "count": r["cnt"]})
    cat_dist = rows(c.execute(
        """SELECT c.name, COUNT(p.id) AS cnt, COALESCE(SUM(p.sales),0) AS sales
           FROM categories c LEFT JOIN products p ON p.category_id=c.id GROUP BY c.id ORDER BY sales DESC"""))
    hot = rows(c.execute(
        """SELECT p.name, p.sales FROM products p ORDER BY p.sales DESC LIMIT 8"""))
    status_dist = rows(c.execute(
        "SELECT status, COUNT(*) AS cnt FROM orders GROUP BY status"))
    for s in status_dist:
        s["text"] = ORDER_STATUS_TEXT.get(s["status"], s["status"])
    return ok({"cards": cards, "trend": trend, "category_dist": cat_dist,
               "hot": hot, "status_dist": status_dist,
               "recent_orders": [_order_full(o["id"]) for o in c.execute("SELECT id FROM orders ORDER BY id DESC LIMIT 5")]})


# --------------------------------------------------------------------------
# 分类 × 时间段 销售统计
#
# 口径约定（重要，改代码前先看这里）：
#  1. 计入销售的状态为 paid/shipped/received 三种，与看板其它口径一致。
#     待支付(pending)与已关闭(closed)不计入，避免虚增业绩。
#  2. 金额按「下单时间」归属，而非支付时间——种子数据里 paid_at 可能为空，
#     统一用 created_at 才能保证与订单列表对得上。
#  3. 金额取 order_items.price*quantity 汇总，而非 orders.total_amount。
#     原因：只有明细行才能归属到分类，用订单总额会导致各分类之和对不上总数。
#  4. 环比基准取「前一个等长周期」（本月 1-7 日 vs 上月 1-7 日），
#     而不是上一个完整自然周期，否则拿半个月去比人家一整月，结论是错的。
# --------------------------------------------------------------------------
PERIOD_TEXT = {"day": "本日", "week": "本周", "month": "本月",
               "quarter": "本季", "year": "本年", "3y": "近三年", "custom": "自定义"}
SALE_STATUS_SQL = "('paid','shipped','received')"


def _add_months(dt, n):
    """按自然月平移，日期越界时收敛到当月最后一天（3-31 减一月 → 2-28）。"""
    m = dt.month - 1 + n
    y = dt.year + m // 12
    m = m % 12 + 1
    return dt.replace(year=y, month=m, day=min(dt.day, calendar.monthrange(y, m)[1]))


def _period_range(period, start_arg=None, end_arg=None):
    """把时间段解析为闭区间 [start, end] + 环比对照区间 + 趋势粒度。

    预设时间段一律取「本周期至今」（end = 当前时刻）：未来的日期没有数据，
    截到当前既能避免趋势图出现一排空柱子，也让环比在同等进度下比较。
    """
    now = datetime.now()

    if period == "custom":
        try:
            s = datetime.strptime((start_arg or "").strip(), "%Y-%m-%d")
            e = datetime.strptime((end_arg or "").strip(), "%Y-%m-%d")
        except ValueError:
            raise ApiError("自定义时间段需要正确的起止日期，格式如 2026-01-01")
        if s > e:
            s, e = e, s
        e = e.replace(hour=23, minute=59, second=59)
        span = e - s
        if span.days > 1095:
            raise ApiError("自定义时间跨度不能超过 3 年")
        return {"text": "自定义", "start": s, "end": e,
                "gran": "month" if span.days > 92 else "day",
                "prev_start": s - span - timedelta(seconds=1),
                "prev_end": s - timedelta(seconds=1)}

    if period not in PERIOD_TEXT:
        raise ApiError("不支持的时间段：%s" % period)

    if period == "day":
        s = now.replace(hour=0, minute=0, second=0, microsecond=0)
        back = lambda d: d - timedelta(days=1)
        gran = "hour"
    elif period == "week":
        s = (now - timedelta(days=now.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)
        back = lambda d: d - timedelta(days=7)
        gran = "day"
    elif period == "month":
        s = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        back = lambda d: _add_months(d, -1)
        gran = "day"
    elif period == "quarter":
        s = now.replace(month=((now.month - 1) // 3) * 3 + 1, day=1,
                        hour=0, minute=0, second=0, microsecond=0)
        back = lambda d: _add_months(d, -3)
        gran = "month"
    elif period == "year":
        s = now.replace(month=1, day=1, hour=0, minute=0, second=0, microsecond=0)
        back = lambda d: _add_months(d, -12)
        gran = "month"
    else:  # 3y —— 近三个自然年
        s = _add_months(now.replace(month=1, day=1, hour=0, minute=0, second=0, microsecond=0), -24)
        back = lambda d: _add_months(d, -36)
        gran = "month"

    return {"text": PERIOD_TEXT[period], "start": s, "end": now, "gran": gran,
            "prev_start": back(s), "prev_end": back(now)}


def _cat_ids_filter(cat_ids):
    if not cat_ids:
        return "", []
    return " AND p.category_id IN (%s)" % ",".join("?" * len(cat_ids)), list(cat_ids)


def _cat_sales(start, end, cat_ids):
    """按分类汇总销量 / 销售额 / 订单数。"""
    extra, extra_params = _cat_ids_filter(cat_ids)
    sql = ("""SELECT p.category_id AS cid,
                     COALESCE(SUM(oi.quantity),0) AS qty,
                     COALESCE(SUM(oi.price*oi.quantity),0) AS amount,
                     COUNT(DISTINCT o.id) AS orders
              FROM order_items oi
              JOIN orders o    ON o.id = oi.order_id
              JOIN products p  ON p.id = oi.product_id
              WHERE o.created_at >= ? AND o.created_at <= ?
                AND o.status IN %s""" % SALE_STATUS_SQL) + extra + " GROUP BY p.category_id"
    params = [start.strftime("%Y-%m-%d %H:%M:%S"), end.strftime("%Y-%m-%d %H:%M:%S")] + extra_params
    return {r["cid"]: r for r in rows(g.db.execute(sql, params))}


def _cat_trend(start, end, gran, cat_ids):
    """趋势序列。桶由 Python 侧生成，保证没有数据的时段也会出现（补零）。"""
    fmt = {"hour": "%H:00", "day": "%Y-%m-%d", "month": "%Y-%m"}[gran]
    extra, extra_params = _cat_ids_filter(cat_ids)
    sql = ("""SELECT strftime(?, o.created_at) AS k,
                     COALESCE(SUM(oi.quantity),0) AS qty,
                     COALESCE(SUM(oi.price*oi.quantity),0) AS amount
              FROM order_items oi
              JOIN orders o   ON o.id = oi.order_id
              JOIN products p ON p.id = oi.product_id
              WHERE o.created_at >= ? AND o.created_at <= ?
                AND o.status IN %s""" % SALE_STATUS_SQL) + extra + " GROUP BY k"
    params = [fmt, start.strftime("%Y-%m-%d %H:%M:%S"), end.strftime("%Y-%m-%d %H:%M:%S")] + extra_params
    got = {r["k"]: r for r in rows(g.db.execute(sql, params))}

    if gran == "hour":
        keys = [("%02d:00" % h, "%02d:00" % h) for h in range(start.hour, end.hour + 1)]
    elif gran == "day":
        keys, d = [], start.date()
        while d <= end.date():
            keys.append((d.strftime("%Y-%m-%d"), d.strftime("%m-%d")))
            d += timedelta(days=1)
    else:
        keys, y, m = [], start.year, start.month
        while (y, m) <= (end.year, end.month):
            keys.append(("%04d-%02d" % (y, m), "%02d-%02d" % (y % 100, m)))
            y, m = (y + 1, 1) if m == 12 else (y, m + 1)

    # 桶太多时抽稀标签，避免横轴文字互相压住
    step = max(1, -(-len(keys) // 14))
    out = []
    for i, (key, label) in enumerate(keys):
        g_ = got.get(key, {})
        out.append({"label": label if i % step == 0 or i == len(keys) - 1 else "",
                    "full": key,
                    "qty": int(g_.get("qty", 0) or 0),
                    "amount": round(float(g_.get("amount", 0) or 0), 2)})
    return out


def _delta(cur, prev):
    """环比百分比。基期为 0 时无法计算，返回 None 由前端显示「—」。"""
    if not prev:
        return None
    return round((cur - prev) / float(prev) * 100, 1)


@app.route("/api/admin/sales-by-category")
@admin_required
def admin_sales_by_category():
    period = (request.args.get("period") or "month").strip()
    rng = _period_range(period, request.args.get("start"), request.args.get("end"))

    all_cats = rows(g.db.execute("SELECT id, name FROM categories ORDER BY sort_order, id, name"))
    known = {c["id"] for c in all_cats}
    picked = []
    for x in (request.args.get("categories") or "").split(","):
        x = x.strip()
        if x.isdigit() and int(x) in known:
            picked.append(int(x))

    cur = _cat_sales(rng["start"], rng["end"], picked)
    prev = _cat_sales(rng["prev_start"], rng["prev_end"], picked)

    items = []
    t_qty, t_amt, t_ord = 0, 0.0, 0
    p_qty, p_amt = 0, 0.0
    for c in all_cats:
        if picked and c["id"] not in picked:
            continue
        a, b = cur.get(c["id"], {}), prev.get(c["id"], {})
        qty = int(a.get("qty") or 0)
        amt = float(a.get("amount") or 0)
        items.append({
            "category_id": c["id"], "name": c["name"],
            "qty": qty, "amount": round(amt, 2), "orders": int(a.get("orders") or 0),
            "prev_qty": int(b.get("qty") or 0), "prev_amount": round(float(b.get("amount") or 0), 2),
        })
        t_qty += qty
        t_amt += amt
        t_ord += int(a.get("orders") or 0)
        p_qty += int(b.get("qty") or 0)
        p_amt += float(b.get("amount") or 0)

    items.sort(key=lambda x: (x["amount"], x["qty"]), reverse=True)
    for it in items:
        it["qty_share"] = round(it["qty"] / t_qty * 100, 1) if t_qty else 0
        it["amount_share"] = round(it["amount"] / t_amt * 100, 1) if t_amt else 0
        it["amount_delta"] = _delta(it["amount"], it["prev_amount"])
        it["qty_delta"] = _delta(it["qty"], it["prev_qty"])

    return ok({
        "period": period,
        "period_text": rng["text"],
        "start": rng["start"].strftime("%Y-%m-%d %H:%M:%S"),
        "end": rng["end"].strftime("%Y-%m-%d %H:%M:%S"),
        "prev_start": rng["prev_start"].strftime("%Y-%m-%d %H:%M:%S"),
        "prev_end": rng["prev_end"].strftime("%Y-%m-%d %H:%M:%S"),
        "gran": rng["gran"],
        "gran_text": {"hour": "按小时", "day": "按天", "month": "按月"}[rng["gran"]],
        "categories": [{"id": c["id"], "name": c["name"], "picked": c["id"] in picked}
                       for c in all_cats],
        "rows": items,
        "total": {"qty": t_qty, "amount": round(t_amt, 2), "orders": t_ord,
                  "prev_qty": p_qty, "prev_amount": round(p_amt, 2),
                  "qty_delta": _delta(t_qty, p_qty), "amount_delta": _delta(t_amt, p_amt)},
        "trend": _cat_trend(rng["start"], rng["end"], rng["gran"], picked),
    })


@app.route("/api/admin/products")
@admin_required
def admin_products():
    sql, params = _product_query(include_off=True)
    all_rows = rows(g.db.execute(sql, params))
    for r in all_rows:
        r["image"] = "/img/p/%d.svg" % r["id"]
    items, total, page, size = paginate(all_rows, request.args.get("page"), request.args.get("size") or 10)
    return ok({"items": items, "total": total, "page": page,
               "pages": (total + size - 1) // size if size else 1})


def _product_payload(d):
    return (
        (d.get("name") or "").strip(),
        (d.get("subtitle") or "").strip(),
        int(d.get("category_id") or 0) or None,
        float(d.get("price") or 0),
        float(d.get("origin_price") or 0),
        int(d.get("stock") or 0),
        (d.get("material") or "").strip(),
        (d.get("color") or "").strip(),
        (d.get("size_range") or "S/M/L").strip(),
        (d.get("description") or "").strip(),
        int(d.get("hue") or 20),
        d.get("status") if d.get("status") in ("on", "off") else "on",
    )


@app.route("/api/admin/products", methods=["POST"])
@admin_required
def admin_product_create():
    d = body()
    if not (d.get("name") or "").strip():
        raise ApiError("请填写商品名称")
    p = _product_payload(d)
    cur = g.db.execute(
        """INSERT INTO products(name,subtitle,category_id,price,origin_price,stock,material,color,
                                size_range,description,hue,status,created_at)
           VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)""", (*p, DB.now()))
    g.db.commit()
    return ok({"id": cur.lastrowid})


@app.route("/api/admin/products/<int:pid>", methods=["PUT"])
@admin_required
def admin_product_update(pid):
    d = body()
    if not one(g.db.execute("SELECT id FROM products WHERE id=?", (pid,))):
        raise ApiError("商品不存在", 404, 404)
    p = _product_payload(d)
    g.db.execute(
        """UPDATE products SET name=?,subtitle=?,category_id=?,price=?,origin_price=?,stock=?,material=?,
                  color=?,size_range=?,description=?,hue=?,status=? WHERE id=?""", (*p, pid))
    g.db.commit()
    return ok()


@app.route("/api/admin/products/<int:pid>", methods=["DELETE"])
@admin_required
def admin_product_delete(pid):
    used = one(g.db.execute("SELECT COUNT(*) AS c FROM order_items WHERE product_id=?", (pid,)))["c"]
    if used:
        # 有历史订单，改为下架而不是物理删除，保证订单数据完整
        g.db.execute("UPDATE products SET status='off' WHERE id=?", (pid,))
        g.db.execute("DELETE FROM cart_items WHERE product_id=?", (pid,))
        g.db.commit()
        return ok({"soft": True, "msg": "该商品存在历史订单，已改为下架处理"})
    g.db.execute("DELETE FROM cart_items WHERE product_id=?", (pid,))
    g.db.execute("DELETE FROM reviews WHERE product_id=?", (pid,))
    g.db.execute("DELETE FROM products WHERE id=?", (pid,))
    g.db.commit()
    return ok({"soft": False})


@app.route("/api/admin/products/<int:pid>/toggle", methods=["POST"])
@admin_required
def admin_product_toggle(pid):
    p = one(g.db.execute("SELECT status, name FROM products WHERE id=?", (pid,)))
    if not p:
        raise ApiError("商品不存在", 404, 404)
    new = "off" if p["status"] == "on" else "on"
    g.db.execute("UPDATE products SET status=? WHERE id=?", (new, pid))
    g.db.commit()
    return ok({"status": new, "msg": "「%s」已%s" % (p["name"], "下架" if new == "off" else "上架")})


@app.route("/api/admin/products/<int:pid>/stock", methods=["POST"])
@admin_required
def admin_product_stock(pid):
    d = body()
    stock = int(d.get("stock") or 0)
    if stock < 0:
        raise ApiError("库存不能为负")
    g.db.execute("UPDATE products SET stock=? WHERE id=?", (stock, pid))
    g.db.commit()
    return ok()


# ---- 订单管理 ----
@app.route("/api/admin/orders")
@admin_required
def admin_orders():
    args = request.args
    sql = """SELECT o.*, u.username, u.nickname FROM orders o JOIN users u ON u.id=o.user_id WHERE 1=1"""
    params = []
    st = args.get("status")
    if st and st != "all":
        sql += " AND o.status=?"
        params.append(st)
    rs_ = args.get("refund_status")
    if rs_ and rs_ != "all":
        sql += " AND o.refund_status=?"
        params.append(rs_)
    kw = (args.get("keyword") or "").strip()
    if kw:
        sql += " AND (o.order_no LIKE ? OR o.receiver LIKE ? OR u.username LIKE ?)"
        params += ["%%%s%%" % kw] * 3
    sql += " ORDER BY o.id DESC"
    rs = rows(g.db.execute(sql, params))
    for o in rs:
        o["status_text"] = ORDER_STATUS_TEXT.get(o["status"], o["status"])
        o["refund_text"] = REFUND_TEXT.get(o["refund_status"], o["refund_status"])
        _decorate_order_items(o)
    items, total, page, size = paginate(rs, args.get("page"), args.get("size") or 10)
    return ok({"items": items, "total": total, "page": page,
               "pages": (total + size - 1) // size if size else 1})


@app.route("/api/admin/orders/<int:oid>", methods=["PUT"])
@admin_required
def admin_order_update(oid):
    d = body()
    o = one(g.db.execute("SELECT * FROM orders WHERE id=?", (oid,)))
    if not o:
        raise ApiError("订单不存在", 404, 404)
    fields, params = [], []
    for key in ("receiver", "phone", "address", "remark"):
        if key in d:
            fields.append("%s=?" % key)
            params.append(d[key])
    if d.get("status") and d["status"] != o["status"]:
        new = d["status"]
        if new not in ORDER_STATUS_TEXT:
            raise ApiError("非法的订单状态")
        fields.append("status=?")
        params.append(new)
        if new == "shipped":
            fields.append("shipped_at=?")
            params.append(DB.now())
            if not o["express_no"]:
                fields.append("express_no=?")
                params.append("SF%010d" % random.randint(1, 999999999))
        if new == "received":
            fields.append("finished_at=?")
            params.append(DB.now())
        if new == "closed" and o["status"] in ("pending", "paid"):
            # 关闭订单：返还仍被占用的库存（已退货部分不重复返还）；已支付还需回滚销量
            for it in rows(g.db.execute("SELECT product_id, quantity, refunded_qty FROM order_items WHERE order_id=?", (oid,))):
                qty = it["quantity"] - _refunded_qty(it)
                if qty <= 0:
                    continue
                g.db.execute("UPDATE products SET stock=stock+? WHERE id=?", (qty, it["product_id"]))
                if o["status"] == "paid":
                    g.db.execute("UPDATE products SET sales=MAX(sales-?,0) WHERE id=?", (qty, it["product_id"]))
    if d.get("express_no"):
        fields.append("express_no=?")
        params.append(d["express_no"])
    if fields:
        g.db.execute("UPDATE orders SET %s WHERE id=?" % ",".join(fields), (*params, oid))
    g.db.commit()
    return ok(_order_full(oid))


@app.route("/api/admin/orders/<int:oid>/ship", methods=["POST"])
@admin_required
def admin_order_ship(oid):
    o = one(g.db.execute("SELECT * FROM orders WHERE id=?", (oid,)))
    if not o:
        raise ApiError("订单不存在", 404, 404)
    if o["status"] != "paid":
        raise ApiError("仅待发货订单可以发货（当前：%s）" % ORDER_STATUS_TEXT.get(o["status"], o["status"]))
    no = body().get("express_no") or ("SF%010d" % random.randint(1, 999999999))
    g.db.execute("UPDATE orders SET status='shipped', express_no=?, shipped_at=? WHERE id=?", (no, DB.now(), oid))
    g.db.commit()
    return ok({"express_no": no})


@app.route("/api/admin/refunds", methods=["GET"])
@admin_required
def admin_refunds():
    """后台退货单列表：按状态、关键字筛选，附订单与商品上下文"""
    args = request.args
    sql = """SELECT r.*, o.order_no, o.status AS order_status,
                    oi.product_name, oi.size, oi.price AS item_price,
                    u.username, u.nickname
             FROM refunds r
             JOIN orders o ON o.id=r.order_id
             JOIN order_items oi ON oi.id=r.order_item_id
             JOIN users u ON u.id=r.user_id
             WHERE 1=1"""
    params = []
    st = args.get("status")
    if st and st != "all":
        sql += " AND r.status=?"
        params.append(st)
    kw = (args.get("keyword") or "").strip()
    if kw:
        sql += " AND (r.refund_no LIKE ? OR o.order_no LIKE ? OR u.username LIKE ? OR oi.product_name LIKE ?)"
        params += ["%%%s%%" % kw] * 4
    sql += " ORDER BY r.id DESC"
    rs = rows(g.db.execute(sql, params))
    for r in rs:
        r["status_text"] = REFUND_TEXT.get(r["status"], r["status"])
        r["order_status_text"] = ORDER_STATUS_TEXT.get(r["order_status"], r["order_status"])
    items, total, page, size = paginate(rs, args.get("page"), args.get("size") or 10)
    return ok({"items": items, "total": total, "page": page,
               "pages": (total + size - 1) // size if size else 1})


@app.route("/api/admin/refunds/<int:rid>", methods=["POST"])
@admin_required
def admin_refund_handle(rid):
    """审核一张退货单：只回滚该单对应的那一行商品，支持部分退货。

    路径参数是退货单 ID；若查不到，则兼容旧调用（旧版传的是订单 ID），
    取该订单下唯一一张待处理退货单。
    """
    d = body()
    action = d.get("action")   # approve / reject
    r = one(g.db.execute("SELECT * FROM refunds WHERE id=?", (rid,)))
    if not r:
        r = one(g.db.execute(
            "SELECT * FROM refunds WHERE order_id=? AND status='pending' ORDER BY id LIMIT 1", (rid,)))
    if not r:
        raise ApiError("退货单不存在", 404, 404)
    if r["status"] != "pending":
        raise ApiError("该退货单已处理")
    if action not in ("approve", "reject"):
        raise ApiError("action 必须是 approve 或 reject")
    it = one(g.db.execute("SELECT * FROM order_items WHERE id=?", (r["order_item_id"],)))
    if not it:
        raise ApiError("退货明细不存在", 404, 404)

    if action == "approve":
        # 二次校验，防止并发下超退
        if _refunded_qty(it) + r["quantity"] > it["quantity"]:
            raise ApiError("该商品可退数量不足，申请已失效")
        g.db.execute("UPDATE products SET stock=stock+?, sales=MAX(sales-?,0) WHERE id=?",
                     (r["quantity"], r["quantity"], it["product_id"]))
        g.db.execute("UPDATE order_items SET refunded_qty=refunded_qty+? WHERE id=?",
                     (r["quantity"], it["id"]))
        result = "approved"
    else:
        result = "rejected"

    g.db.execute("""UPDATE refunds SET status=?, audited_at=?, auditor_id=?, audit_note=?
                    WHERE id=?""",
                 (result, DB.now(), g.user["id"], (d.get("note") or "").strip(), r["id"]))
    remain = one(g.db.execute(
        "SELECT COALESCE(SUM(quantity-refunded_qty),0) AS n FROM order_items WHERE order_id=?",
        (r["order_id"],)))["n"]
    closed = result == "approved" and remain == 0
    if closed:
        g.db.execute("UPDATE orders SET refund_status='approved', status='closed' WHERE id=?",
                     (r["order_id"],))
    else:
        # 部分退货：订单状态保持原值，只同步冗余的退款状态
        g.db.execute("UPDATE orders SET refund_status=? WHERE id=?", (result, r["order_id"],))
    g.db.commit()
    return ok({"refund_text": REFUND_TEXT[result], "remaining": remain, "order_closed": bool(closed)})


# ---- 用户管理 ----
@app.route("/api/admin/users")
@admin_required
def admin_users():
    args = request.args
    sql = """SELECT u.*,
                    (SELECT COUNT(*) FROM orders o WHERE o.user_id=u.id) AS order_count,
                    (SELECT COALESCE(SUM(total_amount),0) FROM orders o WHERE o.user_id=u.id
                       AND o.status IN ('paid','shipped','received')) AS total_spent,
                    (SELECT COUNT(*) FROM reviews r WHERE r.user_id=u.id) AS review_count
             FROM users u WHERE 1=1"""
    params = []
    kw = (args.get("keyword") or "").strip()
    if kw:
        sql += " AND (u.username LIKE ? OR u.nickname LIKE ? OR u.phone LIKE ? OR u.email LIKE ?)"
        params += ["%%%s%%" % kw] * 4
    if args.get("status") in ("active", "banned"):
        sql += " AND u.status=?"
        params.append(args["status"])
    sql += " ORDER BY u.id"
    rs = rows(g.db.execute(sql, params))
    for r in rs:
        r["avatar"] = "/img/a/%s.svg" % r["username"]
        r.pop("password_hash", None)
    return ok(rs)


@app.route("/api/admin/users", methods=["POST"])
@admin_required
def admin_user_create():
    d = body()
    username = (d.get("username") or "").strip()
    if not USERNAME_RE.match(username):
        raise ApiError("用户名格式不正确（3-20 位字母/数字/下划线/中文）")
    if len(d.get("password") or "") < 6:
        raise ApiError("密码至少 6 位")
    if one(g.db.execute("SELECT id FROM users WHERE username=?", (username,))):
        raise ApiError("用户名已存在")
    cur = g.db.execute(
        """INSERT INTO users(username,password_hash,nickname,email,phone,address,role,status,created_at)
           VALUES(?,?,?,?,?,?,?,'active',?)""",
        (username, generate_password_hash(d["password"]), d.get("nickname") or username,
         d.get("email", ""), d.get("phone", ""), d.get("address", ""),
         "admin" if d.get("role") == "admin" else "user", DB.now()))
    g.db.commit()
    return ok({"id": cur.lastrowid})


@app.route("/api/admin/users/<int:uid>", methods=["PUT"])
@admin_required
def admin_user_update(uid):
    d = body()
    u = one(g.db.execute("SELECT * FROM users WHERE id=?", (uid,)))
    if not u:
        raise ApiError("用户不存在", 404, 404)
    fields, params = [], []
    for key in ("nickname", "email", "phone", "address"):
        if key in d:
            fields.append("%s=?" % key)
            params.append(d[key])
    if d.get("status") in ("active", "banned"):
        if u["role"] == "admin" and d["status"] == "banned" and u["id"] == g.user["id"]:
            raise ApiError("不能封禁自己的账号")
        fields.append("status=?")
        params.append(d["status"])
        fields.append("ban_reason=?")
        params.append(d.get("ban_reason", "") if d["status"] == "banned" else "")
    if d.get("password"):
        if len(d["password"]) < 6:
            raise ApiError("密码至少 6 位")
        fields.append("password_hash=?")
        params.append(generate_password_hash(d["password"]))
    if fields:
        g.db.execute("UPDATE users SET %s WHERE id=?" % ",".join(fields), (*params, uid))
    g.db.commit()
    return ok()


@app.route("/api/admin/users/<int:uid>", methods=["DELETE"])
@admin_required
def admin_user_delete(uid):
    """软删除：不物理删除，改为封禁，保留全部历史数据"""
    u = one(g.db.execute("SELECT * FROM users WHERE id=?", (uid,)))
    if not u:
        raise ApiError("用户不存在", 404, 404)
    if u["id"] == g.user["id"]:
        raise ApiError("不能删除自己的账号")
    if u["role"] == "admin":
        raise ApiError("管理员账号不可删除")
    g.db.execute("UPDATE users SET status='banned', ban_reason=? WHERE id=?",
                 ("账号已被管理员停用（软删除）", uid))
    g.db.commit()
    return ok({"soft": True, "msg": "用户已停用，历史订单与评论数据保留"})


# ---- 评价管理 ----
@app.route("/api/admin/reviews")
@admin_required
def admin_reviews():
    args = request.args
    sql = """SELECT r.*, u.username, u.nickname, p.name AS product_name
             FROM reviews r JOIN users u ON u.id=r.user_id JOIN products p ON p.id=r.product_id WHERE 1=1"""
    params = []
    if args.get("status") in ("visible", "hidden"):
        sql += " AND r.status=?"
        params.append(args["status"])
    kw = (args.get("keyword") or "").strip()
    if kw:
        sql += " AND (r.content LIKE ? OR u.username LIKE ? OR p.name LIKE ?)"
        params += ["%%%s%%" % kw] * 3
    sql += " ORDER BY r.id DESC"
    rs = rows(g.db.execute(sql, params))
    for r in rs:
        r["avatar"] = "/img/a/%s.svg" % r["username"]
    return ok(rs)


@app.route("/api/admin/reviews/<int:rid>", methods=["PUT"])
@admin_required
def admin_review_update(rid):
    d = body()
    status = d.get("status")
    if status not in ("visible", "hidden"):
        raise ApiError("status 必须是 visible 或 hidden")
    g.db.execute("UPDATE reviews SET status=? WHERE id=?", (status, rid))
    g.db.commit()
    return ok()


@app.route("/api/admin/reviews/<int:rid>", methods=["DELETE"])
@admin_required
def admin_review_delete(rid):
    if body().get("hard"):
        g.db.execute("DELETE FROM reviews WHERE id=?", (rid,))
    else:
        g.db.execute("UPDATE reviews SET status='hidden' WHERE id=?", (rid,))
    g.db.commit()
    return ok()


# ---- 分类管理 ----
@app.route("/api/admin/categories", methods=["POST"])
@admin_required
def admin_category_create():
    d = body()
    name = (d.get("name") or "").strip()
    if not name:
        raise ApiError("请填写分类名称")
    if one(g.db.execute("SELECT id FROM categories WHERE name=?", (name,))):
        raise ApiError("分类已存在")
    cur = g.db.execute(
        "INSERT INTO categories(name,intro,sort_order,status,created_at) VALUES(?,?,?,?,?)",
        (name, d.get("intro", ""), int(d.get("sort_order") or 99),
         d.get("status") if d.get("status") in ("on", "off") else "on", DB.now()))
    g.db.commit()
    return ok({"id": cur.lastrowid})


@app.route("/api/admin/categories/<int:cid>", methods=["PUT"])
@admin_required
def admin_category_update(cid):
    d = body()
    c = one(g.db.execute("SELECT * FROM categories WHERE id=?", (cid,)))
    if not c:
        raise ApiError("分类不存在", 404, 404)
    g.db.execute(
        "UPDATE categories SET name=?,intro=?,sort_order=?,status=? WHERE id=?",
        ((d.get("name") or c["name"]).strip(), d.get("intro", c["intro"]),
         int(d.get("sort_order", c["sort_order"])),
         d.get("status") if d.get("status") in ("on", "off") else c["status"], cid))
    g.db.commit()
    return ok()


@app.route("/api/admin/categories/<int:cid>", methods=["DELETE"])
@admin_required
def admin_category_delete(cid):
    cnt = one(g.db.execute("SELECT COUNT(*) AS c FROM products WHERE category_id=?", (cid,)))["c"]
    if cnt:
        raise ApiError("该分类下还有 %d 件商品，请先转移或删除商品" % cnt)
    g.db.execute("DELETE FROM categories WHERE id=?", (cid,))
    g.db.commit()
    return ok()


# ---- 新闻管理 ----
@app.route("/api/admin/news")
@admin_required
def admin_news():
    rs = rows(g.db.execute("SELECT * FROM news ORDER BY id DESC"))
    for n in rs:
        n["cover"] = "/img/n/%d.svg" % n["id"]
    return ok(rs)


@app.route("/api/admin/news", methods=["POST"])
@admin_required
def admin_news_create():
    d = body()
    if not (d.get("title") or "").strip():
        raise ApiError("请填写新闻标题")
    cur = g.db.execute(
        """INSERT INTO news(title,summary,content,tag,author,hue,status,views,created_at)
           VALUES(?,?,?,?,?,?,?,0,?)""",
        ((d["title"]).strip(), d.get("summary", ""), d.get("content", ""),
         d.get("tag") or "行业动态", d.get("author") or "商城编辑部",
         int(d.get("hue") or random.randint(0, 359)),
         d.get("status") if d.get("status") in ("published", "draft") else "published", DB.now()))
    g.db.commit()
    return ok({"id": cur.lastrowid})


@app.route("/api/admin/news/<int:nid>", methods=["PUT"])
@admin_required
def admin_news_update(nid):
    d = body()
    n = one(g.db.execute("SELECT * FROM news WHERE id=?", (nid,)))
    if not n:
        raise ApiError("新闻不存在", 404, 404)
    g.db.execute(
        """UPDATE news SET title=?,summary=?,content=?,tag=?,author=?,hue=?,status=? WHERE id=?""",
        ((d.get("title") or n["title"]).strip(), d.get("summary", n["summary"]),
         d.get("content", n["content"]), d.get("tag", n["tag"]),
         d.get("author", n["author"]), int(d.get("hue", n["hue"])),
         d.get("status") if d.get("status") in ("published", "draft") else n["status"], nid))
    g.db.commit()
    return ok()


@app.route("/api/admin/news/<int:nid>", methods=["DELETE"])
@admin_required
def admin_news_delete(nid):
    g.db.execute("DELETE FROM news WHERE id=?", (nid,))
    g.db.commit()
    return ok()


# ---- 系统安全：备份 / 还原 ----
@app.route("/api/admin/backups")
@admin_required
def admin_backups():
    return ok(rows(g.db.execute("SELECT * FROM backups ORDER BY id DESC")))


@app.route("/api/admin/backups", methods=["POST"])
@admin_required
def admin_backup_create():
    info = DB.create_backup(body().get("note") or "管理员手动备份")
    return ok(info)


@app.route("/api/admin/backups/<int:bid>/restore", methods=["POST"])
@admin_required
def admin_backup_restore(bid):
    try:
        fn = DB.restore_backup(bid)
    except ValueError as e:
        raise ApiError(str(e))
    return ok({"msg": "已从 %s 还原数据库" % fn})


@app.route("/api/admin/backups/<int:bid>", methods=["DELETE"])
@admin_required
def admin_backup_delete(bid):
    r = one(g.db.execute("SELECT * FROM backups WHERE id=?", (bid,)))
    if r:
        p = os.path.join(DB.BACKUP_DIR, r["filename"])
        if os.path.exists(p):
            os.remove(p)
        g.db.execute("DELETE FROM backups WHERE id=?", (bid,))
        g.db.commit()
    return ok()


# ==========================================================================
# 静态页面
# ==========================================================================
@app.route("/")
def index():
    return send_from_directory(STATIC_DIR, "index.html")


@app.route("/<page>.html")
def pages(page):
    if re.match(r"^[a-zA-Z0-9_-]+$", page):
        f = os.path.join(STATIC_DIR, page + ".html")
        if os.path.exists(f):
            return send_from_directory(STATIC_DIR, page + ".html")
    raise ApiError("页面不存在", 404, 404)


@app.route("/static/<path:filename>")
def static_files(filename):
    return send_from_directory(STATIC_DIR, filename)


if __name__ == "__main__":
    DB.init_db()
    port = int(os.environ.get("PORT", 8000))
    print("=" * 58)
    print("  皮草商城 FurMall 已启动")
    print("  前台:  http://0.0.0.0:%d/" % port)
    print("  后台:  http://0.0.0.0:%d/admin.html" % port)
    print("=" * 58)
    app.run(host="0.0.0.0", port=port, debug=False, threaded=True)
