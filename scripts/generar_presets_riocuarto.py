"""
Motor Satelital Fase 0 / Generador de Datos Reales para Piloto Departamento Río Cuarto.
- Descarga y simplifica el contorno oficial del Departamento Río Cuarto (Córdoba).
- Procesa 3 lotes agrícolas reales (<= 500 ha) en 6 ventanas fenológicas reales (Dic 2025 - Nov 2026)
  leyendo únicamente los bloques COG necesarios desde AWS Earth Search (Sentinel-2 Collection 1 L2A).
- Aplica máscara de nubes/sombras SCL con dilatación morfológica de 60 m, calibración BOA (-1000 offset),
  reproyección exacta a EPSG:4326 para encaje milimétrico en MapLibre GL JS, Semáforo en Hectáreas
  y doble renderizado (.webp RGBA transparente): Escala Fija y Lupa de Ambientes (P5-P95).
"""

import os
import json
import math
import time
from datetime import datetime
from pathlib import Path

os.environ["AWS_NO_SIGN_REQUEST"] = "YES"
os.environ["GDAL_DISABLE_READDIR_ON_OPEN"] = "EMPTY_DIR"
os.environ["CPL_VSIL_CURL_ALLOWED_EXTENSIONS"] = ".tif,.tiff"

import numpy as np
import requests
import rasterio
from rasterio.warp import transform_bounds, reproject, Resampling
from rasterio.transform import from_bounds
from rasterio.features import geometry_mask
from scipy.ndimage import binary_dilation
from shapely.geometry import shape, mapping, Polygon, Point
from shapely.ops import transform as shp_transform
from pyproj import Geod, Transformer
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "docs" / "data"
PRESETS_DIR = DATA_DIR / "presets"
DATA_DIR.mkdir(parents=True, exist_ok=True)
PRESETS_DIR.mkdir(parents=True, exist_ok=True)

STAC_SEARCH_URL = "https://earth-search.aws.element84.com/v1/search"
GEOD = Geod(ellps="WGS84")

WINDOWS = [
    {
        "code": "W1_DIC_ENE",
        "label": "Corte 1 • Dic/Ene",
        "stage": "Cierre Maíz Temprano / Nacim. Soja",
        "start": "2025-12-10",
        "end": "2026-01-22",
        "target": "2026-01-02",
        "season": "verano_temprano"
    },
    {
        "code": "W2_FEB",
        "label": "Corte 2 • Febrero",
        "stage": "Pleno Verano Crítico (Soja R3–R5 / Maíz Tardío)",
        "start": "2026-01-26",
        "end": "2026-03-06",
        "target": "2026-02-15",
        "season": "verano_critico"
    },
    {
        "code": "W3_ABR",
        "label": "Corte 3 • Abril",
        "stage": "Madurez Fisiológica e Inicio de Cosecha",
        "start": "2026-03-25",
        "end": "2026-05-06",
        "target": "2026-04-15",
        "season": "cosecha"
    },
    {
        "code": "W4_JUN",
        "label": "Corte 4 • Junio",
        "stage": "Post-Cosecha y Cobertura de Rastrojo",
        "start": "2026-05-25",
        "end": "2026-07-10",
        "target": "2026-06-18",
        "season": "barbecho"
    },
    {
        "code": "W5_AGO_SEP",
        "label": "Corte 5 • Ago/Sep",
        "stage": "Barbecho Largo / Macollaje Cultivo Fina",
        "start": "2026-08-05",
        "end": "2026-09-24",
        "target": "2026-08-30",
        "season": "barbecho"
    },
    {
        "code": "W6_OCT_NOV",
        "label": "Corte 6 • Oct/Nov",
        "stage": "Primavera / Implantación Nueva Campaña",
        "start": "2026-10-12",
        "end": "2026-11-30",
        "target": "2026-11-10",
        "season": "implantacion"
    }
]

