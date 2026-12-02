/**
 * Servicio Agrometeorológico (Open-Meteo).
 */

import { ENDPOINTS, REGION_PILOT } from "../config/region_pilot.js";
import { fetchJsonWithTimeout } from "./http_client.js";
import { summarizeOpenMeteoPayload } from "../domain/weather_math.js";

export async function fetchFieldWeather(lon, lat) {
  const tz = encodeURIComponent(REGION_PILOT.timezone);
  const url =
    `${ENDPOINTS.openMeteo}?latitude=${lat}&longitude=${lon}` +
    `&current=temperature_2m,relative_humidity_2m,wind_speed_10m` +
    `&daily=precipitation_sum&past_days=30&forecast_days=7&timezone=${tz}`;

  const data = await fetchJsonWithTimeout(url, {}, 12000);
  return summarizeOpenMeteoPayload(data);
}
