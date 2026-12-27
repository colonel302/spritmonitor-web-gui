# Changelog — Spritmonitor Web-GUI

Der Changelog beschreibt immer nur die **aktuellste** Version.
Die Pre-Release-Historie (26.12.x-alpha) ist archiviert und wird im Repo
nicht mehr gefuehrt.

## 26.12.1 — Release (27.12.2026)

- Erstes Release nach Ausgruendung aus dem spritmonitor-connector-Repo:
  eigenes Repo, eigene Versionierung, Image-Bereitstellung ueber GHCR
- Kennzeichen-Rekonstruktion als eigene Python/SVG-Implementierung
  (plates.py) statt vendorierter Fremdcode; Stift-Formular am Kennzeichen
  fuer Bundesland-Siegel, Zulassungsstelle und HU-Monat/-Jahr
- Docker-Image reines Python (keine Node-Runtime, kein Fremdcode im Image)