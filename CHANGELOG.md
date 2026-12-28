# Changelog — Spritmonitor Web-GUI

Der Changelog beschreibt immer nur die **aktuellste** Version.
Die Pre-Release-Historie (26.12.x-alpha) ist archiviert und wird im Repo
nicht mehr gefuehrt.

## 26.12.25 — Release (28.12.2026)

- **KPI-Karten: gesamte Gruppe mittig im Kasten** — Statt des Wertes auf
  50 % zu zentrieren (Absolute-Positionierung, Luft unten) steht jetzt
  Symbol + Wert + Einheit + Label als Fließtext-Column als Einheit exakt
  mittig (gemessen: 0,0 px Versatz auf beiden Achsen); die Abstaende
  zwischen Symbol, Wert und Einheit bleiben wie bisher.
- **SOC-Werte ruecken an die Ladesymbole** — Die feste 3,4em-Spalte fuer
  die SOC-Zahl (Raster fuer 1-3 Vorkommastellen) ließ zwischen
  Batteriesymbol und Zahl eine grosse Luecke; da hoechstens 3
  Vorkommastellen vorkommen, sind die Grid-Spalten jetzt content-breit
  (gemessener Symbol-zu-Zahl-Abstand 4,8 px statt ~35 px), tabellarische
  Ziffern bleiben erhalten.