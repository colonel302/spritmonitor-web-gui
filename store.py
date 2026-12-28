#!/usr/bin/env python3
"""Persistenter Sessions-Archiv (SQLite) fuer die Web-GUI.

Hintergrund (Auftrag 27.12.): Der HA-Add-on "Spritmonitor Connector"
verliert bei einer Deinstallation seinen lokalen State (/data wird von
HA geloescht). Damit die Web-GUI ihre Daten danach weiter anzeigt,
puht der Connector jede erkannte/aktualisierte Session an die GUI
(/api/ingest/sessions, Token-Auth) und die GUI legt sie hier in
SQLite ab — im selben persistierten Volume wie Passwort/Hash und
Fahrzeugfoto (ueberlebt Container-Rebuilds und Add-on-Deinstallationen).

Merge-Regel: Upsert per Session-Id; ein hoeherer Status wird nie durch
einen niedrigeren ueberschrieben (uploaded bleibt uploaded).
"""

from __future__ import annotations

import json
import os
import secrets
import sqlite3
import threading
from datetime import datetime, timedelta, timezone

DATA_DIR = os.environ.get("DATA_DIR", "").strip() or os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(DATA_DIR, "gui.db")

# Gleiche Prioritaets-Kette wie im Connector (main.py _STATUS_PRIORITY)
_STATUS_PRIORITY = {"uploaded": 3, "cost_set": 2, "changed": 2, "pending": 1, "error": 0}


def _parse_dt(raw):
    try:
        dt = datetime.fromisoformat(str(raw))
    except ValueError:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _overlap(a0, a1, b0, b1, grace_minutes: float = 15.0) -> bool:
    """Zeitliche Ueberlappung — gleiche Regel wie im Connector
    (_sessions_overlap), damit beide Seiten dieselben Duplikate sehen."""
    if None in (a0, a1, b0, b1):
        return False
    g = timedelta(minutes=grace_minutes)
    return a0 - g < b1 and b0 - g < a1

_SCHEMA = """
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  sm_id TEXT DEFAULT '',
  start_time TEXT DEFAULT '',
  end_time TEXT DEFAULT '',
  kwh REAL DEFAULT 0,
  duration_minutes INTEGER DEFAULT 0,
  avg_power_kw REAL DEFAULT 0,
  max_power_kw REAL DEFAULT 0,
  start_soc INTEGER,
  end_soc INTEGER,
  total_cost REAL DEFAULT 0,
  station TEXT DEFAULT '',
  charge_type TEXT DEFAULT '',
  status TEXT DEFAULT 'pending',
  odo REAL DEFAULT 0,
  payload TEXT DEFAULT '{}',
  updated_at TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_sessions_start ON sessions(start_time);
CREATE INDEX IF NOT EXISTS idx_sessions_sm ON sessions(sm_id);
CREATE TABLE IF NOT EXISTS curves (
  start TEXT PRIMARY KEY,
  end TEXT DEFAULT '',
  payload TEXT DEFAULT '{}',
  fetched_at TEXT DEFAULT ''
);
"""

_UPSERT = """
INSERT INTO sessions (id, sm_id, start_time, end_time, kwh, duration_minutes,
                      avg_power_kw, max_power_kw, start_soc, end_soc,
                      total_cost, station, charge_type, status, odo,
                      payload, updated_at)
VALUES (:id, :sm_id, :start_time, :end_time, :kwh, :duration_minutes,
        :avg_power_kw, :max_power_kw, :start_soc, :end_soc,
        :total_cost, :station, :charge_type, :status, :odo,
        :payload, :updated_at)
ON CONFLICT(id) DO UPDATE SET
  sm_id=excluded.sm_id, start_time=excluded.start_time,
  end_time=excluded.end_time, kwh=excluded.kwh,
  duration_minutes=excluded.duration_minutes,
  avg_power_kw=excluded.avg_power_kw, max_power_kw=excluded.max_power_kw,
  start_soc=excluded.start_soc, end_soc=excluded.end_soc,
  total_cost=excluded.total_cost, station=excluded.station,
  charge_type=excluded.charge_type, status=excluded.status,
  odo=excluded.odo, payload=excluded.payload, updated_at=excluded.updated_at
"""

_lock = threading.Lock()


def _conn() -> sqlite3.Connection:
    con = sqlite3.connect(DB_PATH, timeout=10)
    con.row_factory = sqlite3.Row
    con.executescript(_SCHEMA)
    return con


def _num(v, cast=float, default=0):
    try:
        return cast(v)
    except (TypeError, ValueError):
        return default


