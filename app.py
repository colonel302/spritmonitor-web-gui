#!/usr/bin/env python3
"""Spritmonitor Connector Web-GUI.

Zeigt erkannte Ladesessions, laesst den Gesamtbetrag nachtragen,
Sessions loeschen und einen historischen Sync starten.

Lauf: python app.py  (Port 8091, oder env PORT)
"""

from __future__ import annotations

import getpass
import hashlib
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import threading
import time
import uuid
import urllib.request
import urllib.error
import urllib.parse
from datetime import datetime, timezone, timedelta
from zoneinfo import ZoneInfo
from flask import (Flask, render_template, request, redirect, url_for, flash,
                   jsonify, make_response, send_from_directory, send_file,
                   abort, session, Response)

import auth as auth_mod
import plates
import store

app = Flask(__name__)

# Deutsche Anzeigenamen fuer binaere Sensorzustaende (Auftrag 28.12.):
# Templates zeigen "geschlossen"/"offen" statt "off"/"closed".
_STATE_DE = {"on": "offen", "off": "geschlossen", "open": "offen",
             "closed": "geschlossen"}
app.jinja_env.globals["de_state"] = lambda s: _STATE_DE.get(s, s)


@app.template_filter("de_dt")
def _filter_de_dt(value):
    """ISO-Zeitstempel (Connector) als deutsche Kurzform anzeigen,
    z. B. 2026-12-29T07:30:00+01:00 -> 29.12.2026 07:30."""
    try:
        return datetime.fromisoformat(str(value)).strftime("%d.%m.%Y %H:%M")
    except (ValueError, TypeError):
        return value


def _load_secret_key() -> str:
    """SECRET_KEY aus Env, sonst persistierte lokale Datei, sonst neu
    generieren — kein bekannter Default-Fallback mehr (Phase-A-Befund)."""
    env = os.environ.get("SECRET_KEY", "")
    if env:
        return env
    data_dir = os.environ.get("DATA_DIR", "").strip() or os.path.dirname(os.path.abspath(__file__))
    os.makedirs(data_dir, exist_ok=True)
    path = os.path.join(data_dir, ".secret_key")
    try:
        with open(path, encoding="utf-8") as fh:
            stored = fh.read().strip()
            if stored:
                return stored
    except OSError:
        pass
    key = secrets.token_hex(32)
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(key)
    return key


app.secret_key = _load_secret_key()
auth_mod.init_auth(app)


@app.context_processor
def _inject_globals():
    return {"now": datetime.now(TZ), "version": get_version(), "cache_key": get_cache_key()}


@app.after_request
def security_headers(resp):
    """Bestehendes no-store fuer HTML (keine veralteten Seiten nach
    Deployments) + Sicherheitsheader; statische Assets cached lang."""
    if request.path.startswith("/static/"):
        # Kein 'immutable': Dateinamen sind nicht versioniert; der Browser
        # darf per ETag/Last-Modified revalidieren (304).
        resp.headers["Cache-Control"] = "public, max-age=86400"
    else:
        resp.headers["Cache-Control"] = "no-store, max-age=0"
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["X-Frame-Options"] = "DENY"
    resp.headers["Referrer-Policy"] = "same-origin"
    # Hinweis: 'unsafe-inline' fuer script/style ist eine bewusste
    # Uebergangsregelung (Bestand hat Inline-Skripte/Style-Attribute);
    # externe CDN-Ressourcen sind damit weiterhin vollstaendig gesperrt.
    resp.headers["Content-Security-Policy"] = (
        "default-src 'self'; "
        "img-src 'self' data: https://www.spritmonitor.de "
        "https://tile.openstreetmap.org https://*.google.com "
        # Maps-JS-Kacheln laufen auch ueber ggpht/googleusercontent
        "https://*.gstatic.com https://*.ggpht.com "
        # Maps-Kacheln kommen teils von maps.googleapis.com/maps/vt2pb...
        # (*.google.com deckt googleapis.com NICHT ab)
        "https://*.googleusercontent.com https://*.googleapis.com; "
        # Bewusst OHNE fonts.googleapis.com: Google-Fonts-Stylesheets
        # uebertragen die Besucher-IP an Google (DSGVO, LG- Rechtsprechung);
        # Maps-Labels fallen auf Systemschriften zurueck.
        "style-src 'self' 'unsafe-inline'; "
        # Maps JavaScript API (Auftrag 29.12., Google-Route mit eigenem Key):
        "script-src 'self' https://maps.googleapis.com https://*.gstatic.com; "
        "font-src 'self' data: https://*.gstatic.com; "
        "connect-src 'self' https://maps.googleapis.com https://*.google.com; "
        "frame-ancestors 'none'"
    )
    return resp

# Zeitzone fuer die Anzeige (Standard: Europe/Berlin)
TIMEZONE = os.environ.get("TIMEZONE", "Europe/Berlin")
try:
    TZ = ZoneInfo(TIMEZONE)
except Exception:  # noqa: BLE001
    try:
        TZ = ZoneInfo("UTC")
    except Exception:  # noqa: BLE001  (z. B. Windows ohne tzdata-Paket)
        TZ = timezone.utc

# Basiswert fuer den km-Chart ("gefahrene km seit Kauf").
# Keine hart kodierten Fahrzeugwerte: Konfiguration nur per .env
# (KM_BASE_VALUE / KM_BASE_DATE); KM_BASE_VALUE=0 oder leer deaktiviert
# den Basispunkt.
try:
    KM_BASE_VALUE = float(os.environ.get("KM_BASE_VALUE", "") or 0)
except ValueError:
    KM_BASE_VALUE = 0.0
KM_BASE_DATE = os.environ.get("KM_BASE_DATE", "") or None

# Version aus VERSION-Datei lesen (fuer Footer-Anzeige)
def get_cache_key() -> str:
    """Cache-Bust-Schluessel fuer statische Dateien: git short SHA, damit
    die Version nicht mehr fuer Cache-Busting hochgezaehlt werden muss
    (Order 25.12.). Im Docker-Image: ENV GIT_SHA (Build-Zeit aus
    github.sha, siehe build-gui.yml); ohne beides Fallback auf Version."""
    sha = str(os.environ.get("GIT_SHA") or "").strip()
    if sha and sha != "dev":
        return sha
    try:
        import subprocess
        out = subprocess.run(
            ["git", "rev-parse", "--short", "HEAD"],
            cwd=os.path.dirname(__file__), capture_output=True, text=True, timeout=5)
        sha = out.stdout.strip()
        if out.returncode == 0 and sha:
            return sha
    except Exception:
        pass
    return get_version()


def get_version() -> str:
    try:
        with open(os.path.join(os.path.dirname(__file__), "VERSION"), encoding="utf-8") as fh:
            return fh.read().strip()
    except OSError:
        return "unbekannt"