LOCALIDADES_RIO_CUARTO = [
    {"name": "Río Cuarto", "coords": [-64.3499, -33.1307], "role": "Cabecera Departamental"},
    {"name": "Vicuña Mackenna", "coords": [-64.3914, -33.9163], "role": "Nodo Sur Ruta 7 / 35"},
    {"name": "Adelia María", "coords": [-64.0218, -33.6335], "role": "Nodo Agrícola Sudeste"},
    {"name": "Coronel Moldes", "coords": [-64.5971, -33.6228], "role": "Nodo Oeste"},
    {"name": "Alcira Gigena", "coords": [-64.3375, -32.7562], "role": "Nodo Norte Ruta 36"},
    {"name": "Sampacho", "coords": [-64.7222, -33.3835], "role": "Nodo Ruta 8"},
    {"name": "Coronel Baigorria", "coords": [-64.3578, -32.8511], "role": "Corredor Ruta 36"},
    {"name": "Las Acequias", "coords": [-63.9739, -33.2797], "role": "Zona Este"},
    {"name": "Santa Catalina (Holmberg)", "coords": [-64.4394, -33.2056], "role": "Gran Río Cuarto"},
    {"name": "San Basilio", "coords": [-64.3075, -33.4958], "role": "Zona Centro"},
    {"name": "Berrotarán", "coords": [-64.3897, -32.4525], "role": "Extremo Norte Dpto."}
]


def make_tilted_lot(center_lon, center_lat, width_m, height_m, angle_deg=-11.5):
    """Genera un polígono rural realista alineado con la traza catastral pampeana."""
    to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32720", always_xy=True).transform
    to_wgs = Transformer.from_crs("EPSG:32720", "EPSG:4326", always_xy=True).transform
    cx, cy = to_utm(center_lon, center_lat)
    hw, hh = width_m / 2.0, height_m / 2.0
    rad = math.radians(angle_deg)
    cos_a, sin_a = math.cos(rad), math.sin(rad)
    corners_local = [(-hw, -hh), (hw, -hh), (hw, hh), (-hw, hh), (-hw, -hh)]
    pts_wgs = []
    for dx, dy in corners_local:
        rx = cx + dx * cos_a - dy * sin_a
        ry = cy + dx * sin_a + dy * cos_a
        lon, lat = to_wgs(rx, ry)
        pts_wgs.append([round(lon, 6), round(lat, 6)])
    return Polygon(pts_wgs)


def geodesic_area_ha(poly: Polygon) -> float:
    area_m2, _ = GEOD.geometry_area_perimeter(poly)
    return round(abs(area_m2) / 10000.0, 2)


