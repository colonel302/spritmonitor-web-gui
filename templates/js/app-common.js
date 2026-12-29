// Pagination der Session-Karten: dynamisch nach Layout —
        // maximal 2 Zeilen, pro Zeile so viele Karten, wie das Grid
        // hergibt (ab lg-Breite 3, darunter 2). Passt sich beim
        // Resize ( debounce ) automatisch an; der Pager wird nur
        // gezeigt, wenn ueberhaupt mehrere Seiten noetig sind.
        (function () {
            const items = Array.from(document.querySelectorAll('#sessionGrid .session-item'));
            const bar = document.getElementById('sessionPagerBar');
            if (!items.length || !bar) return;
            const prev = document.getElementById('sessionPrev');
            const next = document.getElementById('sessionNext');
            const info = document.getElementById('sessionPageInfo');
            let page = 1;
            let resizeTimer;
            // Bootstrap-Breakpoints: lg startet bei 992 px (col-lg-4
            // => 3 Karten pro Zeile), darunter col-6 => 2 pro Zeile.
            const cardsPerRow = () => (window.innerWidth >= 992 ? 3 : 2);
            function apply() {
                const perPage = cardsPerRow() * 2;   // max. 2 Zeilen
                const pages = Math.max(1, Math.ceil(items.length / perPage));
                page = Math.min(Math.max(1, page), pages);
                items.forEach((el, i) => {
                    el.style.display =
                        (i >= (page - 1) * perPage && i < page * perPage) ? '' : 'none';
                });
                info.textContent = `Seite ${page}/${pages}`;
                prev.disabled = page <= 1;
                next.disabled = page >= pages;
                bar.style.display = pages > 1 ? '' : 'none';
            }
            prev.addEventListener('click', () => { page -= 1; apply(); });
            next.addEventListener('click', () => { page += 1; apply(); });
            window.addEventListener('resize', () => {
                clearTimeout(resizeTimer);
                resizeTimer = setTimeout(apply, 200);
            });
            apply();
        })();

// Speichern ohne Seiten-Reload: die Wert-Formulare (Ladetyp,
        // SOC, km) werden per fetch als JSON gesendet; Feedback kommt
        // als Toast, das Status-Badge und die SOC-Anzeige werden
        // direkt in der Karte aktualisiert. Formulare ohne
        // data-ajax (Upload, Loeschen, Sync) bleiben normale POSTs.
        (function () {
            const STATUS_LABELS = {
                pending: 'nicht gesendet', cost_set: 'nicht gesendet',
                uploaded: 'uploaded', changed: 'geaendert',
                missing: 'fehlende Daten', error: 'Fehler'
            };
            function toast(message, category) {
                let box = document.getElementById('toastBox');
                if (!box) {
                    box = document.createElement('div');
                    box.id = 'toastBox';
                    box.className = 'toast-container position-fixed top-0 start-50 translate-middle-x p-3';
                    box.style.zIndex = '1080';
                    document.body.appendChild(box);
                }
                const el = document.createElement('div');
                el.className = 'alert shadow py-2 px-3 mb-2 ' +
                    (category === 'error' ? 'alert-danger' : 'alert-success');
                el.setAttribute('role', 'alert');
                el.textContent = message;
                box.appendChild(el);
                setTimeout(() => el.remove(), 4000);
            }
            function updateBadge(item, status) {
                if (!item || !STATUS_LABELS[status]) return;
                const badge = item.querySelector('.card-title ~ .badge, .d-flex .badge');
                if (!badge) return;
                badge.className = 'badge badge-' + status;
                badge.textContent = STATUS_LABELS[status];
            }
            document.querySelectorAll('form[data-ajax]').forEach(form => {
                form.addEventListener('submit', async ev => {
                    ev.preventDefault();
                    const btn = form.querySelector('button[type="submit"]');
                    const item = form.closest('.session-item');
                    const oldHtml = btn ? btn.innerHTML : '';
                    if (btn) {
                        btn.disabled = true;
                        btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span>';
                    }
                    try {
                        const resp = await fetch(form.action, {
                            method: 'POST',
                            body: new FormData(form),
                            headers: { 'X-Requested-With': 'XMLHttpRequest' }
                        });
                        const data = await resp.json();
                        if (data.status === 'ok' || data.status === 'uploaded') {
                            toast(data.message || 'Gespeichert', 'success');
                            updateBadge(item, data.session_status);
                            const sIn = form.querySelector('[name="start_soc"]');
                            const eIn = form.querySelector('[name="end_soc"]');
                            if (sIn && eIn && item) {
                                const so = item.querySelector('.soc-start');
                                const eo = item.querySelector('.soc-end');
                                if (so) so.textContent =
                                    sIn.value ? sIn.value.replace('.', ',') + ' %' : '–';
                                if (eo) eo.textContent =
                                    eIn.value ? eIn.value.replace('.', ',') + ' %' : '–';
                            }
                            // Ladetyp-Badge direkt in der Karte aktualisieren
                            const ctIn = form.querySelector('[name="charge_type"]');
                            if (ctIn && item) {
                                const tb = item.querySelector('.type-badge');
                                if (tb) {
                                    tb.textContent = ctIn.value.toUpperCase() + ' ✎';
                                    tb.className = 'badge type-badge ' +
                                        (ctIn.value === 'dc' ? 'text-bg-warning' : 'text-bg-success');
                                }
                            }
                            // "Aenderung zuruecksetzen": Warnung + Button entfernen
                            if (form.action.includes('reset_changed') && item) {
                                item.querySelectorAll('.changed-warning').forEach(el => el.remove());
                            }
                        } else {
                            toast(data.message || data.status || 'Unbekannter Fehler', 'error');
                        }
                    } catch (err) {
                        toast('Verbindungsfehler: ' + err, 'error');
                    } finally {
                        if (btn) {
                            btn.disabled = false;
                            btn.innerHTML = oldHtml;
                        }
                    }
                });
            });
        })();

