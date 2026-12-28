# Changelog — Spritmonitor Web-GUI

Der Changelog beschreibt immer nur die **aktuellste** Version.
Die Pre-Release-Historie (26.12.x-alpha) ist archiviert und wird im Repo
nicht mehr gefuehrt.

## 26.12.20 — Release (28.12.2026)

- **Donut-Segmente mit geraden Enden, vereinheitlichte Nähte** — Die
  gerundeten Bogenenden (`borderRadius: 4`) bildeten an den Nähten
  Rundungs-Bueler und bei Vollkreis-Bögen einen Rundungsübergang bei
  12 Uhr, den einzelne Browser-Engines als Kerbe rasterisieren
  („Zwischenraum kaum vorhanden"). Beide Donuts zeichnen jetzt gerade
  radiale Schnitte (`borderRadius: 0`); das Naht-Löschband exakt über
  die Ringdicke (kein dunkler Schlitz über den Glow-Rand hinaus an den
  Teilstück-Enden) und die `destination-out`-Strafe schaltet geerbte
  Schatten explizit ab. Einkategorie-Ringe schließen jetzt vollständig.