// app-charges.js — Ladekurven-Seite: Power + SOC je Session (dev-Alpha, 28.12.)

// Neon-Glow fuer Linien/Punkte (Auftrag 29.12.): Canvas-Schatten nur im
// Neon-Theme; light/dark bleiben unaffected. Auf Dateitop-Level, damit
// beide IIFEs (Session-Kurve und Band-Chart) denselben Plugin-Objekt
// nutzen.
const neonGlow = {
    id: 'neonGlow',
    beforeDatasetsDraw: function(chart) {
        if (document.documentElement.getAttribute('data-ui-theme') !== 'neon') {
            return;
        }
        chart.ctx.save();
        // Hover (Auftrag 29.12.): beim Überfahren leuchtet der aktivierte
        // Punkt/die Linie heller, wie die Elemente auf der Startseite
        var act = 0;
        try { act = chart.getActiveElements().length; } catch (e) { act = 0; }
        chart.ctx.shadowBlur = act ? 18 : 10;
        chart.ctx.shadowColor = 'rgba(34, 211, 238, .75)';
    },
    afterDatasetsDraw: function(chart) {
        chart.ctx.restore();
    }
};

(function() {
    'use strict';

    const select = document.getElementById('sessionSelect');
    const canvas = document.getElementById('chargeCurveChart');

    // Theme-faehige Chart-Farben (Auftrag 28.12.): --chart-* Variablen
    function cssVar(name, fallback) {
        var v = getComputedStyle(document.documentElement).getPropertyValue(name);
        return (v || '').trim() || fallback;
    }

    const loading = document.getElementById('curveLoading');
    const errorDiv = document.getElementById('curveError');
    if (!select || !canvas) return;

    const ctx = canvas.getContext('2d');
    let chart = null;

    select.addEventListener('change', async function() {
        const opt = select.selectedOptions[0];
        if (!opt || !opt.value) {
            if (chart) { chart.destroy(); chart = null; }
            return;
        }

        const start = opt.dataset.start;
        const end = opt.dataset.end;
        if (!start || !end) return;

        loading.style.display = 'block';
        errorDiv.style.display = 'none';

        try {
            const resp = await fetch(`/api/curves?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`);
            if (!resp.ok) {
                let msg = 'HTTP ' + resp.status;
                try {
                    const j = await resp.json();
                    if (j && j.error) msg = String(j.error);
                } catch (e) { /* kein JSON-Body */ }
                if (msg.indexOf('404') !== -1) {
                    msg = 'Connector unterstützt keine Ladekurven (Version zu alt) — '
                        + 'HA-Add-on „Spritmonitor Connector“ auf den dev-Branch '
                        + 'aktualisieren (26.12.20-alpha).';
                }
                throw new Error(msg);
            }
            const data = await resp.json();

            if (data.error) throw new Error(data.error);

            // Daten aufbereiten: Power + SOC
            const powerKey = Object.keys(data).find(k => k.includes('charging_power'));
            const socKey = Object.keys(data).find(k => k.includes('state_of_charge'));
            const limitKey = Object.keys(data).find(k => k.includes('charging_power_limit'));

            if (!powerKey && !socKey) {
                throw new Error('Keine Kurvendaten für dieses Zeitfenster gefunden.');
            }

            const labels = [];
            const powerData = [];
            const socData = [];
            const limitData = [];

            // Alignment-Fix (Auftrag 28.12.): die drei Serien haben
            // unterschiedliche Zeitstempel; frueher liefen die Arrays
            // gegen EINE Labels-Liste verschoeben (falsche/fehlende
            // Punkte). Jetzt gemeinsame Zeitachse = Vereinigung aller
            // Zeitstempel, je Serie vorwaerts gefuellt (Recorder-States
            // sind sprunghaft, d.h. alter Wert bleibt gueltig bis zum
            // naechsten Sample).
            const maps = { power: null, soc: null, limit: null };
            [['power', powerKey], ['soc', socKey], ['limit', limitKey]]
                .forEach(function(pair) {
                    if (!pair[1]) return;
                    const map = {};
                    data[pair[1]].forEach(function(p) {
                        const ts = new Date(p[0]).getTime();
                        if (isFinite(ts)) map[ts] = p[1];
                    });
                    maps[pair[0]] = map;
                });
            const names = ['power', 'soc', 'limit'];
            const arrs = { power: powerData, soc: socData, limit: limitData };
            const stamps = [];
            names.forEach(function(name) {
                if (maps[name]) Object.keys(maps[name]).forEach(function(ts) { stamps.push(+ts); });
            });
            stamps.sort(function(a, b) { return a - b; });
            const last = { power: null, soc: null, limit: null };
            stamps.forEach(function(ts, i) {
                if (i && ts === stamps[i - 1]) return;  // Dubletten entreifen
                const dt = new Date(ts);
                labels.push(dt.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }));
                names.forEach(function(name) {
                    const map = maps[name];
                    if (map && map[ts] !== undefined) last[name] = map[ts];
                    arrs[name].push(map ? (last[name] !== null ? last[name] : null) : null);
                });
            });

            // Hinweis fuer fehlende Serien (z. B. keine Leistungsentitaet)
            const hint = document.getElementById('curveHint');
            if (hint) {
                const missing = [];
                if (!powerKey) missing.push('Ladeleistung');
                if (!socKey) missing.push('SOC');
                hint.style.display = missing.length ? 'block' : 'none';
                hint.textContent = missing.length
                    ? 'Nicht in der Connector-Antwort gefunden: ' + missing.join(', ')
                        + ' — entsprechende Entität im HA-Add-on prüfen.'
                    : '';
            }

            const datasets = [];
            if (powerData.length) {
                datasets.push({
                    label: 'Ladeleistung (kW)',
                    data: powerData,
                    borderColor: '#12b386',
                    backgroundColor: 'rgba(18, 179, 134, 0.2)',
                    // Glatter wie das SOC-Band darueber (Auftrag 28.12.):
                    // keine Punkt-Marker, sanfte Bezier-Kurve
                    tension: 0.35,
                    pointRadius: 0,
                    pointHoverRadius: 4,
                    yAxisID: 'y',
                    fill: true
                });
            }
            if (socData.length) {
                datasets.push({
                    label: 'SOC (%)',
                    data: socData,
                    borderColor: '#ff7308',
                    backgroundColor: 'rgba(255, 115, 8, 0.1)',
                    tension: 0.35,
                    pointRadius: 0,
                    pointHoverRadius: 4,
                    yAxisID: 'y1'
                });
            }
            if (limitData.length) {
                datasets.push({
                    label: 'Limit (kW)',
                    data: limitData,
                    borderColor: '#6c757d',
                    borderDash: [5, 5],
                    pointRadius: 0,
                    yAxisID: 'y'
                });
            }

            if (chart) chart.destroy();

            chart = new Chart(ctx, {
                type: 'line',
                data: { labels, datasets },
                plugins: [neonGlow],
                options: {
                    responsive: true,
                    maintainAspectRatio: true,
                    interaction: { mode: 'index', intersect: false },
                    plugins: {
                        legend: { display: true, position: 'top' },
                        tooltip: {
                            callbacks: {
                                label: function(context) {
                                    let label = context.dataset.label || '';
                                    if (label) label += ': ';
                                    label += context.parsed.y;
                                    if (context.dataset.label.includes('kW')) label += ' kW';
                                    else if (context.dataset.label.includes('SOC')) label += ' %';
                                    return label;
                                }
                            }
                        }
                    },
                    scales: {
                        x: {
                            display: true,
                            ticks: { maxRotation: 45, minRotation: 45 }
                        },
                        y: {
                            type: 'linear',
                            display: true,
                            position: 'left',
                            title: { display: true, text: 'Leistung (kW)' },
                            min: 0
                        },
                        y1: {
                            type: 'linear',
                            display: true,
                            position: 'right',
                            title: { display: true, text: 'SOC (%)' },
                            min: 0,
                            max: 100,
                            grid: { drawOnChartArea: false }
                        }
                    }
                }
            });
        } catch (err) {
            errorDiv.textContent = `Fehler beim Laden der Kurve: ${err.message}`;
            errorDiv.style.display = 'block';
        } finally {
            loading.style.display = 'none';
        }
    });

    // Theme-Wechsel: Achsen/Tooltip der Kurve neu faerben (Auftrag 28.12.)
    window.addEventListener('themechange', function() {
        if (!chart) return;
        const t = cssVar('--chart-text', '#666666');
        const g = cssVar('--chart-grid', 'rgba(148, 163, 184, 0.15)');
        if (chart.options.plugins && chart.options.plugins.tooltip) {
            chart.options.plugins.tooltip.backgroundColor =
                cssVar('--chart-tip-bg', 'rgba(10, 15, 25, 0.94)');
            chart.options.plugins.tooltip.titleColor =
                cssVar('--chart-tip-title', '#e6edf3');
            chart.options.plugins.tooltip.bodyColor =
                cssVar('--chart-tip-body', '#c3cfd9');
        }
        Object.values(chart.options.scales || {}).forEach(function(scale) {
            if (scale.grid) scale.grid.color = g;
            if (scale.ticks) scale.ticks.color = t;
        });
        chart.update();
    });
})();
// ---------------------------------------------------------------------
// SOC-Band + Lade-KPI (Auftrag 28.12., Ideen-Screenshot 05):
// Stundenmittel-Linie + Spannenflaeche aus /vehicle/history; KPI-Zeile
// aus dem Session-Archiv. Daten als JSON-Bloege (CSP-konform).
// ---------------------------------------------------------------------
(function() {
    'use strict';
    // Theme-faehige Chart-Farben (Auftrag 28.12.): --chart-* Variablen
    function cssVar(name, fallback) {
        var v = getComputedStyle(document.documentElement).getPropertyValue(name);
        return (v || '').trim() || fallback;
    }
    function readJson(id) {
        var el = document.getElementById(id);
        if (!el) return null;
        try { return JSON.parse(el.textContent); } catch (e) { return null; }
    }
    function fmt(v, dec) {
        if (v === null || v === undefined || !isFinite(v)) return '—';
        return v.toFixed(dec === undefined ? 1 : dec).replace('.', ',');
    }
    function thousand(v) {
        return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    }
    function dmy(iso) {
        var d = new Date(iso);
        if (isNaN(d)) return '—';
        return ('0' + d.getDate()).slice(-2) + '.' + ('0' + (d.getMonth() + 1)).slice(-2) + '.';
    }

    var hist = readJson('charges-history') || {};
    var sessions = readJson('sessions-data') || [];
    // Serien-Keys sind Entity-IDs (z. B. sensor.auto_..._soc): SOC-Serie
    // ueber Key-Erkennung finden, nicht ueber einen festen Namen.
    var socKey = Object.keys(hist.series || {}).find(function(k) {
        return /soc|state_of_charge/i.test(k);
    });
    var series = socKey ? (hist.series[socKey] || []) : [];

    // --- KPI-Zeile
    var kpi = document.getElementById('chg-kpi');
    if (kpi && sessions.length) {
        var totalKwh = 0, days = {}, dcDays = 0, maxPow = 0, maxPowDate = '';
        var firstIso = null;
        sessions.forEach(function(s) {
            if (s.kwh) totalKwh += parseFloat(s.kwh) || 0;
            var d = new Date(s.start_time);
            if (isNaN(d)) return;
            if (!firstIso || d < new Date(firstIso)) firstIso = s.start_time;
            days[d.toDateString()] = true;
            var fast = s.charge_type === 'dc' || (parseFloat(s.avg_power_kw) || 0) >= 50;
            if (fast) dcDays += 1;
            var p = parseFloat(s.avg_power_kw) || 0;
            if (p > maxPow) { maxPow = p; maxPowDate = dmy(s.start_time); }
        });
        var socVals = series.map(function(p) { return parseFloat(p[1]); })
            .filter(function(v) { return isFinite(v); });
        var minSoc = socVals.length ? Math.min.apply(null, socVals) : null;
        kpi.innerHTML =
            '<div class="col-6 col-md-3"><div class="display-6 fw-bold mb-0">' +
            thousand(totalKwh) + ' <small class="text-body-secondary">kWh</small></div>' +
            '<div class="small text-body-secondary">geladen seit ' + dmy(firstIso) + '</div></div>' +
            '<div class="col-6 col-md-3"><div class="display-6 fw-bold mb-0">' +
            Object.keys(days).length + '</div>' +
            '<div class="small text-body-secondary">Ladetage, davon ' + dcDays + ' mit Schnellladen</div></div>' +
            '<div class="col-6 col-md-3"><div class="display-6 fw-bold mb-0">' +
            fmt(maxPow, 0) + ' <small class="text-body-secondary">kW</small></div>' +
            '<div class="small text-body-secondary">höchste Session-Ø-Leistung, ' + maxPowDate + '</div></div>' +
            '<div class="col-6 col-md-3"><div class="display-6 fw-bold mb-0">' +
            (minSoc === null ? '—' : fmt(minSoc, 0)) + ' <small class="text-body-secondary">%</small></div>' +
            '<div class="small text-body-secondary">tiefster Ladestand in 14 Tagen</div></div>';
    }

    // --- SOC-Band (Stundenmittel + Spanne)
    var canvas = document.getElementById('socBandChart');
    if (!canvas || !series.length || typeof Chart === 'undefined') return;
    var buckets = {};
    series.forEach(function(p) {
        var d = new Date(p[0]);
        var v = parseFloat(p[1]);
        if (isNaN(d) || !isFinite(v)) return;
        var key = d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate() + '-' + d.getHours();
        (buckets[key] = buckets[key] || []).push(v);
    });
    var keys = Object.keys(buckets).sort();
    var labels = [], mean = [], maxs = [], mins = [];
    keys.forEach(function(k) {
        var vals = buckets[k];
        var s = vals.reduce(function(a, b) { return a + b; }, 0);
        // Key-Format oben: J-M-D-H -> fuer Label zurueckuebersetzen
        var parts = k.split('-');
        var dt = new Date(+parts[0], +parts[1], +parts[2], +parts[3]);
        labels.push(('0' + dt.getDate()).slice(-2) + '.' + ('0' + (dt.getMonth() + 1)).slice(-2) + '.' +
            ('0' + dt.getHours()).slice(-2) + 'h');
        mean.push(s / vals.length);
        maxs.push(Math.max.apply(null, vals));
        mins.push(Math.min.apply(null, vals));
    });
    var ctx = canvas.getContext('2d');
    function makeBand() {
    return new Chart(ctx, {
        type: 'line',
        data: {
            labels: labels,
            datasets: [
                { label: 'Stundenmittel', data: mean, borderColor: '#22d3ee',
                  backgroundColor: '#22d3ee', borderWidth: 2, pointRadius: 0,
                  pointHoverRadius: 4, tension: 0.3, fill: false, yAxisID: 'y' },
                { label: 'Maximum', data: maxs, borderColor: 'rgba(34,211,238,0.35)',
                  backgroundColor: 'rgba(34,211,238,0.16)', borderWidth: 1,
                  pointRadius: 0, tension: 0.3, fill: '+1', yAxisID: 'y' },
                { label: 'Minimum', data: mins, borderColor: 'rgba(34,211,238,0.35)',
                  borderWidth: 1, pointRadius: 0, tension: 0.3, fill: false, yAxisID: 'y' }
            ]
        },
        plugins: [neonGlow],
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: cssVar('--chart-tip-bg', 'rgba(10, 15, 25, 0.94)'),
                    borderColor: 'rgba(34, 211, 238, 0.35)', borderWidth: 1,
                    titleColor: cssVar('--chart-tip-title', '#e6edf3'),
                    bodyColor: cssVar('--chart-tip-body', '#c3cfd9'), padding: 10,
                    callbacks: {
                        label: function(c) {
                            return c.dataset.label + ': ' + fmt(c.parsed.y, 0) + ' %';
                        }
                    }
                }
            },
            scales: {
                x: {
                    grid: { color: cssVar('--chart-grid', 'rgba(148, 163, 184, 0.10)') },
                    border: { display: false },
                    ticks: { color: cssVar('--chart-text', '#8494a7'), font: { size: 10 },
                        maxRotation: 0, autoSkip: true, maxTicksLimit: 10 }
                },
                y: {
                    type: 'linear', min: 0, max: 100,
                    grid: { color: cssVar('--chart-grid', 'rgba(148, 163, 184, 0.10)') },
                    border: { display: false },
                    ticks: { color: cssVar('--chart-text', '#8494a7'), font: { size: 10 },
                        callback: function(v) { return v + ' %'; } }
                }
            }
        }
    });
    }

    var bandChart = makeBand();
    window.addEventListener('themechange', function() {
        bandChart.destroy();
        bandChart = makeBand();
    });
})();
