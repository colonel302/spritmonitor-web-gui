# Changelog — Spritmonitor Web-GUI

Der Changelog beschreibt immer nur die **aktuellste** Version.
Die Pre-Release-Historie (26.12.x-alpha) ist archiviert und wird im Repo
nicht mehr gefuehrt.

## 26.12.26 — Release (28.12.2026)

- **Donut: eigener Arc-Renderer mit parallelen Zwischenraeumen** —
  Chart.js verkuerzt Boegen fuer `spacing` per Winkel-Inset; die Naht-Luecke
  wurde dadurch radial keilfoermig (Breite ∝ Radius) und rasterte je
  Engine/Zoom unterschiedlich (Auftrag 28.12.: „Lücken ungleich breit").
  `ArcElement.draw` ist jetzt gepatcht: die Luecke ist auf jeder Hoehne
  exakt `spacing` px breit (parallel versetzte Kantenlines), an jeder Naht
  identisch aufgebaut, runde Enden als Tangent-Fillets; Vollkreis-Bogen
  (1 Bogen) = geschlossener Ring ohne Naht. Der Neon-Halo ruft `el.draw`
  selbst auf und folgt der neuen Silhouette (Glow-Rezept unveraendert).
  Verifikation: Naht-Schleier beider Nahte gleich (5,0/5,25 px innen),
  Status-Ring geschlossen, Screenshots `donut-type-custom-5.png`.
- **SOC-Spalte 4,5 ch: Prozentzeichen wieder uebereinander** — Der
  content-breite Grid aus 26.12.25 ließ die %-Zeichen bei 1- vs. 3-stelligen
  Angaben versetzen; jetzt feste Spaltenbreite 4,5 ch (Worst Case „100,0"
  = 4,40 ch gemessen), Zahl links buendig am Symbol: Symbol-zu-Zahl 4,8 px,
  %-Position ueber alle Karten/Zeilen identisch (gemessen: gleiches x pro
  Karte und pro Spalte).