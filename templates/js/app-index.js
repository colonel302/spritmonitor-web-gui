        // Stift-Button am Fahrzeugfoto: direktes Austauschen per Dateidialog
        // (Auftrag 25.12.); laeuft auch ohne Sessions. Ohne JS greift der
        // Link auf /settings#foto.
        (function () {
            const btn = document.getElementById('vehiclePhotoEdit');
            const input = document.getElementById('vehiclePhotoInput');
            if (!btn || !input) return;
            btn.addEventListener('click', (ev) => {
                ev.preventDefault();
                input.click();
            });
            input.addEventListener('change', async () => {
                const f = input.files && input.files[0];
                if (!f) return;
                // Fruehe, sichtbare Pruefung (Auftrag 27.12.): Handy-Fotos
                // sind haeufig HEIC und wurden bisher vom Server still
                // abgelehnt (Flash-Meldung erst nach Redirect leicht
                // uebersehen) -> User dachte, das Bild sei uebernommen.
                if (!/\.(jpe?g|png|webp)$/i.test(f.name || '')) {
                    alert('Bitte JPG, PNG oder WebP waehlen. Geraetefotos vom Handy sind oft HEIC — bitte vor dem Upload nach JPG konvertieren.');
                    input.value = '';
                    return;
                }
                if (f.size > 8 * 1024 * 1024) {
                    alert('Datei ist zu gross (max. 8 MB).');
                    input.value = '';
                    return;
                }
                const csrf = (document.querySelector('meta[name="csrf-token"]') || {}).content || '';
                const fd = new FormData();
                fd.append('photo', f);
                fd.append('_csrf', csrf);
                try {
                    const r = await fetch('{{ url_for("settings_photo") }}', {
                        method: 'POST',
                        body: fd,
                        headers: { 'X-CSRF-Token': csrf },
                    });
                    if (r.ok || r.redirected) {
                        location.reload();
                    } else {
                        location.href = '{{ url_for("settings_page") }}#foto';
                    }
                } catch (e) {
                    location.href = '{{ url_for("settings_page") }}#foto';
                }
            });
        })();

        // Charts (Chart.js) — nur wenn Sessions vorhanden
        {% if sessions %}

        // kWh pro Session (letzte 14, aelteste zuerst) — enthaelt zusaetzlich
        // Dauer/Leistung fuer den Scatter-Chart "Ladeleistung vs. Dauer"
        const recent = [
            {% for s in sessions[-14:] | reverse %}
            {
                start_time: "{{ s.start_time }}",
                kwh: {{ s.kwh if s.kwh is not none else 0 }},
                duration_minutes: {{ s.get('duration_minutes') if s.get('duration_minutes') is not none else 'null' }},
                avg_power_kw: {{ s.get('avg_power_kw') if s.get('avg_power_kw') is not none else 'null' }},
                max_power_kw: {{ s.get('max_power_kw') if s.get('max_power_kw') is not none else 'null' }},
                type: "{{ s.get('charge_type') if s.get('charge_type') else '' }}"
            },
            {% endfor %}
        ];
        // Alle Sessions fuer die Top-5-Karte (Anbieter-/Jahres-Filter)
        const top5Data = [
            {% for s in sessions %}
            {
                ts: "{{ s.start_time }}",
                station: {{ (s.stationname or '')|tojson }},
                kwh: {{ s.kwh or 0 }},
                cost: {{ s.total_cost or 0 }},
                dur: {{ (s.duration_minutes or 0)|round|int }}
            },
            {% endfor %}
        ];

        // Anbieter-Dropdown mit allen vorkommenden Anbiern befuellen
        (function () {
            const sel = document.getElementById('topProviderFilter');
            if (!sel) return;
            const stations = [...new Set(top5Data.map(s => s.station).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'));
            stations.forEach(name => {
                const opt = document.createElement('option');
                opt.value = name.toLowerCase();
                opt.textContent = name;
                sel.appendChild(opt);
            });
        })();

        // Top 5 Anbieter nach Anzahl Ladungen (nach Jahr gefiltert)
        function renderTop5() {
            const prov = document.getElementById('topProviderFilter').value;
            const year = document.getElementById('topYearFilter').value;
            const filtered = top5Data.filter(s =>
                (prov === 'all' || (s.station || '').toLowerCase() === prov) &&
                (year === 'all' || new Date(s.ts).getFullYear() === parseInt(year, 10)));
            // pro Anbieter gruppieren und zaehlen
            const groups = new Map();
            filtered.forEach(s => {
                const key = (s.station || '').toLowerCase() || '–';
                if (!groups.has(key)) groups.set(key, { name: s.station || '–', count: 0, kwh: 0, cost: 0 });
                const g = groups.get(key);
                g.count += 1;
                g.kwh += s.kwh;
                g.cost += s.cost;
            });
            let rows = [...groups.values()].sort((a, b) => b.count - a.count).slice(0, 5);
            const body = document.getElementById('top5Body');
            if (!body) return;
            if (!rows.length) {
                body.innerHTML = '<tr><td colspan="4" class="text-body-secondary">Keine Ladungen fuer diese Auswahl</td></tr>';
                return;
            }
            body.innerHTML = rows.map(g => {
                const price = g.cost ? g.cost.toFixed(2).replace('.', ',') + ' €' : '–';
                return '<tr><td>' + g.name + '</td>' +
                       '<td class="text-end">' + g.count + '</td>' +
                       '<td class="text-end">' + g.kwh.toFixed(1).replace('.', ',') + '</td>' +
                       '<td class="text-end">' + price + '</td></tr>';
            }).join('');
        }
        renderTop5();

        const labels = recent.map(s => {
            const d = new Date(s.start_time);
            return d.toLocaleDateString('de-DE', {day: '2-digit', month: '2-digit'});
        });
        const kwhData = recent.map(s => s.kwh);
        // Durchschnitt ueber ALLE Sessions (wie KPI "Ø kWh / Session")
        const kwhAvg = {% if total_sessions > 0 %}{{ (total_kwh / total_sessions) | round(2) }}{% else %}0{% endif %};

        // --- Eine exakte Palette (Auftrag 25.12.): vier Farben mit
        // identischen Tokens fuer ALLE Charts und ALLE Themes — keine
        // Hue-Drifts zwischen Charts. Verlauf: hell -> basis -> dunkel.
        const PAL = {
            green:  { base: '#10b981', light: '#6ee7b7', dark: '#047857' },
            blue:   { base: '#0ea5e9', light: '#7dd3fc', dark: '#0369a1' },
            purple: { base: '#6366f1', light: '#a5b4fc', dark: '#4338ca' },
            orange: { base: '#f97316', light: '#fdba74', dark: '#c2410c' }
        };
        function parseColor(c) {
            if (!c || typeof c !== 'string') return null;
            if (c.startsWith('#')) {
                let h = c.slice(1);
                if (h.length === 3) h = h.split('').map(x => x + x).join('');
                const n = parseInt(h, 16);
                return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
            }
            const m = c.match(/rgba?\(([^)]+)\)/);
            if (m) {
                const q = m[1].split(',').map(parseFloat);
                return [q[0], q[1], q[2], q.length > 3 ? q[3] : 1];
            }
            return null;
        }
        // mischt eine Farbe Richtung Weiss (fuer Hover: Flaechen werden greller)
        function brighten(c, f) {
            const p = parseColor(c);
            if (!p) return c;
            const k = f == null ? .35 : f;
            const mix = (v) => Math.round(v + (255 - v) * k);
            return `rgb(${mix(p[0])}, ${mix(p[1])}, ${mix(p[2])})`;
        }
        function haloFor(c, alpha) {
            const p = parseColor(c);
            const rgb = p ? `${p[0] | 0}, ${p[1] | 0}, ${p[2] | 0}` : '129, 140, 248';
            return `rgba(${rgb}, ${alpha == null ? .55 : alpha})`;
        }
        // neonBase traegt jetzt einen Palette-Key ('green'/'blue'/'purple'/'orange')
        function baseOf(ds, ctx) {
            let b = ds && ds.neonBase;
            if (Array.isArray(b)) b = b[ctx ? ctx.dataIndex : 0];
            return PAL[b] ? b : 'purple';
        }
        // Balken: flache Paletten-Farbe (keine Verlaeufe/Schattenkanten)
        function barGradient(ctx) {
            return PAL[baseOf(ctx.dataset, ctx)].base;
        }
        // Punkte: flache Paletten-Farbe
        function pointGradient(ctx) {
            return PAL[baseOf(ctx.dataset, ctx)].base;
        }
        // Donut-Arcs: flache Paletten-Farbe
        function ringGradient(ctx, pal) {
            return pal.base;
        }

        // Neon-Text-Effekt pro Diagramm-Element (Ref: CodePen qEaXVPo,
        // Barmajli — dreifaches drop-shadow-Rezept), NUR im Neon-Theme,
        // in der Farbe des jeweiligen Elements; Achsen/Legende bleiben sauber
        const neonHaloPlugin = {
            id: 'neonHalo',
            afterDatasetsDraw(chart) {
                if (document.documentElement.getAttribute('data-ui-theme') !== 'neon') return;
                const ctx = chart.ctx;
                // Basis-Rezept abgeglichen an die SVG-Referenz des
                // Auftraggebers (donut_glow.py): zwei Blur-Ebenen
                // (stdDeviation 8 @ .85 + 3 @ .65); Canvas-shadowBlur ≈
                // 2×stdDeviation, Donut-Radius ~98px → 16/6 statt der
                // bisherigen 6/20: der breite 20px-Schleier ließ die
                // Naht-Luecke ertrinken, die Referenz zeigt einen klaren
                // dunklen Kanal mit engem Halo. + Hover-Rezept (Neon-Text-
                // Hover aus dem Pen: Glow wird auf dem aktiven Element staerker)
                const BASE = [[16, .85], [6, .65]];
                const HOVER = [[10, 1], [28, .7], [48, .35]];
                const paint = (el, ds, i, layers) => {
                    const pal = PAL[baseOf(ds, { dataIndex: i })];
                    if (!pal || typeof el.draw !== 'function') return;
                    for (const [blur, a] of layers) {
                        ctx.save();
                        ctx.shadowBlur = blur;
                        ctx.shadowColor = haloFor(pal.base, a);
                        el.draw(ctx);
                        ctx.restore();
                    }
                };
                chart.data.datasets.forEach((ds, di) => {
                    const meta = chart.getDatasetMeta(di);
                    if (meta.hidden || !meta.data) return;
                    meta.data.forEach((el, i) => paint(el, ds, i, BASE));
                });
                const actives = chart.getActiveElements ? chart.getActiveElements() : [];
                actives.forEach((a) => {
                    const ds = chart.data.datasets[a.datasetIndex];
                    const meta = chart.getDatasetMeta(a.datasetIndex);
                    if (ds && meta && meta.data[a.index]) paint(meta.data[a.index], ds, a.index, HOVER);
                });
            }
        };
        Chart.register(neonHaloPlugin);

        // Donut-Naht-Schalter (Auftrag 28.12., Nachzug 26.12.24): spacing und
        // borderRadius werden pro Update auf die sichtbare Bogenzahl gesetzt.
        // >=2 Boegen: spacing 5 + radius 4 (Anfangs-Mechanismus, sichtbare
        // Luecken). Genau 1 Bogen: spacing 0 + radius 0 — der Vollkreis-Bogen
        // bekommt KEIN spacing-Inset (sonst Kerbe bei 12 Uhr, live gesehen am
        // 28.12. auf 26.12.23) und keine Rundungsuebergaenge (sonst die alte
        // "kaum vorhandene" Kerbe); Ergebnis: vollstaendig geschlossener Ring.
        // beforeUpdate laeuft einmal pro update(), nicht pro draw() — keine
        // Redraw-Drift-Klasse (26.12.21/22).
        const donutSpacingTogglePlugin = {
            id: 'donutSpacingToggle',
            beforeUpdate(chart) {
                if (chart.config.type !== 'doughnut') return;
                (chart.data.datasets || []).forEach((ds) => {
                    const visible = (ds.data || []).filter(v => Number(v) > 0).length;
                    ds.spacing = visible > 1 ? 5 : 0;
                    ds.borderRadius = visible > 1 ? 4 : 0;
                });
            }
        };
        Chart.register(donutSpacingTogglePlugin);

        // Custom-Arc-Renderer (Auftrag 28.12., Entscheidung Auftraggeber nach
        // Messung): Chart.js verkuertkeilt Boegen fuer `spacing` per Winkel-
        // Inset — die Naht-Luecke wird dadurch radial keilfoermig (Breite ∝
        // Radius) und rastert je Engine/Zoom unterschiedlich (ungleiche
        // Schaete). Dieser Patch ersetzt ArcElement.draw durch parallele
        // Kanten: die Luecke ist auf jeder Hoehne exakt `spacing` px breit
        // (parallel versetzte Kantenlines), an jeder Naht identisch aufgebaut,
        // mit runden Enden (borderRadius) als Tangent-Fillets. Ein Vollkreis-
        // Bogen (1 Bogen) wird zum geschlossenen Ring ohne Naht. offset/
        // fillStyle/Animation bleiben Chart.js-Element-Eigenschaften; der
        // Neon-Halo ruft el.draw selbst auf, folgt der neuen Silhouette.
        (function patchArcDraw() {
            const norm = (d) => { while (d <= -Math.PI) d += 2 * Math.PI; while (d > Math.PI) d -= 2 * Math.PI; return d; };
            const norm2 = (d) => { while (d < 0) d += 2 * Math.PI; while (d >= 2 * Math.PI) d -= 2 * Math.PI; return d; };
            const ang = (p, c) => Math.atan2(p.y - c.y, p.x - c.x);
            const unit = (v) => { const m = Math.hypot(v.x, v.y) || 1; return { x: v.x / m, y: v.y / m }; };
            const arcShort = (ctx, C, r, P1, P2) => {
                const a1 = ang(P1, C); const d = norm(ang(P2, C) - a1);
                ctx.arc(C.x, C.y, r, a1, a1 + d, d < 0);
            };
            Chart.elements.ArcElement.prototype.draw = function (ctx) {
                const o = this.options || {};
                const off = (o.offset || 0) / 4;
                const mid = (this.startAngle + this.endAngle) / 2;
                const r0 = this.innerRadius, r1 = this.outerRadius;
                const circ = this.circumference != null ? this.circumference : (this.endAngle - this.startAngle);
                ctx.save();
                if (off) ctx.translate(Math.cos(mid) * off, Math.sin(mid) * off);
                ctx.fillStyle = o.backgroundColor || '#000';
                if (circ >= 2 * Math.PI - 1e-6) {
                    ctx.beginPath();
                    ctx.arc(this.x, this.y, r1, 0, 2 * Math.PI);
                    ctx.arc(this.x, this.y, r0, 0, 2 * Math.PI, true);
                    ctx.fill();
                    ctx.restore();
                    return;
                }
                const s0 = this.startAngle, s1 = this.endAngle;
                const c = { x: this.x, y: this.y };
                const u0 = { x: Math.cos(s0), y: Math.sin(s0) }, t0 = { x: -u0.y, y: u0.x };
                const u1 = { x: Math.cos(s1), y: Math.sin(s1) }, t1 = { x: -u1.y, y: u1.x };
                let h = (o.spacing || 0) / 2;
                h = Math.max(0, Math.min(h, r0 - 0.5, (r1 - r0) / 2));
                const br = Math.max(0, o.borderRadius || 0);
                const fo = Math.min(br, (r1 - h) / 2, (r1 - r0) / 2);
                const fi = Math.min(br, (r1 - r0) / 2);
                const ro = Math.sqrt(Math.max(r1 * r1 - h * h, 0));
                const ri = Math.sqrt(Math.max(r0 * r0 - h * h, 0));
                const Bo = h + fo, Ao = Math.sqrt(Math.max((r1 - fo) * (r1 - fo) - Bo * Bo, 0));
                const Bi = h + fi, Ai = Math.sqrt(Math.max((r0 + fi) * (r0 + fi) - Bi * Bi, 0));
                const pt = (uu, tt, k) => ({ x: c.x + uu.x * k, y: c.y + uu.y * k });
                const side = (uu, tt, sg, k) => ({ x: c.x + uu.x * k + tt.x * h * sg, y: c.y + uu.y * k + tt.y * h * sg });
                const ctr = (uu, tt, sg, A, B) => ({ x: c.x + uu.x * A + tt.x * B * sg, y: c.y + uu.y * A + tt.y * B * sg });
                const circPt = (C, ring, fr, sg, A, B, uu, tt) => {
                    const v = unit({ x: uu.x * A + tt.x * B * sg, y: uu.y * A + tt.y * B * sg });
                    return { x: c.x + v.x * ring, y: c.y + v.y * ring };
                };
                // Ecken: os/oe aussen, is/ie innen; sg = +1 Startkante, -1 Endkante
                const Cso = ctr(u0, t0, 1, Ao, Bo), Cro = circPt(Cso, r1, fo, 1, Ao, Bo, u0, t0);
                const Ces = ctr(u1, t1, -1, Ao, Bo), Cre = circPt(Ces, r1, fo, -1, Ao, Bo, u1, t1);
                const Csi = ctr(u0, t0, 1, Ai, Bi), Cri = circPt(Csi, r0, fi, 1, Ai, Bi, u0, t0);
                const Cie = ctr(u1, t1, -1, Ai, Bi), Cri2 = circPt(Cie, r0, fi, -1, Ai, Bi, u1, t1);
                const Lso = side(u0, t0, 1, Ao), Loe = side(u1, t1, -1, Ao);
                const Lsi = side(u0, t0, 1, Ai), Lie = side(u1, t1, -1, Ai);
                ctx.beginPath();
                ctx.moveTo(Cri.x, Cri.y);
                arcShort(ctx, Csi, fi, Cri, Lsi);
                ctx.lineTo(Lso.x, Lso.y);
                arcShort(ctx, Cso, fo, Lso, Cro);
                const aO1 = ang(Cro, c), dO = norm2(ang(Cre, c) - aO1);
                ctx.arc(c.x, c.y, r1, aO1, aO1 + dO, false);
                arcShort(ctx, Ces, fo, Cre, Loe);
                ctx.lineTo(Lie.x, Lie.y);
                arcShort(ctx, Cie, fi, Lie, Cri2);
                const aI1 = ang(Cri2, c), dI = norm2(ang(Cri, c) - aI1);
                ctx.arc(c.x, c.y, r0, aI1, aI1 + dI, true);
                ctx.closePath();
                ctx.fill();
                ctx.restore();
            };
        })();

        window.kwhChart = new Chart(document.getElementById('kwhChart'), {
            type: 'bar',
            data: {
                labels: labels,
                datasets: [{
                    label: 'kWh',
                    data: kwhData,
                    neonBase: 'purple',
                    backgroundColor: barGradient,
                    hoverBackgroundColor: (ctx) => brighten(PAL[baseOf(ctx.dataset, ctx)].base),
                    borderRadius: 6,
                    maxBarThickness: 40
                }, {
                    type: 'line',
                    label: 'Ø kWh',
                    data: kwhData.map(() => kwhAvg),
                    neonBase: 'green',
                    borderColor: PAL.green.base,
                    borderWidth: 2,
                    borderDash: [6, 4],
                    pointRadius: 0,
                    fill: false
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                    x: { grid: { color: gridColor() }, ticks: { color: textColor() } },
                    y: { grid: { color: gridColor() }, ticks: { color: textColor() }, beginAtZero: true }
                }
            }
        });

        // Ladedauer pro Session (letzte 14, aelteste zuerst) — filterbar
        // nach Ladetyp uebers Dropdown; Balken farblich nach Typ:
        // gruen = AC, orange = DC (Farbschema wie ueberall in der GUI)
        const durSessions = [
            {% for s in sessions[-14:] | reverse %}
            {
                dur: {{ s.duration_minutes if s.duration_minutes is not none else 0 }},
                type: "{{ s.charge_type if s.charge_type is defined and s.charge_type else '' }}",
                ts: "{{ s.start_time }}"
            },
            {% endfor %}
        ];
        function fmtDur(min) {
            const h = Math.floor(min / 60);
            const m = Math.round(min % 60);
            return h > 0 ? `${h} h ${m} min` : `${m} min`;
        }
        window.durChart = new Chart(document.getElementById('durChart'), {
            type: 'bar',
            data: {
                labels: [],
                datasets: [{
                    label: 'Dauer',
                    data: [],
                    neonBase: 'green',
                    backgroundColor: barGradient,
                    hoverBackgroundColor: (ctx) => brighten(PAL[baseOf(ctx.dataset, ctx)].base),
                    borderRadius: 6,
                    maxBarThickness: 40
                }, {
                    type: 'line',
                    label: 'Ø Dauer',
                    data: [],
                    neonBase: 'green',
                    borderColor: PAL.green.base,
                    borderWidth: 2,
                    borderDash: [6, 4],
                    pointRadius: 0,
                    fill: false
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            label: (ctx) =>
                                ctx.datasetIndex === 0
                                    ? `Dauer: ${fmtDur(ctx.parsed.y)}`
                                    : `Ø Dauer: ${fmtDur(ctx.parsed.y)}`
                        }
                    }
                },
                scales: {
                    x: { grid: { color: gridColor() }, ticks: { color: textColor() } },
                    y: {
                        grid: { color: gridColor() },
                        ticks: { color: textColor(), callback: (v) => fmtDur(v) },
                        beginAtZero: true
                    }
                }
            }
        });
        function updateDurChart() {
            const type = document.getElementById('durTypeFilter').value;
            const visible = (type === 'all')
                ? durSessions
                : durSessions.filter(s => s.type === type);
            const durData = visible.map(s => s.dur);
            const avg = durData.length
                ? durData.reduce((a, b) => a + b, 0) / durData.length
                : 0;
            window.durChart.data.labels = visible.map(s => {
                const d = new Date(s.ts);
                return isNaN(d)
                    ? s.ts
                    : d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
            });
            window.durChart.data.datasets[0].data = durData;
            // Balken nach Ladetyp faerben: gruen = AC, orange = DC
            window.durChart.data.datasets[0].neonBase = visible.map(s =>
                s.type === 'dc' ? 'orange' : 'green');
            window.durChart.data.datasets[1].data = durData.map(() => avg);
            window.durChart.update();
        }
        updateDurChart();

        // Ladeleistung vs. Dauer (Scatter, letzte 14) — Leistung
        // bevorzugt avg_power_kw, sonst max_power_kw, sonst aus kWh/Dauer;
        // Punkte nach Ladetyp gefaerbt (gruen = AC, orange = DC)
        const scatterData = recent
            .filter(s => s.duration_minutes)
            .map(s => {
                let p = s.avg_power_kw || s.max_power_kw || 0;
                if (!p && s.kwh) p = s.kwh / (s.duration_minutes / 60);
                return { x: s.duration_minutes, y: Math.round(p * 10) / 10, d: s.start_time, type: s.type };
            })
            .filter(p => p.y > 0);
        window.powerChart = new Chart(document.getElementById('powerChart'), {
            type: 'scatter',
            data: {
                datasets: [{
                    label: 'Ladevorgaenge',
                    data: scatterData,
                    neonBase: scatterData.map(p =>
                        p.type === 'dc' ? 'orange' : 'green'),
                    backgroundColor: pointGradient,
                    hoverBackgroundColor: (ctx) => brighten(PAL[baseOf(ctx.dataset, ctx)].base),
                    pointRadius: 6,
                    pointHoverRadius: 8
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => {
                                const p = ctx.raw;
                                const d = new Date(p.d);
                                return `${d.toLocaleDateString('de-DE')}: ${fmtDur(p.x)}, Ø ${p.y.toFixed(1).replace('.', ',')} kW`;
                            }
                        }
                    }
                },
                scales: {
                    x: {
                        grid: { color: gridColor() },
                        ticks: { color: textColor(), callback: (v) => fmtDur(v) },
                        title: { display: true, text: 'Dauer', color: textColor() }
                    },
                    y: {
                        grid: { color: gridColor() },
                        ticks: { color: textColor(), callback: (v) => v + ' kW' },
                        title: { display: true, text: 'Leistung', color: textColor() },
                        beginAtZero: true
                    }
                }
            }
        });

        // Status-Verteilung (Donut) — gleiche Anzeige-Labels werden
        // zusammengefasst (pending + cost_set => "nicht gesendet"), damit die
        // Legende eine Zeile hat und beide Donuts gleich groß bleiben
        const statusCounts = {};
        {% for s in sessions %}statusCounts["{{ s.status }}"] = (statusCounts["{{ s.status }}"] || 0) + 1;{% endfor %}
        const statusLabels = {pending: 'nicht gesendet', cost_set: 'nicht gesendet', uploaded: 'uploaded', missing: 'fehlende Daten', error: 'Fehler'};
        const mergedStatus = {};
        for (const [sk, sv] of Object.entries(statusCounts)) {
            const g = statusLabels[sk] || sk;
            mergedStatus[g] = (mergedStatus[g] || 0) + sv;
        }
        const chartStatusKeys = Object.keys(mergedStatus);
        window.statusChart = new Chart(document.getElementById('statusChart'), {
            type: 'doughnut',
            data: {
                labels: chartStatusKeys,
                datasets: [{
                    data: Object.values(mergedStatus),
                    neonBase: chartStatusKeys.map((_, i) => statusPalKey(i)),
                    backgroundColor: statusGradient,
                    hoverBackgroundColor: (ctx) => brighten(PAL[statusPalKey(ctx.dataIndex)].base),
                    // Nahte via natives Chart.js-'spacing' (Auftrag 28.12.,
                    // Rueckkehr zum Anfangs-Mechanismus): draw-time-Inset pro
                    // Bogenende, radial parallel, Glow unangetastet, nichts
                    // nachgemalt. Gerundete Enden (borderRadius 4) lassen im
                    // Nahtabstand einen sichtbaren Kern uebrig (bei geraden
                    // Enden fuellt der Glow die Luecke zu). Einzelbogen:
                    // Vollkreis-Zweig von Chart.js ignoriert das Inset =>
                    // geschlossener Ring ohne Kerbe (verifiziert).
                    borderWidth: 0,
                    borderColor: 'transparent',
                    borderRadius: 4,
                    spacing: 5,
                    hoverOffset: 8
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                cutout: '65%',
                layout: { padding: { top: 26, left: 26, right: 26, bottom: 6 } },
                plugins: { legend: { position: 'bottom', labels: { color: textColor() } } }
            }
        });

        // Ladeverteilung AC/DC (Donut) — gleiches Farbschema wie ueberall:
        // gruen = AC, orange = DC
        const typeCounts = { ac: 0, dc: 0 };
        {% for s in sessions %}
        {% if s.charge_type in ('ac', 'dc') %}typeCounts["{{ s.charge_type }}"] += 1;{% endif %}
        {% endfor %}

        function donutGradient(ctx) {
            return ringGradient(ctx, PAL[ctx.dataIndex === 0 ? 'green' : 'orange']);
        }
        function statusPalKey(i) {
            const key = chartStatusKeys[i];
            const map = { 'nicht gesendet': 'blue', 'uploaded': 'green', 'fehlende Daten': 'orange', 'Fehler': 'purple' };
            return map[key] || 'blue';
        }
        function statusGradient(ctx) {
            return ringGradient(ctx, PAL[statusPalKey(ctx.dataIndex)]);
        }

        window.typeChart = new Chart(document.getElementById('typeChart'), {
            type: 'doughnut',
            data: {
                labels: ['AC', 'DC'],
                datasets: [{
                    data: [typeCounts.ac, typeCounts.dc],
                    neonBase: ['green', 'orange'],
                    backgroundColor: donutGradient,
                    hoverBackgroundColor: (ctx) => brighten(PAL[ctx.dataIndex === 0 ? 'green' : 'orange'].base),
                    // wie statusChart: natives 'spacing' 7 + gerundete Enden
                    // (donutSpacingPlugin schaltet bei 1 Bogen auf 0 ab)
                    borderWidth: 0,
                    borderColor: 'transparent',
                    borderRadius: 4,
                    spacing: 5,
                    hoverOffset: 8
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                cutout: '65%',
                layout: { padding: { top: 26, left: 26, right: 26, bottom: 6 } },
                plugins: {
                    legend: { position: 'bottom', labels: { color: textColor() } },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => {
                                const total = ctx.dataset.data.reduce((a, b) => a + b, 0);
                                const pct = total ? Math.round(ctx.parsed / total * 100) : 0;
                                return `${ctx.label}: ${ctx.parsed} Ladung(en) (${pct} %)`;
                            }
                        }
                    }
                }
            }
        });

        // Kosten-KPI nach Jahr filtern
        const allSessions = [
            {% for s in sessions %}
            { start_time: "{{ s.start_time }}", total_cost: {{ s.total_cost if s.total_cost else 0 }} },
            {% endfor %}
        ];
        function updateCostKPI() {
            const sel = document.getElementById('costYearFilter');
            const year = sel.value;
            let sum = 0;
            allSessions.forEach(s => {
                if (year === 'all') {
                    sum += s.total_cost;
                } else {
                    const d = new Date(s.start_time);
                    if (d.getFullYear() === parseInt(year)) {
                        sum += s.total_cost;
                    }
                }
            });
            document.getElementById('costKPIValue').textContent = sum.toFixed(2).replace('.', ',') + ' €';
        }
        {% endif %}

        // km-Chart: gefahrene km seit Kauf (Basis: KM_BASE_VALUE),
        // filterbar per Dropdown Gesamt/Jahr — nur Jahre mit Werten
        {% if km_points %}
        const kmPoints = [
            {% for p in km_points %}
            { ts: "{{ p.ts }}", odo: {{ p.odo }} },
            {% endfor %}
        ];
        const kmBase = {{ km_base_value }};
        let kmVisible = kmPoints;
        window.kmChart = new Chart(document.getElementById('kmChart'), {
            type: 'line',
            data: {
                labels: [],
                datasets: [{
                    label: 'km seit Kauf',
                    data: [],
                    borderColor: PAL.purple.base,
                    backgroundColor: 'rgba(99, 102, 241, .15)',
                    fill: true,
                    tension: 0.4,
                    cubicInterpolationMode: 'monotone',
                    pointRadius: 4,
                    neonBase: 'purple',
                    pointBackgroundColor: pointGradient
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => {
                                const p = kmVisible[ctx.dataIndex];
                                const odo = p ? Math.round(p.odo).toLocaleString('de-DE') : '—';
                                return `${ctx.parsed.y.toLocaleString('de-DE')} km gefahren (Tacho: ${odo} km)`;
                            }
                        }
                    }
                },
                scales: {
                    x: { grid: { color: gridColor() }, ticks: { color: textColor() } },
                    y: {
                        grid: { color: gridColor() },
                        ticks: { color: textColor(), callback: (v) => Number(v).toLocaleString('de-DE') + ' km' },
                        beginAtZero: true
                    }
                }
            }
        });
        function updateKmChart() {
            const year = document.getElementById('kmYearFilter').value;
            kmVisible = (year === 'all')
                ? kmPoints
                : kmPoints.filter(p => new Date(p.ts).getFullYear() === parseInt(year, 10));
            window.kmChart.data.labels = kmVisible.map(p => {
                const d = new Date(p.ts);
                return year === 'all'
                    ? d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' })
                    : d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
            });
            window.kmChart.data.datasets[0].data = kmVisible.map(p =>
                Math.round((p.odo - kmBase) * 10) / 10);
            window.kmChart.update();
        }
        updateKmChart();
        {% endif %}

        // KennzeichenCSS rendern (wenn Library geladen)
        window.addEventListener('load', () => {
            if (window.KennzeichenCSS && typeof window.KennzeichenCSS.init === 'function') {
                window.KennzeichenCSS.init();
            }
        });

// Gefahrene km pro Ladung (Feature-Freigabe 24.12.2026)
        const KM_PER_CHARGE = {{ km_per_charge|tojson }};
        (function () {
            if (!KM_PER_CHARGE || !KM_PER_CHARGE.per || !KM_PER_CHARGE.per.length) return;
            const el = document.getElementById('kmChargeChart');
            // deutsche Datumsform (TT.MM.JJJJ) statt ISO
            const deDate = (iso) => iso.slice(8, 10) + '.' + iso.slice(5, 7) + '.' + iso.slice(0, 4);
            if (el && window.Chart) {
                const per = KM_PER_CHARGE.per.slice(-24);
                new Chart(el, {
                    type: 'bar',
                    data: { labels: per.map(p => deDate(p.date)),
                            datasets: [
                                { label: 'km seit letzter Ladung', data: per.map(p => p.km),
                                  backgroundColor: PAL.purple.base,
                                  hoverBackgroundColor: () => brighten(PAL.purple.base) },
                                { label: 'km je volle Ladung (normiert)', data: per.map(p => p.km_full),
                                  backgroundColor: PAL.blue.base,
                                  hoverBackgroundColor: () => brighten(PAL.blue.base) }
                            ] },
                    options: { responsive: true, maintainAspectRatio: false,
                               plugins: {
                                   legend: { labels: { color: textColor(), boxWidth: 12 } },
                                   tooltip: { callbacks: {
                                       label: (ctx) => ` ${ctx.dataset.label}: ${ctx.parsed.y ?? '–'} km`,
                                       afterBody: (items) => {
                                           const p = per[items[0].dataIndex];
                                           return p && p.dsoc
                                               ? `Verbrauch: ΔSOC ${p.dsoc} %` + (p.dsoc_src === 'kwh' ? ' (aus kWh geschätzt)' : '')
                                               : '';
                                       } } }
                               },
                               scales: { y: { beginAtZero: true } } }
                });
            }
            window.updateKmChargeStats = function () {
                const y = document.getElementById('kmChargeYearFilter').value;
                const val = document.getElementById('kmChargeYearVal');
                const lab = document.getElementById('kmChargeYearLabel');
                if (y === 'all') { val.textContent = KM_PER_CHARGE.total + ' km'; lab.textContent = 'alle Jahre'; }
                else { val.textContent = (KM_PER_CHARGE.by_year[y] || 0) + ' km'; lab.textContent = 'Jahr ' + y; }
            };
            updateKmChargeStats();
        })();

// Kennzahlen pro 100 km: Jahresfilter aktualisiert Werte + Basiszeilen
(function () {
    const METRICS = {{ metrics|tojson }};
    function deNum(x, dec) {
        const s = Number(x).toFixed(dec);
        const parts = s.split('.');
        return parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (parts[1] ? ',' + parts[1] : '');
    }
    function updateMetrics() {
        const sel = document.getElementById('metricsYearFilter');
        if (!sel || !METRICS) return;
        const m = METRICS[sel.value] || METRICS['all'];
        if (!m) return;
        const set = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
        const d = m.d || {};
        set('m-verbrauch', d.verbrauch); set('m-co2', d.co2); set('m-kosten', d.kosten);
        set('m-verbrauch-base', d.verbrauch_base); set('m-co2-base', d.co2_base);
        set('m-kosten-base', d.kosten_base);
    }
    const ms = document.getElementById('metricsYearFilter');
    if (ms) ms.addEventListener('change', updateMetrics);
})();

// Kennzeichen-Overrides (Stift-Button am Kennzeichen, Auftrag 26.12.):
// Formular aufklappen, Werte vorbefuellen, Speichern als JSON-POST
// (CSRF-Token aus dem Meta-Tag, Guard aus auth.py), danach Reload.
(function () {
    const btn = document.getElementById('plateEdit');
    const form = document.getElementById('plateEditForm');
    if (!btn || !form) return;
    let ov = {};
    try { ov = JSON.parse(form.dataset.plate || '{}'); } catch (e) { /* defaults */ }
    if (ov.region) form.region.value = ov.region;
    if (ov.city) form.city.value = ov.city;
    form.elements.show_emblem.checked = ov.show_emblem !== false;
    form.elements.show_inspection.checked = !!ov.show_inspection;
    if (ov.inspection_month) form.month.value = String(ov.inspection_month);
    if (ov.inspection_year) form.year.value = String(ov.inspection_year);
    btn.addEventListener('click', () => form.classList.toggle('d-none'));
    form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const csrf = (document.querySelector('meta[name="csrf-token"]') || {}).content || '';
        const body = {
            name: form.dataset.name,
            region: form.region.value,
            city: form.city.value,
            show_emblem: form.elements.show_emblem.checked,
            show_inspection: form.elements.show_inspection.checked,
            inspection_month: form.month.value,
            inspection_year: form.year.value,
        };
        try {
            const r = await fetch('{{ url_for("plate_overrides_save") }}', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
                body: JSON.stringify(body),
            });
            if (r.ok) { location.reload(); } else { alert('Speichern fehlgeschlagen.'); }
        } catch (e) { alert('Speichern fehlgeschlagen.'); }
    });
})();
