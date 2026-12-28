// app-vehicle-data.js — Daten-Injektion für Fahrzeugseite (dev-Alpha, 28.12.)
// Wird vor app-vehicle.js und app-vehicle-3d.js geladen.
// CSP-konform: keine Inline-Scripts.
(function() {
    'use strict';
    
    // Fahrzeughistorie (wird von app.py als JSON übergeben)
    // Placeholder — in Produktion wird dies durch server-seitige Daten ersetzt
    window.__VEHICLE_HISTORY__ = window.__VEHICLE_HISTORY__ || {};
    
    // Fahrzeugfarbe (Override via window.__CAR_PAINT__, z. B. 0x1e3a5f für dunkelblau)
    // window.__CAR_PAINT__ = 0x1e3a5f;
    
    // GLB-Slot (später: window.__CAR_GLB_URL__ = '/static/models/vehicle.glb';)
})();