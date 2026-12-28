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
        if (!front || !rear || (!prev && !next)) return;
        function show(which) {
            var isFront = which === 'front';
            front.classList.toggle('d-none', !isFront);
            rear.classList.toggle('d-none', isFront);
            if (ovF) ovF.classList.toggle('d-none', !isFront);
            if (ovR) ovR.classList.toggle('d-none', isFront);
        }
        function current() {
            return front.classList.contains('d-none') ? 'rear' : 'front';
        }
        function rotate() { show(current() === 'front' ? 'rear' : 'front'); }
        if (prev) prev.addEventListener('click', rotate);
        if (next) next.addEventListener('click', rotate);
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

    // Labels aus erster Serie nehmen
    const firstKey = Object.keys(historyData.series)[0];
    if (firstKey) {
        historyData.series[firstKey].forEach(point => {
            const dt = new Date(point[0]);
            labels.push(dt.toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }));
        });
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
            data: historyData.series[socKey].map(p => p[1]),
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
            data: historyData.series[rangeKey].map(p => p[1]),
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
                    ticks: {
                        color: cssVar('--chart-text', '#8494a7'),
                        font: { size: 10 },
                        maxRotation: 0,
                        autoSkip: true,
                        maxTicksLimit: 8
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