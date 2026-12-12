import { useEffect, useState } from "react";
import { useParams, useSearchParams, Link } from "react-router-dom";
import { readDemoFarm } from "../profile/profileApi";
import { useNavigation } from "../navigation/useNavigation";
import { contentFor } from "../lib/products";
import { supabase } from "../lib/supabase";

// Farm images come from the Supabase "farm_photos" storage bucket.
import { storageUrl, fallbackFarmLogo, fallbackFarmCover } from "../lib/farmPhotos";
import { availablePackages, loadStock } from "../lib/cutAvailability";

// ZIPs can come back from Supabase in many shapes: ["98926"], [98926],
// "98926, 98922", "{98926,98922}" or '["98926"]'. Pull out every number and
// compare them as 5-digit strings (so 2108 still matches "02108").
function normalizeZip(value) {
  const z = String(value ?? "").trim();
  return /^\d{1,5}$/.test(z) ? z.padStart(5, "0") : z;
}
function zipList(value) {
  const items = Array.isArray(value) ? value : value == null ? [] : [value];
  return items
    .flatMap((item) => String(item).match(/\d{1,5}/g) ?? [])
    .map(normalizeZip);
}

// 0 = Sun, 1 = Mon, 2 = Tue, 3 = Wed, 4 = Thu, 5 = Fri, 6 = Sat
function getNextDeliveryDate(weekdays, leadDays = 1, from = new Date()) {
  if (!weekdays || weekdays.length === 0) return null;
  const firstDay = Math.max(1, Number(leadDays) || 1);
  for (let offset = firstDay; offset < firstDay + 7; offset++) {
    const d = new Date(from);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + offset);
    if (weekdays.includes(d.getDay())) return d;
  }
  return null;
}

// Turns day names from pickup_locations.days (["Sat"], ["Saturday"], "sat") into weekday numbers.
const DAY_INDEX = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
function dayNamesToWeekdays(days) {
  const list = Array.isArray(days) ? days : typeof days === "string" ? days.split(/[,\s]+/) : [];
  return list
    .map((d) => DAY_INDEX[String(d).trim().slice(0, 3).toLowerCase()])
    .filter((n) => n !== undefined);
}

// [6, 3] -> "Wednesdays & Saturdays" (Monday-first order); all seven -> "Every day"
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
function formatWeekdays(weekdays) {
  const unique = [...new Set(weekdays)].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  if (unique.length === 7) return "Every day";
  const names = unique.map((d) => `${DAY_NAMES[d]}s`);
  return names.length > 1
    ? `${names.slice(0, -1).join(", ")} & ${names[names.length - 1]}`
    : names[0];
}

