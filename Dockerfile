# ---------- Runtime: reines Python ----------
# Die Kennzeichen-Rekonstruktion (plates.py) ist eine eigene Python-
# Implementierung und braucht keine Node-Runtime und keinen vendorierten
# Fremdcode mehr im Image (Umbau 26.12.; Fakten-Quellen im Modul-Header
# von plates.py, Assets-Lizenzen in CREDITS.md).
FROM python:3.12-alpine

ARG BUILD_VERSION=26.12.1
# Cache-Bust-Schluessel fuer statische Dateien (app.py get_cache_key);
# wird bei GHCR-Builds aus github.sha befuellt (build-gui.yml)
ARG GIT_SHA=dev
ENV GIT_SHA=${GIT_SHA}
WORKDIR /app

# requirements zuerst (Cache-Ebene)
COPY requirements.txt .
COPY app.py auth.py plates.py county_states.py store.py ./
# Glyphen-Pfade der FE-Schrift (Build-Zeit aus assets/fonts extrahiert,
# siehe build_glyphs.py) und die Landeswappen (PD/CC)
COPY glyphs/ glyphs/
COPY assets/coa/ assets/coa/
COPY templates/ templates/
COPY static/ static/
COPY VERSION .

RUN pip install --no-cache-dir -r requirements.txt

EXPOSE 8091

CMD ["python", "app.py"]
