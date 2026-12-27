# -*- coding: utf-8 -*-
"""Rekonstruktions-Renderer fuer deutsche Euro-Kennzeichen (reines SVG).

Eigene Implementierung nach oeffentlichen Fakten -- keine Code- oder
Asset-Uebernahme aus fremden Repositories:

  * Masze: FZV Anlage 4 (einzeilig 520 x 110 mm), Schrifthoehe 75 mm
    (Quelle u.a. de.wikipedia "Kfz-Kennzeichen (Deutschland)", Abschn.
    Abmessungen/Schrift; FE-Schrift unsproportioniert).
  * EU-Feld: blau #003399, goldener Sternenkranz (12 Sterne), Laenderkennung
    "D" Weiss (Spezifikation der Europa-Flagge).
  * HU-Plakette: rund, offizieller Farbzyklus (6 Jahre, Start 2025),
    Monat gegen den Uhrzeigersinn, Faelligkeitsmonat oben.
    Eigene Vektor-Zeichnung nach dem offiziellen Grundmuster.
  * Zulassungsplakette: rundes Siegel mit Landeswappen, Landesname im
    oberen Bogen, Zulassungsstelle im unteren Bogen; sitzt UNTER der
    HU-Plakette (/physische Anordnung auf dem Schild).
  * Schrift: GL-Nummernschild (FE-Schrift nach Karlgeorg Hoefer,
    uneingeschraenkte Lizenz, siehe CREDITS.md) als Pfad-Glyphen --
    keine installierte Schrift noetig, SVG bleibt selbst enthalten.
  * Wappen: PD/CC-Grafiken von Wikimedia Commons (assets/coa/de),
    Quellen in CREDITS.md dokumentiert.

Bewusste Abweichung vom Original-Schild: Kleinstbuchstaben ("D", Monats-
zahlen, Jahreszahl, Siegel-Beschriftung) sind auf echten Schildern Sans-
Serif; hier einheitlich FE-Schrift, damit das SVG ohne externe Schriften
auskommt. Auf GUI-Groesse visuell vernachlaessigbar.

Nicht enthalten (derzeit): Bundeswehr- und Diplomkennzeichen, Texturen/
Reflexe (Rekonstruktion soll sauber-flach sein), Sicherheitsmerkmale
der Zulassungsplakette (DataMatrix, Druckstuecknummer): Sicherheits-
Merkmale werden bewusst NICHT nachgebaut (keine gefälschte Sicherheit).
"""
from __future__ import annotations

import json
import math
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

from county_states import COUNTY_TO_STATE

ROOT = Path(__file__).parent
COA_DIR = ROOT / "assets" / "coa" / "de"

# ---------------------------------------------------------------- Schrift
_GLYPHS: Optional[dict] = None
_COA_CACHE: dict[str, tuple[list[float], str]] = {}


def _glyphs(font: str = "MTL") -> dict:
    global _GLYPHS
    if _GLYPHS is None:
        _GLYPHS = json.loads(
            (ROOT / "glyphs" / "glyph_paths.json").read_text(encoding="utf-8")
        )
    return _GLYPHS[font]


def _cap_units(font: str = "MTL") -> float:
    bb = _glyphs(font)["glyphs"]["H"]["bbox"]
    return float(bb[3]) - float(bb[1])


def _text_width(font: str, text: str, cap_mm: float) -> float:
    s = cap_mm / _cap_units(font)
    g = _glyphs(font)["glyphs"]
    return sum(float(g.get(c, {"advance": 300})["advance"]) for c in text) * s


def _text_paths(font: str, text: str, x: float, baseline: float, cap_mm: float,
                fill: str = "#000000", squeeze: float = 1.0) -> str:
    """Zeichen als Pfade; X wird mit squeeze gestaucht (Passform-Fallback)."""
    s = cap_mm / _cap_units(font)
    sx = s * squeeze
    g = _glyphs(font)["glyphs"]
    cur = x
    out = []
    for ch in text:
        gl = g.get(ch)
        if gl and gl["path"]:
            out.append(
                f'<path transform="translate({cur:.2f} {baseline:.2f}) '
                f'scale({sx:.5f} {-s:.5f})" d="{gl["path"]}"/>'
            )
        cur += float(gl["advance"] if gl else 300) * sx
    return f'<g fill="{fill}">{"".join(out)}</g>'


