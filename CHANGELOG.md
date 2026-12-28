# Changelog — Spritmonitor Web-GUI

Der Changelog beschreibt immer nur die **aktuellste** Version.
Die Pre-Release-Historie (26.12.x-alpha) ist archiviert und wird im Repo
nicht mehr gefuehrt.

## 26.12.18 — Release (28.12.2026)

- **SOC-Werte rechtsbündig am %-Zeichen** — Die SOC-Zelle der Karten-
  Kopfzeile war ein Fixbreiten-Flex mit linksbündigem Text: das
  %-Zeichen (und damit der Wert) verschob weiterhin mit der
  Stellenzahl (6,0 vs. 100,0). Die Zelle ist jetzt ein 3-Spalten-Raster:
  Zahl rechtsbündig in fester Zellenbreite (tabellarische Ziffern =
  eine Spalte pro Ziffer), dahinter feste Spalten für %-Zeichen und
  Herkunftspunkt — Ziffern, %-Zeichen und Punkt bleiben unabhängig vom
  Wert auf einer Linie.