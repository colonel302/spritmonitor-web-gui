# Changelog — Spritmonitor Web-GUI

Der Changelog beschreibt immer nur die **aktuellste** Version.
Die Pre-Release-Historie (26.12.x-alpha) ist archiviert und wird im Repo
nicht mehr gefuehrt.

## 26.12.19 — Release (28.12.2026)

- **Cache-Key für die gerenderten JS-Routen** — `/js/app-common.js` und
  `/js/app-index.js` wurden ohne `?v=`-Schlüssel eingebunden; zusammen mit
  dem widersprüchlichen `max-age=86400` im `_serve_js`-Header (überschrieben
  vom `after_request`-Hook auf `no-store`) war die Auslieferung der
  Browser-Caches schwer nachvollziehbar. Jetzt: alle Asset-URLs tragen den
  Git-SHA-Cache-Key, `_serve_js` setzt keinen eigenen Cache-Header mehr.