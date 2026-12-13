# Docker 18 compatible Worker Dockerfile (no BuildKit-only syntax)
FROM python:3.12-slim-bullseye

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    DOCKER_API_VERSION=1.39 \
    RUNNER_CONCURRENCY=1 \
    RUNNER_QUEUES=cpp_build,t_repro

WORKDIR /worker

RUN sed -i 's|deb.debian.org/debian-security|archive.debian.org/debian-security|g; s|deb.debian.org/debian|archive.debian.org/debian|g; /bullseye-updates/d' /etc/apt/sources.list \
    && apt-get -o Acquire::Check-Valid-Until=false -o Acquire::Retries=3 update \
    && apt-get -o Acquire::Retries=3 install -y --no-install-recommends \
    git \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app

CMD ["sh", "-c", "celery -A app.celery_app worker --loglevel=INFO --concurrency=${RUNNER_CONCURRENCY:-1} -Q ${RUNNER_QUEUES:-cpp_build,t_repro} -n ${RUNNER_NODE_ID:-node-worker}@%h"]