def dur_parts(minutes: float) -> dict:
    """Zerlegt eine Dauer in Minuten fuer die GUI-Anzeige.

    Liefert {'main': '2 h 25 min', 'secs': '44 s'} — Sekunden leer,
    wenn keine uebrig sind. Spritmonitor herself erhaelt unveraendert
    die ganzzahlige Minutenangabe (charging_duration).
    """
    try:
        minutes = float(minutes)
    except (TypeError, ValueError):
        minutes = 0.0
    h = int(minutes // 60)
    m = int(minutes % 60)
    s = int(round((minutes * 60) % 60))
    if s == 60:
        s = 0
        m += 1
        if m == 60:
            m = 0
            h += 1
    main: list[str] = []
    if h:
        main.append(f"{h} h")
    if m or h:
        main.append(f"{m} min")
    if not main:
        main.append(f"{s} s")
    return {"main": " ".join(main), "secs": f"{s} s" if s else ""}


def to_local(iso_str: str) -> str:
    """Konvertiert eine ISO-Zeit (UTC oder mit Offset) in die lokale Zeitzone."""
    if not iso_str:
        return ""
    try:
        dt = datetime.fromisoformat(iso_str.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(TZ).strftime("%d.%m.%Y %H:%M")
    except (ValueError, TypeError):
        return iso_str


def de(value, digits: int = 1) -> str:
    """Deutsche Dezimaldarstellung fuer die Anzeige — Komma statt
    Punkt (Auftrag 27.12.); Parse-Seite kommert parse_float bereits."""
    try:
        return "{:.{n}f}".format(float(value), n=int(digits)).replace(".", ",")
    except (TypeError, ValueError):
        return str(value)


def hhmm(iso_str: str) -> str:
    """Nur die Uhrzeit (HH:MM) aus einer ISO-Zeit in lokaler Zeitzone."""
    t = to_local(iso_str)
    return t[11:] if len(t) >= 16 else t


def dmy(iso_str: str) -> str:
    """Nur das Datum (TT.MM.JJJJ) aus einer ISO-Zeit in lokaler Zeitzone."""
    t = to_local(iso_str)
    return t[:10] if len(t) >= 10 else t

# Connector-API-Konfiguration (aus Umgebung oder Secrets-Datei)
CONNECTOR_URL = os.environ.get("CONNECTOR_URL", "http://host.docker.internal:8091")
CONNECTOR_TOKEN = os.environ.get("CONNECTOR_TOKEN", "")


def _build_mock_sessions() -> list[dict]:
    """Fiktive Beispieldaten fuer den Dev-Mock-Modus (GUI_MOCK=1)."""
    sessions: list[dict] = []
    odo = 12000.0
    base = datetime(2025, 3, 5, 8, 0, tzinfo=timezone.utc)
    statuses = ["uploaded"] * 10 + ["cost_set", "pending", "uploaded", "pending"]
    stations = ["Home", "Electra", "EnBW", "Aldi Nord", "Shell", "Lidl",
                "Mercedes", "Ionity", "Home", "Kaufland", "Freshmile",
                "Home", "Tesla", "Esso"]
    for i in range(14):
        dt = base + timedelta(days=27 * i)
        odo += 350 + (i % 5) * 120
        kwh = round(38 + (i * 7) % 25, 1)
        dur = 45 + (i * 13) % 90
        cost = round(kwh * (0.35 + (i % 4) * 0.03), 2) if i % 5 else 0.0
        sessions.append({
            "id": f"mock{i:02d}",
            "start_time": dt.isoformat(),
            "kwh": kwh,
            "duration_minutes": dur,
            "end_time": (dt + timedelta(minutes=dur)).isoformat(),
            "end_time_from_ha": i % 3 != 0,
            "avg_power_kw": round(kwh / (dur / 60), 1),
            "total_cost": cost,
            "start_soc": 10 + (i * 5) % 20,
            "end_soc": 80 + (i * 3) % 15,
            "charge_type": "dc" if i % 3 == 0 else "ac",
            "charge_type_manual": False,
            "stationname": stations[i],
            "note": "" if i % 4 else "Ladung unterwegs",
            "status": statuses[i],
            "start_odometer": odo - 400,
            "end_odometer": odo,
            # Herkunft-Mischlage wie im Live-Betrieb (Mock fuer Farbpunkte)
            "soc_from_ha": i % 2 == 0,
            "odo_from_ha": i % 2 == 0,
            "power_from_ha": i % 2 == 0,
            "measured": i % 7 == 0,
            "sm_src": ({"kwh": True, "cost": i % 3 == 0, "odo": True,
                        "dur": True, "soc": True, "type": True,
                        "power": True, "station": True} if i % 2 else {}),
            "station_manual": i % 4 == 2,
            "note_manual": i % 4 == 0,
        })
    sessions.reverse()
    return sessions


MOCK_SESSIONS = _build_mock_sessions()
# Config-Keys wie echte getconfig.json (Stand 25.12.2026, Fahrzeug 1777912):
# constyear, modelname, fuelconfiguration (5=Elektro), catalogmileage, tankvolume
MOCK_VEHICLE = {"id": 1777912, "name": "EN-BW 33E", "make": "Mercedes-Benz",
                "model": "CLA-Klasse (Mock)", "image_url": "",
                "config": {"modelname": "350 EQ 4Matic", "signcity": "EN",
                           "signrest": "BW  33E", "country": "D", "constyear": 2026,
                           "power": 354, "tankvolume": "85.0", "transmission": 2,
                           "fuelconfiguration": 5, "catalogmileage": "16.9"}}

# Mock-Daten fuer Fahrzeugseiten (dev-Alpha, Auftrag 28.12.)
MOCK_VEHICLE_STATUS = {
    "status": {
        "soc": {"state": "14", "unit": "%", "last_changed": "2026-12-28T13:00:00+01:00"},
        "odometer": {"state": "5807", "unit": "km", "last_changed": "2026-12-28T12:30:00+01:00"},
        "range": {"state": "68", "unit": "km", "last_changed": "2026-12-28T13:00:00+01:00"},
        "range_max_soc": {"state": "382", "unit": "km", "last_changed": "2026-12-28T13:00:00+01:00"},
        "charging_power": {"state": "0", "unit": "kW", "last_changed": "2026-12-28T10:00:00+01:00"},
        "charging_power_limit": {"state": "165", "unit": "kW", "last_changed": "2026-12-27T20:00:00+01:00"},
        "charging_status": {"state": "3", "unit": None, "last_changed": "2026-12-28T10:00:00+01:00"},
        "charging_active": {"state": "off", "unit": None, "last_changed": "2026-12-28T10:00:00+01:00"},
        "charge_flap": {"state": "closed", "unit": None, "last_changed": "2026-12-28T10:00:00+01:00"},
        "inlet_coupler": {"state": "connected", "unit": None, "last_changed": "2026-12-28T10:00:00+01:00"},
        "theft_alarm_active": {"state": "off", "unit": None, "last_changed": "2026-12-28T10:00:00+01:00"},
        "sunroof_blind_status_front": {"state": "completely_closed", "unit": None, "last_changed": "2026-12-28T10:00:00+01:00"},
        "inlet_lock": {"state": "locked", "unit": None, "last_changed": "2026-12-28T10:00:00+01:00"},
        "target_soc": {"state": "80", "unit": "%", "last_changed": "2026-12-27T20:00:00+01:00"},
        "lock": {"state": "locked", "unit": None, "last_changed": "2026-12-28T08:00:00+01:00"},
        "ignition": {"state": "0", "unit": None, "last_changed": "2026-12-28T10:00:00+01:00"},
        "park_brake": {"state": "on", "unit": None, "last_changed": "2026-12-28T10:00:00+01:00"},
        "theft_armed": {"state": "on", "unit": None, "last_changed": "2026-12-28T08:00:00+01:00"},
        "windows_closed": {"state": "on", "unit": None, "last_changed": "2026-12-28T08:00:00+01:00"},
        "deck_lid": {"state": "off", "unit": None, "last_changed": "2026-12-28T08:00:00+01:00"},
        "tire_fl": {"state": "290", "unit": "kPa", "last_changed": "2026-12-28T12:00:00+01:00"},
        "tire_fr": {"state": "295", "unit": "kPa", "last_changed": "2026-12-28T12:00:00+01:00"},
        "tire_rl": {"state": "275", "unit": "kPa", "last_changed": "2026-12-28T12:00:00+01:00"},
        "tire_rr": {"state": "280", "unit": "kPa", "last_changed": "2026-12-28T12:00:00+01:00"},
        "tire_warning": {"state": "off", "unit": None, "last_changed": "2026-12-28T12:00:00+01:00"},
        "wash_water": {"state": "off", "unit": None, "last_changed": "2026-12-28T12:00:00+01:00"},
        "window_front_left": {"state": "closed", "unit": None, "last_changed": "2026-12-28T12:00:00+01:00"},
        "window_front_right": {"state": "closed", "unit": None, "last_changed": "2026-12-28T12:00:00+01:00"},
        "window_rear_left": {"state": "closed", "unit": None, "last_changed": "2026-12-28T12:00:00+01:00"},
        "window_rear_right": {"state": "closed", "unit": None, "last_changed": "2026-12-28T12:00:00+01:00"},
        "tracker": {"state": "home", "unit": None, "last_changed": "2026-12-28T13:00:00+01:00"},
        "next_departure": {"state": "2026-12-29T07:30:00+01:00", "unit": None, "last_changed": "2026-12-27T20:00:00+01:00"},
    },
    "kpi": {
        "make_model": {"state": "Mercedes-Benz CLA-Klasse", "unit": None, "last_changed": None},
        "plate": {"state": "EN BW 33E", "unit": None, "last_changed": None},
        "total_km": {"state": "5807", "unit": "km", "last_changed": None},
        "battery_kwh": {"state": "85", "unit": "kWh", "last_changed": None},
        "energy_total": {"state": "593.49", "unit": "kWh", "last_changed": None},
        "avg_kwh100": {"state": "23.78", "unit": "kWh/100km", "last_changed": None},
        "avg_km_kwh": {"state": "4.21", "unit": "km/kWh", "last_changed": None},
        "range_full": {"state": "357", "unit": "km", "last_changed": None},
        "energy_month": {"state": "198.72", "unit": "kWh", "last_changed": None},
        "last_charge_km": {"state": "5517", "unit": "km", "last_changed": None},
        "last_charge_cost": {"state": "11.66", "unit": "€", "last_changed": None},
        "last_charge_kwh": {"state": "41.65", "unit": "kWh", "last_changed": None},
        "last_charge_price": {"state": "0.28", "unit": "€/kWh", "last_changed": None},
        "rank_pos": {"state": "11", "unit": None, "last_changed": None},
        "rank_total": {"state": "12", "unit": None, "last_changed": None},
        "best_kwh100": {"state": "18.2", "unit": "kWh/100km", "last_changed": None},
        "worst_kwh100": {"state": "28.9", "unit": "kWh/100km", "last_changed": None},
        "eco_index": {"state": "7.8", "unit": None, "last_changed": None},
        "cost_per_km": {"state": "0.0884", "unit": "€/km", "last_changed": None},
        "cost_per_100km": {"state": "8.84", "unit": "€/100km", "last_changed": None},
        "trend": {"state": "steigend", "unit": None, "last_changed": None},
        "next_service_km": {"state": "12500", "unit": "km", "last_changed": None},
        "next_service_date": {"state": "2027-06-15", "unit": None, "last_changed": None},
    },
    "trip": {
        "km": {"state": "144.3", "unit": "km", "last_changed": "2026-12-28T12:00:00+01:00"},
        "speed": {"state": "52", "unit": "km/h", "last_changed": "2026-12-28T12:00:00+01:00"},
        "kwh100": {"state": "17.5", "unit": "kWh/100km", "last_changed": "2026-12-28T12:00:00+01:00"},
        "km_reset": {"state": "1341.9", "unit": "km", "last_changed": "2026-12-27T18:00:00+01:00"},
        "speed_reset": {"state": "50", "unit": "km/h", "last_changed": "2026-12-27T18:00:00+01:00"},
        "kwh100_reset": {"state": "19.1", "unit": "kWh/100km", "last_changed": "2026-12-27T18:00:00+01:00"},
    },
}

def _build_mock_history() -> dict:
    """Mock-Verlauf fuer dev-Alpha: 14 Tage im 30-Minuten-Takt mit
    Fahrt-Abfaellen und Sprung-Ladeereignissen, damit das SOC-Band auf
    /charges (Linie + Spannenflaeche) eine sichtbare Breite hat.
    Seed-Reihe fuer Reproduzierbarkeit."""
    import random
    rng = random.Random(20261228)
    now = datetime.now(TZ)
    t = (now - timedelta(days=14)).replace(hour=0, minute=0, second=0,
                                           microsecond=0)
    soc = 82.0
    soc_pts: list[list] = []
    rng_pts: list[list] = []
    step = 0
    while t <= now:
        hour = t.hour
        #tagsueber fahren (Abfall), nachts stehen; Pendler-Fenster mit
        #staerkerem Abfall, damit das Stunden-Spannenband Breite hat;
        #Ladesprung alle 2 Tage
        drop = 0.5 if hour in (8, 9, 16, 17) else (0.12 if 7 <= hour < 22 else 0.02)
        soc = max(8.0, soc - drop + rng.uniform(-0.4, 0.4))
        if step % 96 == 48 and soc < 50:  # alle 2 Tage, Ladesprung
            soc = min(90.0, soc + 12.0)
        soc_pts.append([t.isoformat(), round(soc, 1)])
        rng_pts.append([t.isoformat(), round(soc * 3.5)])
        t += timedelta(minutes=30)
        step += 1
    return {"days": 14, "series": {
        "sensor.auto_en_bw_33e_state_of_charge": soc_pts,
        "sensor.auto_en_bw_33e_range_electric": rng_pts,
    }}


MOCK_VEHICLE_HISTORY = _build_mock_history()

def _build_mock_trips() -> dict:
    """Mock-Fahrten fuer die Fahrzeug-/Fahrten-Seiten (dev-Alpha): feste
    Seed-Reihe ueber ~10 Wochen, damit Verbrauch-pro-Fahrt und
    Fahrkalender mit realistischer Dichte testbar sind."""
    import random
    rng = random.Random(20261228)
    trips = []
    today = datetime.now(TZ).replace(hour=0, minute=0, second=0, microsecond=0)
    for back in range(70, -1, -1):
        day = today - timedelta(days=back)
        for _ in range(rng.choice([0, 1, 1, 2, 2, 3])):
            start = day + timedelta(hours=rng.randint(7, 18),
                                    minutes=rng.randint(0, 59))
            minutes = rng.randint(12, 95)
            km = round(rng.uniform(6, 120), 1)
            kwh100 = round(rng.uniform(15.5, 28.5), 1)
            # Mock-GPS-Track (Raum Berlin, deterministischer Rundgang): die
            # Fahrt-Map laesst sich so ohne Connector testen; echte Tracks
            # liefert der Connector ab dem GPS-Update (Tracker-Attribute).
            pts = None
            if km > 15 and rng.random() < 0.7:
                lat = 52.52 + rng.uniform(-0.03, 0.03)
                lon = 13.405 + rng.uniform(-0.05, 0.05)
                pts = []
                for i in range(24):
                    pts.append([(start + timedelta(
                        seconds=minutes * 60.0 * i / 23)).isoformat(),
                        round(lat, 5), round(lon, 5)])
                    lat += rng.uniform(-0.0012, 0.0012)
                    lon += rng.uniform(-0.0016, 0.0016)
            trips.append({
                "start": start.isoformat(),
                "end": (start + timedelta(minutes=minutes)).isoformat(),
                "km": km, "minutes": minutes,
                "kwh": round(km * kwh100 / 100, 2), "kwh100": kwh100,
                "avg_speed": round(km / minutes * 60, 1),
                "points": pts,
            })
    return {"trips": trips, "active": {}}


MOCK_TRIPS = _build_mock_trips()


def _build_mock_curves() -> dict:
    """Mock-Ladekurve mit drei Serien auf UNTERSCHIEDLICHEN Zeitrackern
    (Leistung 5-Minuten-Takt, SOC stuendlich, Limit konstant), damit die
    Alignment-Logik in app-charges.js testbar ist (Auftrag 28.12.)."""
    import random
    rng = random.Random(7)
    t0 = datetime(2026, 12, 20, 9, 0, tzinfo=timezone.utc)
    power, soc, limit = [], [], []
    socv = 22.0
    for i in range(24):
        t = t0 + timedelta(minutes=5 * i)
        power.append([t.isoformat(), 0.0 if i < 4 else round(50 + 30 * rng.random(), 1)])
    for i in range(3):
        socv = min(90.0, socv + 12.0)
        soc.append([(t0 + timedelta(hours=i)).isoformat(), round(socv, 1)])
    for i in range(24):
        limit.append([(t0 + timedelta(minutes=5 * i)).isoformat(), 50.0])
    return {
        "sensor.auto_en_bw_33e_charging_power": power,
        "sensor.auto_en_bw_33e_state_of_charge": soc,
        "sensor.auto_en_bw_33e_charging_power_limit": limit,
    }


MOCK_CURVES = _build_mock_curves()


def _battery_capacity_kwh(vehicle: dict | None) -> float:
    """Batteriekapazitaet fuer die SOC-Schaetzung: bei EVs ist die
    Spritmonitor-Angabe 'tankvolume' (fuelconfiguration 5) die
    Batteriekapazitaet in kWh; Fallback Env BATTERY_CAPACITY_KWH
    (Default 85, wie beim HA-Add-on)."""
    cfg = (vehicle or {}).get("config") or {}
    if str(cfg.get("fuelconfiguration")) == "5":
        try:
            tv = float(cfg.get("tankvolume") or 0)
            if tv > 0:
                return tv
        except ValueError:
            pass
    try:
        v = float(os.environ.get("BATTERY_CAPACITY_KWH", "85") or 85)
        if v > 0:
            return v
    except ValueError:
        pass
    return 85.0


def compute_km_per_charge(sessions: list[dict], capacity: float = 85.0) -> dict:
    """Gefahrene km pro Ladung: Odometer-Delta aufeinanderfolgender
    Sessions (Basispunkt aus KM_BASE_VALUE/KM_BASE_DATE wenn gesetzt).
    Liefert Liste, Gesamt, Durchschnitt und Summen pro Jahr (neues
    Feature, Freigabe 24.12.2026)."""
    asc = sorted((s for s in sessions if s.get("start_time")),
                 key=lambda s: s["start_time"])
    # (Datum, Odo, start_soc, end_soc, kwh) je Ladepunkt. Normiert wird
    # ueber das SOC, das die Fahrt ZWISCHEN zwei Ladungen verbraucht hat:
    # end_soc der vorherigen minus start_soc der aktuellen Ladung ("km_full"
    # = km je 100 % SOC, Auftrag 27.12., Korrektur 28.12.). Nicht das
    # zugefuehrte SOC-Delta der aktuellen Ladung zu nehmen war der Fehler
    # (31.10 wurde dadurch auf 1522,6 hochgerechnet). Fuer duenne Daten
    # (importierte Sessions mit fehlendem SOC) greift der bisherige Fallback.
    points: list[tuple[str, float, float | None, float | None, float | None]] = []
    if KM_BASE_VALUE > 0 and KM_BASE_DATE:
        try:
            points.append((KM_BASE_DATE, float(KM_BASE_VALUE), None, None, None))
        except ValueError:
            pass
    for s in asc:
        odo = s.get("start_odometer") or s.get("end_odometer")
        if odo:
            ss, se = s.get("start_soc"), s.get("end_soc")
            try:
                kwh = float(s.get("kwh") or 0) or None
            except (TypeError, ValueError):
                kwh = None
            points.append((s["start_time"][:10], float(odo), ss, se, kwh))
    per: list[dict] = []
    for (_d0, o0, _ss0, se0, _kwh0), (d1, o1, ss1, se1, kwh) in zip(points, points[1:]):
        delta = o1 - o0
        if 0 < delta < 2000:
            # Verbauchtes SOC der Fahrt zwischen den beiden Ladungen:
            # end_soc der vorherigen minus start_soc der aktuellen Ladung.
            soc_consumed = (se0 - ss1) if (se0 is not None and ss1 is not None) else None
            # round() gegen Float-Artefakte (81.1-35.9 = 45.199999...)
            dsoc = round(soc_consumed, 1) if (soc_consumed is not None and soc_consumed > 0) else None
            src = "soc"
            if dsoc is None:
                # Fallback fuer fehlende SOC-Werte (bisheriges Verhalten):
                # SOC-Delta der aktuellen Ladung, sonst Schaetzung aus kWh.
                dsoc = round(se1 - ss1, 1) if (ss1 is not None and se1 is not None and se1 > ss1) else None
                if dsoc is None and kwh and capacity > 0:
                    dsoc = max(1, round(kwh / capacity * 100))
                    src = "kwh"
                if dsoc is None:
                    src = None
            per.append({"date": d1, "km": round(delta), "year": d1[:4],
                        "dsoc": dsoc, "dsoc_src": src,
                        "km_full": round(delta * 100 / dsoc, 1) if dsoc else None})
    total = sum(p["km"] for p in per)
    fulls = [p["km_full"] for p in per if p["km_full"] is not None]
    by_year: dict[str, int] = {}
    for p in per:
        by_year[p["year"]] = by_year.get(p["year"], 0) + p["km"]
    return {"per": per, "total": total,
            "avg": round(total / len(per), 1) if per else 0.0,
            "avg_full": round(sum(fulls) / len(fulls), 1) if fulls else 0.0,
            "years": sorted(by_year, reverse=True), "by_year": by_year}


# Dev-only Mock-Modus (GUI_MOCK=1): Beispieldaten ohne laufenden Connector,
# fuer lokale Tests/Demos. Nicht produktiv aktiv (Env fehlt = echte API).
MOCK = os.environ.get("GUI_MOCK", "") == "1"
_MOCK_NONCE: dict[str, str] = {}


def mock_response(path: str, method: str, payload: dict | None) -> dict:
    if path == "/sessions":
        return {"sessions": MOCK_SESSIONS}
    if path == "/vehicle":
        return MOCK_VEHICLE
    if path == "/vehicle/status":
        return MOCK_VEHICLE_STATUS
    if path.startswith("/vehicle/history"):
        return MOCK_VEHICLE_HISTORY
    if path == "/trips":
        return MOCK_TRIPS
    if path.startswith("/curves"):
        return MOCK_CURVES
    if path == "/command":
        _MOCK_NONCE["nonce"] = (payload or {}).get("nonce", uuid.uuid4().hex)
        return {"status": "queued"}
    if path == "/command_result":
        return {"nonce": _MOCK_NONCE.get("nonce"), "status": "ok",
                "message": "mock"}
    return {"error": "mock: unbekannter Pfad"}


def api_request(path: str, method: str = "GET", payload: dict | None = None) -> dict:
    """Sendet eine Anfrage an die Connector-API.

    Der Connector (HA Add-on) lauscht auf Port 8091 und erwartet POST-Kommandos
    unter /command (nicht /api/command).
    """
    if MOCK:
        return mock_response(path, method, payload)
    url = f"{CONNECTOR_URL}{path}"
    headers = {"Content-Type": "application/json"}
    if CONNECTOR_TOKEN:
        headers["Authorization"] = f"Bearer {CONNECTOR_TOKEN}"

    data = json.dumps(payload).encode() if payload else None
    req = urllib.request.Request(url, data=data, headers=headers, method=method)

    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            return json.loads(resp.read().decode())
    except urllib.error.HTTPError as err:
        return {"error": f"HTTP {err.code}: {err.reason}"}
    except Exception as err:  # noqa: BLE001
        return {"error": str(err)}


def _serve_js(template_name: str):
    """JS-Templates enthalten Jinja-Platzhalter (Serverdaten-Injektion) und
    werden deshalb gerendert statt als statische Dateien ausgeliefert
    (CSP: script-src 'self' ohne unsafe-inline). Cache-Header setzt das
    after_request-Hook (fuer diese Pfade: no-store) — kein eigener Satz
    hier, damit keine widerspruechliche Direktive entsteht (28.12.)."""
    resp = make_response(render_template(template_name, **_index_context()))
    resp.headers["Content-Type"] = "application/javascript; charset=utf-8"
    return resp


@app.route("/js/app-common.js")
def app_common_js():
    """Gemeinsame Skripte fuer Uebersicht UND Ladesessions-Seite
    (Theme, Pagination, Ajax-Save, Wiring) — alle Elemente optional."""
    return _serve_js("js/app-common.js")


@app.route("/js/app-index.js")
def app_index_js():
    """Uebersicht-spezifische Skripte (Charts, Top-5, km-Auswertung)."""
    return _serve_js("js/app-index.js")


METRICS_CACHE_PATH = os.environ.get("METRICS_CACHE", "/data/.config/metrics_cache.json")


def _de_num(x: float, dec: int = 0) -> str:
    """Deutsche Zahlformatierung (1.234,56) fuer die Kennzahlen."""
    return f"{x:,.{dec}f}".replace(",", "\x00").replace(".", ",").replace("\x00", ".")


def _local_metrics(sessions: list, km_points: list, years: list, co2_factor: float) -> dict:
    """Kennzahlen pro 100 km aus der lokalen DB: Summen pro Jahr + Gesamt,
    km aus den Odometer-Segmenten (Basispunkt zaehlt mit)."""
    metrics: dict = {}

    def _acc(key):
        return metrics.setdefault(key, {"kwh": 0.0, "cost": 0.0, "km": 0.0})

    for y in years:
        _acc(str(y))
    _acc("all")
    for s in sessions:
        st = s.get("start_time", "")
        try:
            y = str(datetime.fromisoformat(st.replace("Z", "+00:00")).astimezone(TZ).year)
        except (ValueError, TypeError):
            continue
        if y not in metrics:
            continue
        metrics[y]["kwh"] += s.get("kwh") or 0
        metrics[y]["cost"] += s.get("total_cost") or 0
        metrics["all"]["kwh"] += s.get("kwh") or 0
        metrics["all"]["cost"] += s.get("total_cost") or 0
    for a, b in zip(km_points, km_points[1:]):
        try:
            dtb = datetime.fromisoformat(b["ts"].replace("Z", "+00:00"))
            if dtb.tzinfo is None:
                dtb = dtb.replace(tzinfo=TZ)
            y = str(dtb.astimezone(TZ).year)
        except (ValueError, TypeError):
            continue
        delta = max(0.0, float(b["odo"]) - float(a["odo"]))
        if y in metrics:
            metrics[y]["km"] += delta
        metrics["all"]["km"] += delta
    for m in metrics.values():
        m["co2_kg"] = m["kwh"] * co2_factor / 1000.0
    return metrics


def load_metrics_cache() -> dict | None:
    """Metrics-Cache des Connectors (Stats von der Spritmonitor-API)."""
    try:
        with open(METRICS_CACHE_PATH, encoding="utf-8") as fh:
            cache = json.load(fh)
        years = cache.get("years") or {}
        return years or None
    except (OSError, ValueError, TypeError, json.JSONDecodeError):
        return None


def build_metrics(sessions: list, km_points: list, years: list, co2_factor: float) -> tuple:
    """Kombiniert den Connector-Cache (API-Stats) mit der lokalen Rechnung:
    kwh/km bevorzugen den Cache, Kosten/CO2 fallen auf lokal zurueck, wenn
    der Cache sie nicht liefert. Returned (metrics, years)."""
    local = _local_metrics(sessions, km_points, years, co2_factor)
    cache = load_metrics_cache()
    metrics = local
    if cache:
        metrics = {}
        for k, m in cache.items():
            lm = local.get(k) or local.get("all") or {"kwh": 0.0, "cost": 0.0, "km": 0.0, "co2_kg": 0.0}
            cost = m.get("cost")
            co2 = m.get("co2_kg")
            metrics[str(k)] = {
                "kwh": float(m.get("kwh") or 0),
                "km": float(m.get("km") or 0),
                "cost": float(cost) if cost is not None else lm["cost"],
                "co2_kg": float(co2) if co2 is not None else lm["co2_kg"],
            }
    for m in metrics.values():
        km = m["km"]
        if km > 0:
            m["d"] = {
                "verbrauch": _de_num(m["kwh"] / km * 100, 2),
                "co2": _de_num(m["co2_kg"] * 1000 / km, 0),
                "kosten": _de_num(m["cost"] / km * 100, 2),
                "verbrauch_base": f"{_de_num(km)} km · {_de_num(m['kwh'], 1)} kWh",
                "co2_base": f"{_de_num(km)} km · {_de_num(m['co2_kg'], 1)} kg",
                "kosten_base": f"{_de_num(km)} km · {_de_num(m['cost'], 2)} €",
            }
        else:
            m["d"] = {"verbrauch": "—", "co2": "—", "kosten": "—",
                      "verbrauch_base": "keine km-Werte", "co2_base": "keine km-Werte",
                      "kosten_base": "keine km-Werte"}
    years_out = sorted((int(k) for k in metrics if k != "all"), reverse=True)
    return metrics, years_out


# ---------------------------------------------------------------------------
# Kennzeichen: eigene Rekonstruktion via plates.py (reines Python, SVG).
#
# Fahrzeugweise anpassbar (Bundesland, Zulassungsstelle, HU-Monat/Jahr)
# ueber den Stift-Button am Kennzeichen; die Overrides liegen als JSON in
# PLATE_OVERRIDES_PATH. Kein Node, keine externe Abhaengigkeit, keine
# Fremd-Code-Uebernahme (Fakten-Quellen in plates.py / CREDITS.md).
# ---------------------------------------------------------------------------
PLATE_OVERRIDES_PATH = os.environ.get("PLATE_OVERRIDES", "/data/.config/plate_overrides.json")

_PLATE_CACHE: dict = {}


def _plate_parts(name: str):
    """Zerlegt einen Namen wie 'EN-BW 33E' in die Felder fuer plates.PlateConfig.

    Bei Parsing-Fehlern None — dann greift die reine SVG-Replike im Template.
    """
    toks = [t for t in re.split(r"[-·\s]+", (name or "").strip().upper()) if t]
    if not 2 <= len(toks) <= 3:
        return None
    code, *rest = toks
    if not re.fullmatch(r"[A-ZÄÖÜ]{1,4}", code):
        return None
    if len(rest) == 1:  # 'EN 33E': D-Kennzeichen brauchen Buchstabenblock
        return None
    letters, numbers = rest
    m = re.fullmatch(r"(\d{1,3})([EH]?)", numbers)
    if not m or not re.fullmatch(r"[A-ZÄÖÜ]{1,3}", letters):
        return None
    digits, suffix = m.groups()
    return {"code": code, "letters": letters, "numbers": digits, "suffix": suffix}


def _load_plate_overrides() -> dict:
    try:
        with open(PLATE_OVERRIDES_PATH, encoding="utf-8") as fh:
            data = json.load(fh)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _save_plate_overrides(data: dict) -> None:
    directory = os.path.dirname(PLATE_OVERRIDES_PATH) or "."
    os.makedirs(directory, exist_ok=True)
    tmp = PLATE_OVERRIDES_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False, indent=1)
    os.replace(tmp, PLATE_OVERRIDES_PATH)


def _next_hu_year(constyear: int | None) -> int | None:
    """Naechstes Faelligkeitsjahr der HU aus dem Baujahr (constyear).

    Rechtsgrundlage (StVZO Anlage VIII Nr. 2.1, Pkw): erstmals nach
    36 Monaten ab Zulassung, danach alle 24 Monate. Da getconfig nur
    das Jahr liefert, wird als Grundlage constyear + 3 Jahre genommen
    und die Folge (+2 Jahre) auf das laufende Jahr aufgerundet:
    z. B. Baujahr 2026 -> erste HU 2029, naechste Faelligkeit 2029.
    """
    if not constyear:
        return None
    year = int(constyear) + 3
    current = datetime.now(TZ).year
    while year < current:
        year += 2
    return year


def plate_svg_url(name: str, constyear: int | None = None):
    """URL des gerenderten Kennzeichen-SVG oder None (→ SVG-Replike).

    Rendering ist reines Python (plates.py) und schnell; das SVG liegt
    im Speicher-Cache, solange der Prozess laeuft.

    Defaults ohne Override (Auftrag 27.12.): Siegel-Bundesland wird aus
    dem Unterscheidungszeichen abgeleitet (z. B. EN -> NRW), HU-Plakette
    ist standardmaessig aktiv; das Pruef-Jahr folgt der HU-Frist (erst
    +3 Jahre, dann alle 2 Jahre — siehe _next_hu_year), der Monat der
    Plakette Faellt auf 12 zurueck (im API nicht enthalten; per Stift-
    Override einstellbar).
    """
    parts = _plate_parts(name)
    if not parts:
        return None
    key0 = (name or "").strip().upper()
    ov = _load_plate_overrides().get(key0, {})
    region = ov.get("region") if ov.get("region") in plates.GERMAN_STATES else None
    if not region:
        region = plates.county_state(parts["code"])
    cfg = plates.PlateConfig(
        code=parts["code"], letters=parts["letters"],
        numbers=parts["numbers"], suffix=parts["suffix"],
        region=region,
        city=str(ov.get("city") or ""),
        show_emblem=bool(ov.get("show_emblem", True)),
        show_inspection=bool(ov.get("show_inspection", True)),
        inspection_year=int(ov.get("inspection_year") or _next_hu_year(constyear) or 2026),
        inspection_month=int(ov.get("inspection_month") or 12),
    )
    try:
        svg = plates.render_plate(cfg)
    except Exception as exc:  # Replike-Fallback statt 500er
        app.logger.warning("Plate-Rendering fehlgeschlagen (%s): %s", name, exc)
        return None
    key = hashlib.sha1(
        (key0 + "|" + json.dumps(cfg.__dict__, sort_keys=True)).encode("utf-8")
    ).hexdigest()[:12]
    _PLATE_CACHE[key] = svg
    return url_for("plate_svg", key=key)


@app.route("/plate/<key>.svg")
def plate_svg(key: str):
    """Gerendertes Kennzeichen-SVG (strenges Namensmuster, kein Traversal)."""
    if not re.fullmatch(r"[0-9a-f]{12}", key):
        abort(404)
    svg = _PLATE_CACHE.get(key)
    if svg is None:
        abort(404)
    return Response(svg, mimetype="image/svg+xml",
                    headers={"Cache-Control": "private, max-age=86400"})


@app.route("/plate/overrides", methods=["POST"])
def plate_overrides_save():
    """Overrides pro Kennzeichenname (Stift-Button am Kennzeichen).

    CSRF-Guard aus auth.py greift fuer alle POSTs; Werte werden hier
    validiert/bereinigt, unbekannte Felder ignoriert.
    """
    data = request.get_json(silent=True) or {}
    name = str(data.get("name") or "").strip().upper()
    if not name:
        abort(400)
    clean = {}
    region = str(data.get("region") or "")
    if region in plates.GERMAN_STATES:
        clean["region"] = region
    city = re.sub(r"[^A-ZÄÖÜß \-]", "", str(data.get("city") or "").upper())[:40]
    if city:
        clean["city"] = city
    clean["show_emblem"] = bool(data.get("show_emblem"))
    clean["show_inspection"] = bool(data.get("show_inspection"))
    try:
        month = int(data.get("inspection_month"))
        year = int(data.get("inspection_year"))
    except (TypeError, ValueError):
        month, year = 1, 2026
    clean["inspection_month"] = month if 1 <= month <= 12 else 1
    clean["inspection_year"] = year if 2000 <= year <= 2099 else 2026
    ov = _load_plate_overrides()
    ov[name] = clean
    try:
        _save_plate_overrides(ov)
    except OSError as exc:
        app.logger.warning("Plate-Overrides nicht schreibbar: %s", exc)
        abort(500)
    return jsonify(ok=True)

def _index_context():
    """Kontextdaten fuer die Uebersicht (HTML und gerendertes app-a.js)."""
    result = api_request("/sessions")
    if "error" in result:
        flash(f"Fehler beim Laden der Sessions: {result['error']}", "error")
        sessions = []
    else:
        sessions = result.get("sessions", [])

    # Fallback auf das persistierte SQLite-Archiv (Auftrag 27.12.): ist
    # der Connector leer oder nicht erreichbar (z. B. Add-on
    # deinstalliert), zeigt die GUI die zuletzt gepushten Sessions.
    sessions_from_archive = False
    if not sessions:
        archived = store.get_sessions()
        if archived:
            sessions = archived
            sessions_from_archive = True

    # Fahrzeugdaten vom Connector holen (Name/Kennzeichen/Bild)
    vehicle = api_request("/vehicle")
    if "error" in vehicle:
        vehicle = {}

    # Neueste zuerst
    sessions.sort(key=lambda s: s.get("start_time", ""), reverse=True)

    # Verfuegbare Jahre fuer den Kosten-Dropdown (aus Session-Zeitstempeln)
    years = set()
    for s in sessions:
        st = s.get("start_time", "")
        if st:
            try:
                dt = datetime.fromisoformat(st.replace("Z", "+00:00"))
                years.add(dt.astimezone(TZ).year)
            except (ValueError, TypeError):
                pass
    years = sorted(years, reverse=True)

    # Datenpunkte fuer den km-Chart ("gefahrene km seit Kauf"):
    # Basispunkt (Kauf) + Odometer-Werte aus allen Sessions mit
    # gueltigem km-Stand (0/leer = Sensorwert fehlte, wird uebersprungen).
    km_points: list[dict] = []
    km_base_label = ""
    base_point = None
    if KM_BASE_VALUE > 0 and KM_BASE_DATE:
        try:
            base_dt = datetime.strptime(KM_BASE_DATE, "%Y-%m-%d").replace(tzinfo=TZ)
            base_point = {"ts": base_dt.isoformat(), "odo": KM_BASE_VALUE}
            km_base_label = base_dt.strftime("%d.%m.%Y")
        except ValueError:
            pass
    session_dates: set[str] = set()
    for s in sessions:
        odo = s.get("start_odometer") or s.get("end_odometer") or 0
        st = s.get("start_time", "")
        if st and odo and odo > 0:
            session_dates.add(st[:10])
            km_points.append({"ts": st, "odo": float(odo)})
    # Basispunkt nur ergaenzen, wenn es an diesem Tag keine Session gibt
    # (sonst zwei Punkte mit demselben Datum im Chart)
    if base_point and base_point["ts"][:10] not in session_dates:
        km_points.append(base_point)
    km_points.sort(key=lambda p: p["ts"])

    # Nur Jahre mit echten km-Werten im Dropdown (wie beim Kosten-Filter)
    km_years = set()
    for p in km_points:
        try:
            dt = datetime.fromisoformat(p["ts"].replace("Z", "+00:00"))
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=TZ)
            km_years.add(dt.astimezone(TZ).year)
        except (ValueError, TypeError):
            pass
    km_years = sorted(km_years, reverse=True)

    # Gesamtsummen auch im View-Context verfuegbar (Inline-Skripte im
    # Scripts-Block brauchen sie; includes teilen ihre {% set %} nicht)
    total_kwh = sum(s.get("kwh") or 0 for s in sessions)
    total_cost = sum(s.get("total_cost") or 0 for s in sessions)
    total_sessions = len(sessions)

    co2_factor = float(os.environ.get("CO2_G_PER_KWH", "465"))
    metrics, metrics_years = build_metrics(sessions, km_points, years, co2_factor)

    return dict(
        sessions=sessions, now=datetime.now(TZ),
        sessions_from_archive=sessions_from_archive,
        total_kwh=total_kwh, total_cost=total_cost,
        total_sessions=total_sessions,
        to_local=to_local, de=de, hhmm=hhmm, dmy=dmy,
        vehicle=vehicle, years=years,
        dur_parts=dur_parts, version=get_version(),
        station_logo=station_logo,
        km_points=km_points, km_years=km_years,
        km_base_value=KM_BASE_VALUE, km_base_label=km_base_label,
        km_per_charge=compute_km_per_charge(sessions, _battery_capacity_kwh(vehicle)),
        metrics=metrics, metrics_years=metrics_years,
        co2_factor=co2_factor,
        plate_svg_url=plate_svg_url(
            vehicle.get("name", ""),
            int((vehicle.get("config") or {}).get("constyear") or 0) or None),
        plate_states=plates.GERMAN_STATES,
        plate_overrides=_load_plate_overrides().get(
            (vehicle.get("name") or "").strip().upper(), {}),
        custom_photo_url=url_for("vehicle_photo") if _vehicle_photo_paths()[0] else None,
        custom_photo_rear_url=url_for("vehicle_photo_rear")
        if _vehicle_photo_paths()[1] else None,
        custom_photo_profile_url=url_for("vehicle_photo_profile")
        if _vehicle_photo_path() else None,
        # Kanonikal-Flag fuer die Hotspots (Auftrag 28.12. Nachstieg):
        # hochgeladene CLA-Renderings (auch mit Kennzeichen) behalten
        # ihre Punkte, echte Fotos bleiben punktetrun.
        photo_front_canonical=bool(_vehicle_photo_paths()[0])
        and _photo_canonical("front"),
        photo_rear_canonical=bool(_vehicle_photo_paths()[1])
        and _photo_canonical("rear"))