def _arc_text(font: str, text: str, cx: float, cy: float, r: float,
              cap_mm: float, side: str, fill: str = "#000000") -> str:
    """Beschriftung auf einem Kreisbogen; oben lesen, unten aufrecht."""
    s = cap_mm / _cap_units(font)
    g = _glyphs(font)["glyphs"]
    adv = [float(g.get(c, {"advance": 300})["advance"]) * s for c in text]
    total = sum(adv)
    parts = []
    if side == "top":
        t = -total / r / 2.0
        for ch, a in zip(text, adv):
            step = a / r
            ang = t + step / 2.0
            t += step
            if g.get(ch, {}).get("path"):
                parts.append(
                    f'<path transform="translate({cx:.2f} {cy:.2f}) '
                    f'rotate({math.degrees(ang):.2f}) translate(0 {-r:.2f}) '
                    f'scale({s:.5f} {-s:.5f})" d="{g[ch]["path"]}"/>'
                )
    else:
        t = -total / r / 2.0
        for ch, a in zip(text, adv):
            step = a / r
            ang = t + step / 2.0
            t += step
            if g.get(ch, {}).get("path"):
                parts.append(
                    f'<path transform="translate({cx:.2f} {cy:.2f}) '
                    f'rotate({math.degrees(-ang):.2f}) translate(0 {r:.2f}) '
                    f'scale({s:.5f} {-s:.5f})" d="{g[ch]["path"]}"/>'
                )
    return f'<g fill="{fill}">{"".join(parts)}</g>'


def _star(cx: float, cy: float, ro: float, ri: float) -> str:
    pts = []
    for i in range(10):
        r = ro if i % 2 == 0 else ri
        a = math.pi * i / 5 - math.pi / 2
        pts.append(f"{cx + r * math.cos(a):.2f} {cy + r * math.sin(a):.2f}")
    return "M" + " L".join(pts) + " Z"


def _coa(name: str) -> Optional[str]:
    """Wappen-SVG (PD/CC) inline einbetten; liefert <g>...</g> oder None."""
    if name in _COA_CACHE:
        vb, inner = _COA_CACHE[name]
    else:
        path = COA_DIR / f"{name}.svg"
        if not path.exists():
            _COA_CACHE[name] = ([0, 0, 1, 1], "")
            return None
        raw = path.read_text(encoding="utf-8")
        m = re.search(r'viewBox="([^"]+)"', raw)
        if m:
            vb = [float(v) for v in m.group(1).split()]
        else:
            vb = [0.0, 0.0,
                  float(re.search(r'width="([\d.]+)"', raw).group(1)),
                  float(re.search(r'height="([\d.]+)"', raw).group(1))]
        i = raw.index("<svg")
        j = raw.index(">", i)
        inner = raw[j + 1: raw.rindex("</svg>")]
        _COA_CACHE[name] = (vb, inner)
    vb, inner = _COA_CACHE[name]
    if not inner:
        return None
    return (vb, inner)


def _coa_group(name: str, cx: float, cy: float, box: float) -> str:
    got = _coa(name)
    if not got:
        return ""
    vb, inner = got
    s = box / max(vb[2], vb[3])
    w, h = vb[2] * s, vb[3] * s
    return (f'<g transform="translate({cx - w / 2 - vb[0] * s:.2f} '
            f'{cy - h / 2 - vb[1] * s:.2f}) scale({s:.5f})">{inner}</g>')


