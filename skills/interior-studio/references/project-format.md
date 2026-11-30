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

- `language`: `ko` or `en`. Material IDs are nonempty strings. Each material needs `label` and `color` (`#rrggbb`); optional `roughness` is 0–1, `product` is a nonempty string, `texture` is a relative PNG/JPG/WebP path, and `tileMm` is a positive number or `[w,h]`.
- Rooms need a unique nonempty string `id`, `label`, simple footprint of at least three vertices, positive `height`, existing material IDs for `floor`, `walls`, and `ceiling`, and `dimensionBasis` of `measured`, `plan`, or `estimate`. Optional `wallMaterials` maps zero-based edge indexes to material IDs. `regions` supplies a positive integer `floor`, `ceiling`, and one `walls` ID per edge. Region and part IDs must be globally unique; retain them across revisions. Room and opening string IDs must also be globally unique and stable.
- Optional `surfaceAlternatives` maps a room surface region ID as a JSON string (for example, `"3"`) to an array of existing material IDs. Each key must be a floor, ceiling, or wall region of that same room; IDs use canonical decimal notation without leading zeroes.
- Optional `openings` entries contain unique string `id`, zero-based `wall`, nonnegative `offset` and `sill`, positive `width` and `height`, and `kind` (`door`, `window`, or `passage`). Rectangles must fit the wall and not overlap on the same wall; touching edges are allowed.
- Optional `parts` entries contain positive integer `id`, `label`, absolute `center: [x,y,z]`, positive `size: [width,height,depth]`, and `material`. Optional `rotation` is a finite number and `alternatives` is an array of material IDs.
- Optional `lights` entries contain absolute `x`, `z`, positive `kelvin` and `lumens`, and optional positive `mountHeight` in millimeters.

### Optional visual fields (all backward compatible)

- Material `kind`: `wood`, `wallpaper`, `paint`, `tile`, `stone`, `fabric`, `metal`, `glass`, `sheer` (translucent curtain), `screen` (dark glossy), `plain`. Without `kind` the viewer infers it from the id, label and product. With no `texture` file, `wood`, `wallpaper`, `paint`, `tile`, `stone`, `fabric` and `sheer` get a procedural texture. `tileMm` is the texture pitch: a number, or `[width,height]` (a `600×300` tile is `[600,300]`). Also `opacity` 0–1 and `grain` (`horizontal` default, or `vertical` for wall panels).
- Room `skirting`: `false` to omit, or `{"material": id, "height": mm}`. Default: 80 mm white skirting where floor meets non-tile walls. Room `view`: `{"eye":[x,z],"target":[x,z],"fov":degrees}` fixes the opening camera (eye height 1,600 mm). Omit it by default: the viewer scores doorway, corner and mid-wall positions and opens on the one that shows the most floor and main furniture. Set `view` only when the user asks for a specific viewpoint.
- Opening `material` (door leaf and casing, or window frame), door `hinge` (`start` default, `end`) and `swing` (`in` default, `out`), window `mullions` (vertical bars, integer). Doors render a leaf with a vertical lever handle, closed by default (the viewer's Open doors button swings them). Windows render frame, stool, translucent glass and a sky behind it.
- Part `shape`: `box` (default), `roundedBox` with `radius` mm, `cylinder` (elliptical from width and depth) with optional `taper` 0.05–1 (top/bottom radius). Part `group`: a string naming the furniture item the part belongs to (one pin and one label prefix per group). A scale person (170 cm, standing, sitting or lying) is a viewer toggle, not project data.
- Part `type` + `params` + `materials`: a furniture-library item instead of a box. `size` is the item's bounding box in its own frame (width along local x, depth along local z), `center` its bounding-box centre, `rotation` the yaw. The front faces local +z, so rotation 0 faces south, 90 faces east, 180 north, -90 west. `materials` maps a slot to a material ID; the part's `material` fills the first slot. An unknown type or a library failure draws a box.

| type | slots (first is primary) | params [default] |
| --- | --- | --- |
| person | shirt, trousers, skin, hair, shoe | pose standing/sitting/lying; heightMm [1700]; color |
| bed | frame, bedding, headboard | headboard upholstered/panel/none; pillows; legs; frameHeight; mattressHeight |
| nightstand | body, front, handle | drawers [2]; legs; handle knob/horizontal/none |
| sofa, armchair | fabric, cushion, legs | seats [by width]; arms; armWidth; legHeight; color |
| coffee_table | top, legs | shape rect/round; base legs/pedestal; shelf |
| rug | fabric, border | shape rect/round; color; borderColor; border |
| dining_table | top, legs | shape rect/round/oval; base legs/pedestal |
| dining_chair | frame, seat | upholstered; color |
| bar_chair | wood, back, metal | backrest; footrest; seatHeight |
| stool | seat, legs | round; legs; footrest |
| desk | top, legs, drawer | drawers [0]; panelSides; legs 4/panel |
| office_chair | fabric, plastic, metal | armrests; color |
| wardrobe | body, door, handle | doors [by width]; handle vertical/none; plinth |
| drawer_chest | body, front, handle | drawers [4]; legs; handle horizontal/knob/none |
| bookshelf | body, shelf | shelves; books; backPanel; seed |
| tv | screen, frame, stand | stand none/legs; on |
| media_cabinet | body, front, handle | doors [3]; open; legs; handle |
| kitchen_base | body, door, top, handle | doors; sink; cooktop; handle vertical/none |
| kitchen_upper | body, door, handle | doors; handle |
| fridge | body, handle | freezer bottom/top/side/none |
| vanity | body, top, basin | basin; mirror (default on when taller than 0.95 m); doors [2]; drawers |
| toilet | ceramic, seat | none |
| shower_glass | glass, metal | tray; enclosure; door |
| curtain | fabric, rod | panels [2]; translucent; folds [10]; color |
| floor_lamp, table_lamp | metal/base, shade | shade drum/cone; lit |
| pendant_light | shade, cord | shade dome/cone/globe; lit; color |
| ceiling_fan | blade, body | blades [5]; light; rodLength |
| plant | pot, leaf | kind bush/tree/snake; potColor |

All numbers must be finite. Unknown fields may hold source notes and measurement derivations in the input; the builder excludes them from the HTML. Only explicitly referenced texture files are embedded, as data URLs; source paths and unrelated input photos are not embedded. Texture paths must resolve within the project JSON's directory, without `..`, URLs, or absolute paths; their extension and image signature must match. Do not reference a photo unless it is intended for distribution as a texture.

## Validation and errors

The builder rejects malformed JSON, missing or invalid required fields, invalid material references, duplicate IDs, degenerate or self-intersecting footprints, zero-length edges, out-of-range wall indexes, openings outside wall bounds or overlapping on the same wall, and invalid texture paths or files. Errors identify the field or asset and exit nonzero; no output is replaced on failure. It checks geometry and numeric validity, not measurement accuracy, furniture collisions, room containment, or compliance with building codes.
