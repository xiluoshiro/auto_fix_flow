# Docker 18 compatible Dockerfile (no BuildKit-only syntax)
FROM python:3.12-slim-bullseye

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app

EXPOSE 24800

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "24800"]
