import json
import os
import re
import secrets
import shutil
import sqlite3
import subprocess
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from pathlib import Path

import stripe
from flask import Flask, abort, request, send_file, session
from flask_limiter import Limiter
from flask_limiter.util import get_remote_address
from werkzeug.exceptions import HTTPException
from werkzeug.middleware.proxy_fix import ProxyFix
from werkzeug.security import check_password_hash, generate_password_hash

import pipeline

app = Flask(__name__)
trusted_proxies = int(os.getenv("TRUSTED_PROXY_HOPS", "0"))
if trusted_proxies > 0:
    app.wsgi_app = ProxyFix(app.wsgi_app, x_for=trusted_proxies, x_proto=0)
limiter = Limiter(get_remote_address, app=app, storage_uri="memory://")
ROOT = Path(os.getenv("STUDIO_DATA", "data")).resolve()
ROOT.mkdir(exist_ok=True, parents=True)
SITE = os.getenv("STUDIO_URL", "").rstrip("/")
app.config.update(
    SECRET_KEY=os.getenv("SESSION_SECRET") or secrets.token_hex(32),
    SESSION_COOKIE_NAME="etchd_studio", SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=SITE.startswith("https://"), MAX_CONTENT_LENGTH=1024**3,
)
stripe.api_key = os.getenv("STRIPE_SECRET_KEY")
WEBHOOK = os.getenv("STRIPE_WEBHOOK_SECRET")
BILLING = bool(stripe.api_key and WEBHOOK and SITE)
pool = ThreadPoolExecutor(max_workers=1)


@contextmanager
def database():
    db = sqlite3.connect(ROOT / "studio.sqlite", timeout=20)
    db.row_factory = sqlite3.Row
    try:
        with db:
            yield db
    finally:
        db.close()


def fail(job, message):
    with database() as db:
        row = db.execute(
            "UPDATE jobs SET status='Failed', error=? WHERE id=? "
            "AND status NOT IN ('Ready','Failed') RETURNING owner", (message, job)
        ).fetchone()
        if row:
            db.execute("UPDATE users SET credits=credits+1 WHERE id=?", (row["owner"],))
    if row:
        shutil.rmtree(ROOT / job, ignore_errors=True)


def initialize():
    with database() as db:
        db.executescript("""
            CREATE TABLE IF NOT EXISTS users(
                id INTEGER PRIMARY KEY, email TEXT UNIQUE, password TEXT, credits INTEGER DEFAULT 1
            );
            CREATE TABLE IF NOT EXISTS jobs(
                id TEXT PRIMARY KEY, owner INTEGER, name TEXT, status TEXT,
                error TEXT, clips TEXT DEFAULT '[]'
            );
            CREATE TABLE IF NOT EXISTS payments(id TEXT PRIMARY KEY, owner INTEGER);
        """)
        interrupted = db.execute("SELECT id FROM jobs WHERE status NOT IN ('Ready','Failed')").fetchall()
    for job in interrupted:
        fail(job["id"], "Server restarted. Please upload again.")


initialize()


@app.errorhandler(HTTPException)
def error(exc):
    return {"error": exc.description}, exc.code


@app.before_request
def protect():
    if request.path.startswith("/api/"):
        if request.method != "GET" and request.headers.get("X-Studio") != "1":
            abort(403)
        if request.endpoint not in ("auth", "studio") and "user" not in session:
            abort(401, "Sign in to continue.")


@app.after_request
def private(response):
    if request.path.startswith("/api/"):
        response.headers["Cache-Control"] = "private, no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    return response


@app.get("/")
def home():
    return app.send_static_file("index.html")


@app.post("/api/auth/<mode>")
@limiter.limit("20 per minute", exempt_when=lambda: request.view_args["mode"] == "logout")
def auth(mode):
    if mode == "logout":
        session.clear()
        return {}
    data = request.get_json()
    email = str(data.get("email", "")).strip().lower()
    password = str(data.get("password", ""))
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email) or len(email) > 254:
        abort(400, "Enter a valid email.")
    if not 8 <= len(password) <= 256:
        abort(400, "Passwords must be 8–256 characters.")
    with database() as db:
        if mode == "register":
            try:
                uid = db.execute("INSERT INTO users(email,password) VALUES(?,?)",
                                 (email, generate_password_hash(password))).lastrowid
            except sqlite3.IntegrityError:
                abort(409, "This email already has an account. Sign in instead.")
        elif mode == "login":
            user = db.execute("SELECT * FROM users WHERE email=?", (email,)).fetchone()
            if not user or not check_password_hash(user["password"], password):
                abort(401, "Check your email and password.")
            uid = user["id"]
        else:
            abort(404)
    session.clear()
    session["user"] = uid
    return {}