// Sammel-Upload: sammelt die Werte aller Karten, die ein
        // Upload-Formular mit ausgefuellter kWh und Preis haben, und
        // sendet alles gebuendelt an /upload_all. Karten ohne Preiseingabe
        // (auch ausgeblendete Seiten) werden uebersprungen.
        (function () {
            const btn = document.getElementById('uploadAllBtn');
            if (!btn) return;
            btn.addEventListener('click', () => {
                const bulk = document.createElement('form');
                bulk.method = 'POST';
                bulk.action = '{{ url_for("upload_all") }}';
                let count = 0;
                document.querySelectorAll('#sessionGrid .session-item').forEach(item => {
                    const upForm = item.querySelector('form[action*="/upload"]');
                    if (!upForm) return;
                    const kwh = upForm.querySelector('[name="kwh"]');
                    const price = upForm.querySelector('[name="price"]');
                    if (!kwh || !price || !kwh.value || !price.value) return;
                    const sid = upForm.action.split('/session/')[1].split('/')[0];
                    const add = (name, value) => {
                        const i = document.createElement('input');
                        i.type = 'hidden'; i.name = name; i.value = value;
                        bulk.appendChild(i);
                    };
                    add('session_id', sid);
                    add('kwh', kwh.value);
                    add('price', price.value);
                    const st = upForm.querySelector('[name="stationname"]');
                    if (st) add('stationname', st.value);
                    const no = upForm.querySelector('[name="note"]');
                    if (no) add('note', no.value);
                    count++;
                });
                if (!count) {
                    alert('Keine Karte hat kWh und Preis ausgefüllt.');
                    return;
                }
                if (!confirm(count + ' Karte(n) nacheinander zu Spritmonitor übertragen?\n\nBereits uploadete/geänderte Karten erzeugen einen NEUEN Eintrag — alte Einträge auf Spritmonitor bitte manuell löschen.')) return;
                btn.disabled = true;
                btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Übertrage…';
                document.body.appendChild(bulk);
                bulk.submit();
            });
        })();

// Bearbeitungsmodus: der Stift neben dem Status-Badge klappt die
        // Wert-Felder (Ladetyp, SOC, km) pro Karte ein/aus — standardmaessig
        // versteckt, um Platz zu sparen.
        (function () {
            document.addEventListener('click', ev => {
                const btn = ev.target.closest('.btn-edit');
                if (!btn) return;
                const item = btn.closest('.session-item');
                const section = item && item.querySelector('.edit-section');
                if (!section) return;
                const hidden = section.classList.toggle('d-none');
                // Loeschen-Button haengt explizit am Bearbeiten-Modus:
                // nur sichtbar, solange der Stift aktiv ist (26.12.10)
                const del = item.querySelector('.delete-box');
                if (del) del.classList.toggle('d-none', hidden);
                btn.setAttribute('aria-expanded', String(!hidden));
                btn.innerHTML = hidden ? '<i class="bi bi-pencil"></i>' : '<i class="bi bi-x-lg"></i>';
                btn.title = hidden ? 'Werte bearbeiten (Ladetyp, SOC, km)' : 'Schliessen';
                if (!hidden) section.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            });
        })();

        // Kachel-Klick: das Stift-Symbol (und damit Bearbeiten +
        // Loeschen dahinter) bleibt standardmaessig versteckt und wird
        // erst beim Klick auf die Kachel eingeblendet (Auftrag 27.12.).
        // Klicks auf Buttons/Forms/Inputs loesen das nicht aus; wird das
        // Stift-Symbol wieder versteckt, schliesst sich auch der
        // Edit-Bereich.
        (function () {
            document.addEventListener('click', ev => {
                if (ev.target.closest('button, a, form, input, select, textarea, label')) return;
                const card = ev.target.closest('.session-card');
                if (!card) return;
                const item = card.closest('.session-item');
                const btn = item && item.querySelector('.btn-edit');
                if (!btn) return;
                const nowHidden = btn.classList.toggle('d-none');
                if (nowHidden) {
                    const del = item.querySelector('.delete-box');
                    if (del) del.classList.add('d-none');
                    const section = item.querySelector('.edit-section');
                    if (section && !section.classList.contains('d-none')) {
                        section.classList.add('d-none');
                        btn.setAttribute('aria-expanded', 'false');
                        btn.innerHTML = '<i class="bi bi-pencil"></i>';
                        btn.title = 'Werte bearbeiten (Ladetyp, SOC, km)';
                    }
                }
            });
        })();

