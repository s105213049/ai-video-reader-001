"""
M1/M2 worker: processes ONE job — checks the user's credits against the video length,
downloads the video, runs Whisper, writes the TXT back to
job_sessions.subtitle_txt_content, deducts credits, then marks the job done.

M2 credits: 1 credit = 1 started minute (ceil). If the video is longer than the
balance, the job ends as `insufficient_credits` and Whisper is never called.
Credits are only deducted when the job reaches `done`.

Reads JOB_ID from env. Two ways to run:
- M4 (Fargate): started by the Lambda distributor via ecs:RunTask; OPENAI_API_KEY /
  SUPABASE_URL / SUPABASE_SECRET_KEY arrive as env vars on the container.
- M1 (EC2): started by distributor.py (one process per claimed job); when those env
  vars are absent, the three values are read from AWS Secrets Manager (names
  prefixed `ai-video-reader/`) via the EC2's IAM instance profile, so no
  credentials ever live on disk.
"""
import math
import os
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

import boto3
from openai import OpenAI
from supabase import create_client

SECRET_PREFIX = "ai-video-reader/"
SECRET_ENV_KEYS = ("OPENAI_API_KEY", "SUPABASE_URL", "SUPABASE_SECRET_KEY")


def _get_secret(client, name: str) -> str:
    """Fetch one Secrets Manager secret by name (returns the SecretString)."""
    return client.get_secret_value(SecretId=SECRET_PREFIX + name)["SecretString"]


def _load_secrets() -> dict[str, str]:
    """Env first (M4 Fargate), else AWS Secrets Manager (M1 EC2 instance profile)."""
    if all(os.environ.get(k) for k in SECRET_ENV_KEYS):
        return {k: os.environ[k] for k in SECRET_ENV_KEYS}
    sm = boto3.client("secretsmanager")
    return {
        "OPENAI_API_KEY": _get_secret(sm, "openai-api-key"),
        "SUPABASE_URL": _get_secret(sm, "supabase-url"),
        "SUPABASE_SECRET_KEY": _get_secret(sm, "supabase-secret-key"),
    }


_secrets = _load_secrets()
db = create_client(_secrets["SUPABASE_URL"], _secrets["SUPABASE_SECRET_KEY"])
openai_client = OpenAI(api_key=_secrets["OPENAI_API_KEY"])

# OpenAI Whisper has a 25 MB file-size limit. 10 minutes of 64 kbps mono mp3 ~= 4.8 MB,
# safely under the limit. Long videos get split into 600-second chunks.
CHUNK_SECONDS = 600


def _now() -> str:
    # Postgres can't parse the literal string "now()", so send a real ISO timestamp.
    return datetime.now(timezone.utc).isoformat()


def get_job(job_id: str) -> dict:
    return db.table("jobs").select("*").eq("id", job_id).single().execute().data


def update_job(job_id: str, **fields) -> None:
    db.table("jobs").update({**fields, "updated_at": _now()}).eq("id", job_id).execute()


def update_session(session_id: str, **fields) -> None:
    db.table("job_sessions").update(fields).eq("id", session_id).execute()


def download_video(url: str, dest_dir: Path) -> Path:
    """Download with yt-dlp. Only http(s) URLs are accepted — never local paths."""
    if not url.startswith(("http://", "https://")):
        raise ValueError(f"refusing non-http(s) source: {url!r}")
    out_template = str(dest_dir / "video.%(ext)s")
    # `--` stops yt-dlp from treating the URL as an option.
    subprocess.run(["yt-dlp", "--no-playlist", "-o", out_template, "--", url], check=True)
    return next(dest_dir.glob("video.*"))


def to_mp3(video_path: Path, dest_dir: Path) -> Path:
    """Convert any video/audio container to 64 kbps mono 16 kHz mp3 (Whisper-friendly)."""
    mp3 = dest_dir / "audio.mp3"
    subprocess.run(
        [
            "ffmpeg", "-y", "-i", str(video_path),
            "-vn", "-ac", "1",
            "-ar", "16000", "-ab", "64k",
            "-acodec", "libmp3lame",
            str(mp3),
        ],
        check=True,
        capture_output=True,
    )
    return mp3


def get_duration_seconds(audio_path: Path) -> float:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration",
         "-of", "default=noprint_wrappers=1:nokey=1", str(audio_path)],
        check=True,
        capture_output=True,
        text=True,
    )
    return float(out.stdout.strip())


