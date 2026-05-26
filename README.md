# newthrowaway.com Location Trace UI

A single-file Cloudflare Worker that renders a cyber-styled, mobile-first location trace interface for `newthrowaway.com`.

The page shows a rough network-based location from Cloudflare request metadata, then lets the visitor optionally refine that estimate with browser geolocation permission. When precise location is enabled, the UI adds a second animated marker and draws an animated connection between the network estimate and the device location.

## Preview

The UI is designed as a phone-style dashboard with:

- a live status header
- network/source metadata
- a Leaflet map
- animated radar pulse on the network estimate
- optional precise-location marker after user consent
- animated connector line between estimated and precise locations
- light, dark, and hacker/satellite visual modes

## Features

### Network-based estimate

The Worker reads Cloudflare geolocation fields from `request.cf`, including:

- `cf.city`
- `cf.region`
- `cf.country`
- `cf.latitude`
- `cf.longitude`
- `cf.asOrganization`
- `cf.timezone`

This powers the initial map position and the green network estimate marker.

### Optional precise location

Visitors can click the `⌖` button to trigger the browser geolocation permission prompt.

When permission is granted, the page:

- adds a second animated marker for the device/browser location
- shows a readable place label when reverse geocoding succeeds
- falls back to coordinates if reverse geocoding fails
- reframes the map to show both locations
- draws an animated line between the estimate and precise location

Precise location is handled client-side in the browser. The Worker does not receive or store GPS coordinates unless you add your own `fetch()` call.

### Style switcher

The `☼ / ◐ / ⌬` button cycles through three visual modes:

| Glyph | Mode | Map |
| --- | --- | --- |
| `☼` | Light | CARTO light |
| `◐` | Dark | CARTO dark |
| `⌬` | Hacker | Esri satellite imagery |

The selected style is saved in `localStorage`.

### Animated map effects

The UI includes:

- pulsing radar rings
- rotating radar sweep
- animated route trace from the source card to the map marker
- animated packet dots along the route
- animated connector between network estimate and precise device location

## Tech Stack

- Cloudflare Workers
- Leaflet
- CARTO basemap tiles
- Esri World Imagery tiles
- Browser Geolocation API
- OpenStreetMap Nominatim reverse geocoding

## Project Structure

This project can run as a single Worker file.

```text
.
├── worker.js
├── README.md
└── wrangler.toml
```

Suggested `wrangler.toml`:

```toml
name = "newthrowaway-location-ui"
main = "worker.js"
compatibility_date = "2025-01-01"
workers_dev = true
```

## Setup

Install Wrangler:

```bash
npm install -g wrangler
```

Authenticate with Cloudflare:

```bash
wrangler login
```

Create or update `wrangler.toml`, then place the Worker code in `worker.js`.

Run locally:

```bash
wrangler dev
```

Deploy:

```bash
wrangler deploy
```

## Cloudflare Notes

Cloudflare provides the rough geolocation data through the `request.cf` object. These values are approximate and may represent a network, ISP, city, CDN edge, or routing-derived location rather than the visitor’s exact physical location.

The UI intentionally labels this as a network estimate.

## Privacy Notes

This project uses two different location concepts:

1. **Network estimate**  
   Available automatically from Cloudflare request metadata. Approximate only.

2. **Precise location**  
   Available only after the visitor clicks the location button and grants browser permission.

By default, the precise browser location is only used in the client UI. It is not sent back to the Worker or stored.

If you modify the project to send precise coordinates to a server, update this README and add an appropriate privacy notice.

## Browser Requirements

Precise location requires:

- HTTPS
- a browser that supports `navigator.geolocation`
- user permission

If permission is denied or unavailable, the UI remains on the network estimate.

## Tile Providers and Attribution

The project uses third-party map tiles:

- CARTO basemaps
- Esri World Imagery
- OpenStreetMap attribution

Review provider terms before using this commercially or at scale. Keep attribution visible.

## Customization

### Change the displayed domain

Search for:

```html
newthrowaway.com
```

and replace it with your own domain or title.

### Change owner text

Search for:

```html
Ryan Stevens
```

and replace it with your preferred label.

### Change footer labels

Look for the `.loc-footer` section in the HTML and edit:

```html
src
map
logging
```

### Change default style

Search for:

```js
var saved = localStorage.getItem("nt-style") || "hacker";
```

Replace `"hacker"` with `"light"` or `"dark"`.

## Health Check

The Worker includes a simple health endpoint:

```text
/healthz
```

Expected response:

```json
{
  "ok": true,
  "service": "newthrowaway.com"
}
```

## Known Limitations

- Cloudflare geolocation is approximate.
- Browser geolocation requires explicit user permission.
- Reverse geocoding depends on the public Nominatim endpoint and may be rate-limited.
- Map tiles depend on external providers.
- Satellite imagery availability and freshness varies by region.
