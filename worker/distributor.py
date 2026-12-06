"""
M1 distributor: every 10 s, finds jobs with status='pending', CLAIMS each one with a
conditional update (pending → downloading, only if still pending), and spawns one
worker.py process per job it claimed. Because the claim is atomic, a job is never
handed to two workers, even if a worker is slow to start.

Reads SUPABASE_URL + SUPABASE_SECRET_KEY from AWS Secrets Manager (`ai-video-reader/`
prefix). Same auth model as worker.py — the IAM instance profile grants
`secretsmanager:GetSecretValue` on `ai-video-reader/*`.

Known limitation (acceptable for M1): if a worker crashes mid-job, the job stays in
'downloading' / 'transcribe'. Reset it to 'pending' in Supabase to retry.
"""
import os
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import boto3
from supabase import create_client

SECRET_PREFIX = "ai-video-reader/"


def _load_secrets() -> dict[str, str]:
    sm = boto3.client("secretsmanager")
    get = lambda name: sm.get_secret_value(SecretId=SECRET_PREFIX + name)["SecretString"]  # noqa: E731
    return {
        "SUPABASE_URL": get("supabase-url"),
        "SUPABASE_SECRET_KEY": get("supabase-secret-key"),
    }


_secrets = _load_secrets()
db = create_client(_secrets["SUPABASE_URL"], _secrets["SUPABASE_SECRET_KEY"])

WORKER = Path(__file__).parent / "worker.py"
PYTHON = sys.executable  # use the same venv we're running in
running: list[subprocess.Popen] = []


def claim(job_id: str) -> bool:
    """Atomically move one job pending → downloading. True if we won the claim."""
    res = (
        db.table("jobs")
        .update({"status": "downloading", "updated_at": datetime.now(timezone.utc).isoformat()})
        .eq("id", job_id)
        .eq("status", "pending")
        .execute()
    )
    return bool(res.data)


def poll_once() -> None:
    # Reap finished workers so they don't pile up as zombie processes.
    for p in running[:]:
        if p.poll() is not None:
            running.remove(p)
            print(f"worker pid {p.pid} exited with code {p.returncode}", flush=True)

    rows = db.table("jobs").select("id").eq("status", "pending").execute().data
    for row in rows:
        if not claim(row["id"]):
            continue  # someone else (or a previous poll) already took it
        env = {**os.environ, "JOB_ID": row["id"]}
        running.append(subprocess.Popen([PYTHON, str(WORKER)], env=env))
        print(f"spawned worker for job {row['id']}", flush=True)


def main() -> None:
    print("distributor: polling every 10s. Ctrl+C to stop.", flush=True)
    while True:
        try:
            poll_once()
        except Exception as e:
            print(f"poll error: {e}", file=sys.stderr, flush=True)
        time.sleep(10)


if __name__ == "__main__":
    main()
