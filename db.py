# -*- coding: utf-8 -*-
"""皮草商城 - 数据层：建表、种子数据、备份/还原"""
import os
import sqlite3
import shutil
import random
from datetime import datetime, timedelta

from werkzeug.security import generate_password_hash

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, "data")
DB_PATH = os.path.join(DATA_DIR, "shop.db")
BACKUP_DIR = os.path.join(DATA_DIR, "backups")

# --------------------------------------------------------------------------
# 表结构
# --------------------------------------------------------------------------
SCHEMA = """
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    nickname      TEXT DEFAULT '',
    email         TEXT DEFAULT '',
    phone         TEXT DEFAULT '',
    address       TEXT DEFAULT '',
    avatar_tone   TEXT DEFAULT '',
    role          TEXT NOT NULL DEFAULT 'user',      -- user / admin
    status        TEXT NOT NULL DEFAULT 'active',    -- active / banned
    ban_reason    TEXT DEFAULT '',
    created_at    TEXT NOT NULL
);

-- 收货地址簿：一个用户可保存多个地址， orders 仍只保存下单时的快照
CREATE TABLE IF NOT EXISTS addresses (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL,
    label       TEXT DEFAULT '',                     -- 家 / 公司 / 自定义
    receiver    TEXT NOT NULL,
    phone       TEXT NOT NULL,
    province    TEXT DEFAULT '',
    city        TEXT DEFAULT '',
    district    TEXT DEFAULT '',
    detail      TEXT NOT NULL,
    is_default  INTEGER NOT NULL DEFAULT 0,           -- 0/1
    created_at  TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS categories (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL UNIQUE,
    intro       TEXT DEFAULT '',
    sort_order  INTEGER DEFAULT 0,
    status      TEXT NOT NULL DEFAULT 'on',          -- on / off
    created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL,
    subtitle    TEXT DEFAULT '',
    category_id INTEGER,
    price       REAL NOT NULL DEFAULT 0,
    origin_price REAL DEFAULT 0,
    stock       INTEGER NOT NULL DEFAULT 0,
    sales       INTEGER NOT NULL DEFAULT 0,
    material    TEXT DEFAULT '',
    color       TEXT DEFAULT '',
    size_range  TEXT DEFAULT '',
    description TEXT DEFAULT '',
    hue         INTEGER DEFAULT 20,
    status      TEXT NOT NULL DEFAULT 'on',          -- on 上架 / off 下架
    created_at  TEXT NOT NULL,
    FOREIGN KEY (category_id) REFERENCES categories(id)
);

CREATE TABLE IF NOT EXISTS cart_items (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL,
    product_id INTEGER NOT NULL,
    quantity   INTEGER NOT NULL DEFAULT 1,
    size       TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    UNIQUE (user_id, product_id, size),
    FOREIGN KEY (user_id) REFERENCES users(id),
    FOREIGN KEY (product_id) REFERENCES products(id)
);

CREATE TABLE IF NOT EXISTS orders (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    order_no      TEXT NOT NULL UNIQUE,
    user_id       INTEGER NOT NULL,
    total_amount  REAL NOT NULL DEFAULT 0,
    status        TEXT NOT NULL DEFAULT 'pending',   -- pending/paid/shipped/received/closed
    receiver      TEXT DEFAULT '',
    phone         TEXT DEFAULT '',
    address       TEXT DEFAULT '',
    remark        TEXT DEFAULT '',
    express_no    TEXT DEFAULT '',
    refund_status TEXT DEFAULT '',                   -- ''/pending/approved/rejected
    refund_reason TEXT DEFAULT '',
    created_at    TEXT NOT NULL,
    paid_at       TEXT DEFAULT '',
    shipped_at    TEXT DEFAULT '',
    finished_at   TEXT DEFAULT '',
    FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS order_items (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id     INTEGER NOT NULL,
    product_id   INTEGER NOT NULL,
    product_name TEXT NOT NULL,
    size         TEXT DEFAULT '',
    price        REAL NOT NULL,
    quantity     INTEGER NOT NULL,
    reviewed     INTEGER NOT NULL DEFAULT 0,
    refunded_qty INTEGER NOT NULL DEFAULT 0,        -- 该明细行已批准退货的累计件数
    FOREIGN KEY (order_id) REFERENCES orders(id),
    FOREIGN KEY (product_id) REFERENCES products(id)
);

CREATE TABLE IF NOT EXISTS reviews (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL,
    product_id INTEGER NOT NULL,
    order_id   INTEGER,
    rating     INTEGER NOT NULL DEFAULT 5,
    content    TEXT DEFAULT '',
    status     TEXT NOT NULL DEFAULT 'visible',      -- visible / hidden
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id),
    FOREIGN KEY (product_id) REFERENCES products(id)
);

CREATE TABLE IF NOT EXISTS news (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    title        TEXT NOT NULL,
    summary      TEXT DEFAULT '',
    content      TEXT DEFAULT '',
    tag          TEXT DEFAULT '行业动态',
    author       TEXT DEFAULT '商城编辑部',
    hue          INTEGER DEFAULT 20,
    status       TEXT NOT NULL DEFAULT 'published',  -- published / draft
    views        INTEGER DEFAULT 0,
    created_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS backups (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    filename   TEXT NOT NULL,
    size_kb    REAL DEFAULT 0,
    note       TEXT DEFAULT '',
    created_at TEXT NOT NULL
);

-- 退货单：一张单据只针对一条订单明细行；同一订单可有多张退货单
CREATE TABLE IF NOT EXISTS refunds (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    refund_no     TEXT NOT NULL UNIQUE,
    order_id      INTEGER NOT NULL,
    order_item_id INTEGER NOT NULL,
    user_id       INTEGER NOT NULL,
    quantity      INTEGER NOT NULL,                  -- 本次退货件数
    amount        REAL NOT NULL DEFAULT 0,          -- 按下单快照价计算
    status        TEXT NOT NULL DEFAULT 'pending',  -- pending/approved/rejected/cancelled
    reason        TEXT DEFAULT '',
    applied_at    TEXT NOT NULL,
    audited_at    TEXT DEFAULT '',
    auditor_id    INTEGER,
    audit_note    TEXT DEFAULT '',
    FOREIGN KEY (order_id)      REFERENCES orders(id),
    FOREIGN KEY (order_item_id) REFERENCES order_items(id),
    FOREIGN KEY (user_id)       REFERENCES users(id),
    FOREIGN KEY (auditor_id)    REFERENCES users(id)
);

-- 每个用户最多一个默认地址：SQLite 支持条件（部分）索引
CREATE UNIQUE INDEX IF NOT EXISTS uq_addr_default ON addresses(user_id) WHERE is_default=1;
CREATE INDEX IF NOT EXISTS idx_addresses_user ON addresses(user_id);
CREATE INDEX IF NOT EXISTS idx_products_cat   ON products(category_id);
CREATE INDEX IF NOT EXISTS idx_order_items    ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_orders_user    ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_reviews_prod   ON reviews(product_id);
CREATE INDEX IF NOT EXISTS idx_refunds_order  ON refunds(order_id);
CREATE INDEX IF NOT EXISTS idx_refunds_item   ON refunds(order_item_id);
CREATE INDEX IF NOT EXISTS idx_refunds_status ON refunds(status);
"""


