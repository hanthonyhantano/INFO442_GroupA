import { useMemo, useState } from 'react'
import { GoogleMap, MarkerF, useJsApiLoader } from '@react-google-maps/api'

// Center of Washington, shown before a farm has a pin.
const WA_CENTER = { lat: 47.4, lng: -120.5 }
const round = (n) => Math.round(n * 1e6) / 1e6

// Google's address lookup (needs the Geocoding API turned on for the key).
async function googleLookup(text) {
  const { results } = await new window.google.maps.Geocoder().geocode({ address: text, region: 'us' })
  if (!results?.length) return null
  const loc = results[0].geometry.location
  return { lat: loc.lat(), lng: loc.lng(), label: results[0].formatted_address }
}

// Free OpenStreetMap lookup, used when Google's lookup isn't available.
async function openStreetMapLookup(text) {
  const url = 'https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=us&q=' + encodeURIComponent(text)
  const response = await fetch(url, { headers: { Accept: 'application/json' } })
  if (!response.ok) return null
  const [first] = await response.json()
  return first ? { lat: Number(first.lat), lng: Number(first.lon), label: first.display_name, osm: true } : null
}

function toPoint(lat, lng) {
  if (lat === '' || lat == null || lng === '' || lng == null) return null
  const point = { lat: Number(lat), lng: Number(lng) }
  return Number.isFinite(point.lat) && Number.isFinite(point.lng) ? point : null
}

// Lets the producer place their farm on the map. Saves latitude/longitude with the profile,
// which the public Farms map uses for the pin and for distances.
export default function FarmLocation({ profile, set }) {
  const { isLoaded, loadError } = useJsApiLoader({
    googleMapsApiKey: import.meta.env.VITE_GOOGLE_MAPS_API_KEY,
  })
  const [query, setQuery] = useState(profile.location ?? '')
  const [status, setStatus] = useState('')
  const [finding, setFinding] = useState(false)

  const point = toPoint(profile.latitude, profile.longitude)
  // Re-center only when the pin moves, so the producer can pan freely otherwise.
  const center = useMemo(() => point ?? WA_CENTER, [point?.lat, point?.lng]) // eslint-disable-line react-hooks/exhaustive-deps

  function place(lat, lng, message) {
    set('latitude', round(lat))
    set('longitude', round(lng))
    setStatus(message)
  }

  async function find() {
    const text = query.trim() || profile.location?.trim()
    if (!text) {
      setStatus('Type your farm address or town first.')
      return
    }
    setFinding(true)
    setStatus('')
    try {
      let found = null
      try {
        if (window.google?.maps?.Geocoder) found = await googleLookup(text)
      } catch (error) {
        // REQUEST_DENIED here means the Geocoding API isn't enabled for this key.
        console.warn('Google address lookup failed, trying OpenStreetMap:', error?.code ?? error)
      }
      if (!found) found = await openStreetMapLookup(text)
      if (!found) {
        setStatus("We couldn't find that place. Try a fuller address, or click the map where your farm is.")
        return
      }
      place(
        found.lat,
        found.lng,
        `Pin placed at ${found.label}. Drag it to adjust, then save.` +
          (found.osm ? ' (Search by © OpenStreetMap contributors)' : ''),
      )
    } catch {
      setStatus("We couldn't search right now. Click the map where your farm is instead.")
    } finally {
      setFinding(false)
    }
  }

  return (
    <section className="fp-box">
      <h2>Map location</h2>
      <p className="fp-hint">
        Shoppers see this pin on the Farms map, and it's used to show how far away you are.
        Only the pin is saved, not the address you search.
      </p>

      <div className="fp-location-search">
        <label>
          Search your location
          <span className="fp-location-row">
            <input
              value={query}
              placeholder="Street address, town or ZIP"
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault() // don't submit the whole profile form
                  find()
                }
              }}
            />
            <button type="button" onClick={find} disabled={finding}>
              {finding ? 'Searching…' : 'Search'}
            </button>
          </span>
        </label>
      </div>

      <div className="fp-location-map">
        {loadError ? (
          <p role="alert">The map couldn't load. Check the Google Maps key, then reload.</p>
        ) : !isLoaded ? (
          <p>Loading map…</p>
        ) : (
          <GoogleMap
            mapContainerStyle={{ width: '100%', height: '100%' }}
            center={center}
            zoom={point ? 12 : 6}
            options={{ streetViewControl: false, mapTypeControl: false, fullscreenControl: false }}
            onClick={(e) => place(e.latLng.lat(), e.latLng.lng(), 'Pin moved. Save to update the Farms map.')}
          >
            {point && (
              <MarkerF
                position={point}
                draggable
                onDragEnd={(e) => place(e.latLng.lat(), e.latLng.lng(), 'Pin moved. Save to update the Farms map.')}
              />
            )}
          </GoogleMap>
        )}
      </div>

      <div className="fp-location-footer">
        <small role="status">
          {status ||
            (point
              ? `Pin at ${point.lat.toFixed(4)}, ${point.lng.toFixed(4)}`
              : 'No pin yet. Find your farm or click the map.')}
        </small>
        {point && (
          <button
            type="button"
            onClick={() => {
              set('latitude', '')
              set('longitude', '')
              setStatus('Pin removed. Save to take your farm off the map.')
            }}
          >
            Remove pin
          </button>
        )}
      </div>
    </section>
  )
}