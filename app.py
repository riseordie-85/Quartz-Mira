"""Quartz Mira — a private, self-hosted paycheck budget.

Flask + SQLite. No external requests, no telemetry. Everything lives in DATA_DIR/mira.db.
"""
import calendar
import hashlib
import hmac
import json
import os
import secrets
import sqlite3
from datetime import date, datetime, timedelta
from functools import wraps

from flask import Flask, g, jsonify, redirect, request, send_from_directory, session

DATA_DIR = os.environ.get("DATA_DIR", os.path.join(os.path.dirname(__file__), "data"))
DB_PATH = os.path.join(DATA_DIR, "mira.db")
os.makedirs(DATA_DIR, exist_ok=True)
# carry over a database from when the app was called Quartz Ledger
_old_db = os.path.join(DATA_DIR, "ledger.db")
if os.path.exists(_old_db) and not os.path.exists(DB_PATH):
    for _suffix in ("", "-wal", "-shm"):
        if os.path.exists(_old_db + _suffix):
            os.rename(_old_db + _suffix, DB_PATH + _suffix)
APP_PASSWORD = os.environ.get("APP_PASSWORD", "")
os.makedirs(DATA_DIR, exist_ok=True)


def _secret_key():
    env = os.environ.get("SECRET_KEY")
    if env:
        return env
    path = os.path.join(DATA_DIR, ".secret_key")
    if not os.path.exists(path):
        with open(path, "w") as f:
            f.write(secrets.token_hex(32))
    with open(path) as f:
        return f.read().strip()


app = Flask(__name__, static_folder="static", static_url_path="/static")
app.secret_key = _secret_key()
app.config.update(
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    PERMANENT_SESSION_LIFETIME=timedelta(days=90),
)

# --------------------------------------------------------------------------- db

SCHEMA = """
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL DEFAULT '#8b7cf6',
  kind TEXT NOT NULL DEFAULT 'want', sort INTEGER NOT NULL DEFAULT 0, archived INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS bill_templates (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, amount REAL NOT NULL DEFAULT 0,
  check_no INTEGER NOT NULL DEFAULT 1, due_day INTEGER, pay_with TEXT NOT NULL DEFAULT 'bank',
  active INTEGER NOT NULL DEFAULT 1, notes TEXT NOT NULL DEFAULT '', sort INTEGER NOT NULL DEFAULT 0,
  start_date TEXT, end_date TEXT, bill_type TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS cards (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, balance REAL NOT NULL DEFAULT 0, apr REAL NOT NULL DEFAULT 0,
  min_payment REAL NOT NULL DEFAULT 0, credit_limit REAL NOT NULL DEFAULT 0, due_day INTEGER,
  check_no INTEGER NOT NULL DEFAULT 1, color TEXT NOT NULL DEFAULT '#f472b6',
  starting_balance REAL NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0,
  due_day_2 INTEGER);
CREATE TABLE IF NOT EXISTS card_events (
  id INTEGER PRIMARY KEY, card_id INTEGER NOT NULL, date TEXT NOT NULL, type TEXT NOT NULL,
  amount REAL NOT NULL, note TEXT NOT NULL DEFAULT '', item_id INTEGER, txn_id INTEGER);
CREATE TABLE IF NOT EXISTS goals (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, target REAL NOT NULL DEFAULT 0, saved REAL NOT NULL DEFAULT 0,
  per_check REAL NOT NULL DEFAULT 0, target_date TEXT, color TEXT NOT NULL DEFAULT '#5eead4',
  active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0, notes TEXT NOT NULL DEFAULT '',
  start_date TEXT);
CREATE TABLE IF NOT EXISTS goal_events (
  id INTEGER PRIMARY KEY, goal_id INTEGER NOT NULL, date TEXT NOT NULL, amount REAL NOT NULL,
  note TEXT NOT NULL DEFAULT '', item_id INTEGER);
CREATE TABLE IF NOT EXISTS periods (
  id INTEGER PRIMARY KEY, start_date TEXT UNIQUE NOT NULL, end_date TEXT NOT NULL, check_no INTEGER NOT NULL,
  income_expected REAL NOT NULL DEFAULT 0, income_actual REAL, notes TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS period_items (
  id INTEGER PRIMARY KEY, period_id INTEGER NOT NULL, kind TEXT NOT NULL, ref_id INTEGER,
  name TEXT NOT NULL, amount REAL NOT NULL DEFAULT 0, due_date TEXT, pay_with TEXT NOT NULL DEFAULT 'bank',
  paid INTEGER NOT NULL DEFAULT 0, paid_date TEXT, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY, date TEXT NOT NULL, amount REAL NOT NULL, category_id INTEGER,
  note TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT 'want', method TEXT NOT NULL DEFAULT 'spending',
  created TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ix_txn_date ON transactions(date);
CREATE INDEX IF NOT EXISTS ix_items_period ON period_items(period_id);
"""

DEFAULT_SETTINGS = {
    "paycheck": 0,
    "raise_amount": 0,            # upcoming take-home per check after a raise
    "raise_date": "",             # first pay period that contains this date (or later) gets raise_amount
    "pay_day_1": 15,
    "pay_day_2": "last",
    "weekend_shift": "before",
    "early_days": 0,              # money lands this many days before payday
    "bills_account": "Capital One",
    "spending_account": "Chime",
    "deposit_mode": "auto",       # auto = exact split each check, fixed = same bills deposit every check
    "bills_deposit": 0,
    "buffer": 25,
    "extra_debt_per_check": 0,
    "strategy": "avalanche",
    "custom_order": [],
    "setup_done": False,
    "group_bills": True,
    "auto_rule_version": 1,          # Paycheck page: group bills by type
}

DEFAULT_CATEGORIES = [
    ("Groceries", "#5eead4", "need"),
    ("Gas", "#60a5fa", "need"),
    ("Household", "#93c5fd", "need"),
    ("Health", "#86efac", "need"),
    ("Family", "#fcd34d", "need"),
    ("Eating out", "#fb923c", "want"),
    ("Coffee & snacks", "#fdba74", "want"),
    ("Shopping", "#f472b6", "want"),
    ("Games & fun", "#a78bfa", "want"),
    ("Art supplies", "#c084fc", "want"),
    ("Subscriptions", "#f87171", "want"),
    ("Gifts", "#fda4af", "want"),
    ("Other", "#94a3b8", "want"),
]


def db():
    if "db" not in g:
        g.db = sqlite3.connect(DB_PATH)
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys = ON")
        g.db.execute("PRAGMA journal_mode = WAL")
    return g.db


@app.teardown_appcontext
def close_db(_exc):
    conn = g.pop("db", None)
    if conn is not None:
        conn.close()


