# -*- coding: utf-8 -*-
"""Einmal-Extraktion: assets/fonts/GL-Nummernschild-TTF -> glyphs/glyph_paths.json.

Build-Zeit-Schritt (nutzt fontTools, nur hier); die Web-GUI zur Laufzeit liest
ausschliesslich glyphs/glyph_paths.json (reine <path>-Ausgabe, kein Font-Bezug).
Zeichen: A-Z, 0-9, Leerzeichen, Bindestrich, Punkt.

Aufruf (einmalig bzw. bei Font-Update):
    .venv\\Scripts\\python.exe -m pip install fonttools   (Build-Dependency)
    python build_glyphs.py
"""
import json
from pathlib import Path

from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.boundsPen import BoundsPen

ROOT = Path(__file__).parent
CHARS = (
    [chr(c) for c in range(ord("A"), ord("Z") + 1)]
    + [chr(c) for c in range(ord("0"), ord("9") + 1)]
    + [" ", "-", ".", "Ä", "Ö", "Ü", "ß"]
)


def extract(ttf: Path) -> dict:
    font = TTFont(str(ttf))
    cmap = font.getBestCmap()
    glyphs = font.getGlyphSet()
    hmtx = font["hmtx"]
    upm = font["head"].unitsPerEm
    out = {}
    for ch in CHARS:
        gname = cmap.get(ord(ch))
        if gname is None:
            out[ch] = None
            continue
        pen = SVGPathPen(glyphs)
        glyphs[gname].draw(pen)
        bp = BoundsPen(glyphs)
        glyphs[gname].draw(bp)
        bbox = bp.bounds
        out[ch] = {
            "path": pen.getCommands(),
            "advance": hmtx[gname][0],
            "bbox": list(bbox) if bbox else None,
        }
    return {"units_per_em": upm, "glyphs": out}


def main() -> None:
    data = {
        "MTL": extract(ROOT / "assets" / "fonts" / "GL-Nummernschild-Mtl.ttf"),
        "ENG": extract(ROOT / "assets" / "fonts" / "GL-Nummernschild-Eng.ttf"),
    }
    outdir = ROOT / "glyphs"
    outdir.mkdir(exist_ok=True)
    (outdir / "glyph_paths.json").write_text(json.dumps(data), encoding="utf-8")
    h = data["MTL"]["glyphs"]["H"]["bbox"]
    print("upm(MTL) =", data["MTL"]["units_per_em"], "| H-BBox =", h)
    print("glyphs MTL/ENG:", len(data["MTL"]["glyphs"]), len(data["ENG"]["glyphs"]))


if __name__ == "__main__":
    main()