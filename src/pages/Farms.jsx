import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  GoogleMap,
  MarkerF,
  CircleF,
  useJsApiLoader,
} from "@react-google-maps/api";
import { useNavigation } from "../navigation/useNavigation";
import { fetchFarmList as fetchFarms, fetchZipCenter } from "../lib/farmsApi";
import { coordinates, distanceMiles, normalizeZip } from "../lib/zipLocation";
import { storageUrl, fallbackFarmLogo } from "../lib/farmPhotos";

const DEFAULT_CENTER = { lat: 47.655, lng: -122.303 };
const METERS_PER_MILE = 1609.34;

// A farm delivers to you if your ZIP is in its delivery ZIPs (same rule as the Farm page),
// or if you're inside its delivery radius.
const deliversTo = (farm, zip) => {
  const clean = normalizeZip(zip);
  if (clean && (farm.deliveryZips ?? []).includes(clean)) return true;
  return (
    farm.exactMiles != null &&
    farm.deliveryRadiusMiles != null &&
    farm.exactMiles <= farm.deliveryRadiusMiles
  );
};

// Farms without usable coordinates get no map pin (avoids pins at NaN).
const hasCoords = (farm) => coordinates(farm.lat, farm.lng) !== null;

const FILTERS = [
  { id: "delivers", label: "Delivers to me", test: deliversTo },
  { id: "pickup", label: "Pickup nearby", test: (farm) => Boolean(farm.pickup) },
  {
    id: "grass",
    label: "Grass-finished",
    test: (farm) => (farm.tags ?? []).includes("Grass-finished"),
  },
];

