# -*- coding: utf-8 -*-
"""清空并重新载入种子数据（仅使用 SQL，不删除任何文件）"""
import sqlite3
import db as DB

TABLES = ["refunds", "order_items", "orders", "cart_items", "reviews", "products", "categories", "news", "addresses", "users", "backups"]

conn = sqlite3.connect(DB.DB_PATH)
conn.execute("PRAGMA foreign_keys = OFF")
for t in TABLES:
    conn.execute("DROP TABLE IF EXISTS %s" % t)
conn.execute("DELETE FROM sqlite_sequence WHERE 1=1")
conn.commit()
conn.close()

DB.init_db(force=False)
print("已重新载入种子数据:", DB.DB_PATH)
