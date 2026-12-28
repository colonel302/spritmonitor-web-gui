# Changelog — Spritmonitor Web-GUI

Der Changelog beschreibt immer nur die **aktuellste** Version.
Die Pre-Release-Historie (26.12.x-alpha) ist archiviert und wird im Repo
nicht mehr gefuehrt.

## 26.12.24 — Release (28.12.2026)

- **Status-Ring wieder vollständig geschlossen** — Live-Prüfung von
  sprit.colonels.eu (26.12.23) zeigte eine Kerbe bei 12 Uhr im
  Einkategorie-Ring: Chart.js wendet das `spacing`-Inset doch auch auf
  Vollkreis-Bögen an (fruehere Messung lief mitten in der Eingangs-
  Animation). Der neue Schalter-Plugin setzt pro Update bei >=2 sichtbaren
  Boegen `spacing: 5` + `borderRadius: 4` (sichtbare Luecken, Anfangs-
  Look) und bei genau 1 Bogen `spacing: 0` + `borderRadius: 0` (voll-
  staendig geschlossener Ring). Verifikation lokal nach Abklingen der
  Eingangs-Animation: Status 16/16 Samples sauber; AC/DC mit zwei
  sichtbaren Naht-Luecken bei gerundeten Enden und unangetastem Glow.