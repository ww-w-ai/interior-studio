---
name: interior-studio
description: Build or revise an interactive 3D interior from floor plans, room photos, dimensions and finish choices. Use for room-layout simulation, built-in furniture, lighting, or edits to numbered surfaces in a browser walkthrough.
---

# Interior Studio

Turn the user's own space into an editable local model and a final web viewer. A user can start with a sketch, a plan, photos, or a room described in words, then revise it in ordinary language.

## Start or resume

Look for the current room model and viewer in the user's project. Continue a compatible existing scene in place. For a new project, compare the supplied views using openings, fixed joinery and room connections as landmarks. Establish north only if a source or the user identifies it. Use the latest confirmed design when it differs from the drawing.

Use one known span on the appropriate drawing axis for scale. Distinguish clear inside dimensions from wall centerlines and from measurements inferred by proportion. Perspective photos guide placement and finishes; they do not establish exact depths. If a missing value would change the decision, ask one concrete question. When proportions suffice, build the provisional layout and mark estimates. If no usable room information was supplied, ask for a plan, a photo or the rough size and layout.

## Build the model

For the bundled viewer, use [the project format](references/project-format.md#schema-version-1) and [the fictional sample](assets/example.json). Write an editable JSON file in the user's project, separate from the installed skill. Replace the sample geometry with the user's rooms. Use consistent millimetres, persistent room IDs and unique surface/part numbers. Record source notes and confirmed constraints with the project, including assumptions needed for subsequent edits.

Model openings as voids. Split a piece into separately addressable parts when its finishes or dimensions differ, for example a cabinet face and carcass. For a clear shelf height, account for both bounding faces and the panel thickness. Represent a soffit, its underside and its light mounting height together. For material matching, distinguish a measured swatch from a screen approximation; use a verified manufacturer reference when the user requests a specific product. Apply choices only to their specified surfaces.

Build the final HTML with Python 3, using absolute paths resolved on the current machine:

```text
python3 "<skill-root>/scripts/build_viewer.py" "<project-root>/interior.json" "<project-root>/index.html"
```

The generated HTML includes its viewer, scene and rendering library. Hand over the final HTML and retain the editable model for the next request. A user who only wants to look around can open the HTML directly in a browser. If the user requests an interaction beyond the bundled format, extend a project-local viewer or the existing app and test that interaction there; editing an installed skill would affect other projects.

## Revise and verify

Resolve a request such as “change the doors on 12 and 13” against the current IDs. Change the named parts, recompute affected clearances, and carry forward the remaining confirmed decisions. A material preview in the browser becomes a project decision when the user confirms it and the model is updated.

Check the normal user path relevant to the edit, such as entering the room, selecting a region or viewing a material from the doorway. When a reported visual difference is absent in your test, establish the user's room, viewpoint, lighting and door state before diagnosing further. Use temporary comparison renders as needed. Deliver the latest view by default; keep a gallery only when requested. Publish externally only within the user's stated sharing scope.

