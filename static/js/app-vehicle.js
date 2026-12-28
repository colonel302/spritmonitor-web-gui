// app-vehicle.js — Fahrzeugseite: SOC/Reichweiten-Verlauf (dev-Alpha, 28.12.)
(function() {
    'use strict';

    // Ansicht vorne/hinten umschalten (Auftrag 28.12.): die Hover-Steuerung
    // auf dem Foto (Pfeile links/rechts) rotiert zwischen den beiden
    // Ansichten; beide Bilder sind groessennormalisiert (Alpha-BBox gleich
    // breit), damit das Auto nicht springt. Die Overlay-Marker (Reifen
    // vorne, Klappen hinten) wechseln mit — bei eigenen Uploads rendert
    // das Template keine Marker, der Toggling bleibt dann wirkungslos.
    (function() {
        var front = document.getElementById('carFront');
        var rear = document.getElementById('carRear');
        var ovF = document.getElementById('overlayFront');
        var ovR = document.getElementById('overlayRear');
        var prev = document.getElementById('viewPrev');
        var next = document.getElementById('viewNext');
        var pillsF = document.querySelectorAll('.ov-pill-f');
        var pillsR = document.querySelectorAll('.ov-pill-r');
        if (!front || !rear || (!prev && !next)) return;
        function show(which) {
            var isFront = which === 'front';
            front.classList.toggle('d-none', !isFront);
            rear.classList.toggle('d-none', isFront);
            if (ovF) ovF.classList.toggle('d-none', !isFront);
            if (ovR) ovR.classList.toggle('d-none', isFront);
            // Pills + Kennzeichen-Overlay folgen der Ansicht (Auftrag 28.12.)
            Array.prototype.forEach.call(pillsF, function(p) { p.classList.toggle('d-none', !isFront); });
            Array.prototype.forEach.call(pillsR, function(p) { p.classList.toggle('d-none', isFront); });
            // Pillen-Clamp neu messen (Ansichtswechsel aendert die Pillen)
            window.dispatchEvent(new Event('resize'));
        }
        function current() {
            return front.classList.contains('d-none') ? 'rear' : 'front';
        }
        function rotate() { show(current() === 'front' ? 'rear' : 'front'); }
        if (prev) prev.addEventListener('click', rotate);
        if (next) next.addEventListener('click', rotate);
    })();

    // Hotspot-Pills (Auftrag 28.12.): Klick auf einen Punkt am Fahrzeug
    // blendet Leader-Line + Pill ein/aus (Tastatur: Enter/Leertaste).
    (function() {
        var dots = document.querySelectorAll('g.ov-dot-g[data-hs]');
        if (!dots.length) return;
        // Pillen horizontal in der Buehne halten (--px-Clamp per CSS-Var);
        // noetig auf schmalen Viewports, sonst ragt die Pill aus (Auftrag
        // 28.12. Nachstieg: "Diebstahlwarnanlage" links abgeschnitten).
        function clampPills() {
            var stage = document.querySelector('.car-stage');
            if (!stage) return;
            var sr = stage.getBoundingClientRect();
            Array.prototype.forEach.call(document.querySelectorAll('.ov-pill'), function(p) {
                p.style.setProperty('--px', '0px');
            });
            Array.prototype.forEach.call(document.querySelectorAll('.ov-pill.on'), function(p) {
                var r = p.getBoundingClientRect();
                var shift = 0;
                if (r.left < sr.left + 4) shift = sr.left + 4 - r.left;
                else if (r.right > sr.right - 4) shift = (sr.right - 4) - r.right;
                if (shift) p.style.setProperty('--px', Math.round(shift) + 'px');
            });
        }
        var clampTimer = null;
        function toggle(id) {
            var on = false;
            var els = document.querySelectorAll('[data-hs="' + id + '"]');
            Array.prototype.forEach.call(els, function(el) {
                el.classList.toggle('on');
                if (el.classList.contains('on')) on = true;
            });
            Array.prototype.forEach.call(dots, function(d) {
                if (d.getAttribute('data-hs') === id) {
                    d.setAttribute('aria-pressed', on ? 'true' : 'false');
                }
            });
            if (on) requestAnimationFrame(clampPills);
        }
        Array.prototype.forEach.call(dots, function(el) {
            el.addEventListener('click', function() {
                // nach einem Drag nicht erneut togglen (Auftrag 28.12.)
                if (window.__ovDragSuppress) return;
                toggle(el.getAttribute('data-hs'));
            });
            el.addEventListener('keydown', function(ev) {
                if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); toggle(el.getAttribute('data-hs')); }
            });
        });
        window.addEventListener('resize', function() {
            if (clampTimer) clearTimeout(clampTimer);
            clampTimer = setTimeout(clampPills, 120);
        });
    })();

    // Punkte verschieben (Auftrag 28.12. Nachstieg): Punkt gedrueckt
    // halten (~300 ms) und ziehen verschiebt ihn; beim Loslassen werden
    // die Koordinaten der sichtbaren Ansicht per POST /vehicle/hotspots
    // gespeichert (Server: DATA_DIR/hotspot-overrides.json) und beim
    // naechsten Laden gerendert. Ein Klick ohne Halten bleibt wie bisher.
    (function() {
        var HOLD_MS = 300, MOVE_TOL = 6, CW = 1360, CH = 780;
        var dots = document.querySelectorAll('g.ov-dot-g[data-hs][data-key]');
        if (!dots.length) return;
        var hint = document.getElementById('stage-hint');
        var hintDefault = hint ? hint.innerHTML : '';
        var hintTimer = null;

        function setDot(g, x, y) {
            var circles = g.querySelectorAll('circle');
            for (var i = 0; i < circles.length; i++) {
                circles[i].setAttribute('cx', x);
                circles[i].setAttribute('cy', y);
            }
            var line = document.querySelector(
                'polyline[data-hs="' + g.getAttribute('data-hs') + '"]');
            if (line) {
                var pts = (line.getAttribute('points') || '').trim().split(/\s+/);
                if (pts.length) pts[0] = x + ',' + y;
                line.setAttribute('points', pts.join(' '));
            }
        }

        function saveView() {
            var front = document.getElementById('carFront');
            var view = (front && front.classList.contains('d-none')) ? 'rear' : 'front';
            var svg = view === 'front'
                ? document.getElementById('overlayFront')
                : document.getElementById('overlayRear');
            if (!svg) return;
            var points = {};
            svg.querySelectorAll('g.ov-dot-g[data-key]').forEach(function(g) {
                var c = g.querySelector('circle');
                if (!c) return;
                points[g.getAttribute('data-key')] =
                    [parseFloat(c.getAttribute('cx')), parseFloat(c.getAttribute('cy'))];
            });
            fetch('/vehicle/hotspots', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ view: view, points: points })
            }).then(function(r) {
                if (hint) {
                    hint.innerHTML = r.ok
                        ? '<i class="bi bi-check2"></i> Punkte fuer "' +
                          (view === 'front' ? 'vorn' : 'hinten') + '" gespeichert.'
                        : '<i class="bi bi-exclamation-triangle"></i> Speichern fehlgeschlagen.';
                }
                if (hintTimer) clearTimeout(hintTimer);
                hintTimer = setTimeout(function() { hint.innerHTML = hintDefault; }, 4000);
            }).catch(function() {
                if (hint) hint.innerHTML =
                    '<i class="bi bi-exclamation-triangle"></i> Speichern fehlgeschlagen.';
            });
        }

        Array.prototype.forEach.call(dots, function(g) {
            g.addEventListener('pointerdown', function(ev) {
                if (ev.button !== undefined && ev.button !== 0) return;
                var sx = ev.clientX, sy = ev.clientY;
                var started = false, timer = null;
                function onMove(m) {
                    if (!started) {
                        if (Math.abs(m.clientX - sx) > MOVE_TOL ||
                            Math.abs(m.clientY - sy) > MOVE_TOL) {
                            // zu frueh bewegt: Klick werten, Halten abbrechen
                            if (timer) { clearTimeout(timer); timer = null; }
                        }
                        return;
                    }
                    var svg = g.closest('svg');
                    if (!svg) return;
                    // Exakte ViewBox-Koordinaten ueber das Screen-CTM
                    // (Letterbox/Aspekt der Buehne egal, Aufg. 28.12.)
                    var ctm = svg.getScreenCTM();
                    if (!ctm) return;
                    var pt = new DOMPoint(m.clientX, m.clientY)
                        .matrixTransform(ctm.inverse());
                    var x = Math.max(0, Math.min(CW, Math.round(pt.x)));
                    var y = Math.max(0, Math.min(CH, Math.round(pt.y)));
                    setDot(g, x, y);
                    m.preventDefault();
                }
                function onUp() {
                    if (timer) { clearTimeout(timer); timer = null; }
                    window.removeEventListener('pointermove', onMove);
                    window.removeEventListener('pointerup', onUp);
                    window.removeEventListener('pointercancel', onUp);
                    if (started) {
                        g.classList.remove('ov-drag');
                        window.__ovDragSuppress = true;
                        setTimeout(function() { window.__ovDragSuppress = false; }, 80);
                        saveView();
                    }
                }
                timer = setTimeout(function() {
                    started = true;
                    g.classList.add('ov-drag');
                    if (hint) hint.innerHTML =
                        '<i class="bi bi-arrows-move"></i> Punkt ziehen, loslassen = speichern';
                }, HOLD_MS);
                window.addEventListener('pointermove', onMove);
                window.addEventListener('pointerup', onUp);
                window.addEventListener('pointercancel', onUp);
            });
        });
    })();

    // History-Chart (SOC + Reichweite). Datenquelle: CSP-konformer
    // JSON-Daten-Block #vehicle-history (Fallback: window-Variable).
    var historyData = null;
    var el = document.getElementById('vehicle-history');
    if (el) {
        try { historyData = JSON.parse(el.textContent); } catch (e) { historyData = null; }
    }
    if (!historyData) historyData = window.__VEHICLE_HISTORY__ || {};
    if (!historyData.series) return;

    const canvas = document.getElementById('historyChart');
    if (!canvas) return;

    // Theme-faehige Chart-Farben (Auftrag 28.12.): Werte aus den
    // --chart-* CSS-Variablen, beim Theme-Wechsel neu gezeichnet.
    function cssVar(name, fallback) {
        var v = getComputedStyle(document.documentElement).getPropertyValue(name);
        return (v || '').trim() || fallback;
    }

    const ctx = canvas.getContext('2d');
    const datasets = [];
    const labels = [];

    // Union-Achse (Fix 28.12.: "Verlauf geht nur bis 26.12."): Labels aus
    // der Vereinigung aller Serien, sonst kuerzt die kuerzeste/erste Serie
    // die Achse ab. Wert-Zuordnung je Serie per Timestamp-Map (Luecken =>
    // null, spanGaps schliesst).
    const tsSeen = {};
    Object.keys(historyData.series).forEach(k => {
        historyData.series[k].forEach(p => { tsSeen[p[0]] = true; });
    });
    const allTs = Object.keys(tsSeen).sort();
    allTs.forEach(t => {
        const dt = new Date(t);
        labels.push(dt.toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }));
    });
    function seriesValues(key) {
        const map = {};
        (historyData.series[key] || []).forEach(p => { map[p[0]] = p[1]; });
        return allTs.map(t => (t in map) ? map[t] : null);
    }

    // Flächen-Gradient unter der Kurve (Auftrag 28.12.: "schicker"):
    // von der Serienfarbe in Richtung Chart-Boden ausgeblendet.
    function areaGradient(rgb) {
        const g = ctx.createLinearGradient(0, 0, 0, 340);
        g.addColorStop(0, 'rgba(' + rgb + ', 0.30)');
        g.addColorStop(1, 'rgba(' + rgb + ', 0.02)');
        return g;
    }

    // SOC-Serie (falls vorhanden): Key ist eine Entity-ID (z. B.
    // sensor.auto_..._soc), nicht der interne Name — daher Erkennung
    // ueber Key-Muster (Auftrag 28.12., Fix nach Lade-Seite).
    const socKey = Object.keys(historyData.series).find(k => /soc|state_of_charge/i.test(k));
    if (socKey) {
        datasets.push({
            label: 'SOC (%)',
            data: seriesValues(socKey),
            borderColor: '#12b386',
            backgroundColor: areaGradient('18, 179, 134'),
            fill: true,
            tension: 0.35,
            borderWidth: 2.5,
            pointRadius: 0,
            pointHitRadius: 12,
            pointHoverRadius: 5,
            pointHoverBackgroundColor: '#12b386',
            pointHoverBorderColor: '#0b1220',
            pointHoverBorderWidth: 2,
            spanGaps: true,
            yAxisID: 'y'
        });
    }

    // Reichweite-Serie (falls vorhanden)
    const rangeKey = Object.keys(historyData.series).find(k => k.includes('range_electric'));
    if (rangeKey) {
        datasets.push({
            label: 'Reichweite (km)',
            data: seriesValues(rangeKey),
            borderColor: '#ff7308',
            backgroundColor: areaGradient('255, 115, 8'),
            fill: true,
            tension: 0.35,
            borderWidth: 2.5,
            pointRadius: 0,
            pointHitRadius: 12,
            pointHoverRadius: 5,
            pointHoverBackgroundColor: '#ff7308',
            pointHoverBorderColor: '#0b1220',
            pointHoverBorderWidth: 2,
            spanGaps: true,
            yAxisID: 'y1'
        });
    }

    if (datasets.length === 0) return;

    function makeChart() {
    return new Chart(ctx, {
        type: 'line',
        data: { labels, datasets },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: {
                    display: true,
                    position: 'top',
                    align: 'end',
                    labels: {
                        color: cssVar('--chart-text', '#9fb0c3'),
                        usePointStyle: true,
                        pointStyle: 'line',
                        boxWidth: 22,
                        boxHeight: 2,
                        font: { size: 11 }
                    }
                },
                tooltip: {
                    backgroundColor: cssVar('--chart-tip-bg', 'rgba(10, 15, 25, 0.94)'),
                    borderColor: cssVar('--chart-tip-border', 'rgba(34, 211, 238, 0.35)'),
                    borderWidth: 1,
                    titleColor: cssVar('--chart-tip-title', '#e6edf3'),
                    bodyColor: cssVar('--chart-tip-body', '#c3cfd9'),
                    padding: 10,
                    cornerRadius: 8,
                    callbacks: {
                        label: function(context) {
                            let label = context.dataset.label || '';
                            if (label) label += ': ';
                            label += context.parsed.y;
                            if (context.datasetIndex === 0) label += ' %';
                            else label += ' km';
                            return label;
                        }
                    }
                }
            },
            scales: {
                x: {
                    display: true,
                    grid: { color: cssVar('--chart-grid', 'rgba(148, 163, 184, 0.10)') },
                    border: { display: false },
                    // Fix 28.12. ("geht nur bis 26.12."): autoSkip liess die
                    // letzte Achsenmarke aus; hier manuelle Auswahl mit
                    // erzwungener Endmarke.
                    afterBuildTicks: function(scale) {
                        var t = scale.ticks;
                        if (!t || t.length <= 8) return;
                        var step = Math.ceil((t.length - 1) / 7);
                        var keep = [];
                        for (var i = 0; i < t.length; i += step) keep.push(t[i]);
                        if (keep[keep.length - 1] !== t[t.length - 1]) keep.push(t[t.length - 1]);
                        scale.ticks = keep;
                    },
                    ticks: {
                        color: cssVar('--chart-text', '#8494a7'),
                        font: { size: 10 },
                        maxRotation: 0,
                        autoSkip: false
                    }
                },
                y: {
                    type: 'linear',
                    display: true,
                    position: 'left',
                    title: { display: true, text: 'SOC (%)', color: '#12b386', font: { size: 11 } },
                    min: 0,
                    max: 100,
                    grid: { color: cssVar('--chart-grid', 'rgba(148, 163, 184, 0.10)') },
                    border: { display: false },
                    ticks: { color: cssVar('--chart-text', '#8494a7'), font: { size: 10 }, callback: v => v + ' %' }
                },
                y1: {
                    type: 'linear',
                    display: true,
                    position: 'right',
                    title: { display: true, text: 'Reichweite (km)', color: '#ff7308', font: { size: 11 } },
                    grid: { drawOnChartArea: false },
                    border: { display: false },
                    ticks: { color: cssVar('--chart-text', '#8494a7'), font: { size: 10 }, callback: v => v + ' km' }
                }
            }
        }
    });
    }

    var chart = makeChart();
    // Theme-Wechsel: Chart neu bauen, damit die --chart-* Variablen
    // neu ausgewertet werden (Auftrag 28.12.)
    window.addEventListener('themechange', function() {
        chart.destroy();
        chart = makeChart();
    });
})();
