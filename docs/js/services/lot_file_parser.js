/**
 * Servicio de lectura y validación de archivos vectoriales de usuario (KML y GeoJSON).
 */

function parseSingleKmlText(xmlText) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, "text/xml");
  const polys = doc.getElementsByTagName("Polygon");
  if (polys.length > 1) {
    return { requiresPlusMultiLot: true };
  }

  const coordsNode = doc.getElementsByTagName("coordinates")[0];
  if (!coordsNode) {
    throw new Error("No se encontraron coordenadas de polígono en el archivo KML.");
  }

  const ring = coordsNode.textContent
    .trim()
    .split(/\s+/)
    .map((item) => {
      const parts = item.split(",");
      return [parseFloat(parts[0]), parseFloat(parts[1])];
    })
    .filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));

  if (ring.length < 3) {
    throw new Error("El polígono KML tiene menos de 3 vértices válidos.");
  }
  if (ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1]) {
    ring.push([...ring[0]]);
  }

  const nameNode = doc.getElementsByTagName("name")[0];
  return {
    requiresPlusMultiLot: false,
    name: nameNode ? nameNode.textContent.trim() : "Lote Importado KML",
    feature: { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } }
  };
}

export async function parseUploadedLotFile(file) {
  const txt = await file.text();
  const lower = file.name.toLowerCase();

  if (lower.endsWith(".kml")) {
    return parseSingleKmlText(txt);
  }

  const gj = JSON.parse(txt);
  let feat = gj;
  if (gj.type === "FeatureCollection") {
    if (!gj.features?.length) {
      throw new Error("El archivo GeoJSON no contiene polígonos.");
    }
    if (gj.features.length > 1) {
      return { requiresPlusMultiLot: true };
    }
    feat = gj.features[0];
  } else if (gj.type === "Polygon" || gj.type === "MultiPolygon") {
    feat = { type: "Feature", properties: {}, geometry: gj };
  }

  if (!feat?.geometry || (feat.geometry.type !== "Polygon" && feat.geometry.type !== "MultiPolygon")) {
    throw new Error("El archivo debe contener un polígono válido.");
  }

  return {
    requiresPlusMultiLot: false,
    name: file.name.replace(/\.[^.]+$/, ""),
    feature: feat
  };
}
