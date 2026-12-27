# Changelog — Spritmonitor Web-GUI

Der Changelog beschreibt immer nur die **aktuellste** Version.
Die Pre-Release-Historie (26.12.x-alpha) ist archiviert und wird im Repo
nicht mehr gefuehrt.

## 26.12.10 — Release (27.12.2026)

- **Loeschen-Button nur im Bearbeiten-Modus** (Auftrag 27.12.):
  delete-box ist standardmaessig versteckt und wird explizit nur
  eingeblendet, solange der Stift (Bearbeiten) aktiv ist; beim
  Verstecken des Stifts schwindet sie sofort wieder
- **Verlorene Zeile Aufgeloest:** km-Stand als vierte Metrik ins Grid
  (kWh · Dauer · Ø kW · km, Quellenpunkte inklusive), AC/DC-Badge
  rechts in der Anbieter-Zeile neben Ø €/kWh; schmale Kacheln
  brechen das Metrik-Grid 2x2 umbrechend um