def now():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def connect():
    os.makedirs(DATA_DIR, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def gen_refund_no(conn, order_id):
    """生成退货单号：RF-<订单号>-<订单内两位序号>。

    编号内嵌订单号，不同订单的退货单号天然不同、可直接核对归属；同一订单
    允许多次退货，序号按该订单已有退货单数递增。末尾做唯一性避碰，防止
    历史数据或删单后出现重号。
    """
    o = conn.execute("SELECT order_no FROM orders WHERE id=?", (order_id,)).fetchone()
    if not o:
        raise ValueError("生成退货单号失败：订单 %s 不存在" % order_id)
    base = "RF-" + o["order_no"] + "-"
    seq = conn.execute(
        "SELECT COUNT(*) AS c FROM refunds WHERE order_id=?", (order_id,)).fetchone()["c"] + 1
    for _ in range(1000):
        no = base + "%02d" % seq
        if not conn.execute("SELECT 1 FROM refunds WHERE refund_no=?", (no,)).fetchone():
            return no
        seq += 1
    raise RuntimeError("退货单号序号耗尽：%s" % base)


def _renumber_legacy_refunds(conn):
    """把旧版「RF+时间戳+随机数」编号重编为新格式，幂等。

    旧规则在同一秒内批量迁移时只靠末尾两位随机数区分，27 张单的前 16 位
    完全相同，肉眼几乎无法分辨，且编号里看不出属于哪张订单。此处按订单
    分组、按 id 顺序重编为 RF-<订单号>-NN；只处理不以 'RF-' 开头的旧编号。
    """
    legacy = conn.execute(
        """SELECT r.id, r.order_id, o.order_no FROM refunds r
           JOIN orders o ON o.id=r.order_id
           WHERE r.refund_no NOT LIKE 'RF-%'
           ORDER BY r.order_id, r.id"""
    ).fetchall()
    seq = {}
    for r in legacy:
        oid = r["order_id"]
        n = seq.get(oid, 0) + 1
        while True:
            no = "RF-%s-%02d" % (r["order_no"], n)
            if not conn.execute(
                    "SELECT 1 FROM refunds WHERE refund_no=? AND id<>?",
                    (no, r["id"])).fetchone():
                break
            n += 1
        seq[oid] = n
        conn.execute("UPDATE refunds SET refund_no=? WHERE id=?", (no, r["id"]))
    return len(legacy)


def _upgrade(conn):
    """平滑升级旧库：补 refunded_qty 列，并把历史整单退款申请转成退货单。

    旧版 orders.refund_status='pending' 只表示「整单在退款流程中」，新模型
    要求每张退货单落到具体明细行。迁移时选取该订单第一条仍可退的明细行，
    按全部可退数量补建一张退货单，保证后台仍能审核历史申请。
    """
    cols = {r["name"] for r in conn.execute("PRAGMA table_info(order_items)")}
    if "refunded_qty" not in cols:
        conn.execute("ALTER TABLE order_items ADD COLUMN refunded_qty INTEGER NOT NULL DEFAULT 0")

    # 旧编号规则辨识度不足，先统一重编（幂等，只处理旧格式）
    _renumber_legacy_refunds(conn)

    legacy = conn.execute(
        """SELECT o.id, o.user_id, o.refund_reason, o.created_at FROM orders o
           WHERE o.refund_status='pending'
             AND NOT EXISTS (SELECT 1 FROM refunds r
                             WHERE r.order_id=o.id AND r.status='pending')"""
    ).fetchall()
    for o in legacy:
        it = conn.execute(
            """SELECT id, price, quantity, refunded_qty FROM order_items
               WHERE order_id=? AND quantity-refunded_qty>0 ORDER BY id LIMIT 1""",
            (o["id"],)
        ).fetchone()
        if not it:
            continue
        qty = it["quantity"] - it["refunded_qty"]
        conn.execute(
            """INSERT INTO refunds(refund_no,order_id,order_item_id,user_id,
                                   quantity,amount,status,reason,applied_at)
               VALUES(?,?,?,?,?,?,'pending',?,?)""",
            (gen_refund_no(conn, o["id"]), o["id"], it["id"], o["user_id"], qty,
             round(qty * it["price"], 2), o["refund_reason"] or "历史退款申请",
             o["created_at"] or now())
        )

    # 地址簿：把旧版 users.address 文本升级为一条默认地址（幂等，重复执行不会重复插入）
    if {r["name"] for r in conn.execute("PRAGMA table_info(addresses)")}:
        legacy_addrs = conn.execute(
            """SELECT u.id, u.nickname, u.username, u.phone, u.address FROM users u
               WHERE COALESCE(u.address,'')<>''
                 AND NOT EXISTS (SELECT 1 FROM addresses a WHERE a.user_id=u.id)"""
        ).fetchall()
        for u in legacy_addrs:
            conn.execute(
                """INSERT INTO addresses(user_id,label,receiver,phone,
                                         province,city,district,detail,is_default,created_at)
                   VALUES(?,?,?,?,?,?,?,?,1,?)""",
                (u["id"], "默认地址", u["nickname"] or u["username"] or "", u["phone"] or "",
                 "", "", "", u["address"], now())
            )


def init_db(force=False):
    """创建表结构，必要时写入种子数据"""
    os.makedirs(DATA_DIR, exist_ok=True)
    os.makedirs(BACKUP_DIR, exist_ok=True)
    if force and os.path.exists(DB_PATH):
        os.remove(DB_PATH)
    conn = connect()
    conn.executescript(SCHEMA)
    _upgrade(conn)          # 先补列，保证后续 SQL 都能引用 refunded_qty
    conn.commit()
    cur = conn.execute("SELECT COUNT(*) AS c FROM products")
    if cur.fetchone()["c"] == 0:
        _seed(conn)
        conn.commit()
        _upgrade(conn)      # 种子里生成的历史退款申请同样转成退货单
        conn.commit()
    conn.close()


# --------------------------------------------------------------------------
# 种子数据
# --------------------------------------------------------------------------
CATEGORIES = [
    ("貂皮大衣", "北欧水貂原料，整貂工艺，冬季旗舰单品", 1),
    ("狐狸毛外套", "蓝狐毛领，蓬松度极佳的保暖外套", 2),
    ("羊羔毛皮草", "轻量羊羔毛，柔软亲肤的日常皮草", 3),
    ("貉子毛大衣", "国产貉子毛，性价比之选", 4),
    ("皮草马甲", "无袖设计，通勤与休闲两相宜", 5),
    ("皮草围巾", "点睛配饰，一物多搭", 6),
    ("皮草帽子", "护耳保暖，冬季造型利器", 7),
    ("皮草手套", "手部保暖，细腻绒面触感", 8),
]

# (名称, 副标题, 分类序号, 价格, 原价, 库存, 销量, 材质, 颜色, 尺码, 描述, 色调)
PRODUCTS = [
    ("北境星辰·整貂立领大衣", "进口水貂 母貂短毛", 1, 26800, 32800, 8, 126, "进口水貂皮", "墨黑 / 雾灰 / 香槟", "S/M/L/XL",
     "选用北欧农场母貂，毛针短密、绒面丰盈，整貂拼接工艺让纹理自然连贯。立领收腰剪裁修饰身形，内衬真丝提花，是冬季通勤与宴会的旗舰之选。", 210),
    ("冰湖月白·长款连帽貂皮", "长绒水貂 及膝版型", 1, 31500, 38900, 5, 88, "天鹅绒水貂皮", "月白 / 燕麦", "S/M/L",
     "月白色调柔和干净，长绒面料手感如丝。及膝长度搭配可拆卸貉子毛帽领，兼顾温度与气场的经典长款。", 205),
    ("暗夜丝绒·短款水貂夹克", "短款利落 都市轻奢", 1, 19800, 24600, 25, 203, "水貂皮", "曜石黑 / 酒红", "S/M/L/XL",
     "短款设计更显腿长，肩线微落营造松弛感。曜石黑低调内敛，酒红款则是年末派对的常见选择。", 340),
    ("雪原狐影·蓝狐毛领羽绒皮草", "蓝狐毛领 收腰显瘦", 2, 8990, 11800, 40, 341, "蓝狐毛 + 白鸭绒", "奶白 / 浅驼", "S/M/L/XL",
     "整条蓝狐毛领可拆卸，蓬松立体。90% 白鸭绒内胆轻暖有型，是南方湿冷与北方干冷的通吃型外套。", 30),
    ("暮色倾城·狐狸毛拼接大衣", "狐毛拼接 层次丰富", 2, 12600, 15800, 22, 157, "蓝狐毛 + 羊毛混纺", "焦糖 / 深棕", "M/L/XL",
     "狐毛与羊毛混纺拼接，视觉上形成自然的深浅过渡。焦糖色系温柔显白，适合秋冬通勤场景。", 25),
    ("醉红颜·狐狸毛短外套", "酒红狐毛 显白利器", 2, 10400, 13200, 16, 96, "蓝狐毛", "酒红 / 墨绿", "S/M/L",
     "饱满的狐毛包裹感，酒红色调在冬日光线下格外提气色。短款廓形搭配高腰裤便是利落造型。", 350),
    ("云软小羊羔·轻暖开衫", "轻量羊羔毛 一衣多穿", 3, 2680, 3680, 68, 512, "羊羔毛（羔羊皮）", "奶油白 / 浅杏 / 雾霾蓝", "S/M/L/XL",
     "轻量羊羔毛的最大优势是轻。开衫式结构可内搭可外穿，是初冬与深冬的过渡首选，也是本店复购率最高的单品之一。", 40),
    ("双面可穿·羊羔毛马甲", "正反两穿 两种风格", 3, 1980, 2680, 55, 288, "羊羔毛 + 麂皮", "焦糖 / 深咖", "M/L/XL",
     "一面羊羔毛一面麂皮，正反两穿得到两种风格。无袖结构搭配卫衣或针织都非常自然。", 20),
    ("绒冬絮语·羊羔毛短夹克", "短夹克版型 减龄", 3, 2380, 3280, 47, 176, "羊羔毛", "奶咖 / 藕粉", "S/M/L",
     "领口与袖口保留天然的卷曲毛峰，短夹克版型自带减龄属性，适合日常通勤与周末出行。", 15),
    ("山河知秋·貉子毛领大衣", "国产貉子毛 性价比", 4, 4680, 6280, 62, 402, "貉子毛 + 羊毛", "深灰 / 军绿 / 藏青", "M/L/XL/XXL",
     "国产貉子毛毛峰挺阔，毛领可拆卸。70% 羊毛大衣基础，兼顾挺括垂感与保暖性能。", 150),
    ("北岭长风·貉子毛派克服", "军旅派克 御寒硬核", 4, 5280, 6880, 38, 233, "貉子毛 + 防风面料", "军绿 / 卡其", "M/L/XL",
     "外层防风面料加厚涂层，内胆可拆。貉子毛领环绕颈部，是北方严寒地区的实用型选择。", 100),
    ("轻舟已过·貉子毛短款大衣", "短款轻便 通勤友好", 4, 3980, 5280, 44, 189, "貉子毛 + 羊毛", "燕麦 / 浅灰", "S/M/L",
     "短款削弱了大衣的厚重感，地铁通勤、开车出行都不累赘，毛领点缀又保留了皮草的仪式感。", 60),
    ("墨影轻裘·水貂毛马甲", "整貂马甲 内搭外穿", 5, 12800, 15800, 9, 74, "水貂皮", "墨黑 / 深咖", "S/M/L",
     "整貂马甲是皮草进阶玩家的常见单品，内搭高领针织或衬衫都成立，保暖集中在核心躯干。", 260),
    ("暖阳折页·羊羔毛马甲", "百搭马甲 平价入手", 5, 1580, 2180, 80, 356, "羊羔毛", "浅杏 / 奶咖 / 雾蓝", "S/M/L/XL",
     "价格友好且极易搭配，是很多人第一次尝试皮草的入口单品。版型宽松不挑身材。", 45),
    ("旧时光·貉子毛长马甲", "长马甲 显瘦拉长", 5, 3280, 4280, 33, 121, "貉子毛 + 麂皮", "深棕 / 黑", "M/L/XL",
     "竖长的马甲轮廓在视觉上拉长身形，麂皮拼接位置恰好落在腰线附近。", 35),
    ("雾凇·狐狸毛围巾", "整条狐毛 一物多搭", 6, 1280, 1780, 96, 624, "蓝狐毛", "奶白 / 浅灰 / 焦糖", "均码",
     "整条狐毛围巾，可绕颈、可斜披、可当披肩。重量极轻，却能明显提升整套穿搭的完成度。", 50),
    ("千山雪·貉子毛长围巾", "加长版型 男女通用", 6, 880, 1280, 110, 438, "貉子毛", "燕麦 / 炭灰", "均码",
     "加长版型男女通用，毛峰挺阔有光泽，搭配大衣时露出两端最显讲究。", 90),
    ("绒绒团子·兔毛围巾", "柔软亲肤 少女感", 6, 368, 568, 150, 712, "兔毛", "奶白 / 藕粉 / 浅蓝", "均码",
     "兔毛的柔软度在围巾这个品类上体现得最充分，是价格与手感平衡得比较好的一款。", 320),
    ("北风行·狐毛护耳帽", "护耳设计 造型感强", 7, 680, 980, 88, 297, "蓝狐毛", "奶白 / 棕 / 黑", "均码",
     "护耳可翻折，放下时是造型关键，立起时完全包覆耳部。冬季户外的保暖与颜值兼顾。", 42),
    ("冬日暖语·貉子毛渔夫帽", "圆顶渔夫帽 百搭", 7, 520, 780, 104, 264, "貉子毛", "浅驼 / 黑", "均码",
     "圆顶渔夫帽结构对脸型包容度高，毛面朝外的做法让帽子更有体积感。", 75),
    ("小满·羊羔毛贝雷帽", "软糯贝雷帽", 7, 298, 458, 130, 381, "羊羔毛", "奶油 / 焦糖 / 雾蓝", "均码",
     "软糯的羊羔毛贝雷帽，压得住风格又不会过分张扬，日常出街的好搭档。", 18),
    ("捧暖·狐狸毛手笼", "暖手神器 精致细节", 8, 458, 698, 92, 186, "蓝狐毛", "奶白 / 深灰", "均码",
     "手笼结构在极寒天气比手套更保暖，也是皮草配饰里辨识度很高的一件。", 55),
    ("素手·羊羔毛分指手套", "触屏可用", 8, 268, 398, 168, 329, "羊羔毛", "奶咖 / 黑 / 浅灰", "均码",
     "分指设计保留灵活度，指尖做了触屏处理，冬天不必为了看手机反复摘手套。", 28),
    ("沉金·貂毛钥匙扣挂饰", "整貂小挂饰", 8, 398, 598, 120, 152, "水貂皮", "黑 / 棕", "均码",
     "用整貂边角料制作的挂饰，金属五金件电镀处理，包袋上点缀非常出挑。", 295),
]

NEWS = [
    ("2026 冬季皮草流行趋势：从“厚重”走向“轻量”", "本季国际秀场释放出明确信号——皮草正在变轻。",
     "从刚刚结束的国际时装周来看，本季皮草的关键词是“轻”。设计师普遍削减了长度与体积，转向短款夹克、马甲、围巾等更易搭配的形制。\n\n"
     "面料上，天鹅绒水貂与轻量羊羔毛成为主流选择。前者毛针短密、质感细腻，视觉上不显厚重；后者本身重量有限，适合与针织、卫衣叠穿。\n\n"
     "颜色方面，燕麦、奶白、雾灰等低饱和度色系占据主导，酒红与墨绿作为点缀色出现。多位买手表示，消费者更倾向“能穿三个冬天”的耐看款，而非一季流行色。\n\n"
     "对我们而言，本季选品也相应向轻量化调整：短款与马甲类目 SKU 数量同比增加，围巾与帽子等配饰的比例进一步提高。", "行业趋势"),
    ("养殖皮草进入可追溯时代：一张皮的一生有了记录", "从农场到成衣，全链路信息正在被数字化。",
     "过去一年，多家原料供应商开始推行皮草溯源体系。每一张皮都对应唯一编码，记录养殖场、取皮时间、鞣制工厂与检测报告。\n\n"
     "对终端消费者来说，最直接的变化是：扫码即可查看原料产地、动物福利认证与环保鞣制工艺。透明度的提升，也在一定程度上回应了市场对皮草行业的关切。\n\n"
     "商城已在本季部分商品详情页接入溯源信息展示，后续将逐步覆盖全部貂皮与狐毛类目。", "行业动态"),
    ("冬季保养指南：皮草到底该怎么存放？", "九成皮草损伤来自不当存放，而非穿着。",
     "皮草最怕三件事：受潮、重压、高温。\n\n"
     "**穿着后**：用软毛刷顺着毛峰方向轻刷一遍，抖掉浮尘，挂在阴凉通风处 24 小时再入柜。\n\n"
     "**存放时**：使用宽肩衣架，避免折叠产生死褶。务必留出空间，不要让皮草之间互相挤压。全程避开塑料袋，选择透气防尘罩。\n\n"
     "**季节结束**：建议送专业干洗，切勿使用家用洗衣机或普通干洗店的常规溶剂。清洁后妥善收纳，来年取出时先通风再穿。\n\n"
     "如果遇到毛峰打结或沾水，不要自行处理，尽快联系售后。", "保养课堂"),
    ("换季促销启动：羊羔毛系列全线下调，马甲低至 1580 元", "轻量皮草进入入手窗口期。",
     "即日起，商城羊羔毛系列全线下调，覆盖开衫、马甲、短夹克三个子类目。\n\n"
     "其中“暖阳折页·羊羔毛马甲”活动价 1580 元，是本季价格门槛最低的皮草单品，适合第一次尝试皮草的顾客。\n\n"
     "活动期间下单，全场包邮，并提供 7 天无理由退换。库存有限，售完即止。", "商城活动"),
    ("真假皮草怎么分辨？三个不用仪器的方法", "看毛根、看皮板、看燃烧，三步基本能判断。",
     "**一看毛根**：真皮毛根参差不齐且自然弯曲，人造毛根部往往排列过于整齐。\n\n"
     "**二看皮板**：真皮板是动物皮肤，有自然的毛孔与纹理，揉搓后能恢复；人造基底多为织物，揉搓后易留死痕。\n\n"
     "**三做燃烧测试**（仅适用于可取样的情况）：真毛燃烧有烧焦头发的气味，灰烬一捻即碎；人造纤维燃烧呈塑料味，会结成硬球。\n\n"
     "需要提示的是，以上方法仅作初步参考。购买时认准正规商家的材质标注与检测报告，才是最可靠的方式。", "消费指南"),
    ("商城开通“一件代洗”服务：皮草养护可上门取件", "覆盖 12 个城市，48 小时内取件。",
     "针对皮草养护难的问题，商城联合专业洗护机构推出“一件代洗”服务。\n\n"
     "用户可在订单详情页直接发起养护申请，填写取件地址与时间，48 小时内会有专人上门取件。洗护周期约 10—15 天，完成后寄回。\n\n"
     "服务目前覆盖北京、上海、广州、深圳、杭州、成都、武汉、西安等 12 个城市，后续将持续扩展。", "商城活动"),
    ("从农场到衣柜：一件貂皮大衣要经过多少道工序？", "一件成品背后是 40 余道工序与数百小时。",
     "很多人好奇，一件貂皮大衣到底是怎么做出来的。\n\n"
     "原料进入工厂后，首先经过分级挑选——按毛针长度、绒面密度、色泽均匀度分为若干等级，这是决定成品档次的第一道关。\n\n"
     "随后是鞣制、染色、裁皮、拼接。整貂工艺要求纹理走向连贯，一张张皮按照毛流方向排列，工人徒手比对，误差以毫米计。\n\n"
     "最后是上衬、锁边、整烫。一件中长款大衣通常需要 30—40 张皮，全流程 40 余道工序。\n\n"
     "这也是皮草价格构成的真实原因：材料之外，工艺与人工占了相当大的比重。", "行业动态"),
    ("皮草行业环保转型观察：鞣制环节的绿色改造", "清洁鞣制技术正在替代传统铬鞣工艺。",
     "鞣制是皮草加工中环境压力最集中的环节。传统铬鞣工艺会产生含铬废水，处理成本高。\n\n"
     "近两年，越来越多的工厂开始采用清洁鞣制技术，包括植物鞣剂、铝鞣与无铬复合鞣剂。改造后，废水中重金属含量显著下降，部分工厂实现了水循环利用。\n\n"
     "转型的阻力主要在成本。清洁鞣制的单位成本较传统工艺高出 15%—30%，短期内需要品牌与消费者共同承担。", "行业趋势"),
]


def _seed(conn):
    rnd = random.Random(20261005)
    ts = datetime.now()

    # 用户
    users = [
        ("admin", "admin123", "商城管理员", "admin@furmall.com", "13800000000",
         "浙江省杭州市余杭区文一西路 969 号", "admin", "active", "", ts - timedelta(days=400)),
        ("vip_user", "123456", "林晚舟", "linwz@example.com", "13900000001",
         "北京市朝阳区建国路 87 号", "user", "active", "", ts - timedelta(days=210)),
        ("snow_lily", "123456", "苏念念", "su.nn@example.com", "13700000002",
         "上海市静安区南京西路 1266 号", "user", "active", "", ts - timedelta(days=150)),
        ("old_tree", "123456", "陈树生", "chenss@example.com", "13600000003",
         "黑龙江省哈尔滨市南岗区红旗大街 1 号", "user", "active", "", ts - timedelta(days=98)),
        ("cherry_w", "123456", "王家琪", "wjq@example.com", "13500000004",
         "广东省深圳市南山区科苑南路 2666 号", "user", "active", "", ts - timedelta(days=64)),
        ("blacklist_01", "123456", "spam_runner", "spam@example.com", "13400000005",
         "广东省广州市天河区体育西路 103 号", "user", "banned", "多次发布广告与引流评论", ts - timedelta(days=41)),
    ]
    for u in users:
        conn.execute(
            """INSERT INTO users(username,password_hash,nickname,email,phone,address,role,status,ban_reason,created_at)
               VALUES(?,?,?,?,?,?,?,?,?,?)""",
            (u[0], generate_password_hash(u[1]), u[2], u[3], u[4], u[5], u[6], u[7], u[8],
             u[9].strftime("%Y-%m-%d %H:%M:%S")),
        )

    # 分类
    for idx, c in enumerate(CATEGORIES):
        conn.execute(
            "INSERT INTO categories(name,intro,sort_order,status,created_at) VALUES(?,?,?,'on',?)",
            (c[0], c[1], c[2], (ts - timedelta(days=300 - idx)).strftime("%Y-%m-%d %H:%M:%S")),
        )

    # 商品
    for p in PRODUCTS:
        conn.execute(
            """INSERT INTO products(name,subtitle,category_id,price,origin_price,stock,sales,material,
                                    color,size_range,description,hue,status,created_at)
               VALUES(?,?,?,?,?,?,?,?,?,?,?,?,'on',?)""",
            (p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7], p[8], p[9], p[10], p[11],
             (ts - timedelta(days=rnd.randint(20, 260))).strftime("%Y-%m-%d %H:%M:%S")),
        )

    # 新闻
    for i, n in enumerate(NEWS):
        conn.execute(
            """INSERT INTO news(title,summary,content,tag,author,hue,status,views,created_at)
               VALUES(?,?,?,?,?,?, 'published', ?, ?)""",
            (n[0], n[1], n[2], n[3], "商城编辑部", (i * 47) % 360,
             rnd.randint(320, 4200),
             (ts - timedelta(days=i * 3 + 1, hours=rnd.randint(0, 20))).strftime("%Y-%m-%d %H:%M:%S")),
        )

    # 历史订单：用于销售排行与统计
    prod_rows = conn.execute("SELECT id, name, price, category_id FROM products").fetchall()
    sizes = ["S", "M", "L", "XL", "均码"]
    statuses_pool = ["received"] * 7 + ["shipped"] * 1 + ["paid"] * 1 + ["pending"] * 1
    order_seq = 0
    pids = [p["id"] for p in prod_rows]
    weights = [max(1, p["price"] ** 0.28) * (1 + p["id"] % 4) for p in prod_rows]
    by_id = {p["id"]: p for p in prod_rows}
    # 历史订单：覆盖近 6 个自然年（含当年），让「近三年」这类长周期统计有可对比的基期。
    # 叠加两层真实感：季节性是皮草的命门（冬季旺销、盛夏几乎无人问津），
    # 再叠加逐年增长，使趋势图不是一条平线。
    seasonal = {1: 3.0, 2: 2.5, 3: 1.4, 4: 1.0, 5: 0.6, 6: 0.5,
                7: 0.4, 8: 0.45, 9: 1.2, 10: 1.8, 11: 2.7, 12: 3.2}
    span_days = (ts - datetime(ts.year - 5, 1, 1)).days
    for idx in range(span_days, -1, -1):
        day = ts - timedelta(days=idx)
        growth = 0.5 + 0.5 * (span_days - idx) / float(span_days)
        lam = seasonal[day.month] * growth
        # 泊松近似：整数部分 + 小数部分作为伯努利概率
        n_orders = int(lam) + (1 if rnd.random() < lam - int(lam) else 0)
        if idx == 0:
            n_orders = max(2, n_orders)      # 保证「本日」看板有数据可看
        for _ in range(n_orders):
            order_seq += 1
            buyer = rnd.choice([2, 3, 4, 5])
            if idx == 0:
                # 当天订单不能落到未来时间点
                created = day.replace(hour=rnd.randint(0, max(0, ts.hour - 1)),
                                      minute=rnd.randint(0, 59), second=0, microsecond=0)
                created = min(created, ts - timedelta(minutes=rnd.randint(5, 90)))
            else:
                created = day.replace(hour=rnd.randint(0, 22), minute=rnd.randint(0, 59),
                                      second=rnd.randint(0, 59), microsecond=0)
            st = rnd.choice(statuses_pool)
            picked_ids = rnd.choices(pids, weights=weights, k=rnd.randint(1, 2))
            picks = [by_id[i] for i in dict.fromkeys(picked_ids)]
            total = 0.0
            order_no = "FM%s%04d" % (created.strftime("%Y%m%d"), order_seq)
            refund_status = ""
            refund_reason = ""
            if st == "received" and rnd.random() < 0.06:
                refund_status = rnd.choice(["pending", "approved", "rejected"])
                refund_reason = rnd.choice(
                    ["尺码偏小，希望退货", "颜色与图片有轻微差异", "收到时毛面有压痕", "重复下单，取消一件"])
            conn.execute(
                """INSERT INTO orders(order_no,user_id,total_amount,status,receiver,phone,address,remark,express_no,
                        refund_status,refund_reason,created_at,paid_at,shipped_at,finished_at)
                   VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (order_no, buyer, 0, st,
                 ["林晚舟", "苏念念", "陈树生", "王家琪"][buyer - 2],
                 "1390000000%d" % buyer,
                 ["北京市朝阳区建国路 87 号 3 单元 1201", "上海市静安区南京西路 1266 号 8F",
                  "黑龙江省哈尔滨市南岗区红旗大街 1 号", "广东省深圳市南山区科苑南路 2666 号"][buyer - 2],
                 "", ("SF%010d" % rnd.randint(1, 999999999)) if st in ("shipped", "received") else "",
                 refund_status, refund_reason,
                 created.strftime("%Y-%m-%d %H:%M:%S"),
                 (created + timedelta(minutes=rnd.randint(2, 90))).strftime("%Y-%m-%d %H:%M:%S") if st != "pending" else "",
                 (created + timedelta(days=1, hours=rnd.randint(1, 10))).strftime("%Y-%m-%d %H:%M:%S") if st in ("shipped", "received") else "",
                 (created + timedelta(days=rnd.randint(3, 7))).strftime("%Y-%m-%d %H:%M:%S") if st == "received" else ""),
            )
            oid = conn.execute("SELECT last_insert_rowid() AS i").fetchone()["i"]
            for pr in picks:
                qty = rnd.randint(1, 2)
                total += pr["price"] * qty
                conn.execute(
                    """INSERT INTO order_items(order_id,product_id,product_name,size,price,quantity,reviewed)
                       VALUES(?,?,?,?,?,?,?)""",
                    (oid, pr["id"], pr["name"], rnd.choice(sizes), pr["price"], qty,
                     1 if (st == "received" and refund_status != "pending") else 0),
                )
            conn.execute("UPDATE orders SET total_amount=? WHERE id=?", (round(total, 2), oid))

    # 评价
    done_items = conn.execute(
        """SELECT oi.id, oi.product_id, o.id AS order_id, o.user_id, o.created_at AS ordered_at
           FROM order_items oi JOIN orders o ON o.id = oi.order_id
           WHERE o.status='received' AND o.refund_status IN ('', 'rejected') AND oi.reviewed=1"""
    ).fetchall()
    good = ["毛面非常细腻，比想象中轻。", "颜色和图片基本一致，做工扎实。", "版型很正，显瘦效果不错。",
            "物流很快，包装也很讲究。", "第二次买了，品质稳定。", "毛领蓬松度很好，很出片。"]
    mid = ["整体还行，就是价格略高。", "尺码偏小，建议买大一号。", "收到时有一点压痕，挂了一天恢复了。"]
    bad = ["毛面有几处不均匀，和描述不太符。", "客服响应有点慢。"]
    for it in done_items:
        r = rnd.random()
        if r < 0.68:
            rating, content = rnd.choice([5, 5, 4]), rnd.choice(good)
        elif r < 0.9:
            rating, content = 3, rnd.choice(mid)
        else:
            rating, content = rnd.choice([1, 2]), rnd.choice(bad)
        # 评价时间必须晚于下单时间：订单跨度已到 6 年，若仍用「最近 55 天内随机」
        # 会让评价早于订单，时间线自相矛盾。
        made = datetime.strptime(it["ordered_at"], "%Y-%m-%d %H:%M:%S") \
            + timedelta(days=rnd.randint(2, 9), hours=rnd.randint(0, 12))
        conn.execute(
            """INSERT INTO reviews(user_id,product_id,order_id,rating,content,status,created_at)
               VALUES(?,?,?,?,?,'visible',?)""",
            (it["user_id"], it["product_id"], it["order_id"], rating, content,
             min(made, ts).strftime("%Y-%m-%d %H:%M:%S")),
        )

    # 一条被管理员隐藏的恶意评论
    conn.execute(
        """INSERT INTO reviews(user_id,product_id,order_id,rating,content,status,created_at)
           VALUES(6,1,NULL,1,'加微信群 xxx 领内部券 全网最低价', 'hidden', ?)""",
        ((ts - timedelta(days=12)).strftime("%Y-%m-%d %H:%M:%S"),))

    # 用真实订单回算商品累计销量，避免「累计销量 TOP 8」等看板指标
    # 与订单明细/分类统计对不上（原本是写死的演示数字）。
    conn.execute(
        """UPDATE products SET sales = COALESCE((
               SELECT SUM(oi.quantity) FROM order_items oi
               JOIN orders o ON o.id = oi.order_id
               WHERE oi.product_id = products.id
                 AND o.status IN ('paid','shipped','received')), 0)""")

    conn.commit()


# --------------------------------------------------------------------------
# 备份 / 还原
# --------------------------------------------------------------------------
def create_backup(note="手动备份"):
    os.makedirs(BACKUP_DIR, exist_ok=True)
    conn = connect()
    conn.commit()
    conn.close()
    filename = "shop_%s.db" % datetime.now().strftime("%Y%m%d_%H%M%S")
    dest = os.path.join(BACKUP_DIR, filename)
    shutil.copy2(DB_PATH, dest)
    size_kb = round(os.path.getsize(dest) / 1024.0, 1)
    conn = connect()
    conn.execute("INSERT INTO backups(filename,size_kb,note,created_at) VALUES(?,?,?,?)",
                 (filename, size_kb, note, now()))
    conn.commit()
    conn.close()
    return {"filename": filename, "size_kb": size_kb, "created_at": now()}


def restore_backup(backup_id):
    """还原数据库。

    注意：不使用文件覆盖的方式（Windows 下 SQLite 持有文件句柄会导致覆盖失败），
    而是把备份快照中的各行数据在事务内回写到当前数据库，效果等价且更安全。
    """
    conn = connect()
    row = conn.execute("SELECT * FROM backups WHERE id=?", (backup_id,)).fetchone()
    if not row:
        conn.close()
        raise ValueError("备份不存在")
    src = os.path.join(BACKUP_DIR, row["filename"])
    if not os.path.exists(src):
        conn.close()
        raise ValueError("备份文件已丢失")

    src_conn = sqlite3.connect(src)
    src_conn.row_factory = sqlite3.Row
    tables = ["users", "addresses", "categories", "products", "cart_items", "orders",
              "order_items", "refunds", "reviews", "news"]
    try:
        conn.execute("PRAGMA foreign_keys = OFF")
        conn.execute("BEGIN")
        for t in tables:
            conn.execute("DELETE FROM %s" % t)
        src_tables = {r["name"] for r in src_conn.execute(
            "SELECT name FROM sqlite_master WHERE type='table'")}
        for t in tables:
            if t not in src_tables:      # 兼容升级前制作的旧备份
                continue
            data = src_conn.execute("SELECT * FROM %s" % t).fetchall()
            if not data:
                continue
            cols = data[0].keys()
            sql = "INSERT INTO %s (%s) VALUES (%s)" % (
                t, ",".join(cols), ",".join("?" * len(cols)))
            conn.executemany(sql, [tuple(r) for r in data])
        # 重置自增序列，避免后续插入主键冲突
        for t in tables:
            conn.execute("UPDATE sqlite_sequence SET seq=(SELECT COALESCE(MAX(id),0) FROM %s) WHERE name=?" % t, (t,))
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        src_conn.close()
        conn.execute("PRAGMA foreign_keys = ON")
        conn.close()
    return row["filename"]


if __name__ == "__main__":
    init_db(force=True)
    print("数据库初始化完成:", DB_PATH)
