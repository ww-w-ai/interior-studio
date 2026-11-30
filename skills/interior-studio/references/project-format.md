# Project format

Requires Python 3.8 or newer. Build with `python3 /path/to/interior-studio/scripts/build_viewer.py PROJECT_JSON OUTPUT_HTML`. The input stays editable; the output is a self-contained HTML file. An existing output is replaced atomically only after validation and assembly succeed. The output must not overwrite the input.

## Coordinates and units

All lengths and positions are millimeters. Coordinates are absolute world coordinates: X east, Z south, Y up. Footprint vertices are `[x,z]`; each wall runs from vertex `i` to `(i+1) % vertexCount`. Opening `offset` is measured along that wall from its first vertex. Rotation is degrees around +Y, following Three.js yaw. No winding direction is required.

## Schema version 1

```json
{
  "schemaVersion": 1,
  "title": "Example",
  "language": "en",
  "materials": {
    "white": {"label": "White", "color": "#eeeeee", "roughness": 0.8}
  },
  "rooms": [{
    "id": "room-1", "label": "Room",
    "footprint": [[0,0],[4000,0],[4000,3000],[0,3000]],
    "height": 2400, "floor": "white", "walls": "white", "ceiling": "white",
    "dimensionBasis": "estimate",
    "regions": {"floor": 1, "ceiling": 2, "walls": [3,4,5,6]}
  }]
}
```

- `language`: `ko` or `en`. Material IDs are nonempty strings. Each material needs `label` and `color` (`#rrggbb`); optional `roughness` is 0–1, `product` is a nonempty string, `texture` is a relative PNG/JPG/WebP path, and `tileMm` is a positive number.
- Rooms need a unique nonempty string `id`, `label`, simple footprint of at least three vertices, positive `height`, existing material IDs for `floor`, `walls`, and `ceiling`, and `dimensionBasis` of `measured`, `plan`, or `estimate`. Optional `wallMaterials` maps zero-based edge indexes to material IDs. `regions` supplies a positive integer `floor`, `ceiling`, and one `walls` ID per edge. Region and part IDs must be globally unique; retain them across revisions. Room and opening string IDs must also be globally unique and stable.
- Optional `surfaceAlternatives` maps a room surface region ID as a JSON string (for example, `"3"`) to an array of existing material IDs. Each key must be a floor, ceiling, or wall region of that same room; IDs use canonical decimal notation without leading zeroes.
- Optional `openings` entries contain unique string `id`, zero-based `wall`, nonnegative `offset` and `sill`, positive `width` and `height`, and `kind` (`door`, `window`, or `passage`). Rectangles must fit the wall and not overlap on the same wall; touching edges are allowed.
- Optional `parts` entries contain positive integer `id`, `label`, absolute `center: [x,y,z]`, positive `size: [width,height,depth]`, and `material`. Optional `rotation` is a finite number and `alternatives` is an array of material IDs.
- Optional `lights` entries contain absolute `x`, `z`, positive `kelvin` and `lumens`, and optional positive `mountHeight` in millimeters.

All numbers must be finite. Unknown fields may hold source notes and measurement derivations in the input; the builder excludes them from the HTML. Only explicitly referenced texture files are embedded, as data URLs; source paths and unrelated input photos are not embedded. Texture paths must resolve within the project JSON's directory, without `..`, URLs, or absolute paths; their extension and image signature must match. Do not reference a photo unless it is intended for distribution as a texture.

## Validation and errors

The builder rejects malformed JSON, missing or invalid required fields, invalid material references, duplicate IDs, degenerate or self-intersecting footprints, zero-length edges, out-of-range wall indexes, openings outside wall bounds or overlapping on the same wall, and invalid texture paths or files. Errors identify the field or asset and exit nonzero; no output is replaced on failure. It checks geometry and numeric validity, not measurement accuracy, furniture collisions, room containment, or compliance with building codes.
