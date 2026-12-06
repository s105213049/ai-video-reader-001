# M4: the M1 worker as a Fargate container. Built by AWS CodeBuild (buildspec.yml at
# the repo root) and pushed to ECR — no local Docker, no EC2.
FROM python:3.12-slim

# worker.py shells out to ffmpeg / ffprobe (yt-dlp comes from requirements.txt).
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY worker.py .

# JOB_ID + OPENAI_API_KEY / SUPABASE_URL / SUPABASE_SECRET_KEY arrive as env vars
# when the Lambda distributor starts the task.
CMD ["python", "worker.py"]
