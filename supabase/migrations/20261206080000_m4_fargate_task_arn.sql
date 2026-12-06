-- M4: idempotency for the stateless Lambda distributor.
-- The Lambda only spawns a Fargate task for sessions WHERE fargate_task_arn IS NULL,
-- and stamps the task ARN right after ecs:RunTask.
alter table public.job_sessions add column if not exists fargate_task_arn text;

create index if not exists idx_job_sessions_unspawned
  on public.job_sessions (id) where fargate_task_arn is null;