export default function Farms() {
  const { zip } = useNavigation();

  const { isLoaded, loadError } = useJsApiLoader({
    googleMapsApiKey: import.meta.env.VITE_GOOGLE_MAPS_API_KEY,
  });

  const [mapAuthFailed, setMapAuthFailed] = useState(false);

  useEffect(() => {
    window.gm_authFailure = () => setMapAuthFailed(true);
    return () => {
      delete window.gm_authFailure;
    };
  }, []);

  const mapFailed = Boolean(loadError) || mapAuthFailed;

  // Farm data: loading / error / ready
  const [data, setData] = useState({ status: "loading", farms: [] });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setData({ status: "loading", farms: [] });

    fetchFarms()
      .then((farms) => {
        if (!cancelled) setData({ status: "ready", farms: farms ?? [] });
      })
      .catch((err) => {
        console.error("fetchFarms failed:", err);
        if (!cancelled) setData({ status: "error", farms: [] });
      });

    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const [zipResult, setZipResult] = useState(null);
  const origin = zipResult?.zip === zip ? zipResult.point : null;
  const lookingUpZip = Boolean(zip) && zipResult?.zip !== zip;

  useEffect(() => {
    if (!zip) return;
    let current = true;
    fetchZipCenter(zip)
      .then((point) => {
        if (current) setZipResult({ zip, point });
      })
      .catch(() => {
        if (current) setZipResult({ zip, point: null });
      });
    return () => { current = false; };
  }, [zip]);

  const [sort, setSort] = useState("closest");
  const [filters, setFilters] = useState([]);
  const [hoveredId, setHoveredId] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [view, setView] = useState("list");

  const toggleFilter = (id) => {
    setFilters((prev) =>
      prev.includes(id) ? prev.filter((f) => f !== id) : [...prev, id]
    );
  };

  const farmsWithMiles = useMemo(
    () =>
      data.farms.map((farm) => {
        const exactMiles = distanceMiles(origin, farm.lat, farm.lng);

        return {
          ...farm,
          exactMiles,
          miles: exactMiles == null ? null : Math.round(exactMiles),
        };
      }),
    [data.farms, origin]
  );

  const hasDistances = farmsWithMiles.some((farm) => farm.exactMiles != null);
  const activeSort = hasDistances ? sort : "az";
  const results = useMemo(() => {
    const activeFilters = FILTERS.filter((f) => filters.includes(f.id));
    const filtered = farmsWithMiles.filter((farm) =>
      activeFilters.every((f) => f.test(farm, zip))
    );

    return [...filtered].sort((a, b) => {
      if (activeSort === "closest") {
        // Farms without a distance go last
        if (a.exactMiles == null && b.exactMiles != null) return 1;
        if (b.exactMiles == null && a.exactMiles != null) return -1;
        if (a.exactMiles != null && b.exactMiles != null && a.exactMiles !== b.exactMiles) {
          return a.exactMiles - b.exactMiles;
        }
      }
      return a.name.localeCompare(b.name);
    });
  }, [farmsWithMiles, filters, activeSort, zip]);

  const deliverCount = results.filter((farm) => deliversTo(farm, zip)).length;
  const hoveredFarm = results.find((farm) => farm.id === hoveredId) || null;
  const selectedFarm = results.find((farm) => farm.id === selectedId) || null;

  // Hovering previews a farm's delivery area; otherwise keep showing the selected one.
  const circleFarm = hoveredFarm ?? selectedFarm;

  const mapCenter = useMemo(() => origin ?? DEFAULT_CENTER, [origin]);

  const [map, setMap] = useState(null);

  const hoverPoint = circleFarm && coordinates(circleFarm.lat, circleFarm.lng);
  const hoverLat = hoverPoint?.lat;
  const hoverLng = hoverPoint?.lng;

  useEffect(() => {
    if (!map || hoverLat == null || hoverLng == null) return;
    if (!Number.isFinite(hoverLat) || !Number.isFinite(hoverLng)) return;
    map.panTo({ lat: hoverLat, lng: hoverLng });
  }, [map, hoverLat, hoverLng]);

  return (
    <div className="farm-page">
      <div className={`farms-layout farms-layout--${view}`}>
        {/* Left Panel */}
        <section className="farms-panel">
          <h1 className="farms-panel__title">
            {zip ? `Farms near ${zip}` : "Farms"}
          </h1>

          {data.status === "ready" && (
            <p className="farms-panel__count">
              {results.length} {results.length === 1 ? "farm" : "farms"}
              {zip
                ? ` · ${deliverCount} deliver to you`
                : " · Set your ZIP to see which deliver to you"}
            </p>
          )}

          <div className="farms-filters">
            <div className="farms-filters__chips">
              {FILTERS.map((filter) => {
                const active = filters.includes(filter.id);
                return (
                  <button
                    key={filter.id}
                    type="button"
                    aria-pressed={active}
                    className={`farms-chip ${active ? "is-active" : ""}`}
                    onClick={() => toggleFilter(filter.id)}
                  >
                    {filter.label}
                  </button>
                );
              })}
            </div>

            <label className="farms-sort">
              <span>Sort:</span>
              <select value={activeSort} onChange={(e) => setSort(e.target.value)}>
                <option value="closest" disabled={!hasDistances}>Closest</option>
                <option value="az">A–Z</option>
              </select>
            </label>
          </div>

          {data.status === "ready" && !hasDistances && (
            <p className="farms-panel__count" role="status">
              {!zip
                ? "Set your ZIP to sort by distance."
                : lookingUpZip
                  ? "Looking up distances…"
                  : "Distances are unavailable for this ZIP. Showing farms A–Z."}
            </p>
          )}

          {/* Loading */}
          {data.status === "loading" && (
            <ul className="farms-list" aria-busy="true" aria-label="Loading farms">
              {[0, 1, 2].map((i) => (
                <li key={i}>
                  <div className="farms-row">
                    <div className="farm-placeholder farms-row__thumb" />
                    <div className="farms-row__text">
                      <span className="farms-row__skeleton" />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {/* Error */}
          {data.status === "error" && (
            <div className="farms-state" role="alert">
              <p className="farms-state__title">Something went wrong</p>
              <p className="farms-state__text">We couldn't load the farms.</p>
              <button
                type="button"
                className="farms-state__action"
                onClick={() => setAttempt((a) => a + 1)}
              >
                Try again
              </button>
            </div>
          )}

          {/* Ready */}
          {data.status === "ready" &&
            (results.length === 0 ? (
              <div className="farms-state">
                <p className="farms-state__title">No farms match these filters</p>
                <p className="farms-state__text">
                  There are no farms that match the selected filters.
                </p>
                <button
                  type="button"
                  className="farms-state__action"
                  onClick={() => setFilters([])}
                >
                  Clear filters
                </button>
              </div>
            ) : (
              <ul className="farms-list">
                {results.map((farm) => {
                  const thumb = storageUrl(farm.photo) || fallbackFarmLogo(farm.id);
                  return (
                  <li key={farm.id}>
                    <Link
                      to={`/farms/${farm.id}`}
                      className={`farms-row ${selectedId === farm.id ? "is-selected" : ""}`}
                      onClick={() => setSelectedId(farm.id)}
                      onMouseEnter={() => setHoveredId(farm.id)}
                      onMouseLeave={() => setHoveredId(null)}
                      onFocus={() => setHoveredId(farm.id)}
                      onBlur={() => setHoveredId(null)}
                    >
                      {thumb ? (
                        <img className="farms-row__thumb" src={thumb} alt="" style={{ objectFit: "cover" }} />
                      ) : (
                        <div className="farm-placeholder farms-row__thumb" />
                      )}

                      <div className="farms-row__text">
                        <span className="farms-row__name">{farm.name}</span>
                        <span className="farms-row__location">{farm.town}</span>
                      </div>

                      {farm.miles != null && (
                        <span className="farms-row__distance">{farm.miles} MI</span>
                      )}

                      <span className="farms-row__chevron" aria-hidden="true">›</span>
                    </Link>
                  </li>
                  );
                })}
              </ul>
            ))}
        </section>

        {/* Map */}
        <section className="farms-map" aria-label="Map of farms">
          {mapFailed ? (
            <div className="farms-map__error" role="alert">
              <p>The map couldn't be loaded.</p>
              <p>You can still browse and open farms from the list.</p>
            </div>
          ) : isLoaded ? (
            <GoogleMap
              mapContainerStyle={{ width: "100%", height: "100%" }}
              center={mapCenter}
              zoom={9}
              onLoad={setMap}
              onUnmount={() => setMap(null)}
              onClick={() => setSelectedId(null)}
            >
              {circleFarm && hasCoords(circleFarm) && circleFarm.deliveryRadiusMiles != null && (
                <CircleF
                  key={circleFarm.id}
                  center={{ lat: Number(circleFarm.lat), lng: Number(circleFarm.lng) }}
                  radius={circleFarm.deliveryRadiusMiles * METERS_PER_MILE}
                  options={{
                    fillColor: "#1d4aa8",
                    fillOpacity: 0.08,
                    strokeColor: "#1d4aa8",
                    strokeWeight: 2,
                    clickable: false,
                  }}
                />
              )}

              {results.filter(hasCoords).map((farm) => {
                const hovered = farm.id === hoveredId;
                const selected = farm.id === selectedId;
                return (
                  <MarkerF
                    key={farm.id}
                    position={{ lat: Number(farm.lat), lng: Number(farm.lng) }}
                    title={farm.name}
                    animation={hovered ? window.google.maps.Animation.BOUNCE : null}
                    zIndex={hovered || selected ? 999 : undefined}
                    onClick={() => setSelectedId(farm.id)}
                  />
                );
              })}
            </GoogleMap>
          ) : (
            <div className="farm-placeholder farms-map__surface" />
          )}
        </section>

        <div className="farms-viewswitch" role="group" aria-label="Map or list view">
          <button type="button" aria-pressed={view === "map"} onClick={() => setView("map")}>
            Map
          </button>
          <button type="button" aria-pressed={view === "list"} onClick={() => setView("list")}>
            List
          </button>
        </div>
      </div>
    </div>
  );
}