def init_db():
    conn = sqlite3.connect(DB_PATH)
    conn.executescript(SCHEMA)
    cols = {r[1] for r in conn.execute("PRAGMA table_info(bill_templates)")}
    for col in ("start_date", "end_date"):
        if col not in cols:
            conn.execute(f"ALTER TABLE bill_templates ADD COLUMN {col} TEXT")
    if "bill_type" not in cols:
        conn.execute("ALTER TABLE bill_templates ADD COLUMN bill_type TEXT NOT NULL DEFAULT ''")
    if "due_day_2" not in {r[1] for r in conn.execute("PRAGMA table_info(cards)")}:
        conn.execute("ALTER TABLE cards ADD COLUMN due_day_2 INTEGER")
    if "start_date" not in {r[1] for r in conn.execute("PRAGMA table_info(goals)")}:
        conn.execute("ALTER TABLE goals ADD COLUMN start_date TEXT")
    have = {r[0] for r in conn.execute("SELECT key FROM settings")}
    for k, v in DEFAULT_SETTINGS.items():
        if k not in have:
            conn.execute("INSERT INTO settings(key, value) VALUES (?, ?)", (k, json.dumps(v)))
    if conn.execute("SELECT COUNT(*) FROM categories").fetchone()[0] == 0:
        for i, (n, c, k) in enumerate(DEFAULT_CATEGORIES):
            conn.execute("INSERT INTO categories(name, color, kind, sort) VALUES (?,?,?,?)", (n, c, k, i))
    conn.commit()
    conn.close()


def rows(sql, args=()):
    return [dict(r) for r in db().execute(sql, args).fetchall()]


def row(sql, args=()):
    r = db().execute(sql, args).fetchone()
    return dict(r) if r else None


def money(x):
    try:
        return round(float(x or 0), 2)
    except (TypeError, ValueError):
        return 0.0


def get_settings():
    out = dict(DEFAULT_SETTINGS)
    for r in db().execute("SELECT key, value FROM settings"):
        out[r["key"]] = json.loads(r["value"])
    return out


def set_setting(key, value):
    g.pop("settings_cache", None)
    db().execute(
        "INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        (key, json.dumps(value)),
    )


def pay_for_period(s, end):
    """Expected take-home for a pay period ending on `end` (a date)."""
    if s.get("raise_date") and money(s.get("raise_amount")) > 0 and end >= parse_date(s["raise_date"]):
        return money(s["raise_amount"])
    return money(s.get("paycheck"))


def roll_raise_forward():
    """Once the raise has started, it simply becomes the paycheck amount."""
    s = get_settings()
    if s.get("raise_date") and money(s.get("raise_amount")) > 0 and parse_date(s["raise_date"]) <= date.today():
        set_setting("paycheck", money(s["raise_amount"]))
        set_setting("raise_amount", 0)
        set_setting("raise_date", "")
        db().commit()


def resync_expected_income():
    """Re-apply paycheck/raise amounts to every pay period that hasn't ended and has no actual amount typed in."""
    s = get_settings()
    for p in rows("SELECT id, end_date FROM periods WHERE income_actual IS NULL AND end_date >= ?",
                  (date.today().isoformat(),)):
        db().execute("UPDATE periods SET income_expected = ? WHERE id = ?",
                     (pay_for_period(s, parse_date(p["end_date"])), p["id"]))


# ------------------------------------------------------------------------- auth

def _pw_ok(given):
    return hmac.compare_digest(hashlib.sha256(given.encode()).digest(), hashlib.sha256(APP_PASSWORD.encode()).digest())


def auth_required(fn):
    @wraps(fn)
    def wrapper(*a, **kw):
        if APP_PASSWORD and not session.get("ok"):
            if request.path.startswith("/api/"):
                return jsonify(error="auth"), 401
            return redirect("/login")
        return fn(*a, **kw)
    return wrapper


@app.route("/login", methods=["GET", "POST"])
def login():
    if not APP_PASSWORD:
        return redirect("/")
    if request.method == "POST":
        if _pw_ok(request.form.get("password", "")):
            session.permanent = True
            session["ok"] = True
            return redirect("/")
        return send_from_directory("static", "login.html"), 401
    return send_from_directory("static", "login.html")


@app.route("/logout")
def logout():
    session.clear()
    return redirect("/login")


# --------------------------------------------------------------- pay schedule

def _resolve_day(y, m, d):
    last = calendar.monthrange(y, m)[1]
    if d == "last" or d is None:
        return last
    return max(1, min(int(d), last))


def _shift(dt, mode):
    if mode == "before":
        while dt.weekday() >= 5:
            dt -= timedelta(days=1)
    elif mode == "after":
        while dt.weekday() >= 5:
            dt += timedelta(days=1)
    return dt


def paydays_in_month(y, m, s):
    days = sorted({_resolve_day(y, m, s["pay_day_1"]), _resolve_day(y, m, s["pay_day_2"])})
    early = timedelta(days=int(s.get("early_days") or 0))   # e.g. early direct deposit
    return [(_shift(date(y, m, d), s["weekend_shift"]) - early, i + 1) for i, d in enumerate(days)]


def _add_months(y, m, n):
    m0 = m - 1 + n
    return y + m0 // 12, m0 % 12 + 1


def paydays_around(d, s, months=2):
    out = []
    for n in range(-months, months + 1):
        y, m = _add_months(d.year, d.month, n)
        out.extend(paydays_in_month(y, m, s))
    out.sort(key=lambda x: x[0])
    return out


def period_bounds(d, s):
    """Return (start, end, check_no, next_start) for the pay period containing date d."""
    pds = paydays_around(d, s)
    for i in range(len(pds) - 1):
        start, chk = pds[i]
        nxt = pds[i + 1][0]
        if start <= d < nxt:
            return start, nxt - timedelta(days=1), chk, nxt
    raise ValueError("could not resolve pay period")


def parse_date(v, default=None):
    if not v:
        return default or date.today()
    return datetime.strptime(v[:10], "%Y-%m-%d").date()


# ------------------------------------------------------------- debt planning

def strategy_order(cards, strategy, custom=None):
    live = [c for c in cards if c["balance"] > 0.005]
    if strategy == "snowball":
        return sorted(live, key=lambda c: (c["balance"], -c["apr"]))
    if strategy == "custom" and custom:
        pos = {cid: i for i, cid in enumerate(custom)}
        return sorted(live, key=lambda c: (pos.get(c["id"], 999), -c["apr"]))
    return sorted(live, key=lambda c: (-c["apr"], c["balance"]))


def simulate(cards, strategy, extra_monthly, custom=None, rollover=True, max_months=600):
    """Month-by-month payoff simulation.

    Every card gets its minimum (or what's left on it). Extra money, plus minimums freed
    up by cards already paid off (rollover), goes to the first card in strategy order.
    """
    bal = {c["id"]: float(c["balance"]) for c in cards}
    info = {c["id"]: c for c in cards}
    order = [c["id"] for c in strategy_order(cards, strategy, custom)]
    mmin = {c["id"]: float(c["min_payment"]) * card_payments_per_month(c) for c in cards}
    budget = sum(mmin[c["id"]] for c in cards if c["balance"] > 0.005) + extra_monthly
    paid_off, interest_by = {}, {cid: 0.0 for cid in bal}
    timeline = [round(sum(bal.values()), 2)]
    month = 0
    while sum(bal.values()) > 0.005 and month < max_months:
        month += 1
        for cid in bal:
            if bal[cid] > 0.005:
                i = bal[cid] * float(info[cid]["apr"]) / 1200.0
                bal[cid] += i
                interest_by[cid] += i
        pool = budget if rollover else None
        for cid in bal:
            if bal[cid] > 0.005:
                p = min(mmin[cid], bal[cid])
                bal[cid] -= p
                if pool is not None:
                    pool -= p
        if rollover:
            for cid in order:
                if pool <= 0.005:
                    break
                if bal[cid] > 0.005:
                    p = min(pool, bal[cid])
                    bal[cid] -= p
                    pool -= p
        for cid in bal:
            if bal[cid] <= 0.005 and cid not in paid_off and info[cid]["balance"] > 0.005:
                bal[cid] = 0.0
                paid_off[cid] = month
        timeline.append(round(sum(bal.values()), 2))
    done = sum(bal.values()) <= 0.005
    return {
        "months": month if done else None,
        "finished": done,
        "total_interest": round(sum(interest_by.values()), 2),
        "order": order,
        "cards": [
            {"id": cid, "name": info[cid]["name"], "payoff_month": paid_off.get(cid),
             "interest": round(interest_by[cid], 2)}
            for cid in (order + [c for c in bal if c not in order])
            if info[cid]["balance"] > 0.005
        ],
        "timeline": timeline,
        "monthly_budget": round(budget, 2),
    }


