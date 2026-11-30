# Geoportal de Planeación INFyS 2026 — Estado de México

Geoportal web interactivo para la planeación operativa de campo de los **123 conglomerados del Inventario Nacional Forestal y de Suelos (INFyS 2026)** en el Estado de México, tomando como punto de partida **El Depósito, municipio de San José del Rincón**.

## Contenido
- **123 Conglomerados Maestros** con semáforo de dificultad operativa, Datum original del PC (`WGS84` / `NAD27`), accesibilidad, paraje, núcleos agrarios y enlaces directos de navegación a **Google Maps**.
- **Rutas Unidas** integrando **100% Red Nacional de Caminos 2025 (INEGI)** + **complementos OpenRouteService (OSM)** + **29 tramos de terracería digitalizados**.
- **9 Campamentos Temporales** (Base en El Depósito + 8 campamentos óptimos), **Circuito Troncal RNC 2025 (751.9 km)**, **Isócronas de 30 y 60 min** y **Casetas de Peaje 2025**.
- Descarga directa de todos los **Shapefiles (`.zip`)** y del libro de Excel **[Planeacion_INFyS_2026_EdoMex_RNC2025.xlsx](data/Planeacion_INFyS_2026_EdoMex_RNC2025.xlsx)**.

## Ejecución local
```bash
python server.py
```
Abrir en el navegador: `http://127.0.0.1:8080/`
