# Credits & Lizenzen der Zusatz-Komponenten

## FE-Schrift: GL-Nummernschild (Mittelschrift + Engschrift)

- Quelle: <https://github.com/Gutenberg-Labo/GL-Nummernschild>
  (`fonts/ttf/GL-Nummernschild-Mtl.ttf`, `fonts/ttf/GL-Nummernschild-Eng.ttf`)
- Ursprüngliches Design: Karlgeorg Hoefer — die FE-Schrift ist die in
  Deutschland für Kraftfahrzeug-Kennzeichen gesetzlich vorgeschriebene Schrift.
- Lizenzwortlaut (aus `LICENSE.txt` des upstream-Projekts,
  Copyright (C) 2009-2026 Gutenberg Labo):

  > These fonts are free softwares.
  > Unlimited permission is granted to use, copy, and distribute it, with or
  > without modification, either commercially and noncommercially.
  > THESE FONTS ARE PROVIDED "AS IS" WITHOUT WARRANTY.

- `glyphs/glyph_paths.json` ist aus diesen TTFs abgeleitet (Konturobemrisse via
  fontTools, Build-Zeit-Schritt `build_glyphs.py`). Die unbegrenzte Erlaubnis
  deckt ausdrücklich Veränderung und Weitergabe; die Copyright-Zeile bleibt
  erhalten (diese Datei).

## Prüfzeichen (HU-Plakette) und Zulassungssiegel

- HU-Plakette (`plates.py::_hu_sticker`): eigene Vektor-Zeichnung nach dem
  offiziellen Grundmuster (runder Aufkleber, Monats-Zifferblatt, Jahresfarbe
  im amtlichen 6-Jahres-Zyklus ab 2025). Logos von TÜV/DEKRA sind Marken
  und werden **nicht** nachgebaut; auf dem Schild selbst ist keins gedruckt.
- Zulassungssiegel (`plates.py::_seal`): generischer Doppelring mit
  Landeswappen, Landesname oben und Zulassungsstelle unten im Bogen.
- Sicherheitsmerkmale echter Siegel (DataMatrix, Druckstücknummer,
  Hologramm) werden bewusst NICHT nachgebaut (keine Fälschung).

## Landeswappen (assets/coa/de/*.svg)

- Herkunft: Wikimedia-Commons-Sammlung (Spiegelung im Vendor-Bestand
  `third_party/license-plate-generator/public/coa/de`), 16 Bundesländer.
- Bewertung: Landeswappen sind amtliche Wappen; in Deutschland sind amtliche
  Werke nach §5 UrhG i. d. R. nicht urheberrechtlich geschützt (PD).
- **Offener Punkt:** der teilweise Lizenz-Check der 16 Dateien auf
  Wikimedia Commons steht aus; er muss vor einer kommerziellen Verwertung
  nachgeholt werden (Auftrag 26.12.: „Lizenz prüfen und dokumentieren").

## EU-Feld

Sternenkranz (12 goldene Sterne, Blau #003399) als geometrische Rekonstruktion
nach der Spezifikation der Europa-Flagge; kein fremdes Asset übernommen.