# ---------------------------------------------------------------- Fakten
PLATE_W, PLATE_H = 520.0, 110.0     # FZV Anlage 4, einzeilig
CAP_H = 75.0                        # FZV: Schrift hoehe
BORDER_W = 3.0
EDGE_W = 1.5
BAND_W = 45.0                       # EU-Feld
PAD, GAP = 7.0, 7.0
SEAL_D, INSP_D, STICKER_GAP = 43.0, 35.0, 4.0
HAIR_SPACE, THIN_SPACE = 0.1, 0.2   # em-Breiten (Schild-Typografie)
CORNER_R = 6.0                      # leicht abgerundete Ecken (Auftrag 26.12.)

EU_BLUE, STAR_GOLD = "#003399", "#FFCC00"
SEAL_BG, SEAL_RING = "#e8e8e8", "#333333"
# Sechsjahres-Zyklus der Pruefplakette (StVZO Anlage IX Nr. 1), ab 2025:
# orange (RAL 2000), blau (RAL 5015), gelb (RAL 1012), braun (RAL 8004),
# rosa (RAL 3015), gruen (RAL 6018). Hexnaeherung oeffentlicher RAL-
# Tabellen (z. B. pantoneconverter.com/ral-to-hex); Quellen der Jahres-
# farben: tintendienst/kennzeichendienst + TUEV-Nord-Farbtabelle.
HU_YEAR_COLORS = ("#DA6E00", "#007CB0", "#DDAF27",
                  "#8F4E35", "#E1A6AD", "#48A43F")

# Bundeslaender: Code -> (Wappen-Datei, Name); Siegelbogen oben bekommt .upper()
GERMAN_STATES = {
    "BW": ("baden-wuerttemberg", "Baden-Württemberg"),
    "BY": ("bayern", "Bayern"),
    "BE": ("berlin", "Berlin"),
    "BB": ("brandenburg", "Brandenburg"),
    "HB": ("bremen", "Bremen"),
    "HH": ("hamburg", "Hamburg"),
    "HE": ("hessen", "Hessen"),
    "MV": ("mecklenburg-vorpommern", "Mecklenburg-Vorpommern"),
    "NI": ("niedersachsen", "Niedersachsen"),
    "NW": ("nordrhein-westfalen", "Nordrhein-Westfalen"),
    "RP": ("rheinland-pfalz", "Rheinland-Pfalz"),
    "SL": ("saarland", "Saarland"),
    "SN": ("sachsen", "Sachsen"),
    "ST": ("sachsen-anhalt", "Sachsen-Anhalt"),
    "SH": ("schleswig-holstein", "Schleswig-Holstein"),
    "TH": ("thueringen", "Thüringen"),
}


def county_state(code: str) -> Optional[str]:
    """Bundesland-Code (Key von GERMAN_STATES) fuer ein Unterscheidungs-
    zeichen, z. B. 'EN' -> 'NW' (Ennepe-Ruhr-Kreis liegt in NRW).

    Datenquelle: county_states.py (Liste der Kfz-Kennzeichen in
    Deutschland, Stand 12/2023). Unbekannte Codes -> None; dann wird
    kein Siegel gezeichnet (Frueher-Verhalten).
    """
    return COUNTY_TO_STATE.get((code or "").strip().upper())


@dataclass
class PlateConfig:
    code: str                      # Unterscheidungszeichen, z.B. "EN"
    letters: str = ""              # Erkennungsblock, z.B. "BW"
    numbers: str = ""              # z.B. "33"
    suffix: str = ""               # z.B. "E"
    region: Optional[str] = None   # Bundesland-Code fuer Siegel, z.B. "NW"
    city: str = ""                 # Zulassungsstelle (Siegelbogen unten)
    show_emblem: bool = True
    show_inspection: bool = False
    inspection_year: int = 2026
    inspection_month: int = 1
    font: str = "MTL"              # Mtl bevorzugt (FZV einzeilig)