def upsert_sessions(sessions: list) -> int:
    """Nimmt eine Liste Session-Dicts auf; gibt die Anzahl der
    gespeicherten/aktualisierten Zeilen zurueck."""
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    stored = 0
    with _lock, _conn() as con:
        for s in sessions:
            if not isinstance(s, dict):
                continue
            sid = str(s.get("id") or "").strip()
            if not sid:
                continue
            status = str(s.get("status") or "pending")
            old = con.execute("SELECT status FROM sessions WHERE id = ?",
                              (sid,)).fetchone()
            if old is not None and _STATUS_PRIORITY.get(old["status"], 0) > _STATUS_PRIORITY.get(status, 0):
                continue  # Downgrade verhindern (uploaded bleibt uploaded)
            row = {
                "id": sid,
                "sm_id": str(s.get("sm_id") or ""),
                "start_time": str(s.get("start_time") or ""),
                "end_time": str(s.get("end_time") or ""),
                "kwh": _num(s.get("kwh")),
                "duration_minutes": _num(s.get("duration_minutes"), int),
                "avg_power_kw": _num(s.get("avg_power_kw")),
                "max_power_kw": _num(s.get("max_power_kw")),
                "start_soc": s.get("start_soc") if s.get("start_soc") is not None else None,
                "end_soc": s.get("end_soc") if s.get("end_soc") is not None else None,
                "total_cost": _num(s.get("total_cost")),
                "station": str(s.get("station") or s.get("stationname") or ""),
                "charge_type": str(s.get("charge_type") or ""),
                "status": status,
                "odo": _num(s.get("start_odometer") or s.get("end_odometer") or s.get("odo")),
                "payload": json.dumps(s, ensure_ascii=False),
                "updated_at": now,
            }
            con.execute(_UPSERT, row)
            stored += 1

        # Duplikate: der Connector bereinigt seine eigene Liste, das GUI-
        # Archiv kann aber weiterhin alte Zwilling-Zeilen frueherer
        # Versionen enthalten (andere id, gleiche Session). Gespeicherte
        # Zeilen entfernen, die eine frisch aufgenommene Session verdraengt
        # (niedrigerer Status + zeitliche Ueberlappung).
        rows = con.execute(
            "SELECT id, status, start_time, end_time FROM sessions").fetchall()
        removed = 0
        for s in sessions:
            if not isinstance(s, dict):
                continue
            sid = str(s.get("id") or "").strip()
            if not sid:
                continue
            prio = _STATUS_PRIORITY.get(str(s.get("status") or "pending"), 0)
            s0 = _parse_dt(s.get("start_time"))
            s1 = _parse_dt(s.get("end_time"))
            for row in rows:
                rid = str(row["id"])
                if rid == sid:
                    continue
                if _STATUS_PRIORITY.get(str(row["status"]), 0) >= prio:
                    continue
                if not _overlap(_parse_dt(row["start_time"]),
                                _parse_dt(row["end_time"]), s0, s1):
                    continue
                con.execute("DELETE FROM sessions WHERE id = ?", (rid,))
                rows = [r for r in rows if str(r["id"]) != rid]
                removed += 1
    return stored, removed


def get_sessions() -> list:
    """Alle archivierten Sessions (neueste zuerst) als Original-Dicts."""
    with _lock, _conn() as con:
        rows = con.execute(
            "SELECT payload FROM sessions ORDER BY start_time DESC").fetchall()
    out = []
    for r in rows:
        try:
            out.append(json.loads(r["payload"]))
        except json.JSONDecodeError:
            continue
    return out


def count_sessions() -> int:
    with _lock, _conn() as con:
        return int(con.execute("SELECT COUNT(*) FROM sessions").fetchone()[0])


def curve_get(start: str):
    """Gespeicherte Ladekurve fuer ein Session-Fenster (Key: start_time),
    sonst None. Auftrag 28.12.: die HA-Historie des Connectors wird nach
    ~10 Tagen (Default Purge) geleert; der Cache haelt die Kurven fuer
    die GUI laenger."""
    with _lock, _conn() as con:
        row = con.execute("SELECT payload FROM curves WHERE start = ?",
                          (start,)).fetchone()
    if not row:
        return None
    try:
        return json.loads(row["payload"])
    except json.JSONDecodeError:
        return None


def curve_put(start: str, end: str, payload: dict) -> None:
    """Ladekurve persistieren (Upsert per Session-Fenster)."""
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    with _lock, _conn() as con:
        con.execute(
            "INSERT INTO curves (start, end, payload, fetched_at) "
            "VALUES (?, ?, ?, ?) ON CONFLICT(start) DO UPDATE SET "
            "end=excluded.end, payload=excluded.payload, "
            "fetched_at=excluded.fetched_at",
            (start, end, json.dumps(payload, ensure_ascii=False), now))


def ingest_token() -> str:
    """Token fuer /api/ingest/sessions: Env INGEST_TOKEN, sonst
    persistierte Datei /data/.ingest_token, sonst neu generieren und
    speichern. Der Connector nutzt denselben Wert als Option."""
    tok = os.environ.get("INGEST_TOKEN", "").strip()
    if tok:
        return tok
    path = os.path.join(DATA_DIR, ".ingest_token")
    try:
        with open(path, encoding="utf-8") as fh:
            tok = fh.read().strip()
            if tok:
                return tok
    except OSError:
        pass
    tok = secrets.token_hex(24)
    try:
        os.makedirs(DATA_DIR, exist_ok=True)
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(tok)
    except OSError:
        pass
    return tok