@app.get("/api/studio")
def studio():
    uid = session.get("user")
    with database() as db:
        user = db.execute("SELECT email,credits FROM users WHERE id=?", (uid,)).fetchone()
        if not user:
            return {"projects": [], "billing": BILLING}
        rows = db.execute("SELECT * FROM jobs WHERE owner=? ORDER BY rowid DESC", (uid,))
        return {**dict(user), "billing": BILLING, "projects": [
            {**dict(row), "clips": json.loads(row["clips"])} for row in rows
        ]}


def run_job(job, settings):
    folder = ROOT / job

    def status(label):
        with database() as db:
            db.execute("UPDATE jobs SET status=? WHERE id=?", (label, job))

    try:
        clips = pipeline.process(folder, settings, status)
        (folder / "source").unlink()
        (folder / "speech.wav").unlink()
        with database() as db:
            db.execute("UPDATE jobs SET status='Ready', clips=? WHERE id=?", (json.dumps(clips), job))
    except pipeline.EpisodeError as exc:
        fail(job, str(exc))
    except subprocess.CalledProcessError:
        fail(job, "Could not process this video. Try an MP4 with AAC audio.")
    except Exception:
        app.logger.exception("Render failed for %s", job)
        fail(job, "Processing failed. Please try again.")


@app.post("/api/projects")
def create():
    uid = session["user"]
    job = secrets.token_hex(16)
    with database() as db:
        if not db.execute("UPDATE users SET credits=credits-1 WHERE id=? AND credits>0", (uid,)).rowcount:
            abort(402, "You need another episode credit.")
        db.execute("INSERT INTO jobs(id,owner,name,status) VALUES(?,?,?,?)",
                   (job, uid, "New episode", "Uploading"))
    try:
        video = request.files.get("video")
        length = request.form.get("length", type=int)
        frame = request.form.get("frame")
        if not video or length not in (15, 30, 60) or frame not in ("fit", "fill"):
            abort(400, "Choose a video, a clip length and a layout.")
        folder = ROOT / job
        folder.mkdir()
        video.save(folder / "source")
        with database() as db:
            db.execute("UPDATE jobs SET name=?,status='Queued' WHERE id=?",
                       (Path(video.filename).stem[:120], job))
        pool.submit(run_job, job, dict(length=length, frame=frame,
                                      captions=request.form.get("captions") == "on"))
    except Exception:
        fail(job, "Upload interrupted.")
        raise
    return {"id": job}, 202


@app.get("/api/projects/<job>/<int:index>.<ext>")
def media(job, index, ext):
    with database() as db:
        row = db.execute("SELECT clips FROM jobs WHERE id=? AND owner=? AND status='Ready'",
                         (job, session["user"])).fetchone()
    if not row or ext not in ("mp4", "srt") or index >= len(json.loads(row["clips"])):
        abort(404)
    path = ROOT / job / f"{index}.{ext}"
    if not path.is_file():
        abort(404)
    return send_file(path, as_attachment="download" in request.args,
                     download_name=f"EtchdPodcasts-{index + 1}.{ext}")


@app.delete("/api/projects/<job>")
def delete(job):
    with database() as db:
        if not db.execute("DELETE FROM jobs WHERE owner=? AND id=? AND status IN ('Ready','Failed')",
                          (session["user"], job)).rowcount:
            abort(404)
    shutil.rmtree(ROOT / job, ignore_errors=True)
    return {}


@app.post("/api/checkout")
def checkout():
    if not BILLING:
        abort(503, "Checkout is not configured.")
    try:
        order = stripe.checkout.Session.create(
            mode="payment", payment_method_types=["card"],
            metadata={"product": "etchd-10", "owner": str(session["user"])},
            line_items=[{"quantity": 1, "price_data": {
                "currency": "usd", "unit_amount": 1900,
                "product_data": {"name": "EtchdPodcasts · 10 episode credits"},
            }}], success_url=SITE + "/?paid=1", cancel_url=SITE + "/",
        )
    except stripe.StripeError:
        abort(502, "Checkout is unavailable. Please try again later.")
    return {"url": order.url}


@app.post("/stripe/webhook")
def payment():
    if not BILLING:
        abort(503)
    try:
        event = stripe.Webhook.construct_event(
            request.data, request.headers.get("Stripe-Signature", ""), WEBHOOK
        )
    except (ValueError, stripe.SignatureVerificationError):
        abort(400)
    if event["type"] == "checkout.session.completed":
        order = event["data"]["object"]
        metadata = order.get("metadata") or {}
        if (metadata.get("product") == "etchd-10" and order["payment_status"] == "paid"
                and order["currency"] == "usd" and order["amount_total"] == 1900):
            uid = int(metadata["owner"])
            with database() as db:
                if db.execute("INSERT OR IGNORE INTO payments VALUES(?,?)", (order["id"], uid)).rowcount:
                    if not db.execute("UPDATE users SET credits=credits+10 WHERE id=?", (uid,)).rowcount:
                        abort(409)
    return {}
