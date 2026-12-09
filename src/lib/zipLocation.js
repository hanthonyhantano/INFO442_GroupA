// Load only the relevant ZIP prefix from the bundled Census Gazetteer.
const zipFiles = import.meta.glob("./zip-centers/*.csv", { query: "?raw", import: "default" });

export function normalizeZip(zip) {
  return String(zip ?? "").trim().match(/^(\d{5})(?:-\d{4})?$/)?.[1] ?? null;
}

export function coordinates(lat, lng) {
  if (lat == null || lng == null || String(lat).trim() === "" || String(lng).trim() === "") return null;
  const point = { lat: Number(lat), lng: Number(lng) };
  return Number.isFinite(point.lat) && Math.abs(point.lat) <= 90 &&
    Number.isFinite(point.lng) && Math.abs(point.lng) <= 180 ? point : null;
}

export async function fetchZipLocation(zip, client) {
  const clean = normalizeZip(zip);
  if (!clean) return null;

  if (client) {
    const { data, error } = await client.from("zip_centers")
      .select("lat,lng").eq("zip", clean).maybeSingle();
    const point = !error && coordinates(data?.lat, data?.lng);
    if (point) return point;
  }

  const rows = await zipFiles[`./zip-centers/${clean[0]}.csv`]();
  const row = rows.split("\n").find((line) => line.startsWith(clean + ","));
  if (!row) return null;
  const [, lat, lng] = row.split(",");
  return coordinates(lat, lng);
}

// Straight-line estimate from a ZIP's representative point, in miles.
export function distanceMiles(origin, lat, lng) {
  const destination = coordinates(lat, lng);
  if (!origin || !destination) return null;
  const rad = Math.PI / 180;
  const h =
    Math.sin((destination.lat - origin.lat) * rad / 2) ** 2 +
    Math.cos(origin.lat * rad) * Math.cos(destination.lat * rad) *
      Math.sin((destination.lng - origin.lng) * rad / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(Math.min(1, h)));
}