# ---------------------------------------------------------------- ZeichnUNG
def _eu_band(x: float, y: float, w: float, h: float) -> str:
    cx = x + w / 2
    sym_y = y + h * 0.32
    lbl_y = y + h * 0.78
    stars = "".join(
        f'<path d="{_star(cx + 14 * math.sin(i * math.pi / 6), sym_y - 14 * math.cos(i * math.pi / 6), 2.7, 1.1)}" fill="{STAR_GOLD}"/>'
        for i in range(12)
    )
    d = _text_paths("MTL", "D", 0, 0, 20, fill="#ffffff")
    # "D" mittig unter dem Sternenkranz
    dw = _text_width("MTL", "D", 20)
    return (f'<rect x="{x:.2f}" y="{y:.2f}" width="{w:.2f}" height="{h:.2f}" fill="{EU_BLUE}"/>'
            f'{stars}'
            f'<g transform="translate({cx - dw / 2:.2f} {lbl_y + 10:.2f})">{d}</g>')


def _hu_sticker(cx: float, cy: float, d: float, year: int, month: int) -> str:
    """HU-Plakette: eigene Zeichnung nach offiziellem Grundmuster.

    Koordinate in einem 567er-Box-System (Radius 272.9), danach skaliert.
    """
    color = HU_YEAR_COLORS[((year - 2025) % 6 + 6) % 6]
    s = d / 556.0
    ticks = "".join(
        f'<line x1="0" y1="-196" x2="0" y2="-252" stroke="#000" stroke-width="12" '
        f'transform="rotate({15 + 30 * i})"/>'
        for i in range(12)
    )
    months = "".join(
        f'<g transform="rotate({-30 * i})">'
        f'<g transform="translate(0 -168)">{_text_paths("MTL", str(i), 0, 0, 62, fill="#000000")}</g>'
        f'</g>'
        for i in range(1, 13)
    )
    year_txt = _text_paths("MTL", str(year)[2:], 0, 0, 95, fill="#000000")
    yw = _text_width("MTL", str(year)[2:], 95)
    return (f'<g transform="translate({cx:.2f} {cy:.2f}) scale({s:.5f}) '
            f'rotate({month * 30})">'
            f'<circle r="272.9" fill="{color}" stroke="#000" stroke-width="10"/>'
            f'{ticks}{months}'
            f'<circle r="73.9" fill="none" stroke="#000" stroke-width="10"/>'
            f'<g transform="translate({-yw / 2:.2f} 32)">{year_txt}</g>'
            f'</g>')


def _seal(cx: float, cy: float, d: float, cfg: PlateConfig) -> str:
    s = d / 100.0
    state = GERMAN_STATES.get(cfg.region or "")
    top = state[1].upper() if state else ""
    bottom = (cfg.city or "").upper()
    guilloche = []
    for gy in range(-40, 41, 8):
        pts = [f"M-50 {gy}"]
        for gx in range(-50, 50, 20):
            pts.append(f"Q{gx + 5} {gy - 6} {gx + 10} {gy} Q{gx + 15} {gy + 6} {gx + 20} {gy}")
        guilloche.append(" ".join(pts))
    gu = (f'<g clip-path="url(#sealclip{int(cx * 10)})">'
          f'<path d="{"".join(guilloche)}" fill="none" stroke="#c8c8c8" stroke-width="0.5"/></g>')
    fs_top = min(9.5, 100 / (0.62 * max(len(top), 1)))
    fs_bot = min(9.5, 100 / (0.62 * max(len(bottom), 1)))
    return (f'<g transform="translate({cx:.2f} {cy:.2f}) scale({s:.4f})">'
            f'<defs><clipPath id="sealclip{int(cx * 10)}"><circle r="47"/></clipPath></defs>'
            f'<circle r="49" fill="{SEAL_BG}" stroke="{SEAL_RING}" stroke-width="1.5"/>'
            f'{gu}'
            f'<circle r="35" fill="none" stroke="#cccccc" stroke-width="0.6"/>'
            f'{_coa_group(state[0] if state else "", 0, 0, 50)}'
            f'{_arc_text("MTL", top, 0, 0, 41, fs_top, "top")}'
            f'{_arc_text("MTL", bottom, 0, 0, 45, fs_bot, "bottom")}'
            f'</g>')


