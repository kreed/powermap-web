# Data Viewer GeoJSON Schema (`ohmsm` v1)

The OHMSM Data Viewer renders any standard GeoJSON `FeatureCollection` (or `Feature`) dropped onto the map, entirely client-side.

Plain GeoJSON files without metadata work out of the box with sensible defaults. To control titles, color modes, legends, marker shapes, polygon styles, filters, and popup rows, add a top-level `ohmsm` object and use the reserved feature properties below.

## Top-Level `FeatureCollection`

```json
{
  "type": "FeatureCollection",
  "ohmsm": {
    "version": 1,
    "name": "Dataset display name",
    "description": "Optional short summary",
    "source": "Optional attribution / source",
    "default_color_mode": "category",
    "color_modes": [
      {
        "id": "feeder",
        "label": "Feeders",
        "type": "direct",
        "property": "color",
        "default_color": "#9ca3af"
      },
      {
        "id": "voltage",
        "label": "Voltage",
        "type": "category",
        "property": "voltage_tier",
        "palette": {
          "34.5kV": "#e11d48",
          "26.4kV": "#d97706"
        },
        "labels": {
          "34.5kV": "34.5 kV",
          "26.4kV": "26.4 kV"
        },
        "shapes": {
          "34.5kV": "line"
        },
        "default_color": "#9ca3af",
        "label_suffix_property": "voltage_pretty"
      }
    ],
    "filters": [
      {
        "id": "unnamed",
        "label": "Unnamed in OSM",
        "property": "osm_named",
        "equals": false
      }
    ],
    "style": {
      "polygon_mode": "territory",
      "color": "#f59e0b",
      "dashed": false,
      "label_min_zoom": 11
    }
  },
  "features": []
}
```

### `ohmsm.color_modes[]`
- `id`: Shared across loaded datasets — switching color modes applies to every loaded dataset that defines a matching `id`.
- `label`: Button label in the Data Viewer bar.
- `type`:
  - `"direct"` — reads a CSS color directly from `property` (default `"color"`).
  - `"category"` — maps `property` (default `"category"`) through `palette`, producing interactive legend chips with live feature counts.
- `palette`: Ordered `{ [categoryKey]: "#rrggbb" }` map (controls legend order; only categories with count > 0 in visible datasets are displayed).
- `labels` *(optional)*: Display labels per category key (defaults to the key).
- `shapes` *(optional)*: Legend swatch shape per category (`"circle"`, `"diamond"`, `"square"`, `"line"`).
- `label_suffix_property` *(optional)*: Property appended to map labels as `label · suffix` when this mode is active.

### `ohmsm.filters[]`
Declares toggleable filter chips in the Data Viewer bar:
- `id`: Shared across loaded datasets.
- `label`: Chip label (displayed with matching feature count).
- `property` & `equals`: Exact scalar match (`string | number | boolean`).

### `ohmsm.style`
- `polygon_mode`: `"territory"` (translucent fill + outline) or `"corridor"` (higher-opacity ribbon fill).
- `color`: Fallback color when no color mode or per-feature `color` is present.
- `dashed`: Default dashed stroke for lines and territory outlines.
- `label_min_zoom`: Minimum zoom level for map labels (default `11`).

## Feature `properties`

All fields are optional; mixed geometry types (`Point`, `LineString`, `Polygon`, and their `Multi*` variants) are supported in a single file.

| Property | Type | Purpose |
| --- | --- | --- |
| `id` | `string \| number` | Selection/grouping key. Clicking a feature highlights all features sharing the same `id` in that dataset and dims others. |
| `name` | `string` | Popup title. |
| `label` | `string` | Map label (defaults to `name`). |
| `subtitle` | `string` | Secondary highlight line in the popup header. |
| `category` | `string` | Default category key for `"category"` color modes. |
| `color` | `string` | Direct hex color for `"direct"` color modes. |
| `shape` | `"circle" \| "diamond" \| "square"` | Point marker shape (default `"circle"`). |
| `size` | `"sm" \| "md" \| "lg"` | Visual emphasis for points and lines (default `"md"`). |
| `ring` | `boolean` | Draws an outer highlight ring around a point marker. |
| `polygon_mode` | `"territory" \| "corridor"` | Per-feature override of `ohmsm.style.polygon_mode`. |
| `dashed` | `boolean` | Per-feature override of `ohmsm.style.dashed`. |
| `osm` | `string` | OSM object reference (`"node/123"`, `"way/456"`, `"relation/789"`) rendered as a link in the popup. |
| `url` | `string` | Optional external reference link rendered in the popup. |
| `details` | `Record<string, string \| number \| boolean \| null>` | Ordered key/value metadata rows rendered in the popup. |

Any additional scalar properties referenced by `color_modes[].property`, `color_modes[].label_suffix_property`, or `filters[].property` are preserved for MapLibre styling and filtering.
