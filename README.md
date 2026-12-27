# Spritmonitor Connector Web-GUI

Web-Interface zur Verwaltung der erkannten Ladesessions: Gesamtbetrag nachtragen, Sessions löschen, historischen Sync starten.

Lizenz: PolyForm Noncommercial 1.0.0 (Root-`LICENSE`). Die Kennzeichen-
Rekonstruktion (`plates.py`) ist eine eigene Implementierung — FE-Schrift
GL-Nummernschild (freie Lizenz), Landeswappen PD/CC; Quellen und Lizenzen
in `CREDITS.md`. Keine Node-Runtime, kein vendorierter Fremdcode im Image.

## Voraussetzungen

- Docker + Docker Compose
- Laufender **Spritmonitor Connector** (HA Add-on) mit HTTP-API auf Port 8091.
  Die GUI ist eine eigenständige Web-App, aber ihre Datenquelle ist der
  Connector — ohne ihn hat die GUI keine Daten. Installation ueber den
  HA-Marketplace (Add-on-Store):
  <https://github.com/colonel302/spritmonitor-connector>
  (Anleitung dort in der Sektion „Installation ueber den HA-Marketplace")
- Netzwerk-Zugriff zwischen Web-GUI und HA-Host

## Installation

### 1. Repository klonen

```bash
git clone https://github.com/colonel302/spritmonitor-web-gui.git
cd spritmonitor-web-gui
```

### 2. Konfiguration (.env) und Start

Die individuelle Konfiguration liegt in einer lokalen `.env`-Datei (nie im Repo):

```bash
cp .env.example .env
nano .env   # eigene Werte eintragen
docker compose up -d
```

Fertige Images statt lokaler Builds sind unter
`ghcr.io/colonel302/spritmonitor-web-gui` verfügbar (Compose-Datei enthält
`image:` + `build:`-Fallback): `docker compose pull && docker compose up -d`.

Die GUI ist dann unter `http://<server-ip>:8091` erreichbar (oder über deinen NPM/Reverse-Proxy).

**Was du in der `.env` anpassen kannst:**

| Variable | Bedeutung | Wann anpassen? |
|---|---|---|
| `CONNECTOR_URL` | Adresse des HA-Hosts, auf dem das Add-on „Spritmonitor Connector" mit HTTP-API (Port 8091) läuft | Nur wenn die GUI auf einem **anderen** Rechner läuft als HA. Standard `host.docker.internal` funktioniert nur auf demselben Host — dann bitte die echte IP eintragen, z. B. `http://192.168.1.50:8091` |
| `CONNECTOR_TOKEN` | API-Token des Connectors | Nur wenn im Add-on ein `api_token` gesetzt wurde |
| `PORT` | Port, auf dem die Web-GUI lauscht | Standard 8091 |
| `INGEST_TOKEN` | Token fuer den Push-Archiv-Endpoint `/api/ingest/sessions`; wird als `gui_push_token` im HA-Add-on eingetragen | Nur wenn du das Archiv nutzt (empfohlen). Token selbst erzeugen (z. B. `openssl rand -hex 24`) und in die compose-Datei unter `environment:` die Zeile `- INGEST_TOKEN=${INGEST_TOKEN:-}` ergaenzen — sonst erreicht der Wert den Container nicht |

### 3. Reverse-Proxy (optional)

Wer die GUI außerhalb des LAN erreichbar macht, sollte einen Reverse-Proxy
verwenden. Ein Beispiel für nginx:

```nginx
location /spritmonitor {
    proxy_pass http://<server-ip>:8091/;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
}
```

## Funktionen

### Sessions anzeigen
- Liste aller erkannten Ladesessions (neueste zuerst)
- Status: `pending` (wartet auf Kosten), `cost_set` (Betrag eingetragen), `uploaded` (zu Spritmonitor übertragen)

### Gesamtbetrag nachtragen
1. Karte der Session öffnen
2. Betrag + Notiz eingeben
3. „Kosten setzen" klicken
4. Der Connector übernimmt den Betrag beim nächsten Upload

### Session löschen
- Klick auf „🗑️ Löschen" entfernt die Session aus der Liste (nicht aus Spritmonitor!)

### Historischen Sync starten
- Zeitraum angeben (Start/Ende)
- Der Connector rekonstruiert Ladesessions aus der HA-History und lädt sie hoch

### Archiv / Fallback (seit 26.12.6)
- Sind im HA-Add-on `gui_push_url` + `gui_push_token` gesetzt, pusht der
  Connector jede Session an die GUI; die GUI archiviert sie in SQLite
  (`/data/gui.db`, im benannten Volume — ueberlebt Container-Rebuilds).
- Ist der Connector leer oder nicht erreichbar (z. B. nach einer
  Add-on-Deinstallation), zeigt die GUI die archivierten Sessions mit einem
  Hinweis-Banner. Token-Erzeugung und Einrichtung: `.env.example` sowie die
  Sektion „Web-GUI-Archiv" in der DOCS.md des Connector-Repos.

## Sicherheit

Die GUI bietet einen **optionalen eingebauten Login** (Passwort festlegen/ändern
unter *Einstellungen*; Policy nach BSI-Empfehlung, Wiederherstellung nur
serverseitig). Bei Internet-Exposition zusätzlich empfehlenswert:
- Reverse-Proxy mit Basic-Auth / OAuth
- Firewall (nur lokales Netzwerk)
- VPN-Zugang

Falls der Connector ein `api_token` gesetzt hat, trage es in der `docker-compose.yml` unter `CONNECTOR_TOKEN` ein.

## Entwicklung

```bash
# Lokal testen (ohne Docker)
pip install flask
python app.py
# -> http://localhost:8091
```

## Architektur

```
Web-GUI (Port 8091)  →  HTTP-API des Connectors (Port 8091, auf dem HA-Host)
        ↓                        ↓
   Bootstrap-UI            /sessions, /command
                                ↓
                         state.json (Sessions)
                                ↓
                         Spritmonitor API
```

Die GUI schreibt Kommandos in eine Queue-Datei (`/data/.config/api_commands.json`), die der Connector im Hauptloop verarbeitet.