@app.route("/")
def index():
    """Uebersicht: Fahrzeug, Kennzahlen, Charts, km-Auswertung."""
    return render_template("index.html", **_index_context())


@app.route("/sessions")
def sessions_page():
    """Separate Seite fuer Ladesessions + Upload/Sync (Auftrag 24.12.)."""
    return render_template("sessions_page.html", **_index_context())


@app.route("/vehicle")
def vehicle_page():
    """Fahrzeugstatus, KPI, Verlauf, 3D-Ansicht (Auftrag 28.12., dev-Alpha)."""
    ctx = _index_context()
    status = api_request("/vehicle/status")
    ctx["vehicle_status"] = status if "error" not in status else {}
    history = api_request("/vehicle/history?days=14")
    ctx["vehicle_history"] = history if "error" not in history else {}
    # 404 auf den neuen Endpunkten = Connector alive, aber zu alt (Add-on
    # laeuft noch auf main) -> im UI unterscheidbar machen statt Raterei
    ctx["vehicle_stale"] = ("404" in str(status.get("error", ""))
                            or "404" in str(history.get("error", "")))
    # Vom Auftraggeber per Drag verschobene Hotspots (Auftrag 28.12.
    # Nachstieg): Ueberschreibungen aus DATA_DIR, je Ansicht.
    ctx["hotspot_overrides"] = _hotspot_overrides()
    return render_template("vehicle_page.html", **ctx)


