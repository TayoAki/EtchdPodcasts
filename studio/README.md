# EtchdPodcasts clip studio

Run these commands from the studio directory with Python 3.10+, SQLite 3.35+ and FFmpeg with ffprobe, libx264 and libass. The integration test also uses the flite audio filter.

```sh
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python -m unittest -v
.venv/bin/gunicorn --workers 1 --threads 4 --timeout 300 --bind 127.0.0.1:8090 app:app
```

Open http://127.0.0.1:8090 and create an account. Each account starts with one episode credit. Choose a video under 1 GB with audio and a duration of 1 second to 2 hours. The first transcription downloads the faster-whisper tiny model. Set WHISPER_MODEL to a local model directory or a larger model for more accurate transcripts.

The studio scores transcript windows for vocabulary variety and questions, removes overlapping selections and snaps cuts to word boundaries. It exports up to three 720 × 1280 MP4 clips with normalized audio, plus SRT files when speech is detected. If no speech is detected it exports the opening clip. Fit keeps both speakers in frame over a blurred backdrop. Center crop fills the frame.

## Operation

Use a single process with persistent writable STUDIO_DATA (defaults to data). SQLite tracks accounts, credits and projects. One background thread renders episodes sequentially. Startup refunds interrupted work. Source and intermediate audio files are discarded after rendering. Completed exports remain until the owner deletes the project.

Behind a trusted reverse proxy, set TRUSTED_PROXY_HOPS to the exact number of trusted hops appending client addresses to X-Forwarded-For (typically 1). Restrict direct access to Gunicorn to those proxies. The default of zero ignores forwarded headers.

Supply a persistent random SESSION_SECRET through the environment to keep sessions valid across restarts. Set STUDIO_URL to the public HTTPS origin for secure cookies. For public use, configure HTTPS, request limits and upload timeouts at the reverse proxy, isolate the media worker and limit free account creation. The current version has no email verification or password recovery.

## Stripe

Set STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET alongside STUDIO_URL to enable checkout. Configure Stripe to send checkout.session.completed to /stripe/webhook. Test in sandbox before enabling live payments. Each paid $19 USD card checkout grants ten episode credits once per Checkout Session ID. The return URL only refreshes the account view.

## Credits

The core directory adapts selected MIT-licensed functions from [OpenShorts](https://github.com/mutonby/openshorts/tree/3abc54c62d41eb1bcd8738a7b8fe6019c5ce8830). Keep core/LICENSE with distributions. Account management, payment handling and the interface are independent implementations. The studio uses the system FFmpeg installation.

Microphone photograph from [Unsplash](https://images.unsplash.com/photo-1478737270239-2f02b77fc618) under the [Unsplash License](https://unsplash.com/license).
