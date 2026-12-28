// app-charges.js — Ladekurven-Seite: Power + SOC je Session (dev-Alpha, 28.12.)
(function() {
    'use strict';

    const select = document.getElementById('sessionSelect');
    const canvas = document.getElementById('chargeCurveChart');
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

            // Labels aus Power-Serie (oder SOC)
            const timeSeries = data[powerKey] || data[socKey] || [];
            timeSeries.forEach(point => {
                const dt = new Date(point[0]);
                labels.push(dt.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }));
            });

            if (powerKey) {
                powerData.push(...data[powerKey].map(p => p[1]));
            }
            if (socKey) {
                socData.push(...data[socKey].map(p => p[1]));
            }
            if (limitKey) {
                limitData.push(...data[limitKey].map(p => p[1]));
            }

            const datasets = [];
            if (powerData.length) {
                datasets.push({
                    label: 'Ladeleistung (kW)',
                    data: powerData,
                    borderColor: '#12b386',
                    backgroundColor: 'rgba(18, 179, 134, 0.2)',
                    tension: 0.3,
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
                    tension: 0.3,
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
})();