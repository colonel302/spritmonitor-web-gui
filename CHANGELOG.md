# Changelog — Spritmonitor Web-GUI

Der Changelog beschreibt immer nur die **aktuellste** Version.
Die Pre-Release-Historie (26.12.x-alpha) ist archiviert und wird im Repo
nicht mehr gefuehrt.

## 26.12.16 — Release (28.12.2026)

- **km-Normierung korrigiert** — „km je volle Ladung" nutzt jetzt
  das SOC, das die *Fahrt zwischen zwei Ladungen* verbraucht hat
  (End-SOC der vorherigen Ladung − Start-SOC der aktuellen), statt
  des zugeführten Lade-Deltas. Der 31.10-Wert sinkt damit von
  1522,6 auf 557,9 km/100 % (Plausibilitätsband ~420–560).
  Tooltip im Chart heißt deshalb „Verbrauch: ΔSOC" statt
  „Ladung: ΔSOC". Fallback für Sessions ohne SOC-Werte bleibt
  unverändert (SOC-Delta der aktuellen Ladung, sonst kWh-Schätzung).