// Theme-Umschalter: drei Themes (light / neon / dark), Standard: neon.
        // data-ui-theme = eigenes Design-Theme; data-bs-theme = Bootstrap-
        // Schema (neon und dark teilen sich das Dark-Schema).
        // Umschaltung ueber eine Segment-Button-Gruppe in der Navbar.
        const html = document.documentElement;
        const themeBtns = Array.from(document.querySelectorAll('[data-theme-btn]'));
        const THEMES = ['light', 'neon', 'dark'];
        function applyTheme(name) {
            html.setAttribute('data-ui-theme', name);
            html.setAttribute('data-bs-theme', name === 'light' ? 'light' : 'dark');
            themeBtns.forEach(b => {
                const on = b.getAttribute('data-theme-btn') === name;
                b.classList.toggle('active', on);
                b.setAttribute('aria-pressed', on ? 'true' : 'false');
            });
        }
        let theme = localStorage.getItem('theme');
        if (!THEMES.includes(theme)) { theme = 'neon'; }
        applyTheme(theme);

        // Theme-Wechsel auch fuer eigene Seiten-Charts melden (Auftrag
        // 28.12.: app-vehicle/app-trips/app-charges lesen die
        // --chart-* Variablen und zeichnen neu).
        function notifyTheme() {
            window.dispatchEvent(new CustomEvent('themechange', { detail: theme }));
        }
        notifyTheme();

        themeBtns.forEach(b => b.addEventListener('click', () => {
            const name = b.getAttribute('data-theme-btn');
            applyTheme(name);
            theme = name;
            localStorage.setItem('theme', name);
            // Charts neu faerben (Verlaeufe haengen am Theme)
            recolorChart(window.kwhChart);
            recolorChart(window.statusChart);
            recolorChart(window.typeChart);
            recolorChart(window.kmChart);
            recolorChart(window.durChart);
            recolorChart(window.powerChart);
            notifyTheme();
        }));