def active_cards():
    return rows("SELECT * FROM cards WHERE active = 1 ORDER BY sort, id")


def extra_target(s):
    order = strategy_order(active_cards(), s["strategy"], s.get("custom_order"))
    return order[0] if order else None


# ----------------------------------------------------------------- periods

def _due_date(start, end, due_day):
    """Next time `due_day` comes around on or after the period starts.

    A bill paid from this check can be due after the check's period ends
    (e.g. rent due on the 1st, paid from the 15th check), so look up to a month ahead.
    """
    if not due_day:
        return None
    dd = int(due_day)
    for n in range(0, 2):
        y, m = _add_months(start.year, start.month, n)
        cand = date(y, m, min(dd, calendar.monthrange(y, m)[1]))
        if cand >= start:
            return cand.isoformat()
    return None


AUTO_LEAD_DAYS = 0   # automatic: pay from the latest paycheck on or before the due date (a bill due on payday uses that check)
AUTO_RULE_VERSION = 2


def auto_check(due_day, s):
    """Which check (1 = earlier payday, 2 = later payday) should pay a bill due on `due_day`."""
    days = sorted([(30 if v == "last" else int(v)) for v in (s["pay_day_1"], s["pay_day_2"])])
    target = int(due_day) - AUTO_LEAD_DAYS
    if target >= days[1]:
        return 2
    if target >= days[0]:
        return 1
    return 2   # due early in the month -> the later check of the month before


def effective_check(b, s=None):
    """check_no as stored: -1 automatic (by due day), 0 every check, 1/2 a specific check. Works for bills and cards."""
    if b["check_no"] != -1:
        return b["check_no"]
    if not b.get("due_day"):
        return 1
    if s is None:
        if "settings_cache" not in g:
            g.settings_cache = get_settings()
        s = g.settings_cache
    return auto_check(b["due_day"], s)


def bill_applies(b, start, end, chk):
    """Does bill template `b` belong on the pay period start..end (check number chk)?

    Optional start_date/end_date limit it to paychecks whose period overlaps that window.
    """
    if not b["active"] or effective_check(b) not in (0, chk):
        return False
    if b.get("start_date") and end < parse_date(b["start_date"]):
        return False
    if b.get("end_date") and start > parse_date(b["end_date"]):
        return False
    return True


def bill_schedule(b, s, limit=60):
    """Remaining paychecks (from the current one on) that will include this bill."""
    if not b["active"]:
        return {"remaining": 0, "next": None, "last": None, "ended": False}
    d = date.today()
    if b.get("start_date"):
        d = max(d, parse_date(b["start_date"]))
    end_limit = parse_date(b["end_date"]) if b.get("end_date") else None
    if end_limit and end_limit < date.today():
        return {"remaining": 0, "next": None, "last": None, "ended": True}
    first, last, n = None, None, 0
    start, end, chk, nxt = period_bounds(d, s)   # the period containing the start (or today)
    for _ in range(limit):
        if end_limit and start > end_limit:
            break
        if bill_applies(b, start, end, chk):
            n += 1
            first = first or start.isoformat()
            last = start.isoformat()
        start, end, chk, nxt = period_bounds(nxt, s)
    return {"remaining": n if end_limit else None, "next": first, "last": last if end_limit else None, "ended": False}


def card_due_days(c):
    return [d for d in (c.get("due_day"), c.get("due_day_2")) if d]


def card_payments_per_month(c):
    return max(1, len(card_due_days(c)))


def card_due_checks(c, s=None):
    """[(due_day, check)] for each due date of the card. A card with two due dates can split across both checks."""
    days = card_due_days(c)
    if not days:
        return [(None, effective_check(c, s))]
    out = []
    for d in days:
        if c["check_no"] == -1:
            if s is None:
                if "settings_cache" not in g:
                    g.settings_cache = get_settings()
                s = g.settings_cache
            out.append((d, auto_check(d, s)))
        else:
            out.append((d, c["check_no"]))
    return out


def card_min_for_check(c, chk, s=None):
    if not c["active"] or c["balance"] <= 0.005 or c["min_payment"] <= 0:
        return 0.0, []
    dues = [d for d, k in card_due_checks(c, s) if k == chk]
    return min(c["min_payment"] * len(dues), c["balance"]), dues


def card_min_item(c, start, end, chk):
    if not c:
        return None
    amount, dues = card_min_for_check(c, chk)
    if amount <= 0:
        return None
    due_dates = sorted(x for x in (_due_date(start, end, d) for d in dues if d) if x)
    name = f"{c['name']} minimum" + (" ×2" if len(dues) > 1 else "")
    return (name, amount, due_dates[0] if due_dates else None, "bank")


def goal_item(gl, start, end):
    if not gl or not gl["active"] or gl["per_check"] <= 0:
        return None
    if gl["target"] > 0 and gl["saved"] >= gl["target"]:
        return None
    # starts on the first paycheck on/after start_date (3 days of slack for weekend paydays)
    if gl.get("start_date") and start < parse_date(gl["start_date"]) - timedelta(days=3):
        return None
    amt = gl["per_check"] if gl["target"] <= 0 else min(gl["per_check"], gl["target"] - gl["saved"])
    return (gl["name"], amt, None, "bank")


def bill_item(b, start, end, chk):
    if b and bill_applies(b, start, end, chk):
        return (b["name"], b["amount"], _due_date(start, end, b["due_day"]), b["pay_with"])
    return None


def sync_future_periods(ref_id, kind="bill", include_current=False):
    """After a bill, card or goal changes, fix up pay periods that haven't started yet.

    The current period is left alone (unless include_current) so nothing already paid gets undone;
    it has "Pull in new bills". Paid items are never touched either way.
    """
    table = {"bill": "bill_templates", "card_min": "cards", "goal": "goals"}[kind]
    obj = row(f"SELECT * FROM {table} WHERE id = ?", (ref_id,))
    t = date.today().isoformat()
    sql, args = ("SELECT * FROM periods WHERE end_date >= ?", (t,)) if include_current else \
                ("SELECT * FROM periods WHERE start_date > ?", (t,))
    for p in rows(sql, args):
        start, end, chk = parse_date(p["start_date"]), parse_date(p["end_date"]), p["check_no"]
        want = (bill_item(obj, start, end, chk) if kind == "bill"
                else card_min_item(obj, start, end, chk) if kind == "card_min"
                else goal_item(obj, start, end))
        items = rows("SELECT * FROM period_items WHERE period_id = ? AND kind = ? AND ref_id = ?", (p["id"], kind, ref_id))
        if not want:
            for it in items:
                if not it["paid"]:
                    db().execute("DELETE FROM period_items WHERE id = ?", (it["id"],))
            continue
        name, amount, due, pay_with = want
        if items:
            for it in items:
                if not it["paid"]:
                    db().execute("UPDATE period_items SET name=?, amount=?, due_date=?, pay_with=? WHERE id=?",
                                 (name, money(amount), due, pay_with, it["id"]))
        elif p["start_date"] > t:
            # only upcoming checks get new items; on the current check it may already have been paid elsewhere
            db().execute(
                "INSERT INTO period_items(period_id, kind, ref_id, name, amount, due_date, pay_with, sort) VALUES (?,?,?,?,?,?,?,?)",
                (p["id"], kind, ref_id, name, money(amount), due, pay_with, 0))


