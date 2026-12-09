import { distanceMiles, fetchZipLocation } from "../lib/zipLocation";
import { availablePackages, loadStock } from "../lib/cutAvailability";
// Preview IDs, names and prices match the farm pages on the farmpages branch.
const farms = [
  [1, "Lorem Ranch", "Ellensburg", 47.003, -120.5478, true, ["98105", "98101"]],
  [2, "Dolor Farm", "Enumclaw", 47.2043, -121.9915, true, ["98105", "98101"]],
  [3, "Ipsum Grazing", "Walla Walla", 46.0646, -118.343, false, []],
  [4, "Amet Cattle Co.", "Sequim", 48.0795, -123.1012, false, ["98105"]],
].map(([id, name, town, lat, lng, pickup, delivery_zips]) => ({
  id,
  name,
  town,
  lat,
  lng,
  pickup,
  delivery_zips,
}));
const previewDetails = [
  [
    "Lorem & Ipsum Dolor",
    "A family-owned Ellensburg ranch focused on rotational grazing.",
    ["Rotational grazing", "Grass-finished"],
  ],
  [
    "Jane & Tom Dolor",
    "Pasture-raised beef from Enumclaw.",
    ["Grass-fed", "Pasture raised"],
  ],
  [
    null,
    "Grass-finished cattle from southeastern Washington.",
    ["Grass-finished"],
  ],
  [null, "Locally raised beef from the Olympic Peninsula.", []],
];
for (const [i, farm] of farms.entries()) {
  const [operator, description, tags] = previewDetails[i];
  Object.assign(farm, { operator, description, tags });
}
const products = [
  [1, 2, "Ground Beef", 9.5, 2.5, 12, "Chuck", "Skillet", false, 60],
  [2, 2, "Ribeye Steak", 19.5, 1, 0, "Rib", "Grill", false, 70],
  [3, 1, "Chuck Roast", 12.5, 3, 5, "Chuck", "Braise", true, 30],
  [4, 1, "Short Ribs", 11.99, 2, 8, "Plate", "Braise", true, 35],
].map(
  ([
    id,
    farm_id,
    name,
    price_per_lb,
    approx_weight_lb,
    available_packages,
    cut_category,
    cooking_tag,
    featured,
    batch_percent_sold,
  ]) => ({
    id,
    farm_id,
    name,
    price_per_lb,
    approx_weight_lb,
    available_packages,
    cut_category,
    cooking_tag,
    featured,
    batch_percent_sold,
    status: "Live",
    in_stock: available_packages > 0,
  }),
);
export const preview =
  !import.meta.env.VITE_SUPABASE_URL && !import.meta.env.VITE_SUPABASE_ANON_KEY;
export async function loadCatalog(zip) {
  if (preview) return { farms, products, center: await fetchZipLocation(zip) };
  const { supabase } = await import("../lib/supabase");
  const [f, p, center, zones] = await Promise.all([
    supabase.from("farms").select("*"),
    supabase.from("cuts").select("*, cow_parts(name)").eq("is_live", true),
    fetchZipLocation(zip, supabase),
    supabase.from("delivery_zones").select("farm_id, zip_codes"),
  ]);
  for (const result of [f, p, zones]) if (result.error) throw result.error;
  const stock = await loadStock(supabase, p.data.map(cut => cut.id));
  return {
    farms: f.data.map((farm) => catalogFarm(farm, zones.data)),
    products: p.data.map(cut => catalogCut(cut, stock.get(cut.id))),
    center,
  };
}
// Adapt the shared Supabase schema to the shopper card fields.
export function catalogFarm(farm, zones = []) {
  return {
    ...farm,
    lat: farm.latitude,
    lng: farm.longitude,
    pickup: farm.pickup_enabled,
    delivery_zips: farm.delivery_enabled
      ? zones.filter(zone => zone.farm_id === farm.id).flatMap(zone => zone.zip_codes ?? [])
      : [],
    photo_url: farm.cover_photo,
    operator: farm.owner_names,
    description: farm.short_description,
    tags: farm.practices ?? [],
  };
}
export function catalogCut(cut, stock) {
  const available = availablePackages(cut, stock);
  return {
    ...cut,
    photo_url: cut.photo,
    price_per_lb: cut.price_per_pound,
    approx_weight_lb: cut.pounds_per_package,
    available_packages: available,
    in_stock: available > 0,
    status: cut.is_live ? "Live" : "Draft",
    cut_category: cut.cow_parts?.name ?? "",
    cooking_tag: Array.isArray(cut.cooking_tags) ? cut.cooking_tags.join(" · ") : cut.cooking_tags,
    featured: cut.is_featured,
  };
}
export function visibleCatalog(data, zip) {
  const nearest = data.farms
    .map((farm) => {
      const miles = distanceMiles(data.center, farm.lat, farm.lng) ?? Infinity;
      const offersFulfillment = !zip || farm.delivery_zips?.includes(zip) ||
        Boolean(farm.pickup && miles <= 100);
      return { ...farm, miles, offersFulfillment };
    })
    .sort((a, b) => a.miles - b.miles);
  const byId = new Map(nearest.map((f) => [String(f.id), f]));
  const items = data.products
    .map((p) => ({ ...p, farm: byId.get(String(p.farm_id)) }))
    .filter(
      (p) =>
        p.farm &&
        p.in_stock &&
        (p.status == null || p.status.toLowerCase() === "live") &&
        (p.available_packages == null || p.available_packages > 0) &&
        p.farm.offersFulfillment,
    );
  const featured = items
    .filter((p) => p.featured === true)
    .sort(
      (a, b) =>
        (a.batch_percent_sold ?? Infinity) -
          (b.batch_percent_sold ?? Infinity) ||
        (b.available_packages ?? 0) - (a.available_packages ?? 0),
    )
    .slice(0, 4);
  return { farms: nearest, items, featured, hasZipLocation: Boolean(data.center) };
}

// The producer demo and the shopper catalogue start with the same ranch.
export const previewRanch = farms[0];
