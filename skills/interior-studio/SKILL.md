---
name: interior-studio
description: Build or revise an interactive 3D interior from floor plans, room photos, dimensions and finish choices. Use for room-layout simulation, built-in furniture, lighting, or edits to numbered surfaces in a browser walkthrough.
---

# Interior Studio

Turn the user's own space into an editable local model and a final web viewer. A user can start with a sketch, a plan, photos, or a room described in words, then revise it in ordinary language.

## Start or resume

For long projects, keep a private decision index outside the distributed files.
Record current inputs, superseded decisions, evidence, open questions and the next step.
On resume reconcile the index with the latest instructions and source revisions.
Keep local paths, transcripts, review records and account details out of public examples. For fitted furniture and connected rooms follow [the fit and performance checks](references/fit-and-render.md).

Look for the current room model and viewer in the user's project. Continue a compatible existing scene in place. For a new project, compare the supplied views using openings, fixed joinery and room connections as landmarks. Establish north only if a source or the user identifies it. Use the latest confirmed design when it differs from the drawing.

Use one known span on the appropriate drawing axis for scale. Distinguish clear inside dimensions from wall centerlines and from measurements inferred by proportion. Perspective photos guide placement and finishes; they do not establish exact depths. If a missing value would change the decision, ask one concrete question. When proportions suffice, build the provisional layout and mark estimates. If no usable room information was supplied, ask for a plan, a photo or the rough size and layout.

## Build the model

For the bundled viewer, use [the project format](references/project-format.md#schema-version-1) and [the fictional sample](assets/example.json). Write an editable JSON file in the user's project, separate from the installed skill. Replace the sample geometry with the user's rooms. Use consistent millimetres, persistent room IDs and unique surface/part numbers. Record source notes and confirmed constraints with the project, including assumptions needed for subsequent edits.

Model openings as voids. Split a piece into separately addressable parts when its finishes or dimensions differ, for example a cabinet face and carcass. For a clear shelf height, account for both bounding faces and the panel thickness. Represent a soffit, its underside and its light mounting height together. For material matching, distinguish a measured swatch from a screen approximation; use a verified manufacturer reference when the user requests a specific product. Apply choices only to their specified surfaces.

Furniture and fit-out: never one box per item. Model every item the photos or the user show, with `type` from the furniture library ([types and params](references/project-format.md#optional-visual-fields-all-backward-compatible)), sized from the photo or a stated size and placed per the photo; use plain parts (`shape`, `group`) only for custom joinery, a panel or a curtain rail. Give each item colour and material from the photo, and list items you could not read clearly as estimates. When the user gives a product link, read the page for dimensions, form and colour options, pick the closest type and params, and record the link and sizes in the part's source notes. Fill the door and window fields (`material`, `hinge`, `swing`, `mullions`), add curtains where the photos show them, and set `kind` on materials (wood, wallpaper, tile, fabric, sheer, screen). Offer the viewer's 170 cm scale person (standing, sitting, lying) so the user can judge size. Leave room `view` unset; the viewer picks the opening camera itself.

Build the final HTML with Python 3, using absolute paths resolved on the current machine:

```text
python3 "<skill-root>/scripts/build_viewer.py" "<project-root>/interior.json" "<project-root>/index.html"
```

The generated HTML includes its viewer, scene and rendering library. Hand over the final HTML and retain the editable model for the next request. A user who only wants to look around can open the HTML directly in a browser. If the user requests an interaction beyond the bundled format, extend a project-local viewer or the existing app and test that interaction there; editing an installed skill would affect other projects.

## Photoreal pass

When the user wants a realistic image of a view:

1. Capture each chosen view with the viewer's Photoreal render button (room view; 화면 실사 렌더링 in Korean), which saves the current view as a PNG at the largest size image-editing models accept (long edge up to 3840 px, sides multiples of 16, at most 8.3 MP, same aspect). Request the same output size from the model.
2. Send each PNG to an image-editing model available in the host: the built-in image generation in Codex when running there or reachable through `codex exec`; otherwise an image model in a browser session the user is already signed in to (for example ChatGPT web), driven through the host's browser automation. Never handle credentials.
3. Re-render the design, not the pixels. The capture is a simple 3D mockup; the result should look like a photograph of the finished, real room. Fix the design facts: camera position and direction, room shape, openings, built-ins, furniture placement and size, and each finish's colour and pattern. Everything that makes a mockup look fake should change: flat shading, uniform colour fills, missing texture, hard CG edges, plastic materials, empty light. List each visible finish with its product name from the model so the image model renders the real material.

```text
This is a 3D mockup of a real, finished room. Re-render it as a high-end architectural interior photograph of that room, as if shot on a full-frame camera with a 24 mm lens.
Keep the design exactly: the same camera position and direction, room shape, walls, doors, windows, openings, built-in furniture, furniture placement and sizes, and light fixture positions. Do not add, remove or move any of them.
Make it real: physically accurate materials with true texture (wood grain, wallpaper weave, film sheen, stone or tile surface, fabric), realistic light from the listed fixtures and daylight through the windows, bounce light and soft shadows, contact shadows where objects meet, subtle reflections on glossy surfaces, natural tonal variation instead of flat fills, crisp but natural edges, true-to-life exposure and white balance.
Finishes (keep their colour and pattern): <surface: product name, colour>; ...
Lights: <count> <type> at <colour temperature> K.
No text, logos or watermarks. Keep any person in the mockup as a real person of the same height, pose and position; add no other people. Output the same size as the input.
```

   On a machine with a signed-in Codex CLI, run `node "<skill-root>/scripts/photoreal_server.mjs" "<project-root>/index.html"` in the background and open the URL it prints. The Photoreal button then sends the capture to a headless `codex app-server`, which edits it with built-in image generation using this prompt filled from the room's finishes and lights, and shows capture and result side by side (saved under `<project-root>/photoreal/`). The server listens on 127.0.0.1 only, rejects requests without its per-run token, and uses the ChatGPT login (no API key). Without Codex or the server, do the pass yourself: Codex through `codex exec`, or a signed-in image model in the user's browser through the host's browser automation. Stop the server when done.

4. Compare each result with its capture side by side. Reject and rerun outputs that moved geometry, changed a finish, or added or removed objects.
5. Realistic images are presentation output only, never model input. The JSON stays the source of truth; apply design changes there and capture again. Label shared images as AI-edited renders.

## Revise and verify

Resolve a request such as “change the doors on 12 and 13” against the current IDs. Change the named parts, recompute affected clearances, and carry forward the remaining confirmed decisions. A material preview in the browser becomes a project decision when the user confirms it and the model is updated.

Check the normal user path relevant to the edit, such as entering the room, selecting a region or viewing a material from the doorway. When a reported visual difference is absent in your test, establish the user's room, viewpoint, lighting and door state before diagnosing further. Use temporary comparison renders as needed. Deliver the latest view by default; keep a gallery only when requested. Publish externally only within the user's stated sharing scope.

