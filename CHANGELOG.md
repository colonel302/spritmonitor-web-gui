# Changelog — Spritmonitor Web-GUI

Der Changelog beschreibt immer nur die **aktuellste** Version.
Die Pre-Release-Historie (26.12.x-alpha) ist archiviert und wird im Repo
nicht mehr gefuehrt.

## 26.12.22 — Release (28.12.2026)

- **Donut: gruener Keil verschwindet bei Redraws nicht mehr** — Der
  Naht-Plugin (26.12.21) hat jeden Bogen bei JEDEM Redraw (Hover,
  Tooltip, Resize) zusaetzlich verkuert; nach ca. 26 Redraws war der
  kleinere Keil auf Null-Spannung geschrumpft (AC-Segment unsichtbar).
  Die Basiswinkel werden jetzt einmal pro Update festgehalten
  (`afterDatasetsUpdate`) und in `beforeDatasetsDraw` absolut angewendet —
  idempotent gegen ueber alle Redraws. Verifikation: Bogenspannen
  [1,7136 / 4,5696] rad stabil ueber 100 Draws + 50 Hover-Events;
  Status-Ring 2π stabil (geschlossen).