// "Heute"-Button: setzt Start auf 00:00 und Ende auf jetzt
        const todayBtn = document.getElementById('todayBtn');
        if (todayBtn) todayBtn.addEventListener('click', () => {
            const now = new Date();
            const pad = n => String(n).padStart(2, '0');
            const today = `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}`;
            document.getElementById('start').value = `${today}T00:00`;
            document.getElementById('end').value = `${today}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
        });

        // Chart-Helfer (Dark-Mode-faehig) — fuer alle Charts, auch ohne Sessions
        const isDark = () => html.getAttribute('data-bs-theme') === 'dark';
        const gridColor = () => isDark() ? 'rgba(148,163,184,.15)' : 'rgba(0,0,0,.08)';
        const textColor = () => isDark() ? '#e2e8f0' : '#334155';

        // Farben eines Charts neu setzen und neu zeichnen — noetig beim
        // Theme-Wechsel, weil die Optionen nur bei Erstellung ausgewertet
        // werden und chart.update() sie nicht selbst neu berechnet.
        function recolorChart(chart) {
            if (!chart) return;
            if (!chart) return;
            const g = gridColor(), t = textColor();
            Object.values(chart.options.scales || {}).forEach(scale => {
                if (scale.grid) scale.grid.color = g;
                if (scale.ticks) scale.ticks.color = t;
            });
            const legend = chart.options.plugins && chart.options.plugins.legend;
            if (legend && legend.labels) legend.labels.color = t;
            chart.update();
        }

// Bild-Fallback ohne Inline-Event-Handler (CSP-Haertung)
document.querySelectorAll('img[data-fallback]').forEach(function (img) {
    img.addEventListener('error', function () {
        img.onerror = null;
        img.src = img.getAttribute('data-fallback');
    }, { once: true });
});

// Upscale-Schutz fuer das Fahrzeugfoto (Auftrag 29.12.): das Bild wird
// nie groesser als seine native Groesse gerendert — Hochskalierung wirkt
// crispy/unscharf; eine kleine Quelle soll lieber nativ zeigen als
// verzerrt gross.
document.querySelectorAll('img.vehicle-img').forEach(function (img) {
    function apply() {
        if (img.naturalWidth > 0) {
            img.style.maxWidth = img.naturalWidth + 'px';
        }
    }
    if (img.complete && img.naturalWidth > 0) apply();
    else img.addEventListener('load', apply, { once: true });
});

// Foto-Spalte (Auftrag 29.12.): feste Breite (theme.css, 420px — eine
// JS-Breite koppelte Hoehe und Textumbruch in eine Oszillation), JS setzt
// Hoehe = Oberkante Titel bis Unterkante Micro-Zeile plus Top-Offset; die
// Plate-Spalte wird im Titel-Zeilenkasten zentriert, damit Kennzeichen
// und Titeltext auf derselben visuellen Zeile stehen.
(function () {
    const col = document.querySelector('.vehicle-image-column');
    const img = col && col.querySelector('.vehicle-img');
    const center = document.querySelector('.vehicle-header .flex-grow-1');
    const title = document.querySelector('.vehicle-header .fs-4');
    const row = col && col.closest('.d-flex');
    if (!col || !img || !center || !title || !row) return;
    function fit() {
        const pcol0 = document.querySelector('.vehicle-plate-column');
        const plate0 = pcol0 && (pcol0.querySelector('.smplate-img')
            || pcol0.querySelector('.smplate'));
        if (window.innerWidth < 576) {
            col.style.width = ''; col.style.marginTop = ''; img.style.height = '';
            if (pcol0) pcol0.style.marginTop = '';
            return;
        }
        // Exakte Kanten (Auftrag 29.12. Nachstieg): Oberkante = Oberkante
        // der Titelzeile, Unterkante = Unterkante der Micro-Zeile
        const micro = center.querySelector('.vm-row')
            || center.querySelector('.vehicle-metrics') || center;
        const tr = title.getBoundingClientRect();
        const mr = micro.getBoundingClientRect();
        const rr = row.getBoundingClientRect();
        // Breite bleibt fix (CSS 420px, s. theme.css-Kommentar zur
        // Oszillation); gesetzt werden nur Hoehe und Top-Offset
        const h = Math.round(mr.bottom - tr.top);
        if (h > 0) {
            col.style.marginTop = Math.round(tr.top - rr.top) + 'px';
            img.style.height = h + 'px';
        }
        // Plate auf dieselbe visuelle Zeile wie der Titeltext (Auftrag
        // 29.12. Nachstieg): im Zeilenkasten der Titelzeile zentrieren —
        // allein obenbuendig wirkt die kurze Platte hoeher als die Schrift
        if (pcol0 && plate0 && tr.height > 0) {
            pcol0.style.marginTop =
                Math.round((tr.height - plate0.offsetHeight) / 2) + 'px';
        }
    }
    if (img.complete && img.naturalWidth > 0) fit();
    else img.addEventListener('load', fit);
    window.addEventListener('resize', fit);
    // Die Mittel-Spalte waechst nach dem ersten Layout (Metrics/Zeilen-
    // umbrüche): ResizeObserver haelt die Spaltenbreite nach
    if (window.ResizeObserver) {
        new ResizeObserver(function () { fit(); }).observe(center);
    }
    // Konvergenz: Layout wandert nach dem Font-Swap (vm-row umbricht von
    // zwei auf eine Zeile); rAF ist in headless/throttled Contexts zu langsam
    // — setInterval 150 ms ueber ~6 Sekunden
    let ticks = 0;
    const iv = setInterval(function () {
        fit();
        if (++ticks > 40) clearInterval(iv);
    }, 150);
    // Font-Swap (self-hosted Roboto) aendert Text-Hoehe der Mittel-Spalte
    if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(function () { fit(); });
    }
    window.addEventListener('load', fit);
})();


// Event-Verdrahtung der Filter/Buttons (CSP-Haertung, ersetzt Inline-Handler)
(function () {
    function on(id, fn) {
        var el = document.getElementById(id);
        if (el) el.addEventListener('change', fn);
    }
    on('durTypeFilter', function () { window.updateDurChart && window.updateDurChart(); });
    on('topProviderFilter', function () { window.renderTop5 && window.renderTop5(); });
    on('topYearFilter', function () { window.renderTop5 && window.renderTop5(); });
    on('kmYearFilter', function () { window.updateKmChart && window.updateKmChart(); });
    on('costYearFilter', function () { window.updateCostKPI && window.updateCostKPI(); });
    on('kmChargeYearFilter', function () { window.updateKmChargeStats && window.updateKmChargeStats(); });
    document.querySelectorAll('form[data-confirm]').forEach(function (form) {
        form.addEventListener('submit', function (ev) {
            if (!window.confirm(form.getAttribute('data-confirm'))) ev.preventDefault();
        });
    });
})();