function formatDeliveryDate(date) {
  return date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

// Money columns can be numeric (15) or text ("$15") — show both as "$15".
function formatMoney(value) {
  if (value === null || value === undefined || value === "") return "";
  if (typeof value === "number") return `$${Number.isInteger(value) ? value : value.toFixed(2)}`;
  return value;
}

// Supabase farms columns -> what the page renders.
// Columns that don't exist in farms yet (delivery_zips, delivery_weekdays,
// delivery_fee, photos) are still read, so adding them later just works.
function mapFarmRow(row, zip) {
  const shopperZip = normalizeZip(zip);
  const zones = row.delivery_zones ?? [];
  // Owen's Farm Profile saves delivery areas in delivery_zones; older farms
  // only have farms.delivery_zips. Use both.
  const deliveryZips = [
    ...new Set([...zipList(row.delivery_zips), ...zones.flatMap((z) => zipList(z.zip_codes))]),
  ];
  const zone = zones.find((z) => zipList(z.zip_codes).includes(shopperZip));
  // Next delivery: from delivery_weekdays if you add it, otherwise
  // today + the farm's lead time.
  const weekdays = zone ? dayNamesToWeekdays(zone.delivery_days) : row.delivery_weekdays ?? [];
  const leadDays = row.delivery_lead_time_days;
  const leadDate =
    leadDays != null
      ? (() => {
          const d = new Date();
          d.setHours(0, 0, 0, 0);
          d.setDate(d.getDate() + leadDays);
          return d;
        })()
      : null;

  return {
    id: row.id,
    name: row.name,
    coverUrl: storageUrl(row.cover_photo) || fallbackFarmCover(),
    logoUrl: storageUrl(row.logo) || fallbackFarmLogo(row.id),
    town: [row.town, row.state].filter(Boolean).join(", "),
    owners: row.owner_names ?? "",
    founded: row.year_founded ?? null,
    story: row.story ?? row.short_description ?? "",
    tags: row.practices ?? [],
    photos: (row.farm_photos ?? [])
      .slice()
      .sort((a, b) => a.position - b.position)
      .map((p) => p.image)
      .concat(row.photos ?? [])
      .map((p) => storageUrl(p))
      .filter(Boolean),
    delivery: {
      enabled: row.delivery_enabled !== false,
      zips: deliveryZips,
      nextDate: weekdays.length ? getNextDeliveryDate(weekdays, leadDays) : leadDate,
      fee: formatMoney(zone?.fee ?? row.delivery_fee),
      minimum: formatMoney(row.delivery_minimum == null ? null : Number(row.delivery_minimum)),
    },
    pickupEnabled: row.pickup_enabled !== false,
    pickups: (row.pickups ?? []).map((p) => {
      const weekdays = dayNamesToWeekdays(p.days);
      return {
        id: p.id,
        name: p.name,
        address: p.address ?? "",
        days: weekdays.length ? formatWeekdays(weekdays) : "",
        nextDate: getNextDeliveryDate(weekdays),
        times: p.times ?? "",
      };
    }),
    contact: {
      email: row.contact_email ?? "",
      phone: row.contact_phone ?? "",
    },
  };
}

async function fetchFarmCuts(farmId) {
  const result = await supabase.from("cuts")
    .select("id, name, photo, price_per_pound, pounds_per_package, is_live")
    .eq("farm_id", farmId)
    .eq("is_live", true)
    .order("name");
  if (result.error) return result;
  const stock = await loadStock(supabase, result.data.map(row => row.id));
  return { data: result.data.map(row => ({
    ...row, availablePackages: availablePackages(row, stock.get(row.id)),
  })) };
}

// A Supabase cuts row -> what a product card needs. Same sources as the
// product page: id/price/stock/weight from Supabase, image local-first.
function mapCutRow(row) {
  const content = contentFor(row.name);
  return {
    id: row.id, // cuts.id, the id the product page and cart use
    name: row.name,
    photoUrl: storageUrl(row.photo, "produtcut-photos") || content.photoUrl,
    pricePerLb: Number(row.price_per_pound) || 0,
    defaultSize: Number(row.pounds_per_package) || content.defaultSize,
    availablePackages: row.availablePackages,
  };
}

async function fetchFarm(id, zip, demo) {
  if (!Number.isFinite(id)) return { farm: null, products: [] };

  if (demo) {
    const row = await readDemoFarm();
    if (String(row.id) !== String(id)) return { farm: null, products: [] };
    row.pickups = row.pickup_locations;
    row.delivery_zips = row.delivery_zones.flatMap(z => z.zip_codes);
    return { farm: mapFarmRow(row, zip), products: [] };
  }
  const [farmRes, cutsRes] = await Promise.all([
    supabase
      .from("farms")
      .select("*, pickups:pickup_locations(*), delivery_zones(delivery_days,zip_codes,fee), farm_photos(image,position)")
      .eq("id", id)
      .maybeSingle(),
    fetchFarmCuts(id),
  ]);

  if (farmRes.error) throw farmRes.error;
  if (cutsRes.error) throw cutsRes.error;
  if (!farmRes.data) return { farm: null, products: [] };

  const farm = mapFarmRow(farmRes.data, zip);
  const products = (cutsRes.data ?? []).map(mapCutRow);
  return { farm, products };
}

export default function FarmPage() {
  const { zip } = useNavigation();
  const { farmId } = useParams();
  const [params] = useSearchParams();
  const demo = params.get("profilePreview") === "demo";
  const [state, setState] = useState({ status: "loading", farm: null, products: [] });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading", farm: null, products: [] });
    fetchFarm(parseInt(farmId, 10), zip, demo)
      .then(({ farm, products }) => {
        if (!cancelled) setState({ status: farm ? "ready" : "notfound", farm, products });
      })
      .catch(() => {
        if (!cancelled) setState({ status: "error", farm: null, products: [] });
      });
    return () => { cancelled = true; };
  }, [farmId, attempt, zip, demo]);

  if (state.status === "notfound") {
    return (
      <div className="farm-page">
        <div className="farm-container farm-notice">
          <h1 className="farm-notice__title">This farm isn't on Cat Cow</h1>
          <p className="farm-notice__text">We couldn't find the farm you're looking for.</p>
          <Link to="/farms" className="farm-notice__action">Back to Farms</Link>
        </div>
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className="farm-page">
        <div className="farm-container farm-notice">
          <h1 className="farm-notice__title">Something went wrong. Try again.</h1>
          <button className="farm-notice__action" onClick={() => setAttempt((a) => a + 1)}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  if (state.status === "loading") {
    return (
      <div className="farm-page" aria-busy="true">
        <section className="farm-hero">
          <div className="farm-placeholder farm-hero__image" />
        </section>
        <div className="farm-container">
          <div className="farm-layout">
            <main>
              <section className="farm-intro">
                <div className="farm-placeholder farm-intro__avatar" />
                <div className="farm-intro__text">
                  <span className="farm-bar" style={{ width: 200 }} />
                </div>
              </section>
              <div className="farm-skeleton-text">
                <span /><span /><span style={{ width: "60%" }} />
              </div>
            </main>
            <aside className="farm-side">
              <div className="farm-card"><span className="farm-bar" /></div>
            </aside>
          </div>
        </div>
      </div>
    );
  }

  const { farm, products } = state;
  const inStock = products.filter((p) => p.availablePackages > 0);
  const shopperZip = normalizeZip(zip);
  const deliversAnywhere = farm.delivery.enabled && farm.delivery.zips.length > 0;
  const deliversToZip = deliversAnywhere && !!zip && farm.delivery.zips.includes(shopperZip);
  const hasPickups = farm.pickupEnabled && farm.pickups.length > 0;

  const nextDelivery = farm.delivery.nextDate;
  const deliveryMeta = [
    nextDelivery && `Next delivery ${formatDeliveryDate(nextDelivery)}`,
    farm.delivery.fee &&
      (farm.delivery.fee === "$0" ? "Free delivery" : `${farm.delivery.fee} delivery fee`),
    farm.delivery.minimum && `${farm.delivery.minimum} minimum order`,
  ]
    .filter(Boolean)
    .join(" · ");

  let noDeliveryTitle;
  let noDeliveryText;
  if (!zip) {
    noDeliveryTitle = deliversAnywhere ? "Delivery" : "Pickup only";
    noDeliveryText = deliversAnywhere
      ? "Set your ZIP to see if this farm delivers to you."
      : "This farm offers pickup.";
  } else if (deliversAnywhere) {
    // The farm delivers, just not to this ZIP, so it isn't "pickup only".
    noDeliveryTitle = `No delivery to ${zip}`;
    noDeliveryText = hasPickups
      ? `${farm.name} delivers to other areas. Pickup is available below.`
      : `${farm.name} delivers to other areas, but not ${zip} yet.`;
  } else if (hasPickups) {
    noDeliveryTitle = "Pickup only";
    noDeliveryText = `${farm.name} doesn't deliver to ${zip}. Pickup is available below.`;
  } else {
    noDeliveryTitle = "Not available in your area";
    noDeliveryText = `${farm.name} doesn't deliver to ${zip} and has no pickup locations right now.`;
  }

  const meta = [farm.town, farm.owners, farm.founded && `Since ${farm.founded}`]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="farm-page">
      <section className="farm-hero">
        {farm.coverUrl ? (
          <img className="farm-hero__image" src={farm.coverUrl} alt="" style={{ objectFit: "cover" }} />
        ) : (
          <div className="farm-placeholder farm-hero__image" />
        )}
        <Link to="/farms" className="farm-back-link">← All farms</Link>
      </section>

      <div className="farm-container">
        <div className="farm-layout">
          <main>
            <section className="farm-intro">
              {farm.logoUrl ? (
                <img className="farm-intro__avatar" src={farm.logoUrl} alt={`${farm.name} logo`} />
              ) : (
                <div className="farm-placeholder farm-intro__avatar" />
              )}
              <div className="farm-intro__text">
                <h1 className="farm-intro__name">{farm.name}</h1>
                <div className="farm-intro__meta">{meta}</div>
              </div>
            </section>

            {farm.tags.length > 0 && (
              <div className="farm-tags">
                {farm.tags.map((tag) => (
                  <span key={tag} className="farm-tag farm-tag--blue">{tag}</span>
                ))}
              </div>
            )}

            <h2 className="farm-sr-only">About the farm</h2>
            <p className="farm-description">{farm.story}</p>

            {farm.photos.length > 0 && (
              <div className="farm-gallery">
                {farm.photos.slice(0, 4).map((url, index) => (
                  <img key={index} className="farm-gallery__item" src={url} alt="" />
                ))}
              </div>
            )}

            <section className="farm-stock">
              <div className="farm-stock__header">
                <h2 className="farm-stock__title">
                  In stock{inStock.length > 0 && ` · ${inStock.length}`}
                </h2>
                <Link to={`/shop?farm=${farm.id}`} className="farm-stock__link">
                  Shop all →
                </Link>
              </div>

              {inStock.length === 0 ? (
                <p className="farm-stock__empty">
                  {farm.name} has no products available right now.
                </p>
              ) : (
                <div className="farm-stock__grid">
                  {inStock.map((p) => (
                    <Link key={p.id} to={`/shop/product/${p.id}`} className="farm-product">
                      {p.photoUrl ? (
                        <img className="farm-product__image" src={p.photoUrl} alt={p.name} />
                      ) : (
                        <div className="farm-placeholder farm-product__image" />
                      )}
                      <div className="farm-product__body">
                        <div className="farm-product__name">{p.name}</div>
                        <div className="farm-product__meta">
                          ${p.pricePerLb.toFixed(2)}/lb · ≈ {p.defaultSize} lb
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </section>
          </main>

          <aside className="farm-side">
            {deliversToZip ? (
              <div className="farm-card farm-card--delivery">
                <div className="farm-delivery__title">
                  <span className="farm-delivery__dot" />
                  Delivers to {zip}
                </div>
                {deliveryMeta && <div className="farm-delivery__meta">{deliveryMeta}</div>}
              </div>
            ) : (
              <div className="farm-card farm-card--delivery-none">
                <div className="farm-card__title">{noDeliveryTitle}</div>
                <div className="farm-delivery__meta">{noDeliveryText}</div>
              </div>
            )}
            
              {!hasPickups && deliversAnywhere && (
              <div className="farm-card">
                <div className="farm-card__title">Delivery only</div>
                <div className="farm-delivery__meta">
                  {!zip
                    ? `${farm.name} doesn't offer pickup. Set your ZIP to see if it delivers to you.`
                    : deliversToZip
                    ? `${farm.name} doesn't offer pickup. Orders are delivered to ${zip}.`
                    : `${farm.name} doesn't offer pickup and doesn't deliver to ${zip} yet.`}
                </div>
              </div>
            )}
            
            {hasPickups && (
              <div className="farm-card">
                <div className="farm-card__title">Pickup</div>
                <div className="farm-pickup">
                  {farm.pickups.map((p) => (
                    <div key={p.id} className="farm-pickup__item">
                      {/* <div className="farm-placeholder farm-pickup__thumb" />  UNSURE WHAT THIS THUMBNAIL WOULD BE IN THE FIGMA*/} 
                      <div className="farm-pickup__text">
                        <span className="farm-pickup__name">{p.name}</span>
                        <span className="farm-pickup__detail">{p.address}</span>
                        {(p.days || p.times) && (
                          <span className="farm-pickup__detail">
                            {[p.days, p.times].filter(Boolean).join(" · ")}
                          </span>
                        )}
                        {p.nextDate && (
                          <span className="farm-pickup__detail">
                            Next: {formatDeliveryDate(p.nextDate)}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="farm-card">
              <div className="farm-card__title">Contact</div>
              <div className="farm-contact__line">
                <a href={`mailto:${farm.contact.email}`}>{farm.contact.email}</a>
              </div>
              <div className="farm-contact__line">
                <a href={`tel:${farm.contact.phone}`}>{farm.contact.phone}</a>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}