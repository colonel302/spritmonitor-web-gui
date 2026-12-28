# Changelog — Spritmonitor Web-GUI

Der Changelog beschreibt immer nur die **aktuellste** Version.
Die Pre-Release-Historie (26.12.x-alpha) ist archiviert und wird im Repo
nicht mehr gefuehrt.

## 26.12.21 — Release (28.12.2026)

- **Donut-Naht als reine Geometrie** — Die `destination-out`-Löschstrafe
  (26.12.17–26.12.20) erzeugte in manchen Browser-Engines dunkle
  Compositing-Säume an den Keil-Kanten („dunkle Ränder in den
  Zwischenräumen"). Der Naht-Plugin verkürzt jetzt jeden Bogen beidseitig
  um δ/2 (δ = 5 px / Mittelradius): die Naht ist an jeder Naht ein
  uniforme, transparente Bahn mit regulärem Anti-Aliasing, die der Glow
  weich füllt. Einkategorie-Ringe bleiben vollständig geschlossen.