def plan_items(start, end, chk, s):
    """What a pay period would contain right now: [(kind, ref_id, name, amount, due_date, pay_with)]."""
    new = []
    for b in rows("SELECT * FROM bill_templates WHERE active = 1 ORDER BY sort, id"):
        if not bill_applies(b, start, end, chk):
            continue
        new.append(("bill", b["id"], b["name"], b["amount"], _due_date(start, end, b["due_day"]), b["pay_with"]))
    for c in active_cards():
        it = card_min_item(c, start, end, chk)
        if it:
            new.append(("card_min", c["id"], *it))
    extra = money(s.get("extra_debt_per_check"))
    tgt = extra_target(s)
    if extra > 0 and tgt:
        new.append(("card_extra", tgt["id"], f"Extra → {tgt['name']}", extra, None, "bank"))
    for gl in rows("SELECT * FROM goals WHERE active = 1 AND per_check > 0 ORDER BY sort, id"):
        it = goal_item(gl, start, end)
        if it:
            new.append(("goal", gl["id"], *it))
    return new


def build_items(pid, start, end, chk, s, only_missing=False):
    existing = set()
    if only_missing:
        existing = {(r["kind"], r["ref_id"]) for r in rows(
            "SELECT kind, ref_id FROM period_items WHERE period_id = ?", (pid,))}
    new = plan_items(start, end, chk, s)
    for i, (kind, ref, name, amt, due, pw) in enumerate(new):
        if only_missing and (kind, ref) in existing:
            continue
        db().execute(
            "INSERT INTO period_items(period_id, kind, ref_id, name, amount, due_date, pay_with, sort) VALUES (?,?,?,?,?,?,?,?)",
            (pid, kind, ref, name, money(amt), due, pw, i),
        )


def get_or_create_period(d):
    s = get_settings()
    start, end, chk, nxt = period_bounds(d, s)
    p = row("SELECT * FROM periods WHERE start_date = ?", (start.isoformat(),))
    if not p:
        cur = db().execute(
            "INSERT INTO periods(start_date, end_date, check_no, income_expected) VALUES (?,?,?,?)",
            (start.isoformat(), end.isoformat(), chk, pay_for_period(s, end)),
        )
        build_items(cur.lastrowid, start, end, chk, s)
        db().commit()
        p = row("SELECT * FROM periods WHERE id = ?", (cur.lastrowid,))
    elif p["end_date"] != end.isoformat():
        db().execute("UPDATE periods SET end_date = ? WHERE id = ?", (end.isoformat(), p["id"]))
        db().commit()
        p["end_date"] = end.isoformat()
    return p, nxt


def spending_between(a, b, with_bank=False):
    r = row("SELECT COALESCE(SUM(amount),0) AS t, "
            "COALESCE(SUM(CASE WHEN kind='want' THEN amount ELSE 0 END),0) AS w, "
            "COALESCE(SUM(CASE WHEN method LIKE 'card:%' THEN amount ELSE 0 END),0) AS c, "
            "COALESCE(SUM(CASE WHEN method = 'bank' THEN amount ELSE 0 END),0) AS bk "
            "FROM transactions WHERE date BETWEEN ? AND ?", (a, b))
    out = (money(r["t"]), money(r["w"]), money(r["c"]))
    return out + (money(r["bk"]),) if with_bank else out


def remove_orphans():
    """Drop unpaid paycheck items whose bill, card or goal has been deleted (any pay period, the current one included)."""
    for kind, table in (("bill", "bill_templates"), ("card_min", "cards"), ("card_extra", "cards"), ("goal", "goals")):
        db().execute(f"DELETE FROM period_items WHERE kind = ? AND paid = 0 AND ref_id IS NOT NULL "
                     f"AND ref_id NOT IN (SELECT id FROM {table})", (kind,))
    db().commit()


def period_payload(p, nxt):
    remove_orphans()
    s = get_settings()
    items = rows("SELECT i.*, COALESCE(b.bill_type, '') AS bill_type FROM period_items i "
                 "LEFT JOIN bill_templates b ON i.kind = 'bill' AND b.id = i.ref_id WHERE i.period_id = ? ORDER BY "
                 "CASE i.kind WHEN 'bill' THEN 0 WHEN 'oneoff' THEN 1 WHEN 'card_min' THEN 2 "
                 "WHEN 'card_extra' THEN 3 ELSE 4 END, COALESCE(i.due_date,'9999'), i.sort, i.id", (p["id"],))
    income = money(p["income_actual"] if p["income_actual"] is not None else p["income_expected"])
    planned = money(sum(i["amount"] for i in items))
    paid = money(sum(i["amount"] for i in items if i["paid"]))
    spent, wants, on_cards, from_bills = spending_between(p["start_date"], p["end_date"], with_bank=True)
    if s["deposit_mode"] == "fixed" and money(s["bills_deposit"]) > 0:
        to_bills = money(s["bills_deposit"])
    else:
        to_bills = planned
    to_spending = money(income - to_bills)
    free_left = money(to_spending - spent)
    today = date.today()
    start = parse_date(p["start_date"])
    end = parse_date(p["end_date"])
    if start <= today <= end:
        days_left = (end - today).days + 1
    elif today < start:
        days_left = (end - start).days + 1
    else:
        days_left = 0
    prev_end = start - timedelta(days=1)
    return {
        "period": p,
        "items": items,
        "income": income,
        "planned": planned,
        "paid": paid,
        "unpaid": money(planned - paid),
        "spent": spent,
        "wants": wants,
        "on_cards": on_cards,
        "from_bills": from_bills,      # spending paid from the bills account (move it back from spending)
        "to_bills": to_bills,
        "to_spending": to_spending,
        "bills_cushion": money(to_bills - planned),
        "free_left": free_left,
        "days_total": (end - start).days + 1,
        "days_left": days_left,
        "per_day": money(free_left / days_left) if days_left > 0 and free_left > 0 else 0,
        "is_current": start <= today <= end,
        "prev_date": prev_end.isoformat(),
        "next_date": nxt.isoformat(),
    }


# ---------------------------------------------------------- side effects

def card_event(card_id, amount_delta, etype, note="", d=None, item_id=None, txn_id=None):
    """Positive delta increases the card balance (charge/interest), negative reduces it (payment)."""
    db().execute(
        "INSERT INTO card_events(card_id, date, type, amount, note, item_id, txn_id) VALUES (?,?,?,?,?,?,?)",
        (card_id, (d or date.today().isoformat()), etype, money(amount_delta), note, item_id, txn_id),
    )
    db().execute("UPDATE cards SET balance = ROUND(MAX(0, balance + ?), 2) WHERE id = ?", (money(amount_delta), card_id))


def undo_card_events(item_id=None, txn_id=None):
    col, val = ("item_id", item_id) if item_id else ("txn_id", txn_id)
    for e in rows(f"SELECT * FROM card_events WHERE {col} = ?", (val,)):
        db().execute("UPDATE cards SET balance = ROUND(MAX(0, balance - ?), 2) WHERE id = ?", (e["amount"], e["card_id"]))
    db().execute(f"DELETE FROM card_events WHERE {col} = ?", (val,))