@app.route("/trips")
def trips_page():
    """Bordcomputer + Fahrt-Liste aus Connector-Logging (Auftrag 28.12.)."""
    ctx = _index_context()
    trips = api_request("/trips")
    ctx["trips_data"] = trips if "error" not in trips else {"trips": [], "active": {}}
    ctx["trips_stale"] = "404" in str(trips.get("error", ""))
    # Karten-Anbieter der Fahrt-Karte (Auftrag 29.12.), aus den GUI-Einstellungen
    ctx["map_provider"] = _gui_settings().get("map_provider", "osm")
    ctx["google_api_key"] = _gui_settings().get("google_api_key", "")
    # Adressen aus dem Geocode-Cache serverseitig mitliefern (Auftrag
    # 29.12.): Zeilen mit Cache-Treffer rendern die Adresse direkt im
    # HTML — der Client fetcht nur noch Cache-Misses (ein Nominatim-
    # Aufruf pro Koordinate, dann cached), statt bei jedem Seitenaufruf
    # jede Zeile neu abzufragen
    cache = _geocode_cache()
    amap = {}
    for t in (ctx["trips_data"].get("trips") or []):
        pts = t.get("points") or []
        if not pts:
            continue
        ent = {}
        for which, p in (("start", pts[0]), ("end", pts[-1])):
            try:
                ck = "{},{}".format(round(float(p[1]), 5), round(float(p[2]), 5))
            except (TypeError, ValueError, IndexError):
                continue
            addr = cache.get(ck)
            if addr:
                ent[which] = addr
            else:
                ent[which + "_geo"] = ck
        if ent:
            amap[t.get("start")] = ent
    ctx["trip_addr_map"] = amap
    return render_template("trips_page.html", **ctx)


