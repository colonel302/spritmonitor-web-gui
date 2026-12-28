# Changelog — Spritmonitor Web-GUI

Der Changelog beschreibt immer nur die **aktuellste** Version.
Die Pre-Release-Historie (26.12.x-alpha) ist archiviert und wird im Repo
nicht mehr gefuehrt.

## 26.12.17 — Release (28.12.2026)

- **Donut-Nähte vereinheitlicht** — Chart.js `spacing` verkleinerte jeden
  Bogen um einen zu seinem eigenen Winkel proportionalen und radial
  konstanten Betrag: die Nähte fielen keilförmig zusammen und waren
  zwischen ungleich großen Bogeln unterschiedlich breit. Die Bögen werden
  jetzt ohne `spacing` gezeichnet; ein neues `donutSeamPlugin` löscht pro
  Naht eine radial konstant 5 px breite Linie (`destination-out`) —
  parallele Kanten, überall gleiche Breite. Einkategorie-Donuts bekommen
  keinen künstlichen Spalt mehr oben.
- **SOC-Anzeige mit fester Breite** — In der Kopfzeile der Ladekarten
  wanderten Wert und Herkunftspunkt mit der Stellenzahl der Prozentangabe
  (6,0 / 81,1 / 100,0). Die Zelle ist jetzt ein Fixbreiten-Flex
  (Text linksbündig, Punkt rechtsbündig) — alles bleibt auf einer Linie.