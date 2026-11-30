// Geoportal Planeación INFyS 2026 — Estado de México
(function () {
    const BASE_ORIGIN = { lat: 19.54916, lon: -100.11777 }; // El Depósito, San José del Rincón

    // 1. Initialize Leaflet Map
    const map = L.map('map', {
        center: [19.02, -99.85],
        zoom: 9,
        zoomControl: true
    });

    // Base Layers
    const baseLayers = {
        satelite: {
            label: 'Satélite (Esri World Imagery)',
            layer: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
                maxZoom: 19, attribution: 'Tiles © Esri'
            })
        },
        topo: {
            label: 'Topográfico (Esri World Topo)',
            layer: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}', {
                maxZoom: 19, attribution: 'Tiles © Esri'
            })
        },
        osm: {
            label: 'OpenStreetMap',
            layer: L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
                maxZoom: 19, attribution: '© OpenStreetMap contributors'
            })
        },
        carto: {
            label: 'Mapa Claro (Carto Positron)',
            layer: L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', {
                maxZoom: 19, attribution: '© CARTO'
            })
        }
    };

    let currentBaseKey = 'topo';
    baseLayers[currentBaseKey].layer.addTo(map);

    // Build Base Layer selector
    const basePanel = document.getElementById('base-panel');
    Object.entries(baseLayers).forEach(([key, obj]) => {
        const div = document.createElement('div');
        div.className = 'form-check mb-1';
        div.style.fontSize = '0.80rem';
        div.innerHTML = `<input class="form-check-input" type="radio" name="basemap" id="bm-${key}" ${key === currentBaseKey ? 'checked' : ''}>
                         <label class="form-check-label" for="bm-${key}" style="cursor:pointer;">${obj.label}</label>`;
        div.querySelector('input').addEventListener('change', () => {
            map.removeLayer(baseLayers[currentBaseKey].layer);
            currentBaseKey = key;
            baseLayers[key].layer.addTo(map);
        });
        basePanel.appendChild(div);
    });

    // Helper: Info Panel
    const infoPanel = document.getElementById('info-panel');
    const infoTitle = document.getElementById('info-title');
    const infoContent = document.getElementById('info-content');
    document.getElementById('close-info').addEventListener('click', () => { infoPanel.hidden = true; });

    function showInfo(title, html) {
        infoTitle.textContent = title;
        infoContent.innerHTML = html;
        infoPanel.hidden = false;
    }

    function dificColor(cat) {
        const s = (cat || '').toLowerCase();
        if (s.includes('crít') || s.includes('crit')) return '#dc2626';
        if (s.includes('alta')) return '#f97316';
        if (s.includes('media')) return '#eab308';
        return '#16a34a';
    }

    function dificBadge(cat) {
        const s = (cat || '').toLowerCase();
        if (s.includes('crít') || s.includes('crit')) return `<span class="badge-crit">${cat}</span>`;
        if (s.includes('alta')) return `<span class="badge-alta">${cat}</span>`;
        if (s.includes('media')) return `<span class="badge-med">${cat}</span>`;
        return `<span class="badge-baja">${cat || 'Baja'}</span>`;
    }

    // Store raw GeoJSON data for brigade filtering
    const rawData = {};
    const overlayGroups = {};
    let activeBrigada = 'ALL';
    let campCoordsByName = {};

    const OVERLAY_DEFS = [
        { key: 'conglomerados', label: '🌲 Conglomerados Maestros (123)', url: 'data/conglomerados.geojson', zip: 'data/descargas_shp/00_Maestro_INFyS_2026_EdoMex.zip', visible: true },
        { key: 'campamentos',   label: '⛺ Campamentos Temporales (9)',    url: 'data/campamentos.geojson',   zip: 'data/descargas_shp/03_Campamentos_Temporales_EdoMex.zip', visible: true },
        { key: 'rutas_unidas',  label: '🛣️ Rutas Unidas (INEGI+ORS+Terr)', url: 'data/rutas_unidas.geojson',  zip: 'data/descargas_shp/14_Rutas_Unidas_INEGI_ORS.zip', visible: true },
        { key: 'troncal',       label: '🟣 Circuito Troncal RNC 2025',     url: 'data/circuito_troncal.geojson', zip: 'data/descargas_shp/11_Circuito_Troncal_RNC2025.zip', visible: true },
        { key: 'puntos_control',label: '📍 Puntos de Control (122)',       url: 'data/puntos_control.geojson',zip: 'data/descargas_shp/02_Puntos_Control_Full.zip', visible: false },
        { key: 'casetas',       label: '🚧 Casetas de Peaje 2025 (80)',    url: 'data/casetas_2025.geojson',  zip: 'data/descargas_shp/12_Casetas_En_Rutas_RNC2025.zip', visible: false },
        { key: 'nucleos',       label: '🟩 Núcleos Agrarios (48)',         url: 'data/nucleos_agrarios.geojson', zip: 'data/descargas_shp/07_Nucleos_Agrarios_Con_CGL.zip', visible: false },
        { key: 'isocronas',     label: '⏱️ Isócronas 30/60 min (ORS)',     url: 'data/isocronas_ors.geojson', zip: 'data/descargas_shp/09_Isocronas_Campamentos_ORS.zip', visible: false },
    ];

    function buildLayer(key, gj) {
        const filterFn = (feat) => {
            if (activeBrigada === 'ALL') return true;
            const b = (feat.properties && feat.properties.BRIGADA) ? String(feat.properties.BRIGADA) : '';
            if (!b) return true;
            return b.startsWith(activeBrigada);
        };

        if (key === 'conglomerados') {
            return L.geoJSON(gj, {
                filter: filterFn,
                pointToLayer: (feat, latlng) => L.circleMarker(latlng, {
                    radius: feat.properties.CAT_DIFIC === 'Crítica' ? 7.5 : 6,
                    fillColor: dificColor(feat.properties.CAT_DIFIC),
                    color: '#111827', weight: 1.3, fillOpacity: 0.92
                }),
                onEachFeature: (feat, lyr) => {
                    const p = feat.properties;
                    lyr.bindTooltip(`CGL ${p.ID_CGL} (${p.MUNICIPIO}) — ${p.ZONA}`, { direction: 'top' });
                    lyr.on('click', () => {
                        const dstLat = (p.Y_PC && p.Y_PC !== 0) ? p.Y_PC : p.Y_CGL;
                        const dstLon = (p.X_PC && p.X_PC !== 0) ? p.X_PC : p.X_CGL;
                        const campCoord = campCoordsByName[p.CAMPAMENTO] || BASE_ORIGIN;
                        const gmCamp = `https://www.google.com/maps/dir/?api=1&origin=${campCoord.lat},${campCoord.lon}&destination=${dstLat},${dstLon}&travelmode=driving`;
                        const gmBase = `https://www.google.com/maps/dir/?api=1&origin=${BASE_ORIGIN.lat},${BASE_ORIGIN.lon}&destination=${dstLat},${dstLon}&travelmode=driving`;
                        const datHtml = (p.DATUM_PC && p.DATUM_PC.includes('NAD27'))
                            ? `<span class="badge-nad">${p.DATUM_PC} (¡revisar!)</span>`
                            : (p.DATUM_PC || 'N/D');
                        const html = `
                            <div class="mb-2 d-flex justify-content-between align-items-center">
                                <span><strong>${p.MUNICIPIO}</strong> (${p.DIVISION})</span>
                                ${dificBadge(p.CAT_DIFIC)}
                            </div>
                            <table class="info-table mb-2">
                                <tr><td>Zona / Brigada</td><td><strong>${p.ZONA}</strong> — ${p.BRIGADA} (Día ${p.DIA_BRIG})</td></tr>
                                <tr><td>Campamento</td><td>${p.CAMPAMENTO}</td></tr>
                                <tr><td>Núcleo Agrario</td><td>${p.NOM_NUC} (${p.REQ_PERM})</td></tr>
                                <tr><td>Formación</td><td>${p.FOR_FOREST}</td></tr>
                                <tr><td>Mediciones / Sitios</td><td>${p.NUM_MUEST} ciclos | Último: ${p.SITIOS_ULT}/4 sitios</td></tr>
                                <tr><td>Datum PC (Original)</td><td>${datHtml} (Ciclo ${p.CICLO_PC})</td></tr>
                                <tr><td>Accesibilidad / Vía</td><td>${p.ACCESIB} — ${p.TIPO_VIA} (4x4: ${p.REQ_4X4})</td></tr>
                                <tr><td>Dist. PC → CGL</td><td><strong>${p.DIST_PC_M >= 0 ? p.DIST_PC_M + ' m' : 'Sin PC'}</strong> (Azimut ${p.AZIMUT >= 0 ? p.AZIMUT + '°' : 'N/D'})</td></tr>
                                <tr><td>Paraje</td><td>${p.PARAJE || 'N/D'}</td></tr>
                                <tr><td>Descripción PC</td><td>${p.DESC_PC || 'N/D'}</td></tr>
                                <tr><td>Dist. Campamento</td><td>${p.KM_CAMP} km ida (${p.MIN_CAMP} min) | Costo: $${p.COSTO_CP}</td></tr>
                                <tr><td>Dist. El Depósito</td><td>${p.KM_BASE} km ida (${p.MIN_BASE} min)</td></tr>
                                <tr><td>Alertas</td><td>${p.COND_ESP || 'Ninguna'}</td></tr>
                            </table>
                            <div class="d-grid gap-1">
                                <a href="${gmCamp}" target="_blank" class="btn btn-sm btn-success fw-semibold">🧭 Ruta Google Maps (desde Campamento)</a>
                                <a href="${gmBase}" target="_blank" class="btn btn-sm btn-outline-secondary">🚗 Ruta Google Maps (desde El Depósito)</a>
                            </div>`;
                        showInfo(`Conglomerado ${p.ID_CGL}`, html);
                    });
                }
            });
        }

        if (key === 'campamentos') {
            gj.features.forEach(f => {
                const p = f.properties;
                const [lon, lat] = f.geometry.coordinates;
                const shortName = (p.NOMBRE || '').split(' ')[0];
                campCoordsByName[p.NOMBRE] = { lat, lon };
                // Map short names used in P00
                ['El Depósito (Base)', 'Valle de Bravo', 'Temascaltepec', 'Tejupilco', 'Luvianos', 'Sultepec', 'Amatepec', 'Tenancingo', 'Amecameca'].forEach(sn => {
                    if ((p.NOMBRE || '').toLowerCase().includes(sn.split(' ')[0].toLowerCase())) {
                        campCoordsByName[sn] = { lat, lon };
                    }
                });
            });
            return L.geoJSON(gj, {
                pointToLayer: (feat, latlng) => {
                    const isBase = feat.properties.ES_ORIGEN === 'SI';
                    return L.marker(latlng, {
                        icon: L.divIcon({
                            className: 'camp-div-icon',
                            html: `<div style="background:${isBase ? '#b91c1c' : '#133c2e'};color:#fff;border:2px solid #fff;border-radius:14px;padding:2px 7px;font-size:11px;font-weight:700;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.35);">${isBase ? '⭐' : '⛺'} ${feat.properties.ZONA}</div>`,
                            iconSize: [52, 22], iconAnchor: [26, 11]
                        })
                    });
                },
                onEachFeature: (feat, lyr) => {
                    const p = feat.properties;
                    lyr.on('click', () => {
                        showInfo(`Campamento ${p.ZONA}`, `
                            <table class="info-table">
                                <tr><td>Localidad</td><td><strong>${p.NOMBRE}</strong></td></tr>
                                <tr><td>Brigada</td><td>${p.BRIGADA}</td></tr>
                                <tr><td>Conglomerados</td><td>${p.NUM_CGL}</td></tr>
                                <tr><td>Dist. desde El Depósito</td><td>${p.KM_BASE} km (${p.MIN_BASE} min)</td></tr>
                            </table>`);
                    });
                }
            });
        }

        if (key === 'rutas_unidas') {
            return L.geoJSON(gj, {
                filter: filterFn,
                style: (feat) => {
                    const f = feat.properties.FUENTE || '';
                    if (f === 'TERRACERIA_MANUAL') return { color: '#f97316', weight: 3.5, dashArray: '6,4', opacity: 0.95 };
                    if (f === 'COMPLEMENTO_ORS')   return { color: '#dc2626', weight: 2.5, opacity: 0.85 };
                    return { color: '#1d4ed8', weight: 2.4, opacity: 0.78 };
                },
                onEachFeature: (feat, lyr) => {
                    const p = feat.properties;
                    lyr.on('click', () => {
                        showInfo(`Ruta CGL ${p.ID_CGL}`, `
                            <table class="info-table">
                                <tr><td>Fuente del tramo</td><td><strong>${p.FUENTE}</strong></td></tr>
                                <tr><td>Zona / Brigada</td><td>${p.ZONA} — ${p.BRIGADA}</td></tr>
                                <tr><td>Campamento</td><td>${p.CAMPAMENTO}</td></tr>
                                <tr><td>Municipio</td><td>${p.MUNICIPIO}</td></tr>
                                <tr><td>Longitud (ida / I-V)</td><td>${p.KM_IDA} km / <strong>${p.KM_IV} km</strong></td></tr>
                                <tr><td>Combustible tramo</td><td>${p.LITROS_IV} L ($${p.COSTO_MXN} MXN)</td></tr>
                            </table>`);
                    });
                }
            });
        }

        if (key === 'troncal') {
            return L.geoJSON(gj, {
                style: { color: '#7e22ce', weight: 4.5, opacity: 0.85 },
                onEachFeature: (feat, lyr) => {
                    lyr.bindPopup('<strong>Circuito Troncal Óptimo RNC 2025</strong><br>751.9 km conectando El Depósito y los 8 campamentos.');
                }
            });
        }

        if (key === 'puntos_control') {
            return L.geoJSON(gj, {
                filter: filterFn,
                pointToLayer: (feat, latlng) => L.circleMarker(latlng, {
                    radius: 4.5,
                    fillColor: (feat.properties.DATUM_PC || '').includes('NAD27') ? '#f59e0b' : '#0284c7',
                    color: '#fff', weight: 1, fillOpacity: 0.9
                }),
                onEachFeature: (feat, lyr) => {
                    const p = feat.properties;
                    lyr.bindPopup(`<strong>PC — CGL ${p.ID_CGL}</strong> (Ciclo ${p.CICLO_PC})<br>Datum: <b>${p.DATUM_PC}</b><br>Paraje: ${p.PARAJE || 'N/D'}<br>Dist→CGL: ${p.DIST_PC_M} m (${p.ACCESIB} / ${p.TIPO_VIA})<br><small>${p.DESC_PC || ''}</small>`);
                }
            });
        }

        if (key === 'casetas') {
            return L.geoJSON(gj, {
                pointToLayer: (feat, latlng) => L.circleMarker(latlng, {
                    radius: 5, fillColor: feat.properties.EN_ESC_B === 'SI' ? '#b91c1c' : '#64748b',
                    color: '#fff', weight: 1, fillOpacity: 0.9
                }),
                onEachFeature: (feat, lyr) => {
                    const p = feat.properties;
                    lyr.bindPopup(`<strong>Caseta: ${p.NOMBRE}</strong><br>${p.SECCION || ''}<br>Tarifa Auto 2025: <b>$${p.T_AUTO_25} MXN</b><br>En Escenario Campamentos: ${p.EN_ESC_B}`);
                }
            });
        }

        if (key === 'nucleos') {
            return L.geoJSON(gj, {
                style: { color: '#15803d', weight: 1.5, fillColor: '#22c55e', fillOpacity: 0.18 },
                onEachFeature: (feat, lyr) => {
                    const p = feat.properties;
                    lyr.bindPopup(`<strong>${p.NOM_NUC || p.NOMBRE || 'Núcleo Agrario'}</strong><br>Tipo: ${p.TIPO || p.TIPO_NUC || 'N/D'}<br>Municipio: ${p.NOM_MUN || p.MUN_NUC || ''}`);
                }
            });
        }

        if (key === 'isocronas') {
            return L.geoJSON(gj, {
                style: (feat) => ({
                    color: feat.properties.MINUTOS === 30 ? '#0d9488' : '#0284c7',
                    weight: 1.2,
                    fillColor: feat.properties.MINUTOS === 30 ? '#14b8a6' : '#38bdf8',
                    fillOpacity: feat.properties.MINUTOS === 30 ? 0.22 : 0.10
                }),
                onEachFeature: (feat, lyr) => {
                    const p = feat.properties;
                    lyr.bindPopup(`<strong>Isócrona ${p.MINUTOS} min — ${p.ZONA} (${p.CAMPAMENTO})</strong><br>Área: ${p.AREA_KM2} km²`);
                }
            });
        }
    }

    // Build Overlay Panel + Load Layers
    const overlayPanel = document.getElementById('overlay-panel');
    const layerCheckboxes = {};

    async function initLayers() {
        for (const def of OVERLAY_DEFS) {
            const row = document.createElement('div');
            row.className = 'layer-row';
            row.innerHTML = `<label><input type="checkbox" id="chk-${def.key}" ${def.visible ? 'checked' : ''}><span>${def.label}</span></label>
                             <a href="${def.zip}" download class="btn-dl-shp" title="Descargar Shapefile (.zip)">SHP</a>`;
            overlayPanel.appendChild(row);
            const chk = row.querySelector('input');
            layerCheckboxes[def.key] = chk;

            try {
                const resp = await fetch(def.url);
                const gj = await resp.json();
                rawData[def.key] = gj;
                const lyr = buildLayer(def.key, gj);
                overlayGroups[def.key] = lyr;
                if (def.visible) lyr.addTo(map);
            } catch (e) {
                console.error('Error loading', def.key, e);
            }

            chk.addEventListener('change', () => {
                const lyr = overlayGroups[def.key];
                if (!lyr) return;
                if (chk.checked) lyr.addTo(map);
                else map.removeLayer(lyr);
            });
        }
        if (overlayGroups.conglomerados) {
            map.fitBounds(overlayGroups.conglomerados.getBounds().pad(0.1));
        }
    }

    initLayers();

    // Brigade Filter Buttons
    document.querySelectorAll('.btn-brig').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.btn-brig').forEach(b => b.classList.remove('active', 'btn-success'));
            btn.classList.add('active');
            activeBrigada = btn.dataset.brig;
            ['conglomerados', 'rutas_unidas', 'puntos_control'].forEach(k => {
                if (!rawData[k]) return;
                const wasOn = layerCheckboxes[k].checked;
                if (overlayGroups[k]) map.removeLayer(overlayGroups[k]);
                overlayGroups[k] = buildLayer(k, rawData[k]);
                if (wasOn) overlayGroups[k].addTo(map);
            });
            if (overlayGroups.conglomerados && overlayGroups.conglomerados.getBounds().isValid()) {
                map.fitBounds(overlayGroups.conglomerados.getBounds().pad(0.12));
            }
        });
    });

    // Center All button
    document.getElementById('btn-center-all').addEventListener('click', () => {
        if (overlayGroups.conglomerados && overlayGroups.conglomerados.getBounds().isValid()) {
            map.fitBounds(overlayGroups.conglomerados.getBounds().pad(0.1));
        }
    });

    // Search Autocomplete
    let searchIndex = [];
    fetch('data/search_index.json').then(r => r.json()).then(d => { searchIndex = d; });

    const searchInput = document.getElementById('search-input');
    const acList = document.getElementById('autocomplete');

    searchInput.addEventListener('input', () => {
        const q = searchInput.value.trim().toLowerCase();
        if (q.length < 2) { acList.style.display = 'none'; return; }
        const matches = searchIndex.filter(it => it.tokens.includes(q)).slice(0, 12);
        if (!matches.length) { acList.style.display = 'none'; return; }
        acList.innerHTML = matches.map((m, i) => `
            <div class="ac-item" data-idx="${i}">
                <div class="fw-semibold">${m.label}</div>
                <div class="ac-sub">${m.sub}</div>
            </div>`).join('');
        acList.style.display = 'block';
        acList.querySelectorAll('.ac-item').forEach((el, i) => {
            el.addEventListener('click', () => {
                const m = matches[i];
                map.setView([m.lat, m.lon], m.zoom);
                acList.style.display = 'none';
                searchInput.value = m.label;
                L.popup().setLatLng([m.lat, m.lon]).setContent(`<strong>${m.label}</strong><br><small>${m.sub}</small>`).openOn(map);
            });
        });
    });

    document.addEventListener('click', (e) => {
        if (!acList.contains(e.target) && e.target !== searchInput) acList.style.display = 'none';
    });

    // Drawing & Upload & GPS Tools
    const drawnItems = new L.FeatureGroup().addTo(map);
    const drawControl = new L.Control.Draw({
        edit: { featureGroup: drawnItems },
        draw: { circle: false, circlemarker: false, rectangle: false }
    });
    map.addControl(drawControl);
    map.on(L.Draw.Event.CREATED, (e) => { drawnItems.addLayer(e.layer); });

    const toolStatus = document.getElementById('tool-status');
    document.getElementById('btn-clear-draw').addEventListener('click', () => {
        drawnItems.clearLayers();
        toolStatus.textContent = 'Dibujos eliminados.';
    });

    document.getElementById('btn-export-draw').addEventListener('click', () => {
        const gj = drawnItems.toGeoJSON();
        if (!gj.features.length) { toolStatus.textContent = 'No hay dibujos para exportar.'; return; }
        const blob = new Blob([JSON.stringify(gj, null, 2)], { type: 'application/geo+json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'dibujos_campo_infys_2026.geojson';
        a.click();
        toolStatus.textContent = `Exportadas ${gj.features.length} geometrías.`;
    });

    const fileInput = document.getElementById('gis-file-input');
    document.getElementById('btn-upload-file').addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        toolStatus.textContent = `Cargando ${file.name}...`;
        try {
            let gj = null;
            if (file.name.toLowerCase().endsWith('.zip')) {
                const buf = await file.arrayBuffer();
                gj = await shp(buf);
            } else {
                gj = JSON.parse(await file.text());
            }
            const lyr = L.geoJSON(gj, { style: { color: '#ec4899', weight: 3 } }).addTo(drawnItems);
            if (lyr.getBounds().isValid()) map.fitBounds(lyr.getBounds());
            toolStatus.textContent = `Cargado: ${file.name}`;
        } catch (err) {
            toolStatus.textContent = `Error al cargar ${file.name}: ${err.message}`;
        }
    });

    let gpsMarker = null;
    document.getElementById('btn-gps').addEventListener('click', () => {
        if (!navigator.geolocation) { toolStatus.textContent = 'GPS no soportado.'; return; }
        toolStatus.textContent = 'Obteniendo ubicación GPS...';
        navigator.geolocation.getCurrentPosition(pos => {
            const { latitude, longitude, accuracy } = pos.coords;
            if (gpsMarker) map.removeLayer(gpsMarker);
            gpsMarker = L.circleMarker([latitude, longitude], { radius: 8, fillColor: '#2563eb', color: '#fff', weight: 2, fillOpacity: 1 })
                .addTo(map).bindPopup(`📍 Mi ubicación (±${Math.round(accuracy)} m)<br>${latitude.toFixed(5)}, ${longitude.toFixed(5)}`).openPopup();
            map.setView([latitude, longitude], 14);
            toolStatus.textContent = `GPS: ${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;
        }, err => {
            toolStatus.textContent = `Error GPS: ${err.message}`;
        }, { enableHighAccuracy: true });
    });

    // Mobile sidebar toggle
    const btnToggle = document.getElementById('btn-toggle-sidebar');
    if (btnToggle) {
        btnToggle.addEventListener('click', () => document.getElementById('sidebar').classList.toggle('open'));
    }
})();