def render_plate(cfg: PlateConfig) -> str:
    """Liefert das komplette, selbst enthaltene SVG (ViewBox in mm)."""
    edge = EDGE_W
    W, H = PLATE_W + 2 * edge, PLATE_H + 2 * edge
    inner_x, inner_y = edge + BORDER_W, edge + BORDER_W
    inner_w, inner_h = PLATE_W - 2 * BORDER_W, PLATE_H - 2 * BORDER_W

    # --- Zeile: Oerdercode | Plaketten | Erkennungsblock
    main_text = cfg.letters + " " + cfg.numbers + cfg.suffix
    code_w = _text_width(cfg.font, cfg.code, CAP_H)
    main_w = _text_width(cfg.font, main_text, CAP_H)
    seal_w = SEAL_D if (cfg.show_emblem and cfg.region in GERMAN_STATES) else 0
    insp_on = cfg.show_inspection
    stack_w = seal_w if seal_w or insp_on else 0
    total = code_w + stack_w + main_w + 2 * GAP
    content_w = inner_w - BAND_W - 2 * PAD
    squeeze = 1.0
    if total > content_w:
        squeeze = max(0.1, (content_w - stack_w) / (code_w + main_w))
        total = code_w * squeeze + stack_w + main_w * squeeze + 2 * GAP

    x = inner_x + BAND_W + PAD + (content_w - total) / 2
    cy = inner_y + inner_h / 2
    baseline = cy + CAP_H / 2

    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" '
        f'width="{W * 1.5:.0f}" height="{H * 1.5:.0f}">',
        f'<defs><clipPath id="pclip"><rect x="0" y="0" width="{W}" '
        f'height="{H}" rx="{CORNER_R}"/></clipPath></defs>',
        '<g clip-path="url(#pclip)">',
        f'<rect x="0" y="0" width="{W}" height="{H}" fill="#ffffff"/>',
        f'<rect x="{edge + BORDER_W / 2}" y="{edge + BORDER_W / 2}" '
        f'width="{PLATE_W - BORDER_W}" height="{PLATE_H - BORDER_W}" '
        f'fill="none" stroke="#000000" stroke-width="{BORDER_W}" '
        f'rx="{max(0.0, CORNER_R - BORDER_W / 2)}"/>',
        _eu_band(inner_x, inner_y, BAND_W, inner_h),
    ]

    # Oerdercode
    parts.append(_text_paths(cfg.font, cfg.code, x, baseline, CAP_H))
    x += code_w * squeeze + GAP

    # Plaketten: HU oben, Siegel darunter
    if seal_w or insp_on:
        scx = x + stack_w / 2
        if insp_on and seal_w:
            top = cy - (INSP_D + STICKER_GAP + SEAL_D) / 2
            parts.append(_hu_sticker(scx, top + INSP_D / 2, INSP_D,
                                     cfg.inspection_year, cfg.inspection_month))
            parts.append(_seal(scx, top + INSP_D + STICKER_GAP + SEAL_D / 2, SEAL_D, cfg))
        elif insp_on:
            parts.append(_hu_sticker(scx, cy, INSP_D, cfg.inspection_year, cfg.inspection_month))
        else:
            parts.append(_seal(scx, cy, SEAL_D, cfg))
        x += stack_w + GAP

    # Erkennungsblock (Hair-Space zwischen Buchstaben und Zahl)
    hw = HAIR_SPACE * CAP_H
    parts.append(_text_paths(cfg.font, cfg.letters, x, baseline, CAP_H, squeeze=squeeze))
    x += _text_width(cfg.font, cfg.letters, CAP_H) * squeeze + hw
    parts.append(_text_paths(cfg.font, cfg.numbers + cfg.suffix, x, baseline, CAP_H, squeeze=squeeze))

    parts.append("</g></svg>")
    return "".join(parts)


if __name__ == "__main__":
    demo = PlateConfig(code="EN", letters="BW", numbers="33", suffix="E",
                       region="NW", city="SCHWELM")
    out = ROOT / "preview"
    out.mkdir(exist_ok=True)
    (out / "plate-enbw33e.svg").write_text(render_plate(demo), encoding="utf-8")
    print("geschrieben:", out / "plate-enbw33e.svg")