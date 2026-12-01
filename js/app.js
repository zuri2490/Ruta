// Geoportal Planeación INFyS 2026 — Estado de México
(function () {
    // Control de acceso con cifrado real AES-256-GCM + vencimiento de 8 días
    const EXPIRY_TS = new Date('2026-12-09T11:59:30-06:00').getTime(); // 8 días desde 1 dic 2026 11:59:30
    const AUTH_KEY = 'infys2026_edomex_vault_v4';
    const loginOverlay = document.getElementById('login-overlay');
    const loginForm = document.getElementById('login-form');
    const loginInput = document.getElementById('login-pass');
    const loginError = document.getElementById('login-error');
    let layersInitialized = false;
    let searchIndex = [];

    function b64ToBytes(b64) {
        const bin = atob(b64);
        const out = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
    }

    function bytesToB64(bytes) {
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        return btoa(bin);
    }

    function isExpired() {
        return Date.now() >= EXPIRY_TS;
    }

    async function deriveKek(password, saltBytes, iterations) {
        const keyMat = await crypto.subtle.importKey(
            'raw',
            new TextEncoder().encode(password),
            'PBKDF2',
            false,
            ['deriveKey']
        );
        return crypto.subtle.deriveKey(
            { name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' },
            keyMat,
            { name: 'AES-GCM', length: 256 },
            false,
            ['decrypt']
        );
    }

    async function tryUnwrapDek(password, slot, iterations) {
        try {
            const kek = await deriveKek(password, b64ToBytes(slot.salt), iterations);
            const dekBuf = await crypto.subtle.decrypt(
                { name: 'AES-GCM', iv: b64ToBytes(slot.iv) },
                kek,
                b64ToBytes(slot.ct)
            );
            return new Uint8Array(dekBuf);
        } catch (_) {
            return null;
        }
    }

    async function decryptAndLoadVault(dekBytes) {
        const resp = await fetch('data/geoportal_vault.enc');
        if (!resp.ok) throw new Error('No se pudo descargar la bóveda cifrada.');
        const buf = new Uint8Array(await resp.arrayBuffer());
        const iv = buf.slice(0, 12);
        const ct = buf.slice(12);
        const aesKey = await crypto.subtle.importKey('raw', dekBytes, { name: 'AES-GCM' }, false, ['decrypt']);
        const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, aesKey, ct);
        const bundle = JSON.parse(new TextDecoder().decode(plainBuf));
        await initLayersFromBundle(bundle);
    }

    function lockPortalAndClearData() {
        sessionStorage.removeItem(AUTH_KEY);
        Object.keys(overlayGroups).forEach(k => {
            if (overlayGroups[k]) map.removeLayer(overlayGroups[k]);
            delete overlayGroups[k];
        });
        Object.keys(rawData).forEach(k => delete rawData[k]);
        searchIndex = [];
        layersInitialized = false;
        if (overlayPanel) overlayPanel.innerHTML = '';
        if (loginOverlay) loginOverlay.style.display = 'flex';
    }

    if (loginForm) {
        loginForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const submitBtn = loginForm.querySelector('button[type="submit"]');
            const val = (loginInput.value || '').trim();
            if (!val) return;
            loginError.style.display = 'none';
            if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = '🔓 Descifrando capas AES-256...'; }
            try {
                const keysResp = await fetch('data/vault_keys.json');
                const keys = await keysResp.json();
                let dekBytes = await tryUnwrapDek(val, keys.master, keys.iter);
                let mode = 'master';
                if (!dekBytes) {
                    const tempDek = await tryUnwrapDek(val, keys.temp, keys.iter);
                    if (tempDek) {
                        if (isExpired()) {
                            loginError.textContent = '⏳ La contraseña temporal de 8 días venció. Ingresa la nueva contraseña o contacta a jhonson2490@gmail.com.';
                            loginError.style.display = 'block';
                            loginInput.select();
                            return;
                        }
                        dekBytes = tempDek;
                        mode = 'temp';
                    }
                }
                if (!dekBytes) {
                    loginError.textContent = 'Contraseña incorrecta. Intenta de nuevo.';
                    loginError.style.display = 'block';
                    loginInput.select();
                    return;
                }
                await decryptAndLoadVault(dekBytes);
                sessionStorage.setItem(AUTH_KEY, JSON.stringify({ mode, dek: bytesToB64(dekBytes) }));
                loginOverlay.style.display = 'none';
                setTimeout(() => map.invalidateSize(), 100);
            } catch (err) {
                loginError.textContent = 'Error al descifrar los datos del geoportal. Recarga la página.';
                loginError.style.display = 'block';
                console.error(err);
            } finally {
                if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = '🔒 Entrar al Geoportal'; }
            }
        });
    }

    // Contador regresivo en vivo (en Herramientas GIS de Campo)
    function updateAccessCountdown() {
        const box = document.getElementById('access-countdown-box');
        const timerEl = document.getElementById('access-countdown-timer');
        const subEl = document.getElementById('access-countdown-sub');
        if (!timerEl) return;
        const diff = EXPIRY_TS - Date.now();
        if (diff <= 0) {
            timerEl.textContent = '🔒 Acceso temporal vencido';
            timerEl.style.color = '#991b1b';
            if (box) { box.style.background = '#fef2f2'; box.style.borderColor = '#fca5a5'; }
            if (subEl) subEl.textContent = 'Se requiere nueva contraseña (jhonson2490@gmail.com)';
            try {
                const st = JSON.parse(sessionStorage.getItem(AUTH_KEY) || 'null');
                if (st && st.mode === 'temp') lockPortalAndClearData();
            } catch (_) {}
            return;
        }
        const d = Math.floor(diff / 86400000);
        const h = Math.floor((diff % 86400000) / 3600000);
        const m = Math.floor((diff % 3600000) / 60000);
        const s = Math.floor((diff % 60000) / 1000);
        const pad = n => String(n).padStart(2, '0');
        timerEl.textContent = `${d}d ${pad(h)}h ${pad(m)}m ${pad(s)}s`;
        if (d === 0 && box) {
            box.style.background = '#fffbeb';
            box.style.borderColor = '#fcd34d';
            timerEl.style.color = '#92400e';
        }
    }
    updateAccessCountdown();
    setInterval(updateAccessCountdown, 1000);

    const BASE_ORIGIN = { lat: 19.54916, lon: -100.11777 }; // El Depósito, San José del Rincón

    // Paleta de 10 colores bien diferenciados por Zona de Campamento (Z0..Z9)
    const ZONA_COLORS = {
        'Z0': '#e11d48', // El Depósito (Base) - Rosa intenso
        'Z1': '#2563eb', // Valle de Bravo - Azul rey
        'Z2': '#059669', // Temascaltepec - Verde esmeralda
        'Z3': '#d97706', // Villa Luvianos - Ámbar
        'Z4': '#7c3aed', // Tejupilco - Morado
        'Z5': '#0891b2', // Amatepec - Cian
        'Z6': '#ea580c', // Sultepec - Naranja fuerte
        'Z7': '#14b8a6', // Coatepec Harinas - Turquesa
        'Z8': '#65a30d', // Tenancingo - Verde lima
        'Z9': '#db2777', // Amecameca - Magenta
    };

    const ZONA_SHORT_NAMES = {
        'Z0': 'El Depósito',
        'Z1': 'Valle de Bravo',
        'Z2': 'Temascaltepec',
        'Z3': 'Villa Luvianos',
        'Z4': 'Tejupilco',
        'Z5': 'Amatepec',
        'Z6': 'Sultepec',
        'Z7': 'Coatepec Harinas',
        'Z8': 'Tenancingo',
        'Z9': 'Amecameca',
    };

    // Coordenadas oficiales de cada campamento por Zona (para rutas exactas en Google Maps)
    const ZONA_CAMP_COORDS = {
        'Z0': { lat: 19.54916, lon: -100.11777 }, // El Depósito, San José del Rincón
        'Z1': { lat: 19.19500, lon: -100.13100 }, // Valle de Bravo
        'Z2': { lat: 19.04420, lon: -100.04420 }, // Temascaltepec
        'Z3': { lat: 18.92097, lon: -100.29608 }, // Villa Luvianos (cabecera oficial INEGI)
        'Z4': { lat: 18.90560, lon: -100.15280 }, // Tejupilco
        'Z5': { lat: 18.68170, lon: -100.18690 }, // Amatepec
        'Z6': { lat: 18.85920, lon: -99.96560 },  // Sultepec
        'Z7': { lat: 18.92560, lon: -99.76871 },  // Coatepec Harinas (cabecera oficial INEGI)
        'Z8': { lat: 18.96140, lon: -99.59190 },  // Tenancingo
        'Z9': { lat: 19.12420, lon: -98.76640 },  // Amecameca
    };

    function getZonaColor(z) {
        return ZONA_COLORS[z] || '#16a34a';
    }

    function triangleIcon(color, isSpecial) {
        if (isSpecial) {
            const sz = 22;
            return L.divIcon({
                className: 'cgl-tri-icon cgl-special-icon',
                html: `<div class="cgl-bounce-inner" style="position:relative;width:${sz}px;height:${sz}px;">
                         <svg width="${sz}" height="${sz}" viewBox="0 0 24 24" style="overflow:visible;filter:drop-shadow(0 0 4px #fde047) drop-shadow(0 1px 2px rgba(0,0,0,0.8));">
                           <polygon points="12,1 23,22 1,22" fill="${color}" stroke="#fde047" stroke-width="3.2" />
                           <polygon points="12,1 23,22 1,22" fill="none" stroke="#111827" stroke-width="1" />
                         </svg>
                         <span style="position:absolute;top:-6px;right:-6px;background:#fde047;color:#111;border:1px solid #111;border-radius:50%;width:12px;height:12px;font-size:8px;font-weight:900;display:flex;align-items:center;justify-content:center;line-height:1;">!</span>
                       </div>`,
                iconSize: [sz, sz],
                iconAnchor: [sz / 2, sz * 0.78]
            });
        }
        const sz = 15;
        return L.divIcon({
            className: 'cgl-tri-icon',
            html: `<svg width="${sz}" height="${sz}" viewBox="0 0 20 20" style="overflow:visible;filter:drop-shadow(0 1px 2px rgba(0,0,0,0.55));">
                     <polygon points="10,2 19,18 1,18" fill="${color}" stroke="#111827" stroke-width="1.5" />
                   </svg>`,
            iconSize: [sz, sz],
            iconAnchor: [sz / 2, sz * 0.78]
        });
    }

    function casetaIcon(enEscB) {
        const bg = enEscB === 'SI' ? '#b45309' : '#475569';
        const border = enEscB === 'SI' ? '#fde047' : '#e2e8f0';
        return L.divIcon({
            className: 'caseta-div-icon',
            html: `<div style="background:${bg};color:#fff;border:2px solid ${border};border-radius:6px;width:22px;height:22px;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:800;box-shadow:0 2px 5px rgba(0,0,0,0.45);" title="Caseta de peaje">$</div>`,
            iconSize: [22, 22],
            iconAnchor: [11, 11]
        });
    }

    function streetViewUrl(lat, lon) {
        return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lon}`;
    }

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

    // Siempre iniciar con mapa base Satélite
    let currentBaseKey = 'satelite';
    baseLayers[currentBaseKey].layer.addTo(map);

    // Control inteligente de etiquetas por zoom (para no saturar el visor al alejar)
    function updateLabelVisibility() {
        const z = map.getZoom();
        const el = map.getContainer();
        el.classList.toggle('hide-cgl-labels', z < 11);
        el.classList.toggle('hide-nuc-labels', z < 11);
        el.classList.toggle('hide-pc-labels', z < 12);
    }
    map.on('zoomend', updateLabelVisibility);
    updateLabelVisibility();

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

    // Helper: Info Panel + Resaltado de carretera del conglomerado seleccionado
    const infoPanel = document.getElementById('info-panel');
    const infoTitle = document.getElementById('info-title');
    const infoContent = document.getElementById('info-content');
    const highlightGroup = L.layerGroup().addTo(map);

    function clearRouteHighlight() {
        highlightGroup.clearLayers();
    }

    function highlightClusterRoute(idCgl) {
        clearRouteHighlight();
        const gj = rawData.rutas_unidas;
        if (!gj || !gj.features) return;
        const feats = gj.features.filter(f => Number(f.properties.ID_CGL) === Number(idCgl));
        if (!feats.length) return;
        // Halo oscuro debajo + línea amarilla brillante encima para máxima visibilidad sobre satélite
        L.geoJSON({ type: 'FeatureCollection', features: feats }, {
            style: { color: '#000000', weight: 9, opacity: 0.75 }
        }).addTo(highlightGroup);
        const hi = L.geoJSON({ type: 'FeatureCollection', features: feats }, {
            style: { color: '#facc15', weight: 5, opacity: 1.0 }
        }).addTo(highlightGroup);
        if (hi.getBounds().isValid()) {
            map.fitBounds(hi.getBounds().pad(0.22));
        }
    }

    document.getElementById('close-info').addEventListener('click', () => {
        infoPanel.hidden = true;
        clearRouteHighlight();
    });

    function showInfo(title, html) {
        infoTitle.textContent = title;
        infoContent.innerHTML = html;
        infoPanel.hidden = false;
    }

    function dificBadge(cat) {
        const s = (cat || '').toLowerCase();
        if (s.includes('crít') || s.includes('crit')) return `<span class="badge-crit">${cat}</span>`;
        if (s.includes('alta')) return `<span class="badge-alta">${cat}</span>`;
        if (s.includes('media')) return `<span class="badge-med">${cat}</span>`;
        return `<span class="badge-baja">${cat || 'Baja'}</span>`;
    }

    const rawData = {};
    const overlayGroups = {};
    let campCoordsByName = {};

    const OVERLAY_DEFS = [
        { key: 'conglomerados', label: '▲ Conglomerados por Zona (123)', url: 'data/conglomerados.geojson', visible: true },
        { key: 'campamentos', label: '⛺ Campamentos (por Lugar) (10)', url: 'data/campamentos.geojson', visible: true },
        { key: 'rutas_unidas', label: '🛣️ Carreteras y Rutas a CGL (123)', url: 'data/rutas_unidas.geojson', visible: true },
        { key: 'troncal', label: '🔴 Circuito Troncal (715.8 km)', url: 'data/circuito_troncal.geojson', visible: true },
        { key: 'puntos_control', label: '📍 Puntos de Control + StreetView (122)', url: 'data/puntos_control.geojson', visible: false },
        { key: 'casetas', label: '💲 Casetas de Peaje 2025 (37)', url: 'data/casetas_2025.geojson', visible: false },
        { key: 'nucleos', label: '🟩 Núcleos Agrarios (48)', url: 'data/nucleos_agrarios.geojson', visible: false },
    ];

    function buildLayer(key, gj) {
        if (key === 'conglomerados') {
            return L.geoJSON(gj, {
                pointToLayer: (feat, latlng) => {
                    const p = feat.properties;
                    return L.marker(latlng, {
                        icon: triangleIcon(getZonaColor(p.ZONA), p.ES_ESPEC === 'SI'),
                        zIndexOffset: p.ES_ESPEC === 'SI' ? 400 : 0
                    });
                },
                onEachFeature: (feat, lyr) => {
                    const p = feat.properties;
                    lyr.bindTooltip(`${p.ID_CGL}`, { permanent: true, direction: 'right', offset: [6, 0], className: 'cgl-label' });
                    lyr.on('click', () => {
                        highlightClusterRoute(p.ID_CGL);
                        const cglLat = p.Y_CGL;
                        const cglLon = p.X_CGL;
                        const hasPc = (p.Y_PC && p.Y_PC !== 0 && p.X_PC && p.X_PC !== 0);
                        const pcLat = hasPc ? p.Y_PC : cglLat;
                        const pcLon = hasPc ? p.X_PC : cglLon;
                        const campCoord = ZONA_CAMP_COORDS[p.ZONA] || BASE_ORIGIN;
                        const campLabel = ZONA_SHORT_NAMES[p.ZONA] || p.CAMPAMENTO;
                        const gmCgl = `https://www.google.com/maps/dir/?api=1&origin=${campCoord.lat},${campCoord.lon}&destination=${cglLat},${cglLon}&travelmode=driving`;
                        const gmPc = `https://www.google.com/maps/dir/?api=1&origin=${campCoord.lat},${campCoord.lon}&destination=${pcLat},${pcLon}&travelmode=driving`;
                        const svUrl = streetViewUrl(pcLat, pcLon);
                        const datHtml = (p.DATUM_PC && p.DATUM_PC.includes('NAD27'))
                            ? `<span class="badge-nad">${p.DATUM_PC} (¡revisar!)</span>`
                            : (p.DATUM_PC || 'N/D');
                        const html = `
                            <div class="mb-2 d-flex justify-content-between align-items-center">
                                <span><strong>${p.MUNICIPIO}</strong> (${p.DIVISION})</span>
                                ${dificBadge(p.CAT_DIFIC)}
                            </div>
                            <table class="info-table mb-2">
                                <tr><td>Zona / Brigada</td><td><span style="display:inline-block;width:10px;height:10px;background:${getZonaColor(p.ZONA)};border-radius:2px;margin-right:4px;"></span><strong>${p.ZONA}</strong> — ${p.BRIGADA} (Día ${p.DIA_BRIG})</td></tr>
                                <tr><td>Campamento</td><td>${campLabel}</td></tr>
                                <tr><td>Núcleo Agrario</td><td>${p.NOM_NUC} (${p.REQ_PERM})</td></tr>
                                <tr><td>Formación</td><td>${p.FOR_FOREST}</td></tr>
                                <tr><td>Mediciones / Sitios</td><td>${p.NUM_MUEST} ciclos | Último: ${p.SITIOS_ULT}/4 sitios</td></tr>
                                <tr><td>Datum PC (Original)</td><td>${datHtml} (Ciclo ${p.CICLO_PC})</td></tr>
                                <tr><td>Accesibilidad / Vía</td><td>${p.ACCESIB} — ${p.TIPO_VIA} (4x4: ${p.REQ_4X4})</td></tr>
                                <tr><td>Dist. PC → CGL</td><td><strong>${p.DIST_PC_M >= 0 ? p.DIST_PC_M + ' m' : 'Sin PC'}</strong> (Azimut ${p.AZIMUT >= 0 ? p.AZIMUT + '°' : 'N/D'})</td></tr>
                                <tr><td>Paraje</td><td>${p.PARAJE || 'N/D'}</td></tr>
                                <tr><td>Descripción PC</td><td>${p.DESC_PC || 'N/D'}</td></tr>
                                <tr><td>Dist. Campamento</td><td>${p.KM_CAMP} km ida (${p.MIN_CAMP} min) | Costo: $${p.COSTO_CP}</td></tr>
                            </table>
                            ${p.ES_ESPEC === 'SI' ? `<div class="alert alert-warning py-1 px-2 mb-2" style="font-size:0.74rem;line-height:1.25;">
                                <div><strong>⚠️ Condición especial:</strong> ${p.COND_ESP || 'Atención'}</div>
                                ${p.RECOMEND ? `<div class="mt-1"><strong>💡 Recomendación:</strong> ${p.RECOMEND}</div>` : ''}
                            </div>` : ''}
                            <div class="d-grid gap-1">
                                <a href="${gmCgl}" target="_blank" class="btn btn-sm btn-success fw-semibold">🧭 Google Maps → Conglomerado (desde ${campLabel})</a>
                                ${hasPc ? `<a href="${gmPc}" target="_blank" class="btn btn-sm btn-outline-success fw-semibold">📍 Google Maps → Punto de Control</a>` : ''}
                                <a href="${svUrl}" target="_blank" class="btn btn-sm btn-warning fw-semibold text-dark">🧍 Ver Punto de Control en Street View</a>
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
                campCoordsByName[p.NOMBRE] = { lat, lon };
                ['El Depósito (Base)', 'Valle de Bravo', 'Temascaltepec', 'Tejupilco', 'Luvianos', 'Sultepec', 'Amatepec', 'Tenancingo', 'Amecameca'].forEach(sn => {
                    if ((p.NOMBRE || '').toLowerCase().includes(sn.split(' ')[0].toLowerCase())) {
                        campCoordsByName[sn] = { lat, lon };
                    }
                });
            });
            return L.geoJSON(gj, {
                pointToLayer: (feat, latlng) => {
                    const p = feat.properties;
                    const isBase = p.ES_ORIGEN === 'SI';
                    const shortPlace = ZONA_SHORT_NAMES[p.ZONA] || p.NOMBRE;
                    const bg = getZonaColor(p.ZONA);
                    return L.marker(latlng, {
                        icon: L.divIcon({
                            className: 'camp-div-icon',
                            html: `<div style="background:${bg};color:#fff;border:2px solid #fff;border-radius:14px;padding:2px 8px;font-size:11px;font-weight:700;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.45);display:inline-block;">${isBase ? '⭐' : '⛺'} ${shortPlace}</div>`,
                            iconSize: null,
                            iconAnchor: [45, 12]
                        })
                    });
                },
                onEachFeature: (feat, lyr) => {
                    const p = feat.properties;
                    const [lon, lat] = feat.geometry.coordinates;
                    lyr.on('click', () => {
                        showInfo(`Campamento: ${ZONA_SHORT_NAMES[p.ZONA] || p.NOMBRE}`, `
                            <table class="info-table mb-2">
                                <tr><td>Localidad</td><td><strong>${p.NOMBRE}</strong></td></tr>
                                <tr><td>Zona / Brigada</td><td><strong>${p.ZONA}</strong> — ${p.BRIGADA}</td></tr>
                                <tr><td>Conglomerados</td><td>${p.NUM_CGL}</td></tr>
                                <tr><td>Dist. desde El Depósito</td><td>${p.KM_BASE} km (${p.MIN_BASE} min)</td></tr>
                            </table>
                            <a href="${streetViewUrl(lat, lon)}" target="_blank" class="btn btn-sm btn-warning w-100 fw-semibold text-dark">🧍 Ver Campamento en Street View</a>`);
                    });
                }
            });
        }

        if (key === 'rutas_unidas') {
            return L.geoJSON(gj, {
                style: { color: '#dc2626', weight: 2.6, opacity: 0.85 },
                onEachFeature: (feat, lyr) => {
                    const p = feat.properties;
                    lyr.on('click', () => {
                        showInfo(`Ruta CGL ${p.ID_CGL}`, `
                            <table class="info-table">
                                <tr><td>Red vial</td><td><strong>${p.FUENTE || 'Carretera INEGI RNC (10 Campamentos)'}</strong></td></tr>
                                <tr><td>Zona / Campamento</td><td>${p.ZONA} — ${p.CAMPAMENTO}</td></tr>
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
                style: { color: '#7f1d1d', weight: 5, opacity: 0.95 },
                onEachFeature: (feat, lyr) => {
                    lyr.bindPopup('<strong>Circuito Troncal Óptimo (10 Campamentos)</strong><br>715.8 km conectando El Depósito y los 10 campamentos.');
                }
            });
        }

        if (key === 'puntos_control') {
            return L.geoJSON(gj, {
                pointToLayer: (feat, latlng) => L.circleMarker(latlng, {
                    radius: 5.5,
                    fillColor: (feat.properties.DATUM_PC || '').includes('NAD27') ? '#f59e0b' : '#0284c7',
                    color: '#111827', weight: 1.2, fillOpacity: 0.95
                }),
                onEachFeature: (feat, lyr) => {
                    const p = feat.properties;
                    const [lon, lat] = feat.geometry.coordinates;
                    const descFull = (p.DESC_PC || p.PARAJE || 'Sin descripción');
                    // Etiqueta permanente con la Descripción PC completa (visible al acercarse z>=12)
                    lyr.bindTooltip(`<b>PC ${p.ID_CGL}</b>: ${descFull}`, { permanent: true, direction: 'right', offset: [6, 0], className: 'pc-tooltip' });
                    const svUrl = streetViewUrl(lat, lon);
                    const campCoord = ZONA_CAMP_COORDS[p.ZONA] || BASE_ORIGIN;
                    const gmCampUrl = `https://www.google.com/maps/dir/?api=1&origin=${campCoord.lat},${campCoord.lon}&destination=${lat},${lon}&travelmode=driving`;
                    lyr.on('click', () => {
                        const datHtml = (p.DATUM_PC && p.DATUM_PC.includes('NAD27'))
                            ? `<span class="badge-nad">${p.DATUM_PC}</span>` : (p.DATUM_PC || 'N/D');
                        showInfo(`Punto de Control — CGL ${p.ID_CGL}`, `
                            <table class="info-table mb-2">
                                <tr><td>Ciclo / Datum</td><td>Ciclo ${p.CICLO_PC} | ${datHtml}</td></tr>
                                <tr><td>Municipio / Zona</td><td>${p.MUNICIPIO} (${p.ZONA} — ${ZONA_SHORT_NAMES[p.ZONA] || p.CAMPAMENTO})</td></tr>
                                <tr><td>Paraje</td><td><strong>${p.PARAJE || 'N/D'}</strong></td></tr>
                                <tr><td>Descripción PC</td><td>${p.DESC_PC || 'Sin descripción registrada'}</td></tr>
                                <tr><td>Accesibilidad / Vía</td><td>${p.ACCESIB} / ${p.TIPO_VIA}</td></tr>
                                <tr><td>Dist. → CGL / Azimut</td><td><strong>${p.DIST_PC_M} m</strong> (${p.AZIMUT}°)</td></tr>
                                <tr><td>Coordenadas PC</td><td>${lat.toFixed(5)}, ${lon.toFixed(5)}</td></tr>
                            </table>
                            <div class="d-grid gap-1">
                                <a href="${gmCampUrl}" target="_blank" class="btn btn-sm btn-success fw-semibold">🧭 Ruta Google Maps (desde ${ZONA_SHORT_NAMES[p.ZONA] || p.CAMPAMENTO})</a>
                                <a href="${svUrl}" target="_blank" class="btn btn-sm btn-warning fw-semibold text-dark">🧍 Abrir en Google Street View</a>
                            </div>`);
                    });
                }
            });
        }

        if (key === 'casetas') {
            return L.geoJSON(gj, {
                pointToLayer: (feat, latlng) => L.marker(latlng, {
                    icon: casetaIcon(feat.properties.EN_ESC_B)
                }),
                onEachFeature: (feat, lyr) => {
                    const p = feat.properties;
                    const [lon, lat] = feat.geometry.coordinates;
                    lyr.bindTooltip(`💲 Caseta ${p.NOMBRE} ($${p.T_AUTO_25})`, { direction: 'top' });
                    lyr.bindPopup(`
                        <strong>💲 Caseta: ${p.NOMBRE}</strong><br>
                        ${p.SECCION || ''}<br>
                        Operador: ${p.ADMINISTRA || 'N/D'}<br>
                        Tarifa Auto 2025: <b>$${p.T_AUTO_25} MXN</b><br>
                        En Escenario Campamentos: <b>${p.EN_ESC_B}</b><br>
                        <a href="${streetViewUrl(lat, lon)}" target="_blank" class="btn btn-xs btn-warning mt-1 py-0 px-2 fw-semibold text-dark" style="font-size:0.74rem;">🧍 Ver caseta en Street View</a>`);
                }
            });
        }

        if (key === 'nucleos') {
            return L.geoJSON(gj, {
                style: { color: '#15803d', weight: 1.8, fillColor: '#22c55e', fillOpacity: 0.16 },
                onEachFeature: (feat, lyr) => {
                    const p = feat.properties;
                    const nom = p.NOM_NUC || p.NOMBRE || 'Núcleo Agrario';
                    const tipo = p.TIPO || p.TIPO_NUC || '';
                    // Etiqueta permanente en cada núcleo agrario
                    lyr.bindTooltip(`${nom}`, {
                        permanent: true,
                        direction: 'center',
                        className: 'nucleo-label'
                    });
                    lyr.bindPopup(`<strong>${nom}</strong><br>Tipo: ${tipo || 'N/D'}<br>Municipio: ${p.NOM_MUN || p.MUN_NUC || ''}`);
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

    // Build Overlay Panel + Right-Click Context Menu + Attribute Table
    const overlayPanel = document.getElementById('overlay-panel');
    const layerCheckboxes = {};
    const ctxMenu = document.getElementById('layer-context-menu');
    let ctxTargetDef = null;

    // Attribute Table elements
    const attrPanel = document.getElementById('attr-table-panel');
    const attrTitle = document.getElementById('attr-table-title');
    const attrCount = document.getElementById('attr-table-count');
    const attrFilter = document.getElementById('attr-table-filter');
    const attrThead = document.querySelector('#attr-table thead');
    const attrTbody = document.querySelector('#attr-table tbody');
    let currentTableRows = [];
    let currentTableCols = [];
    let currentTableKey = null;

    function openAttributeTable(def) {
        const gj = rawData[def.key];
        if (!gj || !gj.features || !gj.features.length) return;
        currentTableKey = def.key;
        currentTableRows = gj.features;
        currentTableCols = Object.keys(gj.features[0].properties || {});
        attrTitle.textContent = `📋 Tabla de Atributos — ${def.label}`;
        attrFilter.value = '';
        renderAttributeTable('');
        attrPanel.hidden = false;
    }

    function renderAttributeTable(query) {
        const q = (query || '').trim().toLowerCase();
        const filtered = q
            ? currentTableRows.filter(f => Object.values(f.properties || {}).some(v => String(v ?? '').toLowerCase().includes(q)))
            : currentTableRows;
        attrCount.textContent = `${filtered.length} de ${currentTableRows.length} filas`;
        attrThead.innerHTML = '<tr>' + currentTableCols.map(c => `<th>${c}</th>`).join('') + '</tr>';
        attrTbody.innerHTML = filtered.slice(0, 500).map((f, idx) => {
            const tds = currentTableCols.map(c => {
                const v = f.properties[c];
                const s = (v === null || v === undefined) ? '' : String(v);
                return `<td title="${s.replace(/"/g, '&quot;')}">${s}</td>`;
            }).join('');
            return `<tr data-fidx="${idx}">${tds}</tr>`;
        }).join('');

        // Click row -> zoom to feature on map
        attrTbody.querySelectorAll('tr').forEach((tr, i) => {
            tr.addEventListener('click', () => {
                const feat = filtered[i];
                if (!feat || !feat.geometry) return;
                const tmp = L.geoJSON(feat);
                const b = tmp.getBounds();
                if (b.isValid()) {
                    if (feat.geometry.type === 'Point') {
                        map.setView(b.getCenter(), 15);
                    } else {
                        map.fitBounds(b.pad(0.25));
                    }
                }
            });
        });
    }

    attrFilter.addEventListener('input', () => renderAttributeTable(attrFilter.value));
    document.getElementById('btn-close-table').addEventListener('click', () => { attrPanel.hidden = true; });
    document.getElementById('btn-export-csv').addEventListener('click', () => {
        if (!currentTableRows.length) return;
        const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const lines = [currentTableCols.map(esc).join(',')];
        currentTableRows.forEach(f => lines.push(currentTableCols.map(c => esc(f.properties[c])).join(',')));
        const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `${currentTableKey}_atributos.csv`;
        a.click();
    });

    document.getElementById('ctx-open-table').addEventListener('click', () => {
        ctxMenu.style.display = 'none';
        if (ctxTargetDef) openAttributeTable(ctxTargetDef);
    });
    document.getElementById('ctx-zoom-layer').addEventListener('click', () => {
        ctxMenu.style.display = 'none';
        if (ctxTargetDef && overlayGroups[ctxTargetDef.key]) {
            const b = overlayGroups[ctxTargetDef.key].getBounds();
            if (b.isValid()) map.fitBounds(b.pad(0.1));
        }
    });
    document.addEventListener('click', () => { ctxMenu.style.display = 'none'; });

    async function initLayersFromBundle(bundle) {
        if (layersInitialized) return;
        layersInitialized = true;
        overlayPanel.innerHTML = '';

        const hint = document.createElement('div');
        hint.className = 'text-muted mb-1';
        hint.style.fontSize = '0.68rem';
        hint.textContent = '💡 Clic derecho sobre cualquier capa para abrir su Tabla de Atributos.';
        overlayPanel.appendChild(hint);

        for (const def of OVERLAY_DEFS) {
            const row = document.createElement('div');
            row.className = 'layer-row';
            row.title = 'Clic derecho para abrir tabla de atributos';
            row.innerHTML = `<label><input type="checkbox" id="chk-${def.key}" ${def.visible ? 'checked' : ''}><span>${def.label}</span></label>
                             <button type="button" class="btn-dl-shp btn-open-tbl" title="Abrir tabla de atributos">📋</button>`;
            overlayPanel.appendChild(row);
            const chk = row.querySelector('input');
            layerCheckboxes[def.key] = chk;

            row.addEventListener('contextmenu', (e) => {
                e.preventDefault();
                ctxTargetDef = def;
                ctxMenu.style.left = `${Math.min(e.clientX, window.innerWidth - 220)}px`;
                ctxMenu.style.top = `${Math.min(e.clientY, window.innerHeight - 120)}px`;
                ctxMenu.style.display = 'block';
            });
            row.querySelector('.btn-open-tbl').addEventListener('click', () => openAttributeTable(def));

            const gj = bundle[def.key];
            if (gj) {
                rawData[def.key] = gj;
                const lyr = buildLayer(def.key, gj);
                overlayGroups[def.key] = lyr;
                if (def.visible) lyr.addTo(map);
            }

            chk.addEventListener('change', () => {
                const lyr = overlayGroups[def.key];
                if (!lyr) return;
                if (chk.checked) lyr.addTo(map);
                else map.removeLayer(lyr);
            });
        }
        searchIndex = bundle.search_index || [];
        if (overlayGroups.conglomerados) {
            map.fitBounds(overlayGroups.conglomerados.getBounds().pad(0.1));
        }
    }

    // Restaurar sesión activa solo si la clave sigue vigente en sessionStorage
    (async function restoreSession() {
        try {
            const saved = JSON.parse(sessionStorage.getItem(AUTH_KEY) || 'null');
            if (saved && saved.dek && (saved.mode === 'master' || (saved.mode === 'temp' && !isExpired()))) {
                await decryptAndLoadVault(b64ToBytes(saved.dek));
                if (loginOverlay) loginOverlay.style.display = 'none';
                setTimeout(() => map.invalidateSize(), 100);
            } else {
                sessionStorage.removeItem(AUTH_KEY);
            }
        } catch (_) {
            sessionStorage.removeItem(AUTH_KEY);
        }
    })();

    const btnCenterAll = document.getElementById('btn-center-all');
    if (btnCenterAll) {
        btnCenterAll.addEventListener('click', () => {
            if (overlayGroups.conglomerados && overlayGroups.conglomerados.getBounds().isValid()) {
                map.fitBounds(overlayGroups.conglomerados.getBounds().pad(0.1));
            }
        });
    }

    // Search Autocomplete (poblado solo tras descifrar la bóveda)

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
                if (m.type === 'Conglomerado') highlightClusterRoute(m.id);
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

    const btnToggle = document.getElementById('btn-toggle-sidebar');
    if (btnToggle) {
        btnToggle.addEventListener('click', () => document.getElementById('sidebar').classList.toggle('open'));
    }

    // Service Worker & Modo Mapa Offline (caché de capas + tiles de la zona visible)
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
        navigator.serviceWorker.register('./sw.js').catch(() => { });
    }

    const offlineModal = document.getElementById('offline-modal');
    const btnOpenOffline = document.getElementById('btn-open-offline');
    const btnCloseOffline = document.getElementById('btn-close-offline');
    const btnCacheTiles = document.getElementById('btn-cache-tiles');
    const btnStopCache = document.getElementById('btn-stop-cache');
    const btnClearCache = document.getElementById('btn-clear-cache');
    const selMaxZoom = document.getElementById('offline-max-zoom');
    const offlineProgWrap = document.getElementById('offline-progress-wrap');
    const offlineProgBar = document.getElementById('offline-progress-bar');
    const offlineStatusMsg = document.getElementById('offline-status-msg');
    let cancelOfflineDownload = false;

    if (btnOpenOffline && offlineModal) {
        btnOpenOffline.addEventListener('click', () => { offlineModal.style.display = 'flex'; });
    }
    if (btnCloseOffline && offlineModal) {
        btnCloseOffline.addEventListener('click', () => { offlineModal.style.display = 'none'; });
    }
    if (offlineModal) {
        offlineModal.addEventListener('click', (e) => {
            if (e.target === offlineModal) offlineModal.style.display = 'none';
        });
    }
    if (btnStopCache) {
        btnStopCache.addEventListener('click', () => {
            cancelOfflineDownload = true;
            offlineStatusMsg.textContent = 'Deteniendo descarga offline...';
        });
    }
    if (btnClearCache) {
        btnClearCache.addEventListener('click', async () => {
            if (!('caches' in window)) return;
            await caches.delete('infys2026-tiles-v2');
            await caches.delete('infys2026-tiles-v1');
            offlineProgWrap.style.display = 'block';
            offlineProgBar.style.width = '0%';
            offlineProgBar.textContent = '0%';
            offlineStatusMsg.textContent = '🗑️ Caché de mosaicos offline eliminado.';
        });
    }

    function lon2tile(lon, z) { return Math.floor((lon + 180) / 360 * Math.pow(2, z)); }
    function lat2tile(lat, z) {
        const rad = lat * Math.PI / 180;
        return Math.floor((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2 * Math.pow(2, z));
    }

    function collectLineCoords(geom, out) {
        if (!geom || !geom.coordinates) return;
        if (geom.type === 'LineString') {
            geom.coordinates.forEach(c => out.push(c));
        } else if (geom.type === 'MultiLineString') {
            geom.coordinates.forEach(ls => ls.forEach(c => out.push(c)));
        }
    }

    function buildFullVisorTileList(maxZoom, template) {
        const tileSet = new Set();
        const addTile = (z, x, y) => tileSet.add(`${z}/${x}/${y}`);

        // 1. Zoom 8..12: Cobertura completa de todo el Estado de México (todos los 10 campamentos y 123 CGL)
        let minLat = 18.45, maxLat = 19.70, minLon = -100.55, maxLon = -98.60;
        if (overlayGroups.conglomerados && overlayGroups.conglomerados.getBounds().isValid()) {
            const b = overlayGroups.conglomerados.getBounds().pad(0.08);
            minLat = b.getSouth(); maxLat = b.getNorth();
            minLon = b.getWest();  maxLon = b.getEast();
        }
        for (let z = 8; z <= Math.min(12, maxZoom); z++) {
            const xMin = lon2tile(minLon, z), xMax = lon2tile(maxLon, z);
            const yMin = lat2tile(maxLat, z), yMax = lat2tile(minLat, z);
            for (let x = xMin; x <= xMax; x++) {
                for (let y = yMin; y <= yMax; y++) addTile(z, x, y);
            }
        }

        // 2. Zoom 13..15: Corredor completo de las 123 rutas y el Circuito Troncal
        const routePts = [];
        ['rutas_unidas', 'troncal'].forEach(k => {
            const gj = rawData[k];
            if (!gj || !gj.features) return;
            gj.features.forEach(f => collectLineCoords(f.geometry, routePts));
        });
        for (let z = 13; z <= Math.min(15, maxZoom); z++) {
            const step = z === 13 ? 8 : (z === 14 ? 5 : 3);
            for (let i = 0; i < routePts.length; i += step) {
                const [lon, lat] = routePts[i];
                const tx = lon2tile(lon, z), ty = lat2tile(lat, z);
                addTile(z, tx, ty);
            }
        }

        // 3. Zoom 16..maxZoom (hasta 18): Máximo detalle satelital alrededor de los 123 CGL, 122 PC y 10 Campamentos
        const targetPts = [];
        ['conglomerados', 'campamentos', 'puntos_control'].forEach(k => {
            const gj = rawData[k];
            if (!gj || !gj.features) return;
            gj.features.forEach(f => {
                if (f.geometry && f.geometry.type === 'Point') {
                    targetPts.push(f.geometry.coordinates);
                }
            });
        });
        for (let z = 16; z <= maxZoom; z++) {
            const pad = z <= 16 ? 1 : 0;
            targetPts.forEach(([lon, lat]) => {
                const tx = lon2tile(lon, z), ty = lat2tile(lat, z);
                for (let dx = -pad; dx <= pad; dx++) {
                    for (let dy = -pad; dy <= pad; dy++) {
                        addTile(z, tx + dx, ty + dy);
                    }
                }
            });
        }

        return Array.from(tileSet).map(key => {
            const [z, x, y] = key.split('/');
            return {
                z: Number(z),
                url: template
                    .replace('{s}', 'a')
                    .replace('{z}', z)
                    .replace('{x}', x)
                    .replace('{y}', y)
                    .replace('{r}', '')
            };
        });
    }

    if (btnCacheTiles) {
        btnCacheTiles.addEventListener('click', async () => {
            if (!('caches' in window)) {
                offlineProgWrap.style.display = 'block';
                offlineStatusMsg.textContent = 'Tu navegador no soporta Cache Storage offline.';
                return;
            }
            cancelOfflineDownload = false;
            btnCacheTiles.disabled = true;
            if (btnStopCache) btnStopCache.style.display = 'inline-block';
            offlineProgWrap.style.display = 'block';
            offlineProgBar.classList.add('progress-bar-animated');
            offlineProgBar.style.width = '2%';
            offlineProgBar.textContent = '2%';
            offlineStatusMsg.textContent = 'Guardando interfaz, librerías y las 7 capas vectoriales...';

            try {
                const appCache = await caches.open('infys2026-app-v16');
                const coreUrls = [
                    './', './index.html', './css/style.css?v=3', './js/app.js?v=16',
                    './data/geoportal_vault.enc', './data/vault_keys.json',
                    'https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css',
                    'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
                    'https://unpkg.com/leaflet-draw@1.0.4/dist/leaflet.draw.css',
                    'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
                    'https://unpkg.com/leaflet-draw@1.0.4/dist/leaflet.draw.js',
                    'https://unpkg.com/shpjs@latest/dist/shp.js'
                ];
                await Promise.all(coreUrls.map(u => appCache.add(u).catch(() => { })));

                const maxZoom = Number(selMaxZoom ? selMaxZoom.value : 18);
                const template = baseLayers[currentBaseKey].layer._url;
                const tiles = buildFullVisorTileList(maxZoom, template);

                const tileCache = await caches.open('infys2026-tiles-v2');
                let done = 0;
                const BATCH = 16;
                for (let i = 0; i < tiles.length; i += BATCH) {
                    if (cancelOfflineDownload) break;
                    const slice = tiles.slice(i, i + BATCH);
                    const curZ = slice[0] ? slice[0].z : maxZoom;
                    await Promise.all(slice.map(async (item) => {
                        try {
                            const existing = await tileCache.match(item.url);
                            if (!existing) {
                                const req = new Request(item.url, { mode: 'no-cors' });
                                const resp = await fetch(req);
                                if (resp) await tileCache.put(item.url, resp);
                            }
                        } catch (_) { }
                        done++;
                    }));
                    const pct = Math.min(100, Math.round((done / Math.max(1, tiles.length)) * 100));
                    offlineProgBar.style.width = `${pct}%`;
                    offlineProgBar.textContent = `${pct}%`;
                    offlineStatusMsg.textContent = `Zoom ${curZ}/${maxZoom} — Guardados ${done.toLocaleString()} de ${tiles.length.toLocaleString()} mosaicos (${baseLayers[currentBaseKey].label})...`;
                }

                offlineProgBar.classList.remove('progress-bar-animated');
                if (cancelOfflineDownload) {
                    offlineStatusMsg.innerHTML = `⏹️ Descarga pausada: <b>${done.toLocaleString()}</b> mosaicos guardados en caché (puedes reanudar sin volver a bajar los ya guardados).`;
                } else {
                    offlineStatusMsg.innerHTML = `✅ <b>Todo el visor listo offline (Zoom 8–${maxZoom}):</b> 7 capas vectoriales + ${done.toLocaleString()} mosaicos (${baseLayers[currentBaseKey].label}) guardados en este navegador.`;
                }
            } catch (err) {
                offlineStatusMsg.textContent = `Error al guardar caché offline: ${err.message}`;
            } finally {
                btnCacheTiles.disabled = false;
                if (btnStopCache) btnStopCache.style.display = 'none';
            }
        });
    }
})();
