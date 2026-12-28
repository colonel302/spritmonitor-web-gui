// app-vehicle.js — Fahrzeugseite: SOC/Reichweiten-Verlauf (dev-Alpha, 28.12.)
(function() {
    'use strict';

    // Ansicht vorne/hinten umschalten (Auftrag 28.12.): anfangs vorne,
    // Umschaltung per Button-Gruppe; beide Bilder sind groessennormalisiert
    // (Alpha-BBox gleich breit), damit das Auto nicht springt.
    (function() {
        var front = document.getElementById('carFront');
        var rear = document.getElementById('carRear');
        var bF = document.getElementById('viewFront');
        var bR = document.getElementById('viewRear');
        if (!front || !rear || !bF || !bR) return;
        function show(which) {
            var isFront = which === 'front';
            front.classList.toggle('d-none', !isFront);
            rear.classList.toggle('d-none', isFront);
            bF.classList.toggle('active', isFront);
            bF.setAttribute('aria-pressed', String(isFront));
            bR.classList.toggle('active', !isFront);
            bR.setAttribute('aria-pressed', String(!isFront));
        }
        bF.addEventListener('click', function() { show('front'); });
        bR.addEventListener('click', function() { show('rear'); });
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

    // SOC-Serie (falls vorhanden)
    const socKey = Object.keys(historyData.series).find(k => k.includes('state_of_charge'));
    if (socKey) {
        datasets.push({
            label: 'SOC (%)',
            data: historyData.series[socKey].map(p => p[1]),
            borderColor: '#12b386',
            backgroundColor: 'rgba(18, 179, 134, 0.1)',
            tension: 0.3,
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
            backgroundColor: 'rgba(255, 115, 8, 0.1)',
            tension: 0.3,
            yAxisID: 'y1'
        });
    }

    if (datasets.length === 0) return;

    new Chart(ctx, {
        type: 'line',
        data: { labels, datasets },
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
                    ticks: { maxRotation: 45, minRotation: 45 }
                },
                y: {
                    type: 'linear',
                    display: true,
                    position: 'left',
                    title: { display: true, text: 'SOC (%)' },
                    min: 0,
                    max: 100
                },
                y1: {
                    type: 'linear',
                    display: true,
                    position: 'right',
                    title: { display: true, text: 'Reichweite (km)' },
                    grid: { drawOnChartArea: false }
                }
            }
        }
    });
})();