@app.route("/charges")
def charges_page():
    """Ladekurven je Session (Auftrag 28.12., dev-Alpha)."""
    ctx = _index_context()
    # SOC-Verlauf fuer das Stundenmittel-/Spannenband (Auftrag 28.12.)
    hist = api_request("/vehicle/history?days=14")
    ctx["charges_history"] = hist if "error" not in hist else {}
    # Kurven werden client-seitig fuer einzelne Sessions nachgeladen
    return render_template("charges_page.html", **ctx)


def parse_float(value, default: float = 0.0) -> float:
    """Parst eine Zahl aus einem Formularfeld — deutschliches Komma
    (50,7) wird als Punkt interpretiert."""
    try:
        return float(str(value if value is not None else "").replace(",", ".") or default)
    except (TypeError, ValueError):
        return default


def send_command_and_wait(payload: dict, timeout_s: int = 20) -> dict:
    """Sendet ein Kommando an den Connector und wartet auf das ECHTE
    Ergebnis (Connector validiert erst im Hauptloop — ein "queued" ohne
    Ergebnis-Pollingblendet spaetere Ablehnungen ueber!).

    Liefert das Ergebnis-Objekt; bei Zeitueberschreitung
    {"status": "pending"}.
    """
    nonce = uuid.uuid4().hex
    payload = dict(payload)
    payload["nonce"] = nonce
    result = api_request("/command", method="POST", payload=payload)
    if result.get("status") != "queued":
        return {"status": "error", "message": result.get("error", "unbekannt")}
    outcome: dict = {"status": "pending"}
    for _ in range(timeout_s):
        time.sleep(1)
        outcome = api_request("/command_result")
        if outcome.get("nonce") == nonce:
            return outcome
    return outcome


def wants_json() -> bool:
    """True, wenn der Aufrufer per fetch/JS kommt (AJAX) — dann wird das
    Connector-Ergebnis als JSON zurueckgegeben statt per Redirect+Flash."""
    return (request.headers.get("X-Requested-With") == "XMLHttpRequest"
            or "application/json" in (request.headers.get("Accept") or ""))


@app.route("/session/<session_id>/cost", methods=["POST"])
def set_cost(session_id):
    """Setzt den Gesamtbetrag fuer eine Session."""
    cost = parse_float(request.form.get("cost", 0))
    note = request.form.get("note", "")

    outcome = send_command_and_wait({
        "action": "set_cost",
        "session_id": session_id,
        "cost": cost,
        "note": note,
    })

    if wants_json():
        return jsonify(outcome)
    if outcome.get("status") == "ok":
        flash(f"Kosten fuer Session {session_id} gesetzt: {cost:.2f} EUR", "success")
    else:
        flash(f"Fehler: {outcome.get('message', outcome.get('status', 'unbekannt'))}", "error")

    # nach der Aktion zurueck zur Ursprungsseite (nicht immer zur Haupt-
    # seite springen; Fallback index fuer Direkt-POSTs ohne Referrer)
    return redirect(request.referrer or url_for("index"))


@app.route("/session/<session_id>/odometer", methods=["POST"])
def set_odometer(session_id):
    """Setzt den km-Stand fuer eine Session (nur Web-GUI-Chart,
    kein Feld auf Spritmonitor)."""
    odo = parse_float(request.form.get("odometer", 0) or 0)

    outcome = send_command_and_wait({
        "action": "set_odometer",
        "session_id": session_id,
        "odometer": odo,
        "odo_manual": True,
    })

    if wants_json():
        return jsonify(outcome)
    if outcome.get("status") == "ok":
        flash(f"km-Stand für Session {session_id} gesetzt", "success")
    else:
        flash(f"Fehler: {outcome.get('message', outcome.get('status', 'unbekannt'))}", "error")

    # nach der Aktion zurueck zur Ursprungsseite (nicht immer zur Haupt-
    # seite springen; Fallback index fuer Direkt-POSTs ohne Referrer)
    return redirect(request.referrer or url_for("index"))


@app.route("/session/<session_id>/charge_type", methods=["POST"])
def set_charge_type(session_id):
    """Setzt den Ladetyp (AC/DC) manuell fuer eine Session; die manuelle
    Wahl wird beim Import nicht ueberschrieben."""
    ctype = request.form.get("charge_type", "")

    outcome = send_command_and_wait({
        "action": "set_charge_type",
        "session_id": session_id,
        "charge_type": ctype,
    })

    if wants_json():
        return jsonify(outcome)
    if outcome.get("status") == "ok":
        flash(f"Ladetyp für Session {session_id} gesetzt: {ctype.upper()}", "success")
    else:
        flash(f"Fehler: {outcome.get('message', outcome.get('status', 'unbekannt'))}", "error")

    # nach der Aktion zurueck zur Ursprungsseite (nicht immer zur Haupt-
    # seite springen; Fallback index fuer Direkt-POSTs ohne Referrer)
    return redirect(request.referrer or url_for("index"))


@app.route("/session/<session_id>/soc", methods=["POST"])
def set_soc(session_id):
    """Setzt Start- und Ziel-SOC fuer eine Session. Der Ziel-SOC wird
    beim Upload nach Spritmonitor als `percent` mitgesendet."""
    soc = request.form.get("start_soc", "")
    end_soc = request.form.get("end_soc", "")

    outcome = send_command_and_wait({
        "action": "set_soc",
        "session_id": session_id,
        "start_soc": soc,
        "end_soc": end_soc,
    })

    if wants_json():
        return jsonify(outcome)
    if outcome.get("status") == "ok":
        flash(f"SOC für Session {session_id} gesetzt", "success")
    else:
        flash(f"Fehler: {outcome.get('message', outcome.get('status', 'unbekannt'))}", "error")

    # nach der Aktion zurueck zur Ursprungsseite (nicht immer zur Haupt-
    # seite springen; Fallback index fuer Direkt-POSTs ohne Referrer)
    return redirect(request.referrer or url_for("index"))


# Anbieter -> Domain fuer die Logo-Anzeige (Google-Favicon-Service).
# Nur sicher bekannte Domains; unbekannte Anbieter bekommen kein Logo.
STATION_LOGOS = {
    "enbw": "enbw.de",
    "aldi nord": "aldi-nord.de",
    "aldi": "aldi-nord.de",
    "kaufland": "kaufland.de",
    "lidl": "lidl.de",
    "electra": "go-electra.com",
    "freshmile": "freshmile.com",
    "allego": "allego.eu",
    "ionity": "ionity.eu",
    "fastned": "fastned.nl",
    "tesla": "tesla.com",
    "aral": "aral-pulse.de",
    "shell": "shell.de",
    "esso": "esso.de",
    "total": "totalenergies.de",
    "atu": "atu.de",
    "eneo": "eneo.com",
    "ewe": "ewe.de",
    "mercedes": "mercedes-benz.de",
}