def goal_event(goal_id, amount, note="", d=None, item_id=None):
    db().execute("INSERT INTO goal_events(goal_id, date, amount, note, item_id) VALUES (?,?,?,?,?)",
                 (goal_id, d or date.today().isoformat(), money(amount), note, item_id))
    db().execute("UPDATE goals SET saved = ROUND(MAX(0, saved + ?), 2) WHERE id = ?", (money(amount), goal_id))


def undo_goal_events(item_id):
    for e in rows("SELECT * FROM goal_events WHERE item_id = ?", (item_id,)):
        db().execute("UPDATE goals SET saved = ROUND(MAX(0, saved - ?), 2) WHERE id = ?", (e["amount"], e["goal_id"]))
    db().execute("DELETE FROM goal_events WHERE item_id = ?", (item_id,))


def _card_id_from(method):
    if method and method.startswith("card:"):
        try:
            return int(method.split(":", 1)[1])
        except ValueError:
            return None
    return None


def apply_item_paid(item, paid):
    undo_card_events(item_id=item["id"])
    undo_goal_events(item["id"])
    if not paid:
        return
    d = date.today().isoformat()
    if item["kind"] in ("card_min", "card_extra") and item["ref_id"]:
        card_event(item["ref_id"], -item["amount"], "payment", item["name"], d, item_id=item["id"])
    elif item["kind"] == "goal" and item["ref_id"]:
        goal_event(item["ref_id"], item["amount"], "From paycheck", d, item_id=item["id"])
    else:
        cid = _card_id_from(item["pay_with"])
        if cid:
            card_event(cid, item["amount"], "charge", item["name"], d, item_id=item["id"])


def apply_txn(t):
    undo_card_events(txn_id=t["id"])
    cid = _card_id_from(t["method"])
    if cid:
        card_event(cid, t["amount"], "charge", t["note"] or "Spending", t["date"], txn_id=t["id"])


# ------------------------------------------------------------------- routes

@app.route("/")
@auth_required
def index():
    return send_from_directory("static", "index.html")


@app.route("/sw.js")
def sw():
    resp = send_from_directory("static", "sw.js")
    resp.headers["Service-Worker-Allowed"] = "/"
    resp.headers["Cache-Control"] = "no-cache"
    return resp


@app.route("/manifest.webmanifest")
def manifest():
    return send_from_directory("static", "manifest.webmanifest", mimetype="application/manifest+json")


def realign_periods(old_early, new_early):
    """Early-deposit setting changed: move every saved pay period's start by the difference so nothing is lost."""
    s = get_settings()
    delta = timedelta(days=old_early - new_early)
    ps = rows("SELECT id, start_date FROM periods ORDER BY start_date " + ("ASC" if delta.days < 0 else "DESC"))
    for p in ps:
        new_start = parse_date(p["start_date"]) + delta
        db().execute("UPDATE periods SET start_date = ? WHERE id = ?", (new_start.isoformat(), p["id"]))
    for p in rows("SELECT id, start_date FROM periods"):
        start, end, chk, _n = period_bounds(parse_date(p["start_date"]), s)
        db().execute("UPDATE periods SET end_date = ? WHERE id = ?", (end.isoformat(), p["id"]))


def migrate_auto_rule():
    """When the Automatic rule changes, move automatic bills and card minimums onto the right checks
    (current check included, unpaid items only)."""
    if get_settings().get("auto_rule_version", 1) >= AUTO_RULE_VERSION:
        return
    for b in rows("SELECT id FROM bill_templates WHERE check_no = -1"):
        sync_future_periods(b["id"], "bill", include_current=True)
    for c in rows("SELECT id FROM cards WHERE check_no = -1"):
        sync_future_periods(c["id"], "card_min", include_current=True)
    set_setting("auto_rule_version", AUTO_RULE_VERSION)
    db().commit()


@app.get("/api/state")
@auth_required
def api_state():
    migrate_auto_rule()
    roll_raise_forward()
    s = get_settings()
    return jsonify(
        settings=s,
        categories=rows("SELECT * FROM categories ORDER BY archived, sort, id"),
        bills=[{**b, "schedule": bill_schedule(b, s), "effective_check": effective_check(b, s)} for b in
               rows("SELECT * FROM bill_templates ORDER BY check_no, COALESCE(due_day, 99), sort, id")],  # check_no 0 = every check
        cards=[{**c, "effective_check": effective_check(c, s), "due_checks": card_due_checks(c, s)} for c in rows("SELECT * FROM cards ORDER BY active DESC, sort, id")],
        goals=rows("SELECT * FROM goals ORDER BY active DESC, sort, id"),
        deposit=deposit_plan(s),
        bill_types=bill_type_order(),
        today=date.today().isoformat(),
        auth=bool(APP_PASSWORD),
    )


def bill_type_order():
    """Bill types, biggest monthly total first, so the Paycheck page sections stay in the same order every check."""
    tot = {}
    for b in rows("SELECT bill_type, amount, check_no FROM bill_templates WHERE bill_type != ''"):
        tot[b["bill_type"]] = tot.get(b["bill_type"], 0) + b["amount"] * (2 if b["check_no"] == 0 else 1)
    return [k for k, _ in sorted(tot.items(), key=lambda kv: (-kv[1], kv[0].lower()))]


