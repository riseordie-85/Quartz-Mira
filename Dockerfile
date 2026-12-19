FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 DATA_DIR=/data PORT=8090
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app.py .
COPY static ./static
RUN useradd -r -u 1000 mira && mkdir -p /data && chown mira /data
USER mira
VOLUME ["/data"]
EXPOSE 8090
HEALTHCHECK --interval=60s --timeout=5s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8090/manifest.webmanifest')" || exit 1
# one worker: SQLite + a single user doesn't need more, and it keeps writes simple
CMD ["gunicorn", "-b", "0.0.0.0:8090", "-w", "1", "--threads", "4", "app:app"]
