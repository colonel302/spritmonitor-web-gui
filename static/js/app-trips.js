// app-trips.js — Fahrten-Seite: Verbrauch pro Fahrt + Fahrkalender
// (Auftrag 28.12., Ideen-Screenshots 02/06). Daten: JSON-Block
// #trips-data (Connector /trips: start/end/km/minutes/kwh/kwh100/
// avg_speed). Beide Charts sind handgezeichnetes SVG: Balkenbreiten
// proportional zur Strecke kann Chart.js nicht nativ, und fuer die
// Heatmap waere eine Library ueberfluessig. CSP-konform (kein Inline-Code).
(function() {
    'use strict';

    // Theme-faehige Farben aus den --chart-* CSS-Variablen (Auftrag
    // 28.12.); beim Theme-Wechsel (themechange-Event aus app-common.js)
    // wird neu gezeichnet.
    function cssVar(name, fallback) {
        var v = getComputedStyle(document.documentElement).getPropertyValue(name);
        return (v || '').trim() || fallback;
    }

    var WDAY = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
    var el = document.getElementById('trips-data');
    if (!el) return;
    var raw = [];
    try { raw = (JSON.parse(el.textContent).trips) || []; } catch (e) { raw = []; }

    function num(v) {
        var n = parseFloat(String(v).replace(',', '.'));
        return isFinite(n) ? n : null;
    }
    function fmt(v, dec) {
        if (v === null || v === undefined) return '—';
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
    function hm(iso) {
        var d = new Date(iso);
        if (isNaN(d)) return '—';
        // Doppelpunkt, kein Bis-Strich: "16–25 Uhr" las sich wie ein Zeitraum
        return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2) + ' Uhr';
    }

    // #rrggbb -> rgba() mit Alpha ( fuer die Kalender-Stufen aus einer
    // einzigen themenfaehigen Basisfarbe)
    function alpha(hex, a) {
        var m = /^#?([0-9a-f]{6})$/i.exec((hex || '').trim());
        if (!m) return hex;
        var n = parseInt(m[1], 16);
        return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ','
            + (n & 255) + ',' + a + ')';
    }

    var trips = [];
    raw.forEach(function(t) {
        var km = num(t.km), kwh100 = num(t.kwh100);
        if (km === null || km <= 0) return;
        var d = new Date(t.start);
        if (isNaN(d)) return;
        trips.push({
            start: t.start, end: t.end, km: km, minutes: num(t.minutes),
            kwh: num(t.kwh), kwh100: kwh100, speed: num(t.avg_speed), date: d,
            // GPS-Track (Connector: [ts, lat, lon]-Liste oder null)
            points: (Array.isArray(t.points) && t.points.length) ? t.points : null
        });
    });
    trips.sort(function(a, b) { return a.date - b.date; });

    var NS = 'http://www.w3.org/2000/svg';
    function svgEl(tag, attrs, parent) {
        var n = document.createElementNS(NS, tag);
        for (var k in attrs) n.setAttribute(k, attrs[k]);
        if (parent) parent.appendChild(n);
        return n;
    }

    // ------------------------------------------------------------------
    // 1) Verbrauch pro Fahrt
    // ------------------------------------------------------------------
    var chartBox = document.getElementById('vp-chart');
    var legendBox = document.getElementById('vp-legend');
    var detailBox = document.getElementById('vp-detail');
    var rangeBox = document.getElementById('vp-range');
    var selected = trips.length - 1;
    var curDays = 30;

    function mean(list) {
        // Fahrten ohne Verbrauchsdaten (kwh100 null, z. B. Kurzstrecke ohne
        // SOC-Aufloesung) duerfen den Schnitt NICHT mit 0 verwaessern
        // (Auftrag 29.12., Befund 16.12.-Fahrt)
        var s = 0, n = 0;
        list.forEach(function(t) {
            if (t.kwh100 === null || t.kwh100 === undefined) return;
            s += t.kwh100; n += 1;
        });
        return n ? s / n : 0;
    }

    function detail(i) {
        if (!detailBox || i < 0 || i >= trips.length) return;
        selected = i;
        var t = trips[i];
        var avg = mean(trips);
        var delta = avg ? (t.kwh100 - avg) / avg * 100 : 0;
        var rel = delta >= 0
            ? '<span class="text-warning">' + fmt(Math.abs(delta), 0) + ' % über dem Schnitt</span>'
            : '<span class="text-info">' + fmt(Math.abs(delta), 0) + ' % unter dem Schnitt</span>';
        detailBox.innerHTML =
            '<div class="card-body">' +
            '<div class="text-body-secondary small">' + WDAY[t.date.getDay()] + ' ' + dmy(t.start) + '</div>' +
            '<div class="display-6 fw-bold mb-0">' + fmt(t.kwh100, 1) + '</div>' +
            '<div class="small text-body-secondary mb-2">kWh/100 km</div>' +
            '<div class="small mb-3">' + rel + '</div>' +
            '<div class="d-flex justify-content-between small"><span class="text-body-secondary">Strecke</span><b>' + fmt(t.km, 1) + ' km</b></div>' +
            '<div class="d-flex justify-content-between small"><span class="text-body-secondary">Energie</span><b>' + (t.kwh !== null ? fmt(t.kwh, 1) + ' kWh' : '—') + '</b></div>' +
            '<div class="d-flex justify-content-between small"><span class="text-body-secondary">Ø Tempo</span><b>' + (t.speed !== null ? fmt(t.speed, 0) + ' km/h' : '—') + '</b></div>' +
            '<div class="d-flex justify-content-between small"><span class="text-body-secondary">Start</span><b>' + hm(t.start) + '</b></div>' +
            '<div class="d-flex justify-content-between small"><span class="text-body-secondary">Ende</span><b>' + hm(t.end) + '</b></div>' +
            '</div>';
        Array.prototype.forEach.call(chartBox.querySelectorAll('.vp-bar'), function(b, bi) {
            b.setAttribute('stroke', bi === i ? cssVar('--chart-strong', '#e6edf3') : 'none');
            b.setAttribute('stroke-width', bi === i ? '2' : '0');
        });
    }

    function renderChart(days) {
        if (!chartBox) return;
        chartBox.innerHTML = '';
        var list = trips;
        if (days > 0) {
            var cut = Date.now() - days * 86400000;
            list = trips.filter(function(t) { return t.date.getTime() >= cut; });
        }
        // Daten i ist der Index in der GANZEN Liste (Chronologie), nicht im
        // gefilterten Ausschnitt — sonst zeigt detail() bei aktivem Zeitraum
        // den falschen Fahrt-Datensatz
        var off = trips.length - list.length;
        if (!list.length) {
            chartBox.innerHTML = '<p class="text-body-secondary small mb-0">Keine Fahrten im Zeitraum.</p>';
            if (legendBox) legendBox.innerHTML = '';
            return;
        }
        var avg = mean(list);
        var W = 1000, H = 340, padL = 42, padR = 12, padT = 14, padB = 30;
        var innerW = W - padL - padR, innerH = H - padT - padB;
        var ymax = Math.max.apply(null, list.map(function(t) { return t.kwh100 || 0; }).concat([avg * 1.3, 10]));
        ymax = Math.ceil(ymax / 5) * 5;
        var totalKm = 0, totalKwh = 0;
        list.forEach(function(t) { totalKm += t.km; if (t.kwh) totalKwh += t.kwh; });
        var gap = 2;
        var widths = list.map(function(t) {
            return Math.max(4, (t.km / totalKm) * (innerW - gap * (list.length - 1)));
        });
        var svg = svgEl('svg', { width: W, height: H, viewBox: '0 0 ' + W + ' ' + H,
            role: 'img', 'aria-label': 'Verbrauch pro Fahrt als Balken' }, chartBox);
        // y-Raster + Labels
        for (var v = 0; v <= ymax; v += 5) {
            var y = padT + innerH * (1 - v / ymax);
            svgEl('line', { x1: padL, y1: y, x2: W - padR, y2: y,
                stroke: cssVar('--chart-grid', 'rgba(148,163,184,0.10)'), 'stroke-width': 1 }, svg);
            var tl = svgEl('text', { x: padL - 8, y: y + 4, 'text-anchor': 'end',
                fill: cssVar('--chart-text', '#8494a7'), 'font-size': 11 }, svg);
            tl.textContent = v;
        }
        // Einheit an der y-Skala (Auftrag 29.12.), ueber den Marken
        var yl = svgEl('text', { x: 0, y: 8, 'text-anchor': 'start',
            fill: cssVar('--chart-text', '#8494a7'), 'font-size': 10 }, svg);
        yl.textContent = 'kWh/100 km';
        // x-Labels (ca. 6 Datumsmarken)
        var step = Math.max(1, Math.floor(list.length / 6));
        var x = padL;
        list.forEach(function(t, i) {
            if (i % step === 0) {
                var xt = svgEl('text', { x: x + widths[i] / 2, y: H - 8, 'text-anchor': 'middle',
                    fill: cssVar('--chart-text', '#8494a7'), 'font-size': 11 }, svg);
                xt.textContent = dmy(t.start);
            }
            x += widths[i] + gap;
        });
        // Balken
        x = padL;
        list.forEach(function(t, i) {
            var h = innerH * ((t.kwh100 || 0) / ymax);
            // ohne Verbrauchsdaten: neutraler Balken statt "gruen = sparsam"
            var hasV = t.kwh100 !== null && t.kwh100 !== undefined;
            var fill = hasV
                ? ((t.kwh100 > avg)
                    ? cssVar('--vp-high', '#b45309')
                    : cssVar('--vp-low', '#0e7490'))
                : cssVar('--chart-text', '#8494a7');
            var r = svgEl('rect', {
                x: x, y: padT + innerH - h, width: widths[i], height: Math.max(h, 1),
                rx: 2, fill: fill,
                opacity: hasV ? 1 : 0.45,
                // Neon-Bloom in der Balkenfarbe (Auftrag 29.12.); --glow
                // trägt die Hover-Helllicht-Farbe (theme.css)
                style: hasV
                    ? ('filter: drop-shadow(0 0 6px ' + alpha(fill, 0.55) + ');'
                       + '--glow: ' + alpha(fill, 0.9))
                    : '',
                'class': 'vp-bar', 'data-i': off + i, tabindex: 0, role: 'button',
                'aria-label': dmy(t.start) + ': ' + fmt(t.kwh100, 1) + ' kWh/100 km'
            }, svg);
            var ti = svgEl('title', {}, r);
            ti.textContent = dmy(t.start) + ' · ' + fmt(t.km, 1) + ' km · ' + fmt(t.kwh100, 1) + ' kWh/100 km';
            x += widths[i] + gap;
        });
        // Schnittlinie
        var ay = padT + innerH * (1 - avg / ymax);
        svgEl('line', { x1: padL, y1: ay, x2: W - padR, y2: ay,
            stroke: cssVar('--chart-strong', '#e6edf3'), 'stroke-width': 1.5, 'stroke-dasharray': '7 5' }, svg);
        var al = svgEl('text', { x: W - padR, y: ay - 8, 'text-anchor': 'end',
            fill: cssVar('--chart-strong', '#e6edf3'), 'font-size': 12 }, svg);
        al.textContent = 'Schnitt ' + fmt(avg, 1) + ' kWh/100 km';
        // Klick/Tastatur -> Details
        Array.prototype.forEach.call(svg.querySelectorAll('.vp-bar'), function(b) {
            function pick() {
                var i = parseInt(b.getAttribute('data-i'), 10);
                if (selected === i) {
                    // erneut klicken hebt die Auswahl auf (Auftrag 29.12.)
                    selected = -1;
                    Array.prototype.forEach.call(chartBox.querySelectorAll('.vp-bar'),
                        function(o) {
                            o.setAttribute('stroke', 'none');
                            o.setAttribute('stroke-width', '0');
                        });
                    if (detailBox) detailBox.innerHTML =
                        '<div class="card-body text-body-secondary small mb-0">'
                        + 'Kein Balken ausgewählt. Balken klicken für Details, '
                        + 'erneut klicken hebt die Auswahl auf.</div>';
                } else {
                    detail(i);
                }
            }
            b.addEventListener('click', pick);
            b.addEventListener('keydown', function(ev) {
                if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); pick(); }
            });
        });
        if (legendBox) {
            legendBox.innerHTML =
                '<span class="vp-swatch" style="background:'
                    + cssVar('--vp-high', '#b45309') + '"></span> über dem Schnitt ' +
                '<span class="vp-swatch" style="background:'
                    + cssVar('--vp-low', '#0e7490') + '"></span> unter dem Schnitt' +
                '<span class="vp-swatch" style="background:'
                    + cssVar('--chart-text', '#8494a7')
                    + ';opacity:.45"></span> ohne Verbrauchsdaten' +
                '<span class="ms-3">' + list.length + ' Fahrten, ' + thousand(totalKm) + ' km, ' +
                thousand(totalKwh) + ' kWh</span>';
        }
        if (selected >= off && selected < off + list.length) {
            detail(selected);
        } else {
            // Auswahl liegt ausserhalb des Zeitraums (oder wurde aufgehoben)
            selected = -1;
            if (detailBox) detailBox.innerHTML =
                '<div class="card-body text-body-secondary small mb-0">'
                + 'Balken klicken für Details.</div>';
        }
    }

    if (rangeBox) {
        Array.prototype.forEach.call(rangeBox.querySelectorAll('button'), function(b) {
            b.addEventListener('click', function() {
                Array.prototype.forEach.call(rangeBox.querySelectorAll('button'),
                    function(o) { o.classList.remove('active'); });
                b.classList.add('active');
                curDays = parseInt(b.getAttribute('data-days'), 10);
                renderChart(curDays);
            });
        });
    }
    // ------------------------------------------------------------------
    // 2) Fahrkalender
    // ------------------------------------------------------------------
    function renderCal() {
    var calBox = document.getElementById('cal-chart');
    var calKpi = document.getElementById('cal-kpi');
    var wdBox = document.getElementById('cal-weekday');
    if (!calBox || !trips.length) return;

    var first = trips[0].date;
    var last = trips[trips.length - 1].date;
    var spanDays = Math.max(1, Math.round((last - first) / 86400000) + 1);
    var totalKmAll = 0;
    trips.forEach(function(t) { totalKmAll += t.km; });

    var byDay = {};
    trips.forEach(function(t) {
        var k = t.date.getFullYear() + '-' + t.date.getMonth() + '-' + t.date.getDate();
        byDay[k] = (byDay[k] || 0) + t.km;
    });
    if (calKpi) {
        var longest = 0, longestKey = '';
        for (var k2 in byDay) if (byDay[k2] > longest) { longest = byDay[k2]; longestKey = k2; }
        var lp = longestKey.split('-');
        var longestDate = WDAY[new Date(+lp[0], +lp[1], +lp[2]).getDay()] + ' ' +
            ('0' + lp[2]).slice(-2) + '.' + ('0' + lp[1]).slice(-2) + '.';
        // KPI-Zeile mit Symbolen (Auftrag 29.12.: "gerne mit Symbolen
        // arbeiten")
        calKpi.innerHTML =
            '<div class="col-6 col-md-3"><div class="text-body-secondary small">' +
            '<i class="bi bi-road me-1"></i>' + thousand(totalKmAll) + ' km</div>' +
            '<div class="small text-body-secondary">seit ' + dmy(trips[0].start) + '</div></div>' +
            '<div class="col-6 col-md-3"><div class="text-body-secondary small">' +
            '<i class="bi bi-calendar-day me-1"></i>' + fmt(totalKmAll / spanDays, 0) + ' km</div>' +
            '<div class="small text-body-secondary">im Schnitt pro Kalendertag</div></div>' +
            '<div class="col-6 col-md-3"><div class="text-body-secondary small">' +
            '<i class="bi bi-graph-up-arrow me-1"></i>≈ ' + thousand(totalKmAll / spanDays * 365) + ' km</div>' +
            '<div class="small text-body-secondary">hochgerechnet auf ein Jahr</div></div>' +
            '<div class="col-6 col-md-3"><div class="text-body-secondary small">' +
            '<i class="bi bi-trophy me-1"></i>' + fmt(longest, 0) + ' km</div>' +
            '<div class="small text-body-secondary">längster Tag, ' + longestDate + '</div></div>';
    }

    // Heatmap: Zeilen = Wochentage (Mo..So), Spalten = Kalenderwochen
    var monday0 = new Date(first);
    monday0.setDate(monday0.getDate() - ((monday0.getDay() + 6) % 7));
    var weeks = Math.ceil((last - monday0) / (7 * 86400000)) + 1;
    var cell = Math.max(8, Math.min(16, Math.floor(880 / Math.max(weeks, 1))));
    var gapc = Math.max(2, Math.round(cell * 0.25));
    var padLc = 30, padTc = 22;
    var Wc = padLc + weeks * (cell + gapc);
    var Hc = padTc + 7 * (cell + gapc) + 24;
    // width/height-Attribute = natuerliche Groesse: ohne die skalierte das
    // viewBox-only-SVG per CSS width:100%+height:auto nach Aspect-Ratio und
    // wurde bei wenigen Wochen RIESIG (Auftrag 29.12.)
    var svgc = svgEl('svg', { width: Wc, height: Hc, viewBox: '0 0 ' + Wc + ' ' + Hc,
        role: 'img', 'aria-label': 'Kilometer pro Tag als Kalender-Heatmap' }, calBox);
    // Stufen aus EINER themenfaehigen Basisfarbe (--cal-base) mit
    // Alpha-Rampe statt referenz-starrer Hexliste (Auftrag 29.12.)
    var TIERS = [0.14, 0.32, 0.52, 0.76, 1].map(function(a) {
        return alpha(cssVar('--cal-base', '#22d3ee'), a);
    });
    function tier(km) {
        if (km <= 0) return 0;
        if (km <= 75) return 1;
        if (km <= 150) return 2;
        if (km <= 300) return 3;
        return 4;
    }
    // Monatslabels
    var lastMonth = -1;
    for (var w = 0; w < weeks; w++) {
        var wd = new Date(monday0.getTime() + w * 7 * 86400000);
        if (wd.getMonth() !== lastMonth) {
            var mt = svgEl('text', { x: padLc + w * (cell + gapc), y: 12,
                fill: cssVar('--chart-text', '#8494a7'), 'font-size': 11 }, svgc);
            mt.textContent = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun',
                'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'][wd.getMonth()];
            lastMonth = wd.getMonth();
        }
    }
    var rowLabels = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
    for (var r = 0; r < 7; r++) {
        var rl = svgEl('text', { x: 0, y: padTc + r * (cell + gapc) + cell - 3,
            fill: cssVar('--chart-text', '#8494a7'), 'font-size': 11 }, svgc);
        rl.textContent = rowLabels[r];
        for (var w2 = 0; w2 < weeks; w2++) {
            var cd = new Date(monday0.getTime() + (w2 * 7 + r) * 86400000);
            var key3 = cd.getFullYear() + '-' + cd.getMonth() + '-' + cd.getDate();
            var kmv = byDay[key3] || 0;
            var c = svgEl('rect', {
                x: padLc + w2 * (cell + gapc), y: padTc + r * (cell + gapc),
                width: cell, height: cell, rx: 3, fill: TIERS[tier(kmv)]
            }, svgc);
            if (kmv > 0) {
                var ti2 = svgEl('title', {}, c);
                ti2.textContent = dmy(cd.toISOString()) + ' ' + fmt(kmv, 0) + ' km';
            }
        }
    }
    if (wdBox) {
        var sumWd = [0, 0, 0, 0, 0, 0, 0], cntWd = [0, 0, 0, 0, 0, 0, 0];
        trips.forEach(function(t) {
            var g = (t.date.getDay() + 6) % 7;
            sumWd[g] += t.km; cntWd[g] += 1;
        });
        var avgWd = sumWd.map(function(s, i) { return cntWd[i] ? s / cntWd[i] : 0; });
        var maxWd = Math.max.apply(null, avgWd.concat([1]));
        var html = '';
        for (var r2 = 0; r2 < 7; r2++) {
            html += '<div class="d-flex align-items-center gap-2 mb-1">' +
                '<span class="small text-body-secondary" style="width:1.6em">' + rowLabels[r2] + '</span>' +
                '<div class="flex-grow-1"><div class="cal-bar" style="width:' +
                (avgWd[r2] / maxWd * 100).toFixed(1) + '%"></div></div>' +
                '<span class="small" style="width:5.5em;text-align:right"><b>' +
                fmt(avgWd[r2], 0) + '</b> km</span></div>';
        }
        wdBox.innerHTML = html;
    }
    var calLegend = document.getElementById('cal-legend');
    if (calLegend) {
        calLegend.innerHTML = '<span class="vp-swatch" style="background:' + TIERS[0] + '"></span>wenig' +
            TIERS.slice(1).map(function(c) {
                return '<span class="vp-swatch" style="background:' + c + '"></span>';
            }).join('') + 'viel' +
            '<span class="ms-3">Stufen: 0, bis 75, bis 150, bis 300, über 300 km</span>';
    }
    }

    if (trips.length) { renderChart(curDays); renderCal(); }
    window.addEventListener('themechange', function() {
        if (!trips.length) return;
        renderChart(curDays);
        renderCal();
    });

    // ------------------------------------------------------------------
    // 3) Fahrt-Map (Auftrag 28.12. Nachstieg): Leaflet 1.9.4 lokal +
    // OSM-Tiles (CSP: img-src tile.openstreetmap.org). Track pro Fahrt
    // aus t.points ([ts, lat, lon]); Start gruen, Ende rot. Die Karte
    // bleibt versteckt, solange keine Fahrt GPS-Punkte hat.
    // ------------------------------------------------------------------
    var mapCard = document.getElementById('map-card');
    var mapSel = document.getElementById('map-trip');
    var mapNoGps = document.getElementById('map-nogps');
    if (mapCard && mapSel && typeof L !== 'undefined') {
        var idxs = [];
        trips.forEach(function(t, i) { if (t.points) idxs.push(i); });
        if (idxs.length) {
            mapCard.style.display = '';
            var mapEl = document.getElementById('trip-map');
            var provider = mapEl.dataset.provider || 'osm';
            var gkey = mapEl.dataset.gkey || '';
            var mapHint = document.getElementById('map-hint');
            if (provider === 'google' && !gkey) {
                // Ohne Key geht Google rechtlich nicht -> OSM + Hinweis
                provider = 'osm';
                if (mapHint) mapHint.innerHTML =
                    'Google gewaehlt, aber kein API-Key hinterlegt — es laeuft '
                    + 'OpenStreetMap. Key unter Einstellungen &rarr; Fahrt-Karte.';
            }
            var map = null, layer = null;
            var gmap = null, gpoly = null, gmarks = [];
            function ensureGoogleMaps() {
                return new Promise(function(resolve, reject) {
                    if (window.google && window.google.maps) { resolve(); return; }
                    window.__ovGMapsReady = function() { resolve(); };
                    var s = document.createElement('script');
                    s.src = 'https://maps.googleapis.com/maps/api/js?key='
                        + encodeURIComponent(gkey)
                        + '&callback=__ovGMapsReady&loading=async';
                    s.onerror = function() { reject(new Error('maps-script')); };
                    document.head.appendChild(s);
                });
            }
            function drawLeaflet(ll) {
                if (!map) {
                    map = L.map('trip-map', { scrollWheelZoom: false });
                    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
                        maxZoom: 18,
                        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" '
                            + 'rel="noopener">OpenStreetMap</a>-Mitwirkende'
                    }).addTo(map);
                }
                if (layer) map.removeLayer(layer);
                layer = L.layerGroup([
                    L.polyline(ll, { color: '#0ea5e9', weight: 4, opacity: 0.85 }),
                    L.circleMarker(ll[0], { radius: 7, color: '#10b981',
                        fillColor: '#10b981', fillOpacity: 1 }),
                    L.circleMarker(ll[ll.length - 1], { radius: 7, color: '#ef4444',
                        fillColor: '#ef4444', fillOpacity: 1 })
                ]).addTo(map);
                map.fitBounds(L.latLngBounds(ll), { padding: [24, 24] });
            }
            // Google ueber die Maps JavaScript API (rechtlich sauber, Key
            // aus den Einstellungen; Auftrag 29.12.)
            function drawGoogle(ll) {
                ensureGoogleMaps().then(function() {
                    var path = ll.map(function(p) {
                        return { lat: p[0], lng: p[1] };
                    });
                    if (!gmap) {
                        gmap = new google.maps.Map(mapEl, {
                            mapTypeControl: false, streetViewControl: false,
                            fullscreenControl: false, gestureHandling: 'none',
                            scrollwheel: false
                        });
                    }
                    if (gpoly) gpoly.setMap(null);
                    gmarks.forEach(function(m) { m.setMap(null); });
                    gmarks = [];
                    gpoly = new google.maps.Polyline({
                        path: path, strokeColor: '#0ea5e9', strokeWeight: 4,
                        strokeOpacity: 0.85, map: gmap
                    });
                    // Marker als eigener Overlay (google.maps.OverlayView):
                    // keine Deprecation-Warnung wie google.maps.Marker und
                    // keine Cloud-Map-ID wie AdvancedMarkerElement (die vom
                    // Demo-Key nicht available ist) — Auftrag 29.12. Fallback
                    // auf Marker, falls der Overlay wirft.
                    function OverlayMarker(pos, color) {
                        this.pos = pos;
                        this.color = color;
                        this.setMap(gmap);
                    }
                    OverlayMarker.prototype = new google.maps.OverlayView();
                    OverlayMarker.prototype.onAdd = function() {
                        var div = document.createElement('div');
                        div.style.cssText = 'position: absolute; width: 14px;'
                            + ' height: 14px; border-radius: 50%;'
                            + ' background: ' + this.color + ';'
                            + ' border: 1px solid ' + this.color + ';'
                            + ' margin: -7px 0 0 -7px; pointer-events: none;'
                            // Neon-Bloom der Marker (Auftrag 29.12.)
                            + (document.documentElement
                                .getAttribute('data-ui-theme') === 'neon'
                                ? ' box-shadow: 0 0 10px ' + this.color + ';'
                                : '');
                        this.div = div;
                        var panes = this.getPanes();
                        if (panes && panes.markerLayer) {
                            panes.markerLayer.appendChild(div);
                        }
                    };
                    OverlayMarker.prototype.draw = function() {
                        if (!this.div || !this.getProjection()) return;
                        var p = this.getProjection()
                            .fromLatLngToDivPixel(this.pos);
                        if (!p) return;
                        this.div.style.left = p.x + 'px';
                        this.div.style.top = p.y + 'px';
                    };
                    OverlayMarker.prototype.onRemove = function() {
                        if (this.div && this.div.parentNode) {
                            this.div.parentNode.removeChild(this.div);
                        }
                        this.div = null;
                    };
                    function marker(pos, color) {
                        try {
                            return new OverlayMarker(pos, color);
                        } catch (err) {
                            return new google.maps.Marker({
                                position: pos, map: gmap,
                                icon: {
                                    path: google.maps.SymbolPath.CIRCLE,
                                    scale: 7, fillColor: color,
                                    fillOpacity: 1, strokeColor: color,
                                    strokeWeight: 1
                                }
                            });
                        }
                    }
                    gmarks.push(marker(path[0], '#10b981'));
                    gmarks.push(marker(path[path.length - 1], '#ef4444'));
                    var b = new google.maps.LatLngBounds();
                    path.forEach(function(p) { b.extend(p); });
                    gmap.fitBounds(b);
                }).catch(function() {
                    if (mapHint) mapHint.innerHTML =
                        'Google Maps nicht ladbar (Key?) — OpenStreetMap als Ersatz.';
                    provider = 'osm';
                    drawLeaflet(ll);
                });
            }
            function draw(i) {
                var t = trips[i];
                if (!t || !t.points) {
                    if (mapNoGps) mapNoGps.style.display = 'block';
                    return;
                }
                if (mapNoGps) mapNoGps.style.display = 'none';
                var ll = t.points.map(function(p) { return [p[1], p[2]]; });
                if (provider === 'google') drawGoogle(ll);
                else drawLeaflet(ll);
            }
            var optsHtml = '<option value="">— ohne Track —</option>';
            idxs.slice().reverse().forEach(function(i) {
                optsHtml += '<option value="' + i + '">' + dmy(trips[i].start) +
                    ' · ' + fmt(trips[i].km, 1) + ' km</option>';
            });
            mapSel.innerHTML = optsHtml;
            mapSel.addEventListener('change', function() {
                draw(parseInt(mapSel.value, 10));
            });
            // Zeilen-Klick in der Fahrt-Liste waehlt die Fahrt aus
            Array.prototype.forEach.call(
                document.querySelectorAll('tr.trip-row[data-start]'), function(tr) {
                    tr.addEventListener('click', function() {
                        var st = tr.getAttribute('data-start');
                        for (var i = 0; i < trips.length; i++) {
                            if (trips[i].start === st) {
                                mapSel.value = String(i);
                                draw(i);
                                mapCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                                break;
                            }
                        }
                    });
                });
            // Neueste Track-Fahrt vorbelegen
            mapSel.value = String(idxs[0]);
            draw(idxs[0]);
        }
    }

    // ------------------------------------------------------------------
    // 4) Start/Ziel-Adressen in der Fahrt-Liste (Auftrag 29.12.):
    // lazy pro Zeile (IntersectionObserver, rootMargin 200px); der
    // Server-Endpunkt /api/geocode geocodiert via OSM-Nominatim mit
    // Cache + 1-Req/s-Throttle — keine Bulk-Last beim Seitenaufruf
    // ------------------------------------------------------------------
    (function geocodeRows() {
        var rows = document.querySelectorAll('tr.trip-row[data-start]');
        if (!rows.length || !('IntersectionObserver' in window)) return;
        var byStart = {};
        trips.forEach(function(t) { byStart[t.start] = t; });
        function coordsOf(t, which) {
            if (!t || !t.points || !t.points.length) return null;
            var p = which === 'start' ? t.points[0]
                : t.points[t.points.length - 1];
            return p ? { lat: p[1], lon: p[2] } : null;
        }
        var mem = {};
        function fill(cell, t, which) {
            // Server-gelieferte Adresse (Cache-Treffer, Auftr. 29.12.):
            // nicht noch einmal fetchen — Kontingent bei Nominatim sparen
            var txt = (cell.textContent || '').trim();
            if (txt && txt !== '—') return;
            var c = coordsOf(t, which);
            if (!c) { cell.textContent = '—'; return; }
            var ck = which + ':' + c.lat + ',' + c.lon;
            if (mem[ck]) { cell.textContent = mem[ck]; return; }
            fetch('/api/geocode?lat=' + c.lat + '&lon=' + c.lon)
                .then(function(r) { return r.json(); })
                .then(function(j) {
                    var a = j.address || '—';
                    mem[ck] = a;
                    cell.textContent = a;
                })
                .catch(function() { cell.textContent = '—'; });
        }
        var io = new IntersectionObserver(function(entries) {
            entries.forEach(function(en) {
                if (!en.isIntersecting) return;
                io.unobserve(en.target);
                var t = byStart[en.target.getAttribute('data-start')];
                Array.prototype.forEach.call(
                    en.target.querySelectorAll('.addr'),
                    function(cell) {
                        fill(cell, t, cell.getAttribute('data-addr'));
                    });
            });
        }, { rootMargin: '200px' });
        Array.prototype.forEach.call(rows, function(tr) { io.observe(tr); });
    })();
})();