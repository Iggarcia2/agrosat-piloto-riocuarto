/**
 * Dominio Puro: Cálculos Agrometeorológicos (Bulbo Húmedo de Stull 2011, Delta-T y Lluvias).
 */

export function computeWetBulbAndDeltaT(tempC, relHumidityPct) {
  const T = tempC;
  const RH = Math.max(5, Math.min(100, relHumidityPct));
  const Tw =
    T * Math.atan(0.151977 * Math.sqrt(RH + 8.313659)) +
    Math.atan(T + RH) -
    Math.atan(RH - 1.676331) +
    0.00391838 * Math.pow(RH, 1.5) * Math.atan(0.023101 * RH) -
    4.686035;
  const deltaT = Math.max(0, T - Tw);
  return { wetBulbC: Tw, deltaT };
}

export function evaluateSprayConditions(tempC, relHumidityPct, windKmh) {
  const { deltaT } = computeWetBulbAndDeltaT(tempC, relHumidityPct);

  if (deltaT > 9.5 || windKmh > 20) {
    return {
      deltaT,
      statusClass: "spray-bad",
      title: "🔴 NO PULVERIZAR AHORA (Alta Evaporación / Viento)",
      detail: `Delta-T: ${deltaT.toFixed(1)} °C • Viento: ${windKmh.toFixed(0)} km/h (riesgo pérdida de gota o deriva)`
    };
  }
  if (deltaT < 2.0 || deltaT > 8.0 || windKmh > 15 || windKmh < 3) {
    return {
      deltaT,
      statusClass: "spray-warn",
      title: "🟡 PRECAUCIÓN AL APLICAR (Revisar boquillas/antideriva)",
      detail: `Delta-T: ${deltaT.toFixed(1)} °C • Viento: ${windKmh.toFixed(0)} km/h • Humedad: ${relHumidityPct}%`
    };
  }
  return {
    deltaT,
    statusClass: "spray-ok",
    title: "🟢 VENTANA ÓPTIMA DE PULVERIZACIÓN",
    detail: `Delta-T: ${deltaT.toFixed(1)} °C (ideal 2–8 °C) • Viento: ${windKmh.toFixed(0)} km/h`
  };
}

export function summarizeOpenMeteoPayload(data) {
  const cur = data?.current;
  if (
    typeof cur?.temperature_2m !== "number" ||
    typeof cur?.relative_humidity_2m !== "number" ||
    typeof cur?.wind_speed_10m !== "number"
  ) {
    throw new Error("Respuesta meteorológica incompleta.");
  }

  const dailyRain = data.daily?.precipitation_sum || [];
  const rain30 = dailyRain.slice(0, 30).reduce((a, b) => a + (b || 0), 0);
  const rain7Past = dailyRain.slice(23, 30).reduce((a, b) => a + (b || 0), 0);
  const rain7Next = dailyRain.slice(30, 37).reduce((a, b) => a + (b || 0), 0);

  const tempC = cur.temperature_2m;
  const rhPct = cur.relative_humidity_2m;
  const windKmh = cur.wind_speed_10m;

  const spray = evaluateSprayConditions(tempC, rhPct, windKmh);
  const cardSummary =
    `Lluvia últ. 7d: ${rain7Past.toFixed(1)} mm | 30d: ${rain30.toFixed(0)} mm | Delta-T actual: ${spray.deltaT.toFixed(1)} °C`;

  return {
    rain7Past,
    rain30,
    rain7Next,
    tempC,
    rhPct,
    windKmh,
    spray,
    cardSummary
  };
}