def split_chunks(mp3_path: Path, dest_dir: Path) -> list[Path]:
    """Split into CHUNK_SECONDS-second chunks (re-encode to keep sizes predictable)."""
    duration = get_duration_seconds(mp3_path)
    n_chunks = max(1, math.ceil(duration / CHUNK_SECONDS))
    chunks = []
    for i in range(n_chunks):
        chunk = dest_dir / f"chunk_{i:03d}.mp3"
        subprocess.run(
            [
                "ffmpeg", "-y", "-i", str(mp3_path),
                "-ss", str(i * CHUNK_SECONDS),
                "-t", str(CHUNK_SECONDS),
                "-acodec", "libmp3lame",
                "-ab", "64k",
                str(chunk),
            ],
            check=True,
            capture_output=True,
        )
        chunks.append(chunk)
    return chunks


def probe_minutes_cheap(url: str) -> int | None:
    """Ask yt-dlp for the duration WITHOUT downloading. None when the source has no
    manifest duration (direct CloudFront/S3 mp4s print "NA") — then we fall back to
    ffprobe after the download."""
    try:
        out = subprocess.run(
            ["yt-dlp", "--no-playlist", "--no-warnings", "--print", "duration", "--", url],
            check=True, capture_output=True, text=True, timeout=60,
        ).stdout.strip().splitlines()
    except (subprocess.SubprocessError, OSError):
        return None
    if not out or out[0].upper() == "NA":
        return None
    try:
        return minutes_for(float(out[0]))
    except ValueError:
        return None


def minutes_for(seconds: float) -> int:
    """Credits for a duration: every started minute counts, minimum 1."""
    return max(1, math.ceil(seconds / 60))


def get_balance(user_id: str) -> float:
    row = (
        db.table("profiles").select("credits_balance").eq("id", user_id)
        .maybe_single().execute()
    )
    return float(row.data["credits_balance"]) if row and row.data else 0.0


def mark_insufficient(job: dict, minutes: int, balance: float) -> None:
    """Terminal state: no Whisper call, no charge. A 0-amount ledger note explains why."""
    update_job(job["id"], status="insufficient_credits")
    db.table("credit_transactions").insert({
        "user_id": job["user_id"],
        "amount": 0,
        "type": "deduction",
        "description": f"Insufficient credits: video is {minutes} min, you have {balance:g}",
        "job_id": job["id"],
    }).execute()
    print(f"[{job['id']}] insufficient credits ({minutes} min > {balance:g})", flush=True)


def transcribe_chunk(chunk_path: Path, language: str) -> str:
    with open(chunk_path, "rb") as f:
        return openai_client.audio.transcriptions.create(
            model="whisper-1",
            file=f,
            response_format="text",
            language=language,
        )


def main() -> None:
    job_id = os.environ["JOB_ID"]
    job = get_job(job_id)
    session_id = job["current_session_id"]
    if not session_id:
        print(f"[{job_id}] no current_session_id — skipping", file=sys.stderr, flush=True)
        return

    # distributor.py already claimed the job (pending → downloading); this is idempotent.
    # Claiming first means a crash below leaves the job in `downloading`, never re-spawned.
    update_job(job_id, status="downloading")

    # M2 credit gate #1 — cheap: duration from yt-dlp metadata, no download.
    balance = get_balance(job["user_id"])
    minutes = probe_minutes_cheap(job["video_source_url"])
    print(f"[{job_id}] balance {balance:g} cr, probed duration: "
          f"{f'{minutes} min' if minutes is not None else 'unknown (NA)'}", flush=True)
    if minutes is not None and minutes > balance:
        mark_insufficient(job, minutes, balance)
        return

    print(f"[{job_id}] downloading {job['video_source_url']}", flush=True)

    with tempfile.TemporaryDirectory() as tmp:
        tmp_path = Path(tmp)
        video = download_video(job["video_source_url"], tmp_path)
        mp3 = to_mp3(video, tmp_path)

        # M2 credit gate #2 — precise: ffprobe on the downloaded audio. This is also
        # the number we bill, so the charge matches the audio Whisper actually hears.
        minutes = minutes_for(get_duration_seconds(mp3))
        if minutes > balance:
            mark_insufficient(job, minutes, balance)
            return

        update_job(job_id, status="transcribe")
        chunks = split_chunks(mp3, tmp_path)
        print(f"[{job_id}] transcribing {len(chunks)} chunk(s)", flush=True)

        full_text = "\n\n".join(
            transcribe_chunk(c, job["language"]) for c in chunks
        )

        update_session(session_id, subtitle_txt_content=full_text)

        # Deduct on success only (ledger row + balance in one DB transaction;
        # returns False if this job was already charged).
        charged = db.rpc("deduct_job_credits", {
            "p_user_id": job["user_id"],
            "p_job_id": job_id,
            "p_minutes": minutes,
            "p_description": f"Transcribed {minutes} min video",
        }).execute().data
        update_job(job_id, status="done")

    print(f"[{job_id}] done — {len(full_text)} chars, "
          f"{'charged ' + str(minutes) + ' cr' if charged else 'already charged'}", flush=True)


if __name__ == "__main__":
    main()