STATION_LOGO_DIR = "station-logos"


def station_logo(name: str) -> str:
    """Original-Anbieter-Icons, self-hosted (static/vendor/station-logos,
    einmalig lokal abgelegt — kein Google-Favicon-Service mehr, DSGVO/
    Supply-Chain wie Phase C). Unbekannte Anbieter oder fehlende Datei
    liefern "" — die Karte zeigt dann das lokale Initialen-Badge."""
    key = (name or "").strip().lower()
    domain = STATION_LOGOS.get(key)
    if not domain:
        for known, dom in STATION_LOGOS.items():
            if known in key:
                domain = dom
                break
    if not domain:
        return ""
    path = os.path.join(os.path.dirname(__file__), "static", "vendor",
                        STATION_LOGO_DIR, f"{domain}.png")
    if not os.path.exists(path):
        return ""
    return url_for("static", filename=f"vendor/{STATION_LOGO_DIR}/{domain}.png")


@app.route("/session/<session_id>/duration", methods=["POST"])
def set_duration(session_id):
    """Setzt die Ladedauer fuer eine Session (Minuten, H:MM oder
    H:MM:SS). Rein lokale Korrektur; wird nur beim Upload als
    charging_duration (Minuten) an Spritmonitor gesendet."""
    dur = request.form.get("duration", "")

    outcome = send_command_and_wait({
        "action": "set_duration",
        "session_id": session_id,
        "duration": dur,
    })

    if wants_json():
        return jsonify(outcome)
    if outcome.get("status") == "ok":
        flash(f"Ladedauer für Session {session_id} gesetzt", "success")
    else:
        flash(f"Fehler: {outcome.get('message', outcome.get('status', 'unbekannt'))}", "error")
    # nach der Aktion zurueck zur Ursprungsseite (nicht immer zur Haupt-
    # seite springen; Fallback index fuer Direkt-POSTs ohne Referrer)
    return redirect(request.referrer or url_for("index"))


@app.route("/session/<session_id>/start_time", methods=["POST"])
def set_start_time(session_id):
    """Setzt die Startzeit einer Session (HH:MM oder HH:MM:SS; der
    Datums-Teil bleibt). Rein lokale Korrektur wie die Ladedauer."""
    t = request.form.get("time", "")

    outcome = send_command_and_wait({
        "action": "set_start_time",
        "session_id": session_id,
        "time": t,
    })

    if wants_json():
        return jsonify(outcome)
    if outcome.get("status") == "ok":
        flash(f"Startzeit für Session {session_id} gesetzt", "success")
    else:
        flash(f"Fehler: {outcome.get('message', outcome.get('status', 'unbekannt'))}", "error")
    # nach der Aktion zurueck zur Ursprungsseite (nicht immer zur Haupt-
    # seite springen; Fallback index fuer Direkt-POSTs ohne Referrer)
    return redirect(request.referrer or url_for("index"))


@app.route("/session/<session_id>/reset_changed", methods=["POST"])
def reset_changed(session_id):
    """Setzt den 'changed'-Status einer Session zurueck auf 'uploaded'
    (Aenderungs-Warnung verwerfen; die Werte bleiben erhalten)."""
    outcome = send_command_and_wait({
        "action": "reset_changed",
        "session_id": session_id,
    })

    if wants_json():
        return jsonify(outcome)
    if outcome.get("status") == "ok":
        flash(f"Änderung für Session {session_id} zurückgesetzt", "success")
    else:
        flash(f"Fehler: {outcome.get('message', outcome.get('status', 'unbekannt'))}", "error")
    # nach der Aktion zurueck zur Ursprungsseite (nicht immer zur Haupt-
    # seite springen; Fallback index fuer Direkt-POSTs ohne Referrer)
    return redirect(request.referrer or url_for("index"))


@app.route("/session/<session_id>/station", methods=["POST"])
def set_station(session_id):
    """Setzt den Anbieter / die Ladesaeule fuer eine Session (lokales
    Feld; wird beim Upload als stationname an Spritmonitor gesendet)."""
    name = request.form.get("stationname", "")

    outcome = send_command_and_wait({
        "action": "set_station",
        "session_id": session_id,
        "stationname": name,
    })

    if wants_json():
        return jsonify(outcome)
    if outcome.get("status") == "ok":
        flash(f"Anbieter für Session {session_id} gesetzt", "success")
    else:
        flash(f"Fehler: {outcome.get('message', outcome.get('status', 'unbekannt'))}", "error")
    # nach der Aktion zurueck zur Ursprungsseite (nicht immer zur Haupt-
    # seite springen; Fallback index fuer Direkt-POSTs ohne Referrer)
    return redirect(request.referrer or url_for("index"))


@app.route("/session/<session_id>/upload", methods=["POST"])
def upload_session(session_id):
    """Uebertraegt eine Session mit ECHTEN Werten (kWh, Preis) zu Spritmonitor.

    Der Connector erstellt den Eintrag dabei einmalig mit diesen Werten —
    ein Update bestehender Eintraege gibt es in der API nicht.
    """
    kwh = parse_float(request.form.get("kwh", 0) or 0)
    price = parse_float(request.form.get("price", 0) or 0)
    note = request.form.get("note", "")
    stationname = request.form.get("stationname", "")
    outcome = send_command_and_wait({
        "action": "upload_session",
        "session_id": session_id,
        "kwh": kwh,
        "price": price,
        "note": note,
        "stationname": stationname,
    })
    if outcome.get("status") == "uploaded":
        flash(f"Session {session_id} zu Spritmonitor übertragen: "
              f"{kwh:.2f} kWh, {price:.2f} EUR", "success")
    else:
        flash(f"Übertragung fehlgeschlagen: "
              f"{outcome.get('message', outcome.get('status', 'unbekannt'))}", "error")
    # nach der Aktion zurueck zur Ursprungsseite (nicht immer zur Haupt-
    # seite springen; Fallback index fuer Direkt-POSTs ohne Referrer)
    return redirect(request.referrer or url_for("index"))


@app.route("/upload_all", methods=["POST"])
def upload_all():
    """Uebertraegt mehrere Sessions in einem Rutsch zu Spritmonitor.

    Pro Karte werden die eingetragenen Werte (kwh, price, stationname,
    note) einzeln als upload_session-Kommando gesendet; fuer jede Karte
    wird auf das Connector-Ergebnis gewartet, bis alle durch sind.
    """
    ids = request.form.getlist("session_id")
    kwhs = request.form.getlist("kwh")
    prices = request.form.getlist("price")
    stations = request.form.getlist("stationname")
    notes = request.form.getlist("note")
    ok = 0
    failed: list[str] = []
    for i, sid in enumerate(ids):
        if i >= len(kwhs) or i >= len(prices):
            failed.append(f"{sid}: ungueltige Werte")
            continue
        kwh = parse_float(kwhs[i])
        price = parse_float(prices[i])
        if kwh <= 0:
            failed.append(f"{sid}: keine gueltige kWh-Menge")
            continue
        outcome = send_command_and_wait({
            "action": "upload_session",
            "session_id": sid,
            "kwh": kwh,
            "price": price,
            "note": notes[i] if i < len(notes) else "",
            "stationname": stations[i] if i < len(stations) else "",
        })
        if outcome.get("status") == "uploaded":
            ok += 1
        else:
            failed.append(f"{sid}: {outcome.get('message', outcome.get('status', 'unbekannt'))}")
    if ok:
        flash(f"{ok} Session(s) zu Spritmonitor übertragen", "success")
    if failed:
        flash(f"Fehler bei {len(failed)} Session(s): " + "; ".join(failed), "error")
    if not ok and not failed:
        flash("Keine Sessions zum Übertragen übermittelt", "error")
    # nach der Aktion zurueck zur Ursprungsseite (nicht immer zur Haupt-
    # seite springen; Fallback index fuer Direkt-POSTs ohne Referrer)
    return redirect(request.referrer or url_for("index"))


@app.route("/session/<session_id>/delete", methods=["POST"])
def delete_session(session_id):
    """Loescht eine Session aus der Liste."""
    result = api_request("/command", method="POST", payload={
        "action": "delete_session",
        "session_id": session_id,
    })

    if result.get("status") == "queued":
        flash(f"Session {session_id} geloescht", "success")
    else:
        flash(f"Fehler: {result.get('error', 'unbekannt')}", "error")

    # nach der Aktion zurueck zur Ursprungsseite (nicht immer zur Haupt-
    # seite springen; Fallback index fuer Direkt-POSTs ohne Referrer)
    return redirect(request.referrer or url_for("index"))


@app.route("/import_last", methods=["POST"])
def import_last():
    """Holt die letzte(n) Ladung aus der HA-History in die GUIliste
    (ohne Upload zu Spritmonitor)."""
    # 90 Tage: mit dem Statistics-Fallback (Connector 26.12.10+) sind auch
    # aeltere Tage mit echten Zeiten/SOC fuellbar
    days = request.form.get("days", "90")

    result = api_request("/command", method="POST", payload={
        "action": "import_last",
        "days": days,
    })

    if result.get("status") == "queued":
        flash(f"Import der letzten Ladungen ({days} Tage) gestartet", "success")
    else:
        flash(f"Fehler: {result.get('error', 'unbekannt')}", "error")

    # nach der Aktion zurueck zur Ursprungsseite (nicht immer zur Haupt-
    # seite springen; Fallback index fuer Direkt-POSTs ohne Referrer)
    return redirect(request.referrer or url_for("index"))


@app.route("/import_sm", methods=["POST"])
def import_sm():
    """Holt Ladeeinträge von Spritmonitor in die GUIliste."""
    result = api_request("/command", method="POST", payload={
        "action": "import_sm",
    })

    if result.get("status") == "queued":
        flash("Import der Ladeeinträge von Spritmonitor gestartet", "success")
    else:
        flash(f"Fehler: {result.get('error', 'unbekannt')}", "error")

    # nach der Aktion zurueck zur Ursprungsseite (nicht immer zur Haupt-
    # seite springen; Fallback index fuer Direkt-POSTs ohne Referrer)
    return redirect(request.referrer or url_for("index"))


@app.route("/sync", methods=["POST"])
def sync():
    """Startet einen historischen Sync fuer einen Zeitraum."""
    start = request.form.get("start", "")
    end = request.form.get("end", "")

    result = api_request("/command", method="POST", payload={
        "action": "sync",
        "start": start,
        "end": end,
    })

    if result.get("status") == "queued":
        flash(f"Sync gestartet: {start} bis {end}", "success")
    else:
        flash(f"Fehler: {result.get('error', 'unbekannt')}", "error")

    # nach der Aktion zurueck zur Ursprungsseite (nicht immer zur Haupt-
    # seite springen; Fallback index fuer Direkt-POSTs ohne Referrer)
    return redirect(request.referrer or url_for("index"))


# ---------- Einstellungen: Fahrzeugfoto + Passwort (Auftrag 25.12.) ----------

DATA_DIR = os.environ.get("DATA_DIR", "").strip() or os.path.dirname(os.path.abspath(__file__))
PHOTO_EXTS = ("jpg", "jpeg", "png", "webp")
PHOTO_MAX_BYTES = 8 * 1024 * 1024


def _vehicle_photo_path() -> str | None:
    """Profilbild aus dem State-Verzeichnis (Volume ueberlebt Rebuilds),
    sonst None. Reihenfolge: neuer Name 'vehicle-photo-profile.*', dann
    der historische Einzel-Name 'vehicle-photo.*' (Altinstallationen).
    Seit 28.12. wird das Profilbild NICHT mehr als Front-Ansicht
    herhalten muessen (Auftrag: drei getrennte Bilder)."""
    for base in ("vehicle-photo-profile", "vehicle-photo"):
        for ext in PHOTO_EXTS:
            p = os.path.join(DATA_DIR, f"{base}.{ext}")
            if os.path.isfile(p):
                return p
    return None