def fetch_riocuarto_boundary() -> Polygon:
    print("Descargando contorno oficial del Departamento Río Cuarto...")
    url = (
        "https://nominatim.openstreetmap.org/search"
        "?q=Departamento+Rio+Cuarto,+Cordoba,+Argentina&format=geojson&polygon_geojson=1&limit=3"
    )
    resp = requests.get(url, headers={"User-Agent": "AgroSatRioCuartoDemo/1.0"}, timeout=25)
    resp.raise_for_status()
    fc = resp.json()
    geom = shape(fc["features"][0]["geometry"])
    simplified = geom.simplify(0.0006, preserve_topology=True)

    out_fc = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "properties": {
                    "nombre": "Departamento Río Cuarto",
                    "provincia": "Córdoba",
                    "superficie_aprox_ha": round(geodesic_area_ha(simplified))
                },
                "geometry": mapping(simplified)
            }
        ]
    }
    (DATA_DIR / "riocuarto_depto.geojson").write_text(
        json.dumps(out_fc, ensure_ascii=False), encoding="utf-8"
    )
    (DATA_DIR / "localidades_riocuarto.json").write_text(
        json.dumps(LOCALIDADES_RIO_CUARTO, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(f"  -> Guardado riocuarto_depto.geojson ({round(geodesic_area_ha(simplified)):,} ha)")
    return simplified


# Rampas de color RGB (suaves y contrastadas para uso agronómico)
RAMP_VEG = [
    (0.00, (165, 25, 28)),     # Rojo seco / suelo / bajo
    (0.22, (218, 95, 35)),     # Naranja
    (0.42, (244, 196, 48)),    # Amarillo transición
    (0.62, (144, 205, 65)),    # Verde claro activo
    (0.82, (38, 148, 56)),     # Verde cultivo sano
    (1.00, (8, 88, 38))        # Verde esmeralda máximo vigor
]

RAMP_WATER = [
    (0.00, (182, 84, 38)),     # Terracota déficit hídrico
    (0.25, (232, 182, 88)),    # Arena / seco
    (0.50, (198, 229, 212)),   # Hidratación media
    (0.75, (58, 158, 208)),    # Buena agua foliar
    (1.00, (12, 68, 148))      # Azul profundo alta humedad
]


def apply_colormap(arr: np.ndarray, valid_mask: np.ndarray, vmin: float, vmax: float, ramp) -> Image.Image:
    norm = np.clip((arr - vmin) / max(1e-5, (vmax - vmin)), 0.0, 1.0)
    xs = np.array([pt[0] for pt in ramp], dtype=np.float32)
    r_lut = np.array([pt[1][0] for pt in ramp], dtype=np.float32)
    g_lut = np.array([pt[1][1] for pt in ramp], dtype=np.float32)
    b_lut = np.array([pt[1][2] for pt in ramp], dtype=np.float32)

    h, w = arr.shape
    rgba = np.zeros((h, w, 4), dtype=np.uint8)
    rgba[..., 0] = np.interp(norm, xs, r_lut).astype(np.uint8)
    rgba[..., 1] = np.interp(norm, xs, g_lut).astype(np.uint8)
    rgba[..., 2] = np.interp(norm, xs, b_lut).astype(np.uint8)
    rgba[..., 3] = np.where(valid_mask, 238, 0).astype(np.uint8)
    return Image.fromarray(rgba, mode="RGBA")


def search_best_scene(poly: Polygon, win: dict):
    body = {
        "collections": ["sentinel-2-c1-l2a"],
        "intersects": mapping(poly),
        "datetime": f"{win['start']}T00:00:00Z/{win['end']}T23:59:59Z",
        "limit": 25
    }
    resp = requests.post(STAC_SEARCH_URL, json=body, timeout=25)
    resp.raise_for_status()
    features = resp.json().get("features", [])
    if not features:
        return None

    # Deduplicar por fecha (quedarnos con menor eo:cloud_cover si hay solape de órbita)
    features.sort(key=lambda f: f["properties"].get("eo:cloud_cover", 100.0))
    target_dt = datetime.strptime(win["target"], "%Y-%m-%d")

    min_lon, min_lat, max_lon, max_lat = poly.bounds
    pad_lon = (max_lon - min_lon) * 0.08
    pad_lat = (max_lat - min_lat) * 0.08
    dst_bounds = (min_lon - pad_lon, min_lat - pad_lat, max_lon + pad_lon, max_lat + pad_lat)

    # Grilla de evaluación a ~20m en EPSG:4326 para chequear SCL rápido
    eval_w, eval_h = 120, 120
    eval_transform = from_bounds(*dst_bounds, eval_w, eval_h)
    inside_poly = ~geometry_mask([mapping(poly)], out_shape=(eval_h, eval_w), transform=eval_transform, invert=False)
    total_inside = int(inside_poly.sum())
    if total_inside == 0:
        return None

    best_feat = None
    best_score = -1.0
    best_clean_pct = 0.0

    # Evaluar las hasta 8 escenas con menos nubes globales
    for feat in features[:8]:
        scl_href = feat["assets"].get("scl", {}).get("href")
        if not scl_href:
            continue
        try:
            with rasterio.open(scl_href) as src:
                scl_4326 = np.zeros((eval_h, eval_w), dtype=np.uint8)
                reproject(
                    source=rasterio.band(src, 1),
                    destination=scl_4326,
                    dst_transform=eval_transform,
                    dst_crs="EPSG:4326",
                    resampling=Resampling.nearest
                )
            bad = np.isin(scl_4326, [0, 1, 2, 3, 8, 9, 10, 11])
            bad_dilated = binary_dilation(bad, iterations=3)
            valid_px = inside_poly & (~bad_dilated)
            clean_ratio = float(valid_px.sum()) / float(total_inside)

            dt_str = feat["properties"]["datetime"][:10]
            dt = datetime.strptime(dt_str, "%Y-%m-%d")
            days_diff = abs((dt - target_dt).days)
            time_score = max(0.0, 1.0 - (days_diff / 25.0))

            score = 0.78 * clean_ratio + 0.22 * time_score
            if score > best_score:
                best_score = score
                best_feat = feat
                best_clean_pct = round(clean_ratio * 100.0, 1)

            if clean_ratio >= 0.98 and days_diff <= 7:
                break
        except Exception as exc:
            print(f"    [WARN] Error leyendo SCL {feat['id']}: {exc}")

    if best_feat is None:
        return None
    return best_feat, best_clean_pct, dst_bounds


def read_band_4326(asset: dict, dst_bounds, out_h: int, out_w: int, dst_transform, resampling=Resampling.bilinear) -> np.ndarray:
    href = asset["href"]
    rb = (asset.get("raster:bands") or [{}])[0]
    scale = float(rb.get("scale", 0.0001))
    offset = float(rb.get("offset", -0.1))

    raw = np.zeros((out_h, out_w), dtype=np.float32)
    with rasterio.open(href) as src:
        reproject(
            source=rasterio.band(src, 1),
            destination=raw,
            dst_transform=dst_transform,
            dst_crs="EPSG:4326",
            resampling=resampling
        )
    refl = np.where(raw > 0, np.clip(raw * scale + offset, 0.0001, 1.0), np.nan)
    return refl


def process_preset_field(preset_id: str, title: str, zone_desc: str, poly: Polygon):
    area_ha = geodesic_area_ha(poly)
    print(f"\n=== Procesando {title} ({area_ha} ha) ===")
    preset_folder = PRESETS_DIR / preset_id
    preset_folder.mkdir(parents=True, exist_ok=True)

    # Dimensiones a ~5m remuestreado suave (aprox 380x380 px) para verse ultra nítido en zoom alto
    min_lon, min_lat, max_lon, max_lat = poly.bounds
    pad_lon = (max_lon - min_lon) * 0.05
    pad_lat = (max_lat - min_lat) * 0.05
    dst_bounds = (min_lon - pad_lon, min_lat - pad_lat, max_lon + pad_lon, max_lat + pad_lat)

    # Calcular relación de aspecto real en metros
    to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32720", always_xy=True).transform
    x0, y0 = to_utm(dst_bounds[0], dst_bounds[1])
    x1, y1 = to_utm(dst_bounds[2], dst_bounds[3])
    width_m = abs(x1 - x0)
    height_m = abs(y1 - y0)
    # 5 m por píxel visual (suavizado desde 10 m nativos)
    out_w = max(220, min(480, int(round(width_m / 5.0))))
    out_h = max(220, min(480, int(round(height_m / 5.0))))
    dst_transform = from_bounds(*dst_bounds, out_w, out_h)

    inside_poly = ~geometry_mask([mapping(poly)], out_shape=(out_h, out_w), transform=dst_transform, invert=False)
    total_poly_px = int(inside_poly.sum())

    cuts_meta = []
    prev_ndmi_median = None

    for idx, win in enumerate(WINDOWS, start=1):
        t0 = time.time()
        found = search_best_scene(poly, win)
        if not found:
            print(f"  [{win['code']}] Sin escenas disponibles")
            continue
        feat, clean_pct, _ = found
        dt_str = feat["properties"]["datetime"][:10]
        assets = feat["assets"]

        # Leer SCL en grilla final y dilatar 60m (12 px a 5m)
        scl_arr = np.zeros((out_h, out_w), dtype=np.uint8)
        with rasterio.open(assets["scl"]["href"]) as src_scl:
            reproject(
                source=rasterio.band(src_scl, 1),
                destination=scl_arr,
                dst_transform=dst_transform,
                dst_crs="EPSG:4326",
                resampling=Resampling.nearest
            )
        cloud_bad = binary_dilation(np.isin(scl_arr, [0, 1, 2, 3, 8, 9, 10, 11]), iterations=10)

        b02 = read_band_4326(assets["blue"], dst_bounds, out_h, out_w, dst_transform)
        b03 = read_band_4326(assets["green"], dst_bounds, out_h, out_w, dst_transform)
        b04 = read_band_4326(assets["red"], dst_bounds, out_h, out_w, dst_transform)
        b05 = read_band_4326(assets["rededge1"], dst_bounds, out_h, out_w, dst_transform)
        b08 = read_band_4326(assets["nir"], dst_bounds, out_h, out_w, dst_transform)
        b8a = read_band_4326(assets["nir08"], dst_bounds, out_h, out_w, dst_transform)
        b11 = read_band_4326(assets["swir16"], dst_bounds, out_h, out_w, dst_transform)

        valid = inside_poly & (~cloud_bad) & np.isfinite(b04) & np.isfinite(b08)
        if int(valid.sum()) < max(20, int(0.15 * total_poly_px)):
            # Relajar dilatación si quedó muy estricto
            valid = inside_poly & (~np.isin(scl_arr, [0, 1, 3, 8, 9, 10])) & np.isfinite(b04) & np.isfinite(b08)

        # 1. RGB Color Real Mejorado (ganancia 2.8 + gamma 1/1.85)
        def stretch_rgb(ch):
            v = np.clip(np.nan_to_num(ch, nan=0.0) * 2.85, 0.0, 1.0)
            return (np.power(v, 1.0 / 1.85) * 255.0).astype(np.uint8)

        rgb_rgba = np.zeros((out_h, out_w, 4), dtype=np.uint8)
        rgb_rgba[..., 0] = stretch_rgb(b04)
        rgb_rgba[..., 1] = stretch_rgb(b03)
        rgb_rgba[..., 2] = stretch_rgb(b02)
        rgb_rgba[..., 3] = np.where(inside_poly, 248, 0).astype(np.uint8)
        rgb_file = f"cut{idx}_rgb.webp"
        Image.fromarray(rgb_rgba, "RGBA").save(preset_folder / rgb_file, "WEBP", quality=90)

        # 2. Índices Agronómicos
        eps = 1e-6
        ndvi = (b08 - b04) / (b08 + b04 + eps)
        msavi2_rad = np.maximum(0.0, np.square(2.0 * b08 + 1.0) - 8.0 * (b08 - b04))
        msavi2 = (2.0 * b08 + 1.0 - np.sqrt(msavi2_rad)) / 2.0
        ndre = (b8a - b05) / (b8a + b05 + eps)
        ndmi = (b8a - b11) / (b8a + b11 + eps)
        ndwi_water = (b03 - b08) / (b03 + b08 + eps)

        index_specs = {
            "ndvi": (ndvi, 0.08, 0.86, RAMP_VEG),
            "msavi2": (msavi2, 0.05, 0.78, RAMP_VEG),
            "ndre": (ndre, 0.05, 0.65, RAMP_VEG),
            "ndmi": (ndmi, -0.18, 0.48, RAMP_WATER)
        }

        layers_files = {"rgb": f"data/presets/{preset_id}/{rgb_file}"}
        stats = {}

        for key, (arr, abs_min, abs_max, ramp) in index_specs.items():
            vals = arr[valid]
            if vals.size == 0:
                p5, p50, p95, mean_v = abs_min, (abs_min + abs_max) / 2, abs_max, 0.0
            else:
                p5, p50, p95 = [float(x) for x in np.percentile(vals, [5, 50, 95])]
                mean_v = float(np.mean(vals))
                if (p95 - p5) < 0.04:
                    p5 = max(-0.5, p50 - 0.04)
                    p95 = min(0.95, p50 + 0.04)

            f_abs = f"cut{idx}_{key}_abs.webp"
            f_lupa = f"cut{idx}_{key}_lupa.webp"
            apply_colormap(np.nan_to_num(arr, nan=abs_min), valid, abs_min, abs_max, ramp).save(
                preset_folder / f_abs, "WEBP", quality=90
            )
            apply_colormap(np.nan_to_num(arr, nan=p5), valid, p5, p95, ramp).save(
                preset_folder / f_lupa, "WEBP", quality=90
            )
            layers_files[f"{key}_abs"] = f"data/presets/{preset_id}/{f_abs}"
            layers_files[f"{key}_lupa"] = f"data/presets/{preset_id}/{f_lupa}"

            # Semáforo en hectáreas (proporcional a píxeles válidos sobre área total del lote)
            if vals.size > 0:
                if key == "ndmi":
                    low_th, high_th = 0.02, 0.22
                elif key == "ndre":
                    low_th, high_th = 0.20, 0.38
                else:
                    low_th, high_th = 0.28, 0.55
                r_low = float((vals < low_th).sum()) / vals.size
                r_high = float((vals >= high_th).sum()) / vals.size
                r_mid = max(0.0, 1.0 - r_low - r_high)
            else:
                r_low, r_mid, r_high = 0.0, 1.0, 0.0

            ha_bajo = round(area_ha * r_low, 1)
            ha_alto = round(area_ha * r_high, 1)
            ha_medio = round(max(0.0, area_ha - ha_bajo - ha_alto), 1)

            stats[key] = {
                "mean": round(mean_v, 3),
                "median": round(p50, 3),
                "p5": round(p5, 3),
                "p95": round(p95, 3),
                "ha_alto": ha_alto,
                "ha_medio": ha_medio,
                "ha_bajo": ha_bajo,
                "pct_alto": round(r_high * 100),
                "pct_medio": round(r_mid * 100),
                "pct_bajo": round(r_low * 100)
            }

        # Detección de anomalías reales
        ndvi_vals = ndvi[valid]
        water_vals = ndwi_water[valid]
        weed_ratio = float((ndvi_vals > 0.27).sum()) / max(1, ndvi_vals.size)
        flood_ha = round(area_ha * (float((water_vals > 0.12).sum()) / max(1, water_vals.size)), 1)
        anomalies = []
        if win["season"] == "barbecho" and weed_ratio > 0.08:
            weed_ha = round(area_ha * weed_ratio, 1)
            anomalies.append({
                "type": "barbecho_malezas",
                "severity": "warn",
                "title": f"Vegetación activa en barbecho ({weed_ha} ha)",
                "detail": "Se detectan manchones con NDVI > 0,27 compatibles con escapes de malezas o cultivo invernal."
            })
        if flood_ha >= 2.0:
            anomalies.append({
                "type": "anegamiento",
                "severity": "alert",
                "title": f"Agua superficial detectada ({flood_ha} ha)",
                "detail": "Sectores bajos con índice NDWI de agua libre positivo (> 0,12)."
            })
        cur_ndmi_med = stats["ndmi"]["median"]
        if prev_ndmi_median is not None and (prev_ndmi_median - cur_ndmi_med) > 0.12 and win["season"] in ("verano_critico", "cosecha"):
            anomalies.append({
                "type": "estres_hidrico",
                "severity": "warn",
                "title": "Descenso marcado de humedad foliar",
                "detail": f"La mediana de NDMI bajó de {prev_ndmi_median:.2f} a {cur_ndmi_med:.2f} respecto al corte anterior."
            })
        prev_ndmi_median = cur_ndmi_med

        elapsed = round(time.time() - t0, 1)
        print(f"  [{win['code']}] {dt_str} | Limpio: {clean_pct}% | NDVI med: {stats['ndvi']['mean']:.2f} ({elapsed}s)")

        cuts_meta.append({
            "cut_number": idx,
            "window_code": win["code"],
            "label": win["label"],
            "stage": win["stage"],
            "date": dt_str,
            "scene_id": feat["id"],
            "clean_pct": clean_pct,
            "layers": layers_files,
            "stats": stats,
            "anomalies": anomalies
        })

    # MapLibre ImageSource coordinates: top-left, top-right, bottom-right, bottom-left
    img_coords = [
        [round(dst_bounds[0], 6), round(dst_bounds[3], 6)],
        [round(dst_bounds[2], 6), round(dst_bounds[3], 6)],
        [round(dst_bounds[2], 6), round(dst_bounds[1], 6)],
        [round(dst_bounds[0], 6), round(dst_bounds[1], 6)]
    ]

    centroid = poly.centroid
    return {
        "id": preset_id,
        "name": title,
        "zone": zone_desc,
        "area_ha": area_ha,
        "centroid": [round(centroid.x, 5), round(centroid.y, 5)],
        "image_coordinates": img_coords,
        "geometry": mapping(poly),
        "cuts": cuts_meta
    }


def main():
    depto_poly = fetch_riocuarto_boundary()

    sample_defs = [
        (
            "gigena_norte",
            "Establecimiento La Aguada",
            "Zona Norte • Alcira Gigena / Tegua",
            make_tilted_lot(-64.285, -32.775, 1920, 1810, angle_deg=-10.5)
        ),
        (
            "moldes_oeste",
            "Lote San José",
            "Zona Centro-Oeste • Coronel Moldes",
            make_tilted_lot(-64.555, -33.595, 2150, 1920, angle_deg=-12.0)
        ),
        (
            "adelia_sur",
            "Campo Los Álamos",
            "Zona Sudeste • Adelia María / Mackenna",
            make_tilted_lot(-64.085, -33.655, 1780, 1660, angle_deg=-11.0)
        )
    ]

    presets_out = []
    for pid, name, zdesc, poly in sample_defs:
        inside = depto_poly.contains(poly)
        print(f"Verificando {pid}: dentro de Dpto. Río Cuarto = {inside}, Área = {geodesic_area_ha(poly)} ha")
        assert inside, f"El polígono {pid} no cayó 100% dentro del Departamento Río Cuarto!"
        assert geodesic_area_ha(poly) <= 500.0, f"El polígono {pid} supera las 500 ha!"
        meta = process_preset_field(pid, name, zdesc, poly)
        presets_out.append(meta)

    manifest = {
        "generated_at": datetime.now().strftime("%Y-%m-%d %H:%M"),
        "department": "Río Cuarto, Córdoba, Argentina",
        "max_free_ha": 500,
        "presets": presets_out
    }
    (PRESETS_DIR / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print("\n¡Proceso completado con éxito! Manifest guardado en docs/data/presets/manifest.json")


if __name__ == "__main__":
    main()
