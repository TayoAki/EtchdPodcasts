"""Run with python -m unittest. Rendering uses FFmpeg and the local Whisper model."""
import hashlib
import hmac
import io
import json
import os
import secrets
import subprocess
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

sandbox = tempfile.TemporaryDirectory()
os.environ["STUDIO_DATA"] = sandbox.name
os.environ["STUDIO_URL"] = "http://localhost"
os.environ["STRIPE_WEBHOOK_SECRET"] = secrets.token_hex()
os.environ["STRIPE_SECRET_KEY"] = secrets.token_hex()

import app

HEADERS = {"X-Studio": "1"}


def member():
    client = app.app.test_client()
    response = client.post("/api/auth/register", headers=HEADERS, json={
        "email": secrets.token_hex(6) + "@example.com", "password": secrets.token_hex()
    })
    assert response.status_code == 200
    return client


class StudioTests(unittest.TestCase):
    def test_render(self):
        client = member()
        video = Path(sandbox.name) / "episode.mp4"
        subprocess.run([
            "ffmpeg", "-v", "error", "-y", "-loop", "1", "-framerate", "24",
            "-i", "static/studio.jpg", "-f", "lavfi", "-i",
            "flite=text='Welcome to the podcast. Today we are talking about building companies. "
            "How did you find your first customer? I started by talking to people.':voice=slt",
            "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", str(video),
        ], check=True)
        with video.open("rb") as source:
            response = client.post("/api/projects", headers=HEADERS, data={
                "video": source, "frame": "fill", "length": "30", "captions": "on"
            })
        self.assertEqual(response.status_code, 202)
        app.pool.submit(lambda: None).result(timeout=240)
        state = client.get("/api/studio").json
        self.assertEqual(state["credits"], 0)
        project = state["projects"][0]
        self.assertEqual(project["status"], "Ready")
        path = "/api/projects/" + project["id"]
        stranger = member()
        self.assertEqual(stranger.get(path + "/0.mp4").status_code, 404)
        self.assertEqual(stranger.delete(path, headers=HEADERS).status_code, 404)
        with client.get(path + "/0.srt") as captions:
            self.assertIn(b"-->", captions.data)
        with client.get(path + "/0.mp4") as clip:
            info = subprocess.check_output([
                "ffprobe", "-v", "error", "-show_entries", "stream=width,height,codec_name",
                "-of", "json", "-",
            ], input=clip.data)
            streams = json.loads(info)["streams"]
            self.assertEqual(streams[0], dict(width=720, height=1280, codec_name="h264"))
            self.assertEqual(streams[1]["codec_name"], "aac")
        self.assertEqual(client.delete(path, headers=HEADERS).status_code, 200)
        self.assertEqual(client.get(path + "/0.mp4").status_code, 404)

    def test_failed_upload_refunded_once(self):
        client = member()
        response = client.post("/api/projects", headers=HEADERS, data={
            "video": (io.BytesIO(b"invalid"), "test.mp4"), "frame": "fit", "length": "15"
        })
        app.pool.submit(lambda: None).result(timeout=30)
        app.fail(response.json["id"], "retry")
        self.assertEqual(client.get("/api/studio").json["credits"], 1)

    @patch("stripe.checkout.Session.create")
    def test_checkout(self, create):
        client = member()
        create.return_value.url = "https://checkout.stripe.com/example"
        self.assertEqual(client.post("/api/checkout", headers=HEADERS).status_code, 200)
        order = dict(id="cs_test", metadata=create.call_args.kwargs["metadata"],
                     amount_total=1900, currency="usd", payment_status="paid")
        body = json.dumps({"type": "checkout.session.completed", "data": {"object": order}})
        now = int(time.time())
        signature = hmac.new(app.WEBHOOK.encode(), f"{now}.{body}".encode(), hashlib.sha256)
        self.assertEqual(client.post("/stripe/webhook", data=body).status_code, 400)
        for _ in range(2):
            response = client.post("/stripe/webhook", data=body, headers={
                "Stripe-Signature": f"t={now},v1={signature.hexdigest()}"
            })
            self.assertEqual(response.status_code, 200)
        self.assertEqual(client.get("/api/studio").json["credits"], 11)
