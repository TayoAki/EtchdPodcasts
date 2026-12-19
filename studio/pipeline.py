import json
import math
import os
import subprocess
from functools import lru_cache

from core.clip_selection import (
    build_transcript_windows, dedupe_overlapping, snap_clip_to_words, trim_to_best,
)
from core.ffmpeg_utils import audio_encode_args, blurred_backdrop
from core.subtitles import generate_srt

# Only accept standalone media, never a playlist or remote input.
INPUT = ["-protocol_whitelist", "file", "-format_whitelist", "mov,matroska,webm"]
FFMPEG = ["ffmpeg", "-nostdin", "-v", "error", "-y", *INPUT]


class EpisodeError(Exception):
    pass


@lru_cache(maxsize=1)
def model():
    from faster_whisper import WhisperModel

    return WhisperModel(os.getenv("WHISPER_MODEL", "tiny"), device="cpu", compute_type="int8")


def probe(folder):
    info = subprocess.check_output([
        "ffprobe", "-v", "error", *INPUT, "-show_entries",
        "format=duration:stream=codec_type,width,height", "-of", "json", "source",
    ], cwd=folder, timeout=30)
    data = json.loads(info)
    duration = float(data["format"].get("duration", 0))
    streams = data["streams"]
    if not duration:
        # Browser MediaRecorder output can omit the WebM duration. Remuxing
        # also adds a seek index for later cuts.
        subprocess.run([
            *FFMPEG, "-i", "source", "-map", "0:v:0", "-map", "0:a:0",
            "-t", "7201", "-c", "copy", "indexed.mkv",
        ], cwd=folder, check=True, timeout=180)
        (folder / "indexed.mkv").replace(folder / "source")
        duration = float(subprocess.check_output([
            "ffprobe", "-v", "error", *INPUT, "-show_entries", "format=duration",
            "-of", "csv=p=0", "source",
        ], cwd=folder, timeout=30))
    if not math.isfinite(duration) or not 1 <= duration <= 7200:
        raise EpisodeError("Choose a video between 1 second and 2 hours long.")
    if not {"video", "audio"}.issubset(s["codec_type"] for s in streams):
        raise EpisodeError("Your episode needs both video and audio.")
    return duration


def transcribe(folder, duration):
    subprocess.run([
        *FFMPEG, "-i", "source", "-map", "0:a:0", "-vn", "-t", str(duration), "-ar", "16000",
        "-af", "aresample=async=1:first_pts=0", "-ac", "1", "speech.wav",
    ], cwd=folder, check=True, timeout=600)
    segments, _ = model().transcribe(
        str(folder / "speech.wav"), word_timestamps=True, vad_filter=True,
        condition_on_previous_text=False,
    )
    return {"segments": [
        {"start": s.start, "end": s.end, "text": s.text,
         "words": [vars(w) for w in s.words or []]}
        for s in segments
    ]}


def highlights(transcript, duration, length):
    windows = build_transcript_windows(transcript, duration, length, length / 3)
    words = [{"s": word["start"], "e": word["end"], "text": word["word"]}
             for segment in transcript["segments"] for word in segment["words"]]
    for window in windows:
        start = min(window["start"], max(duration - 1, 0))
        end = min(duration, start + length, window["end"])
        start, end = snap_clip_to_words(start, end, words, duration,
                                        min_duration=1, max_duration=length)
        window.update(start=start, end=end)
        spoken = [word["text"] for word in words if word["e"] > start and word["s"] < end]
        if words:
            window["text"] = "".join(spoken).strip()
        # Whisper already splits unspaced scripts into timed speech units.
        text = window["text"].casefold()
        units = text.split()
        if len(units) == 1 and len(spoken) > 1:
            units = [token.strip().casefold() for token in spoken if token.strip()]
        question = any(mark in text for mark in "?？؟")
        window["predicted_score"] = len(set(units)) + 6 * question
    usable = [w for w in windows if w["end"] - w["start"] >= min(5, duration)]
    if not usable and transcript["segments"]:
        usable = [w for w in windows if w["end"] > w["start"] and w["text"]]
    if not usable:
        return [{"start": 0, "end": min(length, duration), "text": ""}]
    return trim_to_best(dedupe_overlapping(usable), 3)


def render(folder, index, clip, transcript, settings):
    start, end = clip["start"], clip["end"]
    captions = generate_srt(transcript, start, end, folder / f"{index}.srt")
    if settings["frame"] == "fill":
        graph = "[0:v]scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280"
    else:
        graph = (
            "[0:v]split[back][front];[back]" + blurred_backdrop(720, 1280, 40)
            + "[bg];[front]scale=720:1280:force_original_aspect_ratio=decrease:"
            "force_divisible_by=2[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2"
        )
    graph += ",setsar=1"
    if captions and settings["captions"]:
        graph += (f",subtitles={index}.srt:force_style='FontName=DejaVu Sans,"
                  "Bold=1,FontSize=14,Outline=1,MarginV=48'")
    subprocess.run([
        *FFMPEG, "-ss", str(start), "-i", "source", "-t", str(end - start),
        "-filter_complex", graph + "[out]", "-map", "[out]", "-map", "0:a:0",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
        *audio_encode_args(), "-ar", "48000", "-movflags", "+faststart", f"{index}.mp4",
    ], cwd=folder, timeout=900, check=True)
    clip["subtitles"] = captions


def process(folder, settings, status):
    duration = probe(folder)
    status("Transcribing")
    transcript = transcribe(folder, duration)
    clips = highlights(transcript, duration, settings["length"])
    for index, clip in enumerate(clips):
        status(f"Rendering {index + 1} of {len(clips)}")
        render(folder, index, clip, transcript, settings)
    return clips
