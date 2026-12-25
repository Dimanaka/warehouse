FROM python:3.11-slim-bookworm
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 HOME=/tmp WAREHOUSE_PORT=9090
WORKDIR /app
COPY requirements.txt ./
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 libstdc++6 ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && python -m pip install --no-cache-dir -r requirements.txt
COPY server ./server
COPY web ./web
COPY docs/user-guide.html ./docs/
COPY docs/screens/*.png ./docs/screens/
COPY tools ./tools
RUN mkdir -p passports && chown 1000:1000 passports
USER 1000:1000
RUN python -c "import server.app; assert server.app.ROOT.is_dir()"
EXPOSE 9090
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD ["python","-c","import os,http.client as h; p=int(os.getenv('WAREHOUSE_PORT','9090')); c=h.HTTPConnection('127.0.0.1',p,timeout=3); c.request('GET','/passport-images.js'); exit(c.getresponse().status != 200)"]
CMD ["python", "server/app.py"]