def deposit_plan(s):
    """What each check needs in the bills account, based on the templates."""
    cards = active_cards()
    goals = rows("SELECT * FROM goals WHERE active = 1 AND per_check > 0")
    goal_total = sum(gl["per_check"] for gl in goals if gl["target"] <= 0 or gl["saved"] < gl["target"])
    extra = money(s.get("extra_debt_per_check")) if any(c["balance"] > 0.005 for c in cards) else 0
    out = {}
    for chk in (1, 2):
        today_iso = date.today().isoformat()
        bills = sum(b["amount"] for b in rows(
            "SELECT * FROM bill_templates WHERE active = 1 "
            "AND (end_date IS NULL OR end_date = '' OR end_date >= ?)", (today_iso,))
            if effective_check(b, s) in (0, chk))
        mins = sum(card_min_for_check(c, chk, s)[0] for c in cards)
        out[chk] = {"bills": money(bills), "card_mins": money(mins), "extra": money(extra),
                    "goals": money(goal_total), "total": money(bills + mins + extra + goal_total)}
    need = max(out[1]["total"], out[2]["total"])
    fixed = need + money(s.get("buffer"))
    fixed = float(int(-(-fixed // 10) * 10)) if fixed > 0 else 0.0   # round up to $10
    pay = money(s["raise_amount"]) if s.get("raise_date") and money(s.get("raise_amount")) > 0 else money(s.get("paycheck"))
    return {
        "checks": out,
        "recommended_fixed": fixed,
        "free_check_1": money(pay - out[1]["total"]),
        "free_check_2": money(pay - out[2]["total"]),
        "free_fixed": money(pay - fixed),
        "monthly_free": money(2 * pay - out[1]["total"] - out[2]["total"]),
    }


@app.put("/api/settings")
@auth_required
def api_settings():
    data = request.get_json(force=True) or {}
    old = get_settings()
    for k, v in data.items():
        if k in DEFAULT_SETTINGS:
            if k in ("paycheck", "bills_deposit", "buffer", "extra_debt_per_check", "raise_amount"):
                v = money(v)
            if k == "raise_date":
                v = parse_date(v).isoformat() if v else ""
            set_setting(k, v)
    # keep the current (not yet started) period's expected income in sync with the paycheck amount
    if any(k in data for k in ("paycheck", "raise_amount", "raise_date")):
        resync_expected_income()
    if "early_days" in data and int(data["early_days"] or 0) != int(old.get("early_days") or 0):
        realign_periods(int(old.get("early_days") or 0), int(data["early_days"] or 0))
    if any(k in data for k in ("pay_day_1", "pay_day_2")):
        for b in rows("SELECT id FROM bill_templates WHERE check_no = -1"):
            sync_future_periods(b["id"])
        for c in rows("SELECT id FROM cards WHERE check_no = -1"):
            sync_future_periods(c["id"], "card_min")
    db().commit()
    return api_state()


# generic CRUD for simple tables ------------------------------------------------

TABLES = {
    "categories": ("categories", {"name": str, "color": str, "kind": str, "sort": int, "archived": int}),
    "bills": ("bill_templates", {"name": str, "amount": money, "check_no": int, "due_day": int,  # check_no -1 = automatic
                                 "pay_with": str, "active": int, "notes": str, "sort": int,
                                 "bill_type": lambda v: str(v).strip()[:40],
                                 "start_date": lambda v: parse_date(v).isoformat(),
                                 "end_date": lambda v: parse_date(v).isoformat()}),
    "cards": ("cards", {"name": str, "balance": money, "apr": float, "min_payment": money,
                        "credit_limit": money, "due_day": int, "check_no": int, "color": str,
                        "active": int, "sort": int, "due_day_2": int}),
    "goals": ("goals", {"name": str, "target": money, "saved": money, "per_check": money,
                        "target_date": str, "color": str, "active": int, "sort": int, "notes": str,
                        "start_date": lambda v: parse_date(v).isoformat()}),
}


SYNC_KIND = {"bills": "bill", "cards": "card_min", "goals": "goal"}


def _clean(fields, data):
    out = {}
    for k, cast in fields.items():
        if k in data:
            v = data[k]
            if v in ("", None):
                out[k] = None if k in ("due_day", "due_day_2", "target_date", "start_date", "end_date") else (0 if cast in (int, float, money) else "")
            else:
                try:
                    out[k] = cast(v)
                except (TypeError, ValueError):
                    pass
    return out


@app.post("/api/<kind>")
@auth_required
def api_create(kind):
    if kind not in TABLES:
        return jsonify(error="unknown"), 404
    table, fields = TABLES[kind]
    data = _clean(fields, request.get_json(force=True) or {})
    if not data.get("name"):
        return jsonify(error="Name is required"), 400
    if kind == "cards":
        data["starting_balance"] = data.get("balance", 0)
    cols = ", ".join(data)
    cur = db().execute(f"INSERT INTO {table}({cols}) VALUES ({', '.join('?' * len(data))})", tuple(data.values()))
    if kind in SYNC_KIND:
        sync_future_periods(cur.lastrowid, SYNC_KIND[kind])
    db().commit()
    return jsonify(row(f"SELECT * FROM {table} WHERE id = ?", (cur.lastrowid,)))


@app.put("/api/<kind>/<int:oid>")
@auth_required
def api_update(kind, oid):
    if kind not in TABLES:
        return jsonify(error="unknown"), 404
    table, fields = TABLES[kind]
    data = _clean(fields, request.get_json(force=True) or {})
    if not data:
        return jsonify(row(f"SELECT * FROM {table} WHERE id = ?", (oid,)))
    if kind == "cards" and "balance" in data:
        old = row("SELECT balance FROM cards WHERE id = ?", (oid,))
        if old and abs(old["balance"] - data["balance"]) > 0.004:
            db().execute("INSERT INTO card_events(card_id, date, type, amount, note) VALUES (?,?,?,?,?)",
                         (oid, date.today().isoformat(), "adjust", money(data["balance"] - old["balance"]),
                          "Balance updated"))
    if kind == "goals" and "saved" in data:
        old = row("SELECT saved FROM goals WHERE id = ?", (oid,))
        if old and abs(old["saved"] - data["saved"]) > 0.004:
            db().execute("INSERT INTO goal_events(goal_id, date, amount, note) VALUES (?,?,?,?)",
                         (oid, date.today().isoformat(), money(data["saved"] - old["saved"]), "Adjusted"))
    sets = ", ".join(f"{k} = ?" for k in data)
    db().execute(f"UPDATE {table} SET {sets} WHERE id = ?", (*data.values(), oid))
    if kind in SYNC_KIND:
        sync_future_periods(oid, SYNC_KIND[kind])
    db().commit()
    return jsonify(row(f"SELECT * FROM {table} WHERE id = ?", (oid,)))


@app.delete("/api/<kind>/<int:oid>")
@auth_required
def api_delete(kind, oid):
    if kind not in TABLES:
        return jsonify(error="unknown"), 404
    table, _ = TABLES[kind]
    if kind == "categories":
        db().execute("UPDATE categories SET archived = 1 WHERE id = ?", (oid,))
    else:
        if kind == "cards":
            db().execute("DELETE FROM card_events WHERE card_id = ?", (oid,))
        if kind == "goals":
            db().execute("DELETE FROM goal_events WHERE goal_id = ?", (oid,))
        db().execute(f"DELETE FROM {table} WHERE id = ?", (oid,))
        if kind in SYNC_KIND:
            sync_future_periods(oid, SYNC_KIND[kind])
    db().commit()
    return jsonify(ok=True)


# periods -----------------------------------------------------------------------

@app.get("/api/period")
@auth_required
def api_period():
    p, nxt = get_or_create_period(parse_date(request.args.get("date")))
    return jsonify(period_payload(p, nxt))


def _reload_period(pid):
    p = row("SELECT * FROM periods WHERE id = ?", (pid,))
    _, nxt = get_or_create_period(parse_date(p["start_date"]))
    return period_payload(p, nxt)


@app.put("/api/periods/<int:pid>")
@auth_required
def api_period_update(pid):
    data = request.get_json(force=True) or {}
    if "income_actual" in data:
        v = data["income_actual"]
        db().execute("UPDATE periods SET income_actual = ? WHERE id = ?", (None if v in ("", None) else money(v), pid))
    if "notes" in data:
        db().execute("UPDATE periods SET notes = ? WHERE id = ?", (str(data["notes"]), pid))
    db().commit()
    return jsonify(_reload_period(pid))


@app.post("/api/periods/<int:pid>/refresh")
@auth_required
def api_period_refresh(pid):
    p = row("SELECT * FROM periods WHERE id = ?", (pid,))
    build_items(pid, parse_date(p["start_date"]), parse_date(p["end_date"]), p["check_no"], get_settings(), only_missing=True)
    db().commit()
    return jsonify(_reload_period(pid))


@app.post("/api/periods/<int:pid>/items")
@auth_required
def api_item_create(pid):
    data = request.get_json(force=True) or {}
    if not data.get("name"):
        return jsonify(error="Name is required"), 400
    db().execute(
        "INSERT INTO period_items(period_id, kind, name, amount, due_date, pay_with, sort) VALUES (?,?,?,?,?,?,?)",
        (pid, "oneoff", data["name"], money(data.get("amount")), data.get("due_date") or None,
         data.get("pay_with") or "bank", 99),
    )
    db().commit()
    return jsonify(_reload_period(pid))


@app.put("/api/items/<int:iid>")
@auth_required
def api_item_update(iid):
    item = row("SELECT * FROM period_items WHERE id = ?", (iid,))
    if not item:
        return jsonify(error="not found"), 404
    data = request.get_json(force=True) or {}
    for k in ("name", "due_date", "pay_with"):
        if k in data:
            item[k] = data[k] or (None if k == "due_date" else ("bank" if k == "pay_with" else item[k]))
    if "amount" in data:
        item["amount"] = money(data["amount"])
    was_paid = bool(item["paid"])
    paid = bool(data["paid"]) if "paid" in data else was_paid
    db().execute("UPDATE period_items SET name=?, amount=?, due_date=?, pay_with=?, paid=?, paid_date=? WHERE id=?",
                 (item["name"], item["amount"], item["due_date"], item["pay_with"], int(paid),
                  date.today().isoformat() if paid else None, iid))
    item["paid"] = int(paid)
    if paid != was_paid or (paid and any(k in data for k in ("amount", "pay_with"))):
        apply_item_paid(item, paid)
    db().commit()
    return jsonify(_reload_period(item["period_id"]))


@app.delete("/api/items/<int:iid>")
@auth_required
def api_item_delete(iid):
    item = row("SELECT * FROM period_items WHERE id = ?", (iid,))
    if not item:
        return jsonify(error="not found"), 404
    apply_item_paid(item, False)
    db().execute("DELETE FROM period_items WHERE id = ?", (iid,))
    db().commit()
    return jsonify(_reload_period(item["period_id"]))


@app.get("/api/periods/history")
@auth_required
def api_history():
    """Summaries for the last N pay periods (including the current one)."""
    s = get_settings()
    n = min(int(request.args.get("count", 8)), 48)
    d = date.today()
    out = []
    for _ in range(n):
        start, end, chk, _nxt = period_bounds(d, s)
        p = row("SELECT * FROM periods WHERE start_date = ?", (start.isoformat(),))
        spent, wants, _c = spending_between(start.isoformat(), end.isoformat())
        if p:
            income = money(p["income_actual"] if p["income_actual"] is not None else p["income_expected"])
            planned = money(row("SELECT COALESCE(SUM(amount),0) AS t FROM period_items WHERE period_id = ?",
                                (p["id"],))["t"])
        else:
            income, planned = None, None
        out.append({"start": start.isoformat(), "end": end.isoformat(), "check_no": chk, "income": income,
                    "planned": planned, "spent": spent, "wants": wants, "needs": money(spent - wants)})
        d = start - timedelta(days=1)
    out.reverse()
    return jsonify(out)


# transactions ----------------------------------------------------------------

def _txn_in(data, existing=None):
    t = dict(existing or {})
    if "date" in data:
        t["date"] = parse_date(data["date"]).isoformat()
    if "amount" in data:
        t["amount"] = money(data["amount"])
    if "category_id" in data:
        t["category_id"] = int(data["category_id"]) if data["category_id"] not in ("", None) else None
    for k in ("note", "kind", "method"):
        if k in data:
            t[k] = str(data[k] or "")
    t.setdefault("date", date.today().isoformat())
    t.setdefault("note", "")
    t.setdefault("method", "spending")
    if not t.get("kind"):
        cat = row("SELECT kind FROM categories WHERE id = ?", (t.get("category_id"),)) if t.get("category_id") else None
        t["kind"] = cat["kind"] if cat else "want"
    return t


@app.get("/api/transactions")
@auth_required
def api_txns():
    a = request.args.get("from", "0000-01-01")
    b = request.args.get("to", "9999-12-31")
    lim = min(int(request.args.get("limit", 2000)), 10000)
    return jsonify(rows("SELECT * FROM transactions WHERE date BETWEEN ? AND ? ORDER BY date DESC, id DESC LIMIT ?",
                        (a, b, lim)))


@app.post("/api/transactions")
@auth_required
def api_txn_create():
    t = _txn_in(request.get_json(force=True) or {})
    if not t.get("amount"):   # negative = money back (a refund, or a friend paying you back)
        return jsonify(error="Enter an amount"), 400
    cur = db().execute(
        "INSERT INTO transactions(date, amount, category_id, note, kind, method, created) VALUES (?,?,?,?,?,?,?)",
        (t["date"], t["amount"], t.get("category_id"), t["note"], t["kind"], t["method"], datetime.now().isoformat()),
    )
    t["id"] = cur.lastrowid
    apply_txn(t)
    db().commit()
    return jsonify(row("SELECT * FROM transactions WHERE id = ?", (t["id"],)))


@app.put("/api/transactions/<int:tid>")
@auth_required
def api_txn_update(tid):
    old = row("SELECT * FROM transactions WHERE id = ?", (tid,))
    if not old:
        return jsonify(error="not found"), 404
    t = _txn_in(request.get_json(force=True) or {}, old)
    db().execute("UPDATE transactions SET date=?, amount=?, category_id=?, note=?, kind=?, method=? WHERE id=?",
                 (t["date"], t["amount"], t.get("category_id"), t["note"], t["kind"], t["method"], tid))
    apply_txn(t)
    db().commit()
    return jsonify(row("SELECT * FROM transactions WHERE id = ?", (tid,)))


@app.delete("/api/transactions/<int:tid>")
@auth_required
def api_txn_delete(tid):
    undo_card_events(txn_id=tid)
    db().execute("DELETE FROM transactions WHERE id = ?", (tid,))
    db().commit()
    return jsonify(ok=True)


# cards & goals: events ----------------------------------------------------------

@app.get("/api/cards/<int:cid>/events")
@auth_required
def api_card_events(cid):
    return jsonify(rows("SELECT * FROM card_events WHERE card_id = ? ORDER BY date DESC, id DESC LIMIT 200", (cid,)))


@app.post("/api/cards/<int:cid>/events")
@auth_required
def api_card_event(cid):
    data = request.get_json(force=True) or {}
    etype = data.get("type", "payment")
    amt = money(data.get("amount"))
    if amt <= 0:
        return jsonify(error="Amount must be more than zero"), 400
    delta = -amt if etype == "payment" else amt
    card_event(cid, delta, etype, data.get("note", ""), parse_date(data.get("date")).isoformat())
    db().commit()
    return jsonify(row("SELECT * FROM cards WHERE id = ?", (cid,)))


@app.delete("/api/card-events/<int:eid>")
@auth_required
def api_card_event_delete(eid):
    e = row("SELECT * FROM card_events WHERE id = ?", (eid,))
    if e:
        db().execute("UPDATE cards SET balance = ROUND(MAX(0, balance - ?), 2) WHERE id = ?", (e["amount"], e["card_id"]))
        db().execute("DELETE FROM card_events WHERE id = ?", (eid,))
        if e["item_id"]:
            db().execute("UPDATE period_items SET paid = 0, paid_date = NULL WHERE id = ?", (e["item_id"],))
        db().commit()
    return jsonify(ok=True)


@app.get("/api/goals/<int:gid>/events")
@auth_required
def api_goal_events(gid):
    return jsonify(rows("SELECT * FROM goal_events WHERE goal_id = ? ORDER BY date DESC, id DESC LIMIT 200", (gid,)))


@app.post("/api/goals/<int:gid>/events")
@auth_required
def api_goal_event(gid):
    data = request.get_json(force=True) or {}
    amt = money(data.get("amount"))
    if amt == 0:
        return jsonify(error="Amount can't be zero"), 400
    goal_event(gid, amt, data.get("note", ""), parse_date(data.get("date")).isoformat())
    db().commit()
    return jsonify(row("SELECT * FROM goals WHERE id = ?", (gid,)))


# at a glance --------------------------------------------------------------------

GROUP = {"bill": "bills", "oneoff": "bills", "card_min": "cards", "card_extra": "cards", "goal": "savings"}


def _month(v):
    y, m = (int(x) for x in v.split("-")[:2])
    return y, m


@app.get("/api/glance")
@auth_required
def api_glance():
    """Month-by-month totals. A month holds the paychecks paid in it, plus the spending during those checks.

    Pay periods already set up use their real items (with edits and one-offs); later ones are projected
    from the current bills, cards and goals. Past checks that were never tracked are skipped.
    """
    remove_orphans()
    s = get_settings()
    today = date.today()
    fy, fm = _month(request.args.get("from", today.strftime("%Y-%m")))
    ty, tm = _month(request.args.get("to", today.strftime("%Y-%m")))
    months = []
    y, m = fy, fm
    while (y, m) <= (ty, tm) and len(months) < 36:
        first = date(y, m, 1)
        last = date(y, m, calendar.monthrange(y, m)[1])
        start, end, chk, nxt = period_bounds(first, s)
        if start < first:
            start, end, chk, nxt = period_bounds(nxt, s)
        checks = []
        while start <= last:
            p = row("SELECT * FROM periods WHERE start_date = ?", (start.isoformat(),))
            projected = p is None
            if p is None and end < today:
                checks.append({"start": start.isoformat(), "end": end.isoformat(), "check_no": chk, "tracked": False})
            else:
                if p:
                    items = rows("SELECT kind, amount FROM period_items WHERE period_id = ?", (p["id"],))
                    income = money(p["income_actual"] if p["income_actual"] is not None else p["income_expected"])
                else:
                    items = [{"kind": k, "amount": a} for k, _r, _n, a, _d, _w in plan_items(start, end, chk, s)]
                    income = pay_for_period(s, end)
                tot = {"bills": 0.0, "cards": 0.0, "savings": 0.0}
                for it in items:
                    tot[GROUP.get(it["kind"], "bills")] += it["amount"]
                spent = spending_between(start.isoformat(), end.isoformat())[0]
                checks.append({"start": start.isoformat(), "end": end.isoformat(), "check_no": chk, "tracked": True,
                               "projected": projected or start > today, "income": income,
                               **{k: money(v) for k, v in tot.items()}, "spending": spent})
            start, end, chk, nxt = period_bounds(nxt, s)
        tracked = [c for c in checks if c["tracked"]]
        agg = {k: money(sum(c[k] for c in tracked)) for k in ("income", "bills", "cards", "savings", "spending")}
        agg["free"] = money(agg["income"] - agg["bills"] - agg["cards"] - agg["savings"] - agg["spending"])
        months.append({"month": f"{y:04d}-{m:02d}", "checks": checks, **agg,
                       "tracked": bool(tracked),
                       "status": "past" if last < today else "future" if first > today else "current",
                       "projected": any(c.get("projected") for c in tracked)})
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    live = [mo for mo in months if mo["tracked"]]
    totals = {k: money(sum(mo[k] for mo in live)) for k in ("income", "bills", "cards", "savings", "spending", "free")}
    return jsonify(months=months, totals=totals, tracked_months=len(live))


# payoff -------------------------------------------------------------------------

@app.get("/api/payoff")
@auth_required
def api_payoff():
    s = get_settings()
    cards = [c for c in active_cards() if c["balance"] > 0.005]
    per_check = money(request.args.get("extra", s.get("extra_debt_per_check")))
    extra_m = per_check * 2
    strategy = request.args.get("strategy", s["strategy"])
    custom = s.get("custom_order")
    plan = simulate(cards, strategy, extra_m, custom)
    alts = {k: simulate(cards, k, extra_m, custom) for k in ("avalanche", "snowball")}
    mins_only = simulate(cards, strategy, 0, custom, rollover=False)
    all_cards = active_cards()
    total_bal = money(sum(c["balance"] for c in all_cards))
    total_lim = money(sum(c["credit_limit"] for c in all_cards))
    monthly_interest = money(sum(c["balance"] * c["apr"] / 1200 for c in all_cards))
    return jsonify(
        plan=plan,
        avalanche={k: alts["avalanche"][k] for k in ("months", "total_interest", "finished")},
        snowball={k: alts["snowball"][k] for k in ("months", "total_interest", "finished")},
        minimums={k: mins_only[k] for k in ("months", "total_interest", "finished", "timeline")},
        strategy=strategy,
        extra_per_check=per_check,
        total_balance=total_bal,
        total_limit=total_lim,
        utilization=round(total_bal / total_lim * 100, 1) if total_lim > 0 else None,
        monthly_interest=monthly_interest,
        start=date.today().replace(day=1).isoformat(),
    )


# export / import ------------------------------------------------------------------

EXPORT_TABLES = ["settings", "categories", "bill_templates", "cards", "card_events", "goals", "goal_events",
                 "periods", "period_items", "transactions"]


@app.get("/api/export")
@auth_required
def api_export():
    payload = {"app": "quartz-mira", "version": 1, "exported": datetime.now().isoformat(timespec="seconds")}
    for t in EXPORT_TABLES:
        payload[t] = rows(f"SELECT * FROM {t}")
    resp = jsonify(payload)
    resp.headers["Content-Disposition"] = f"attachment; filename=quartz-mira-{date.today().isoformat()}.json"
    return resp


@app.get("/api/export/transactions.csv")
@auth_required
def api_export_csv():
    cats = {c["id"]: c["name"] for c in rows("SELECT id, name FROM categories")}
    cards = {c["id"]: c["name"] for c in rows("SELECT id, name FROM cards")}
    s = get_settings()
    lines = ["date,amount,category,need_or_want,paid_with,note"]
    for t in rows("SELECT * FROM transactions ORDER BY date, id"):
        cid = _card_id_from(t["method"])
        method = cards.get(cid, "card") if cid else s["bills_account"] if t["method"] == "bank" else s["spending_account"]
        note = '"' + (t["note"] or "").replace('"', '""') + '"'
        lines.append(f'{t["date"]},{t["amount"]:.2f},"{cats.get(t["category_id"], "")}",{t["kind"]},"{method}",{note}')
    resp = app.response_class("\n".join(lines) + "\n", mimetype="text/csv")
    resp.headers["Content-Disposition"] = f"attachment; filename=spending-{date.today().isoformat()}.csv"
    return resp


@app.post("/api/import")
@auth_required
def api_import():
    data = request.get_json(force=True) or {}
    if data.get("app") not in ("quartz-mira", "quartz-ledger"):
        return jsonify(error="That file isn't a Quartz Mira backup"), 400
    conn = db()
    for t in EXPORT_TABLES:
        conn.execute(f"DELETE FROM {t}")
        for r in data.get(t, []):
            cols = list(r.keys())
            conn.execute(f"INSERT INTO {t}({', '.join(cols)}) VALUES ({', '.join('?' * len(cols))})",
                         tuple(r[c] for c in cols))
    conn.commit()
    return jsonify(ok=True)


init_db()

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", 8090)), debug=bool(os.environ.get("DEBUG")))