def _vehicle_photo_one(view: str) -> str | None:
    for ext in PHOTO_EXTS:
        p = os.path.join(DATA_DIR, f"vehicle-photo-{view}.{ext}")
        if os.path.isfile(p):
            return p
    return None


def _vehicle_photo_paths() -> tuple:
    """Eigenes Fahrzeugfoto paarweise (vorne/hinten, Auftrag 28.12.):
    streng getrennt vom Profilbild — es gibt KEINEN Fallback mehr vom
    einzelnen Profilfoto auf die Front-Ansicht (Auftrag 28.12.: das
    Profibild wurde wiederholt fälschlich als Front gezeigt)."""
    return _vehicle_photo_one("front"), _vehicle_photo_one("rear")


# Kanonisches CLA-Rendering: transparenter Hintergrund + Auto-BBox-Aspekt
# wie in den Studio-Renderings (gemessen: vorne 2.23, hinten 2.44). Nur fuer
# solche Uploads passen die Hotspot-Koordinaten; echte Fotos (JPG, kein
# Alpha) bleiben punktetrun (Auftrag 28.12. Nachstieg).
PHOTO_CANVAS_W, PHOTO_CANVAS_H = 1360, 780
PHOTO_TARGET_W, PHOTO_TARGET_H = 1060, 520


def _photo_canonical(view: str) -> bool:
    """Ist das Upload-Bild ein kanonisches CLA-Rendering? Ergebnis als
    Flag-Datei gecacht, damit die Erkennung nicht bei jedem Request
    das Bild dekodieren muss."""
    flag = os.path.join(DATA_DIR, f"vehicle-photo-{view}.canonical")
    if os.path.isfile(flag):
        try:
            with open(flag, "r", encoding="utf-8") as fh:
                return fh.read().strip() == "1"
        except OSError:
            pass
    p = _vehicle_photo_one(view)
    canonical = False
    if p:
        try:
            from PIL import Image
            im = Image.open(p)
            if "A" in im.mode:
                rgba = im.convert("RGBA")
                alpha = rgba.getchannel("A")
                hist = alpha.histogram()
                trans = sum(hist[:11]) / float(im.width * im.height)
                bbox = alpha.point(lambda v: 255 if v > 10 else 0).getbbox()
                if bbox and trans > 0.30:
                    bw, bh = bbox[2] - bbox[0], bbox[3] - bbox[1]
                    if 1.8 <= bw / bh <= 3.0:
                        canonical = True
        except Exception:
            canonical = False
    try:
        with open(flag, "w", encoding="utf-8") as fh:
            fh.write("1" if canonical else "0")
    except OSError:
        pass
    return canonical


def _photo_serve_path(view: str):
    """Serving-Pfad des Fahrzeugfotos: kanonische Uploads werden auf das
    1360x780-Canvas normalisiert (gleiche Pipeline wie normalize_cars.py:
    BBox entzerrt, Zentrierung), damit die Hotspot-Koordinaten sitzen;
    echte Fotos unveraendert."""
    p = _vehicle_photo_one(view)
    if not p:
        return None
    if not _photo_canonical(view):
        return p
    norm = os.path.join(DATA_DIR, f"vehicle-photo-{view}.norm.webp")
    if os.path.isfile(norm):
        return norm
    try:
        from PIL import Image
        im = Image.open(p).convert("RGBA")
        bbox = im.getchannel("A").point(lambda v: 255 if v > 10 else 0).getbbox()
        if not bbox:
            return p
        bw, bh = bbox[2] - bbox[0], bbox[3] - bbox[1]
        scale = min(PHOTO_TARGET_W / bw, PHOTO_TARGET_H / bh)
        nw, nh = int(round(im.width * scale)), int(round(im.height * scale))
        scaled = im.resize((nw, nh), Image.LANCZOS)
        bx = (bbox[0] + bbox[2]) / 2 * scale
        by = (bbox[1] + bbox[3]) / 2 * scale
        ox = int(round(PHOTO_CANVAS_W / 2 - bx))
        oy = int(round(PHOTO_CANVAS_H * 0.52 - by))
        canvas = Image.new("RGBA", (PHOTO_CANVAS_W, PHOTO_CANVAS_H), (0, 0, 0, 0))
        canvas.paste(scaled, (ox, oy), scaled)
        canvas.save(norm, "WEBP", quality=90, method=6)
        return norm
    except Exception:
        return p


def _remove_vehicle_photos(view: str | None = None) -> None:
    names = []
    if view in (None, "profile"):
        names += [f"vehicle-photo-profile.{ext}" for ext in PHOTO_EXTS]
        names += [f"vehicle-photo.{ext}" for ext in PHOTO_EXTS]
    if view in (None, "front"):
        names += [f"vehicle-photo-front.{ext}" for ext in PHOTO_EXTS]
        names += ["vehicle-photo-front.norm.webp", "vehicle-photo-front.canonical"]
    if view in (None, "rear"):
        names += [f"vehicle-photo-rear.{ext}" for ext in PHOTO_EXTS]
        names += ["vehicle-photo-rear.norm.webp", "vehicle-photo-rear.canonical"]
    for name in names:
        try:
            os.remove(os.path.join(DATA_DIR, name))
        except OSError:
            pass


@app.route("/vehicle-photo")
def vehicle_photo():
    p = _photo_serve_path("front")
    if not p:
        abort(404)
    # no-store: nach einem Upload muss das neue Foto sofort sichtbar sein
    resp = send_file(p)
    resp.headers["Cache-Control"] = "no-store"
    return resp


@app.route("/vehicle-photo/rear")
def vehicle_photo_rear():
    p = _photo_serve_path("rear")
    if not p:
        abort(404)
    resp = send_file(p)
    resp.headers["Cache-Control"] = "no-store"
    return resp


# --------------------------------------------------------------------------
# Hotspot-Punkte verschieben (Auftrag 28.12. Nachstieg): jeder Auftraggeber
# kann die Punkte fuer sein eigenes Bild per Drag justieren; die
# Ueberschreibungen liegen in DATA_DIR/hotspot-overrides.json und werden
# beim Rendern /vehicle vor die Default-Koordinaten gesetzt.
# --------------------------------------------------------------------------

def _hotspot_overrides() -> dict:
    try:
        with open(os.path.join(DATA_DIR, "hotspot-overrides.json"),
                  "r", encoding="utf-8") as fh:
            data = json.load(fh)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


@app.route("/vehicle/hotspots", methods=["POST"])
def vehicle_hotspots():
    """Drag-Speichern: {view: 'front'|'rear', points: {key: [x, y]}} in
    Canvas-Koordinaten (1360x780); werden geclampt und persistiert."""
    data = request.get_json(silent=True) or {}
    view = data.get("view")
    points = data.get("points")
    if view not in ("front", "rear") or not isinstance(points, dict):
        return jsonify({"error": "view/points ungueltig"}), 400
    clean = {}
    for key, val in points.items():
        if not isinstance(val, (list, tuple)) or len(val) != 2:
            continue
        try:
            x, y = float(val[0]), float(val[1])
        except (TypeError, ValueError):
            continue
        x = max(0.0, min(1360.0, x))
        y = max(0.0, min(780.0, y))
        clean[str(key)] = [round(x, 1), round(y, 1)]
    ov = _hotspot_overrides()
    ov[view] = clean
    try:
        with open(os.path.join(DATA_DIR, "hotspot-overrides.json"),
                  "w", encoding="utf-8") as fh:
            json.dump(ov, fh)
    except OSError:
        return jsonify({"error": "Schreibfehler in DATA_DIR"}), 500
    return jsonify({"ok": True})


@app.route("/vehicle-photo/profile")
def vehicle_photo_profile():
    # Profibild (historischer Einzel-Upload), strikt getrennt von
    # Front/Hinten (Auftrag 28.12.).
    p = _vehicle_photo_path()
    if not p:
        abort(404)
    # Anzeige-fertiger Downscale (Auftrag 29.12.): 4K-Quellen koennen in
    # kleinen Boxen (Header 235x175) je nach Browser-Scaling-Pipeline
    # blocky/unscharf rendern; eine 1400px-WebP ist ueberall scharf und
    # dekodiert schneller. Cache via mtime gegen die Quelle.
    try:
        from PIL import Image
        norm = os.path.join(DATA_DIR, "vehicle-photo-profile.norm.webp")
        if os.path.isfile(norm) and os.path.getmtime(norm) >= os.path.getmtime(p):
            p = norm
        else:
            im = Image.open(p)
            if max(im.size) > 1400:
                im.thumbnail((1400, 1400), Image.LANCZOS)
                im.save(norm, "WEBP", quality=92, method=6)
                p = norm
    except Exception:
        pass
    resp = send_file(p)
    resp.headers["Cache-Control"] = "no-store"
    return resp


# ---------- Einstellungen: Fahrt-Karten-Anbieter (Auftrag 29.12.) ----------

GUI_SETTINGS_FILE = "gui-settings.json"
MAP_PROVIDERS = ("osm", "google")


def _gui_settings() -> dict:
    try:
        with open(os.path.join(DATA_DIR, GUI_SETTINGS_FILE),
                  encoding="utf-8") as fh:
            data = json.load(fh)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _save_gui_settings(data: dict) -> None:
    target = os.path.join(DATA_DIR, GUI_SETTINGS_FILE)
    tmp = target + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(data, fh)
    os.replace(tmp, target)


@app.route("/settings")
def settings_page():
    """Seite fuer Fahrzeugfoto-Upload, Karten-Anbieter und Passwort-
    Verwaltung (Menuepunkt)."""
    return render_template(
        "settings.html",
        custom_photo_url=url_for("vehicle_photo") if _vehicle_photo_paths()[0] else None,
        custom_photo_rear_url=url_for("vehicle_photo_rear")
        if _vehicle_photo_paths()[1] else None,
        custom_photo_profile_url=url_for("vehicle_photo_profile")
        if _vehicle_photo_path() else None,
        map_provider=_gui_settings().get("map_provider", "osm"),
        google_api_key=_gui_settings().get("google_api_key", ""))


@app.route("/settings/map", methods=["POST"])
def settings_map():
    """Kachel-Quelle der Fahrt-Karte waehlen (OSM oder Google-Tiles);
    persistiert in DATA_DIR/gui-settings.json (Auftrag 29.12.)."""
    provider = request.form.get("map_provider", "osm")
    if provider not in MAP_PROVIDERS:
        provider = "osm"
    key = (request.form.get("google_api_key") or "").strip()[:256]
    settings = _gui_settings()
    settings["map_provider"] = provider
    settings["google_api_key"] = key
    _save_gui_settings(settings)
    flash(f"Karten-Anbieter auf {provider} gesetzt.", "success")
    return redirect(url_for("settings_page") + "#karte")


# --- Reverse-Geocoding fuer die Fahrt-Liste (Auftrag 29.12.) -------------
# Start/Ziel-Adressen via OSM-Nominatim: kostenlos, kein Billing, kein
# Tages-Call-Limit wie beim Google-Demo-Key. Nominatim-Nutzungsrichtlinie:
# max. 1 Request/Sekunde + eigenstaendiger User-Agent; Antworten landen in
# DATA_DIR/geocode-cache.json, damit jede Koordinate nur einmal abgefragt
# wird. Lazy pro Tabellen-Zeile (IntersectionObserver in app-trips.js).
GEOCODE_CACHE_FILE = "geocode-cache.json"
_GEO_LOCK = threading.Lock()
_GEO_LAST = [0.0]


