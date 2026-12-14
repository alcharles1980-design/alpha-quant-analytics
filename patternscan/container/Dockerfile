# Chart Pattern Scan container (AQA v795): the research lab's chart toolkit on seven time frames (mtf.py) behind a small HTTP server on port 8080.
FROM --platform=linux/amd64 python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 MPLBACKEND=Agg NUMBA_CACHE_DIR=/tmp/numba PS_WORKERS=2
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY lab ./lab
COPY mtf.py ./
COPY server.py warm.py ./
# compile numba (stumpy) and import every library once at build time, so the first scan does not pay for it
RUN python warm.py
EXPOSE 8080
CMD ["python", "server.py"]
