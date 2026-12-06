"""
M4 distributor (AWS Lambda, fired every minute by EventBridge). Replaces M1's
distributor.py on the EC2: instead of spawning worker.py as a local subprocess it
launches one ECS Fargate task per job.

Per pending job:
  1. CLAIM it with a conditional update (pending -> downloading, only if still pending),
     so two overlapping invocations can never spawn the same job twice.
  2. Make sure the job has a session AND that jobs.current_session_id points at it
     (worker.py crashes on a null link - easy to miss for directly inserted jobs).
  3. Skip it if the session already carries a fargate_task_arn (already spawned).
  4. ecs:RunTask with only JOB_ID as an override. The worker's credentials come from
     Secrets Manager via the task definition's `secrets`, so no key ever appears in
     this function's config or in the task's overrides.
  5. Stamp job_sessions.fargate_task_arn. If RunTask fails, the claim is undone
     (downloading -> pending) so the next tick retries.

Stdlib + boto3 only (both ship with the Lambda Python runtime), so no deps layer:
Supabase is reached through its PostgREST API with the secret key, which this
function reads from Secrets Manager (`ai-video-reader/supabase-url`,
`ai-video-reader/supabase-secret-key`) on cold start.

Env: ECS_CLUSTER, TASK_DEFINITION, SUBNETS (comma-separated, public subnets),
optional SECURITY_GROUPS, CONTAINER_NAME (default "worker"), SECRET_PREFIX
(default "ai-video-reader/"), MAX_SPAWNS_PER_RUN (default 10).

Not in M4 (v2): stuck-job recovery and storage cleanup.
"""
import json
import os
import urllib.error
import urllib.request
from datetime import datetime, timezone

import boto3

SECRET_PREFIX = os.environ.get("SECRET_PREFIX", "ai-video-reader/")
ECS_CLUSTER = os.environ["ECS_CLUSTER"]
TASK_DEFINITION = os.environ["TASK_DEFINITION"]
SUBNETS = [s.strip() for s in os.environ["SUBNETS"].split(",") if s.strip()]
SECURITY_GROUPS = [s.strip() for s in os.environ.get("SECURITY_GROUPS", "").split(",") if s.strip()]
CONTAINER_NAME = os.environ.get("CONTAINER_NAME", "worker")
MAX_SPAWNS = int(os.environ.get("MAX_SPAWNS_PER_RUN", "10"))

_sm = boto3.client("secretsmanager")
_ecs = boto3.client("ecs")
_cfg: dict | None = None


def _config() -> dict:
    global _cfg
    if _cfg is None:
        get = lambda name: _sm.get_secret_value(SecretId=SECRET_PREFIX + name)["SecretString"]  # noqa: E731
        _cfg = {"url": get("supabase-url").strip().rstrip("/"), "key": get("supabase-secret-key").strip()}
    return _cfg


def _rest(method: str, path: str, body: dict | None = None, prefer: str | None = None):
    """Call Supabase PostgREST (/rest/v1/<path>) with the secret key."""
    cfg = _config()
    headers = {
        "apikey": cfg["key"],
        "Authorization": f"Bearer {cfg['key']}",
        "Content-Type": "application/json",
        "Accept": "application/json",
    }
    if prefer:
        headers["Prefer"] = prefer
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(f"{cfg['url']}/rest/v1/{path}", data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            raw = resp.read()
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"{method} {path.split('?')[0]} -> {e.code}: {e.read()[:300]!r}") from None
    return json.loads(raw) if raw else None


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def claim(job_id: str) -> bool:
    """Atomically move one job pending -> downloading. True if this invocation won."""
    rows = _rest(
        "PATCH",
        f"jobs?id=eq.{job_id}&status=eq.pending",
        {"status": "downloading", "updated_at": _now()},
        prefer="return=representation",
    )
    return bool(rows)


def unclaim(job_id: str) -> None:
    """Give the job back (downloading -> pending) after a failed spawn."""
    _rest("PATCH", f"jobs?id=eq.{job_id}&status=eq.downloading", {"status": "pending", "updated_at": _now()})


def ensure_session(job: dict) -> str:
    """Return the job's current session id, creating AND linking one if missing."""
    if job.get("current_session_id"):
        return job["current_session_id"]
    row = _rest("POST", "job_sessions", {"job_id": job["id"], "session_number": 1},
                prefer="return=representation")[0]
    _rest("PATCH", f"jobs?id=eq.{job['id']}", {"current_session_id": row["id"]})  # the easy-to-miss link
    return row["id"]


def spawn(job_id: str) -> str:
    net = {"subnets": SUBNETS, "assignPublicIp": "ENABLED"}
    if SECURITY_GROUPS:
        net["securityGroups"] = SECURITY_GROUPS
    res = _ecs.run_task(
        cluster=ECS_CLUSTER,
        taskDefinition=TASK_DEFINITION,
        launchType="FARGATE",
        count=1,
        networkConfiguration={"awsvpcConfiguration": net},
        overrides={"containerOverrides": [{"name": CONTAINER_NAME,
                                           "environment": [{"name": "JOB_ID", "value": job_id}]}]},
        startedBy="ai-video-reader-distributor",
    )
    if not res.get("tasks"):
        raise RuntimeError(f"RunTask returned no task: {res.get('failures')}")
    return res["tasks"][0]["taskArn"]


def handler(event, context):
    pending = _rest("GET", f"jobs?select=id,current_session_id&status=eq.pending"
                           f"&order=created_at.asc&limit={MAX_SPAWNS}") or []
    summary = {"pending": len(pending), "spawned": [], "skipped": [], "errors": []}

    for job in pending:
        job_id = job["id"]
        if not claim(job_id):
            summary["skipped"].append({"job": job_id, "why": "claimed elsewhere"})
            continue
        try:
            session_id = ensure_session(job)
            existing = _rest("GET", f"job_sessions?select=fargate_task_arn&id=eq.{session_id}")
            if existing and existing[0].get("fargate_task_arn"):
                summary["skipped"].append({"job": job_id, "why": "already spawned"})
                continue
            task_arn = spawn(job_id)
        except Exception as e:  # spawn failed -> give the job back for the next tick
            print(f"[{job_id}] spawn failed: {e}", flush=True)
            summary["errors"].append({"job": job_id, "error": str(e)[:300]})
            try:
                unclaim(job_id)
            except Exception as e2:
                print(f"[{job_id}] unclaim failed: {e2}", flush=True)
            continue
        try:
            _rest("PATCH", f"job_sessions?id=eq.{session_id}", {"fargate_task_arn": task_arn})
        except Exception as e:  # task is running and the job is claimed; only the stamp is missing
            print(f"[{job_id}] stamp failed (task {task_arn} running): {e}", flush=True)
        print(f"[{job_id}] spawned {task_arn}", flush=True)
        summary["spawned"].append({"job": job_id, "task": task_arn})

    print(json.dumps(summary), flush=True)
    return summary