def _geocode_cache() -> dict:
    path = os.path.join(DATA_DIR, GEOCODE_CACHE_FILE)
    try:
        with open(path, "r", encoding="utf-8") as fh:
            data = json.load(fh)
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _geocode_save(cache: dict) -> None:
    path = os.path.join(DATA_DIR, GEOCODE_CACHE_FILE)
    try:
        with open(path, "w", encoding="utf-8") as fh:
            json.dump(cache, fh, ensure_ascii=False)
    except Exception:
        pass


def _nominatim_short(lat: float, lon: float):
    """Kompakte deutsche Adresse aus Nominatim-reverse, sonst None."""
    url = ("https://nominatim.openstreetmap.org/reverse?format=jsonv2"
           "&lat={lat}&lon={lon}&zoom=18&addressdetails=1"
           "&accept-language=de")
    req = urllib.request.Request(url.format(lat=lat, lon=lon), headers={
        "User-Agent": "TachoStat-GUI/1.0 (private Spritmonitor-web-gui-"
                      "installation; reverse geocoding)",
        "Accept": "application/json",
    })
    try:
        with urllib.request.urlopen(req, timeout=6) as resp:
            data = json.load(resp)
    except Exception:
        return None
    addr = data.get("address") or {}
    street = (addr.get("road") or addr.get("pedestrian")
              or addr.get("footway") or "")
    house = addr.get("house_number") or ""
    place = (addr.get("city") or addr.get("town") or addr.get("village")
             or addr.get("municipality") or addr.get("suburb") or "")
    zipc = addr.get("postcode") or ""
    line1 = (street + " " + house).strip()
    line2 = (zipc + " " + place).strip()
    if line1 and line2:
        return line1 + ", " + line2
    if line1:
        return line1
    if line2:
        return line2
    parts = (data.get("display_name") or "").split(",")
    return parts[0][:80] if parts else None


@app.route("/api/geocode")
def api_geocode():
    """Adresse fuer eine Koordinate (Cache-first, Nominatim 1 Req/s)."""
    try:
        lat = round(float(request.args.get("lat")), 5)
        lon = round(float(request.args.get("lon")), 5)
    except (TypeError, ValueError):
        return jsonify({"error": "lat/lon fehlt"}), 400
    if not (-90 <= lat <= 90) or not (-180 <= lon <= 180):
        return jsonify({"error": "Koordinate ungültig"}), 400
    key = "{},{}".format(lat, lon)
    cache = _geocode_cache()
    if key in cache:
        return jsonify({"address": cache[key]})
    with _GEO_LOCK:
        wait = 1.0 - (time.time() - _GEO_LAST[0])
        if wait > 0:
            time.sleep(wait)
        _GEO_LAST[0] = time.time()
        short = _nominatim_short(lat, lon)
    if short:
        cache[key] = short
        _geocode_save(cache)
        return jsonify({"address": short})
    return jsonify({"error": "Nominatim nicht erreichbar"}), 502


@app.route("/settings/photo", methods=["POST"])
def settings_photo():
    # Auftrag 28.12.: paarweiser Upload (vorne/hinten) — jede Installation
    # laedt ihr eigenes Bild hoch. Das alte einzelne Feld "photo" bleibt
    # waertskompatibel und gilt als Front-Ansicht.
    saved = []
    for field, view in (("photo_profile", "profile"), ("photo_front", "front"),
                        ("photo_rear", "rear"), ("photo", "profile")):
        f = request.files.get(field)
        if not f or not f.filename:
            continue
        ext = f.filename.rsplit(".", 1)[-1].lower() if "." in f.filename else ""
        if ext not in PHOTO_EXTS:
            flash("Nur JPG, PNG oder WebP erlaubt.", "error")
            continue
        data = f.read()
        if not data:
            flash("Datei ist leer.", "error")
            continue
        if len(data) > PHOTO_MAX_BYTES:
            flash("Datei zu gross (max. 8 MB).", "error")
            continue
        _remove_vehicle_photos(view)
        with open(os.path.join(DATA_DIR, f"vehicle-photo-{view}.{ext}"), "wb") as fh:
            fh.write(data)
        saved.append(view)
    if saved:
        flash("Eigenes Fahrzeugfoto übernommen.", "success")
    else:
        flash("Keine Datei gewählt.", "error")
    return redirect(url_for("settings_page"))


@app.route("/settings/photo/delete", methods=["POST"])
def settings_photo_delete():
    _remove_vehicle_photos()
    flash("Eigenes Fahrzeugfoto entfernt — wieder Spritmonitor-Bild.", "success")
    return redirect(url_for("settings_page"))


@app.route("/api/ingest/sessions", methods=["POST"])
def api_ingest_sessions():
    """Push-Endpoint fuer den HA-Connector (Auftrag 27.12.): der
    Connector meldet hier seine Sessions, die GUI archiviert sie in
    SQLite (store.py). Auth ueber X-Ingest-Token (Env INGEST_TOKEN oder
    /data/.ingest_token); ohne gesetzten Token ist der Endpoint aus."""
    token = store.ingest_token()
    if not token:
        abort(404)
    if request.headers.get("X-Ingest-Token", "") != token:
        abort(401)
    data = request.get_json(silent=True) or {}
    sessions = data.get("sessions")
    if not isinstance(sessions, list):
        abort(400)
    stored, removed = store.upsert_sessions(sessions[:500])
    # Kurven direkt nach dem Push sichern (Auftrag 28.12.), solange die
    # HA-Historie sie noch hergibt.
    _capture_curves(sessions[:500])
    return jsonify(ok=True, stored=stored, removed=removed)


def _curves_ok(result) -> bool:
    """Erfolgreiche Kurven-Antwort = Dict ohne Fehler und mit mindestens
    einer nicht-leeren Serie."""
    return (isinstance(result, dict) and "error" not in result
            and any(isinstance(v, list) and v for v in result.values()))


def _fetch_curves(start: str, end: str):
    """Ladekurve mit SQLite-Cache (Auftrag 28.12.): Cache zuerst, sonst
    Connector /curves?start&end; erfolgreiche Antworten werden persistiert,
    damit sie das Purge-Fenster der HA-Historie ueberleben."""
    cached = store.curve_get(start)
    if _curves_ok(cached):
        return cached
    # Parameter muessen erneut encoded werden: ein rohes '+' (Zeitzone
    # "+01:00") verstaende der Connector als Leerzeichen und seine
    # parse_user_dt() schlug mit 400 fehl (Bug 28.12. live).
    query = urllib.parse.urlencode({"start": start, "end": end})
    result = api_request(f"/curves?{query}")
    if _curves_ok(result):
        store.curve_put(start, end, result)
    return result


CURVE_CAPTURE_WINDOW_DAYS = 10
CURVE_CAPTURE_MAX = 20


def _capture_curves(sessions: list) -> None:
    """Ladekurven direkt nach dem Session-Push aus dem Connector holen und
    in SQLite speichern (Auftrag 28.12.): die HA-Historie wird nach ~10
    Tagen (Default Purge) geleert, danach ist die Kurve einer Session
    nicht mehr rekonstruierbar. Nur Sessions im Purge-Fenster, nur ohne
    Cache-Eintrag, max. pro Push — so bleibt auch spaeter alles abrufbar,
    was waehrend des Fensters einmal gepusht wurde."""
    now = datetime.now(timezone.utc)
    todo = []
    for s in sessions:
        if not isinstance(s, dict):
            continue
        start = str(s.get("start_time") or "")
        end = str(s.get("end_time") or "")
        if not start or not end:
            continue
        try:
            end_dt = datetime.fromisoformat(end)
        except ValueError:
            continue
        if end_dt.tzinfo is None:
            end_dt = end_dt.replace(tzinfo=timezone.utc)
        if now - end_dt > timedelta(days=CURVE_CAPTURE_WINDOW_DAYS):
            continue
        if store.curve_get(start):
            continue
        todo.append((start, end))
        if len(todo) >= CURVE_CAPTURE_MAX:
            break
    for start, end in todo:
        _fetch_curves(start, end)


@app.route("/api/curves")
def api_curves():
    """Ladekurven-Daten fuer die Charges-Seite (dev-Alpha, 28.12.).
    Cache-first aus SQLite, sonst Connector /curves?start&end."""
    start = request.args.get("start", "")
    end = request.args.get("end", "")
    if not start or not end:
        return jsonify({"error": "start und end erforderlich"}), 400
    if os.environ.get("GUI_MOCK") == "1":
        # Mock-Kurve fuer lokale Tests (GUI_MOCK): SOC-Rampe + abklingende
        # Leistung, damit die Charges-Seite ohne Connector testbar bleibt.
        try:
            t0 = datetime.fromisoformat(start.replace("Z", "+00:00"))
            t1 = datetime.fromisoformat(end.replace("Z", "+00:00"))
        except ValueError:
            return jsonify({"error": "ungueltige Zeiten"}), 400
        import math
        span = max((t1 - t0).total_seconds(), 1)
        out = {"sensor.mock.charging_power": [], "sensor.mock.state_of_charge": [],
               "sensor.mock.charging_power_limit": []}
        n = 48
        for i in range(n + 1):
            ts = (t0 + timedelta(seconds=span * i / n)).isoformat()
            out["sensor.mock.charging_power"].append(
                [ts, round(8 + 55 * math.exp(-((i - 8) ** 2) / 700), 1)])
            out["sensor.mock.state_of_charge"].append(
                [ts, round(18 + 62 * i / n, 1)])
            out["sensor.mock.charging_power_limit"].append([ts, 85])
        return jsonify(out)
    result = _fetch_curves(start, end)
    if result is None:
        return jsonify({"error": "Connector nicht erreichbar"}), 502
    if "error" in result:
        return jsonify(result), 502
    return jsonify(result)


@app.route("/settings/password", methods=["POST"])
def settings_password():
    """Passwort festlegen (LAN-Modus) oder ändern (Login-Modus, altes
    Passwort noetig). Danach bleibt die Sitzung eingeloggt."""
    pw1 = request.form.get("pw1", "")
    pw2 = request.form.get("pw2", "")
    had = auth_mod.password_set()
    if had and not auth_mod.verify_password(request.form.get("current", "")):
        flash("Aktuelles Passwort ist falsch.", "error")
        return redirect(url_for("settings_page"))
    if pw1 != pw2:
        flash("Passwörter ungleich.", "error")
        return redirect(url_for("settings_page"))
    policy_err = auth_mod.password_policy_error(pw1)
    if policy_err:
        flash(f"Passwort-Regeln (BSI): {policy_err}", "error")
        return redirect(url_for("settings_page"))
    auth_mod.set_password(pw1)
    session["auth_ok"] = True
    flash("Passwort geändert." if had else
          "Passwort festgelegt — Login ab sofort Pflicht.", "success")
    return redirect(url_for("settings_page"))


if __name__ == "__main__":
    if "--set-password" in sys.argv:
        pw1 = getpass.getpass("Neues Passwort: ")
        pw2 = getpass.getpass("Passwort wiederholen: ")
        if pw1 != pw2:
            print("Abbruch: Passwörter ungleich.")
            sys.exit(1)
        policy_err = auth_mod.password_policy_error(pw1)
        if policy_err:
            print(f"Abbruch: Passwort-Regeln (BSI): {policy_err}")
            sys.exit(1)
        auth_mod.set_password(pw1)
        print(f"Passwort-Hash geschrieben: {auth_mod.AUTH_FILE}")
        sys.exit(0)
    port = int(os.environ.get("PORT", 8091))
    app.run(host="0.0.0.0", port=port, debug=False)
