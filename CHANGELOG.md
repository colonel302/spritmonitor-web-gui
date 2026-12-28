# Changelog — Spritmonitor Web-GUI

Der Changelog beschreibt immer nur die **aktuellste** Version.
Die Pre-Release-Historie (26.12.x-alpha) ist archiviert und wird im Repo
nicht mehr gefuehrt.

## 26.12.28-alpha — Pre-Release (28.12.2026, Branch dev)

- **Fahrzeug-Unterseiten** — Neue Seiten `/vehicle` (Status, KPI, Bordcomputer,
  SOC/Reichweiten-Verlauf), `/trips` (Bordcomputer + Fahrt-Liste aus
  Connector-Logging), `/charges` (Ladekurven je Session: Power + SOC über
  Session-Fenster). Navigation erweitert; Graceful-Degradation ohne Connector.
- **Mock-Daten** — `MOCK_VEHICLE_STATUS`, `MOCK_VEHICLE_HISTORY`, `MOCK_TRIPS`
  für lokale Tests ohne laufenden Connector (GUI_MOCK=1).
- **3D-Platzhalter** — Stilisierte Limousine (Three.js procedural) folgt in
  späterer Runde; aktuell Platzhalter-Div mit Hinweis.

## 26.12.27 — Release (28.12.2026)

- **Donut-Renderer: Aussenkante der Naht-Kappen korrigiert** — Der Tangenten-
  punkt der Aussen-Fillets lag auf dem Fillet-Mittelpunktkreis (r1−fo) statt
  auf dem Aussenkreis (r1): die Kappen an den Nahtenden verzogen sich dadurch
  zu einer Stufe/Kerbe in der Luecke (Auftraggeber-Screenshot 28.12.). Jetzt
  exakte Tangenten auf r1/r0: beide Nahte sauber parallel, Schleier innen
  5,0/5,25 px, Screenshots `seam5-*.png`.
- **Glow-Rezept an die SVG-Referenz des Auftraggebers angeglichen
  (`donut_glow.py`)** — Zwei Blur-Ebenen (stdDeviation 8 @ .85 + 3 @ .65;
  Canvas-shadowBlur ≈ 2×stdDeviation → 16/6) ersetzen das bisherige 6/20: der
  breite 20px-Schleier ließ die Naht-Luecke ertrinken; die Referenz zeigt einen
  klaren dunklen Kanal mit engem Halo — entspricht jetzt visuell der Referenz.
- **SOC-Zellen wie in der Excel-Vorlage: Zahl rechtsbuendig in der 4,5ch-Zelle** —
  Pixel-Analyse der Excel-Vorlage: alle Zahlen enden auf demselben x (rechter
  Zellenrand buendig), %-Spalte fixe Position. Die Zelle wirkt damit als Zelle
  (wie in der Vorlage), die %-Zeichen bleiben uebereinander (gemessen: gleiches
  pct-x pro Karte/Spalte).