# Changelog — Spritmonitor Web-GUI

Der Changelog beschreibt immer nur die **aktuellste** Version.
Die Pre-Release-Historie (26.12.x-alpha) ist archiviert und wird im Repo
nicht mehr gefuehrt.

## 26.12.23 — Release (28.12.2026)

- **Donut-Zwischenraeume zurueck zum nativen Chart.js-`spacing`** — Rueckkehr
  zum Anfangs-Mechanismus (Auftrag 28.12.): alle Zwischenwege sind raus —
  die `destination-out`-Löschstrafe (dunkle Compositing-Saeume an den
  Keil-Kanten in manchen Engines) und die geometrische Bogenverkuerzung
  (Glow fuellt die Luecke, Zwischenraum unsichtbar). Die Naht entsteht jetzt
  wieder ueber das `spacing`-Inset beim Zeichnen (radial parallel), der Glow
  bleibt unangetastet, es wird nichts nachgemalt; gerundete Enden
  (`borderRadius: 4`) halten den Naht-Kern sichtbar. Der Status-Ring
  (Einkategorie) bleibt geschlossen: der Vollkreis-Zweig von Chart.js
  ignoriert das Inset. Verifikation lokal: Naht-Schleier ~9 px an beiden
  Nahten, keine dunklen Rand-Pixel, Status-Ring 16/16 Samples sauber.