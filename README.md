# Interior Studio

**Turn a floor plan and a few room photos into a 3D home you can walk through, then change it by talking: "make doors 35 and 36 cream white."** A free, source-available skill for Claude Code and Codex.

Picking wallpaper, flooring and built-in furniture from tiny swatches and flat drawings is guesswork. You only see how they work together after the money is spent. Interior Studio builds your own rooms as an editable model with real dimensions. It numbers every surface you might want to change and opens the result as one HTML file in your browser.

## What it does

- Reads a floor plan, a sketch, photos or a plain description. It scales the rooms from one known span and marks values it inferred from proportion as estimates.
- Models built-ins, soffits, openings and downlights in millimetres. Shelves keep their clear heights after panel thickness.
- Numbers each surface. You can say "door 12 in walnut" or "wall 7 in wallpaper" instead of describing where things are.
- Matches named products against manufacturer references, and separates a measured swatch from a screen approximation.
- Keeps every confirmed decision in an editable `interior.json`, so the next request builds on the last one.
- Writes a single self-contained `index.html` (viewer, scene and Three.js inside) that anyone can open offline.

## Install

Python 3 is required to build the viewer. The optional photoreal button also needs Node 18+ and a signed-in Codex CLI.

**As a Claude Code plugin:**

```
/plugin marketplace add ww-w-ai/marketplace
/plugin install interior-studio@ww-w-ai
```

**As a Codex plugin:**

```bash
codex plugin marketplace add ww-w-ai/marketplace
codex plugin add interior-studio@ww-w-ai
```

To update, run `codex plugin marketplace upgrade ww-w-ai`, then the same `add` command again.

**As a standalone skill** (Claude Code or Codex):

```bash
git clone https://github.com/ww-w-ai/interior-studio /tmp/interior-studio
cp -R /tmp/interior-studio/skills/interior-studio ~/.claude/skills/interior-studio   # Codex: ~/.codex/skills/interior-studio
```

You can also download the ZIP from [Releases](https://github.com/ww-w-ai/interior-studio/releases) and unpack it into either skills folder.

## Use

Run `/interior-studio` in Claude Code, or `$interior-studio` in Codex, and attach your plan or photos. You can also just ask: "Make my bedroom from this floor plan." Then keep talking:

- "Bar counter depth 50 cm, top at 1 m."
- "Show the numbers. Make 35 and 36 cream white, keep the frame walnut."
- "Downlights at 4,000 K."

For one-click photoreal images, run the optional companion server (`node skills/interior-studio/scripts/photoreal_server.mjs <project>/index.html`, Node 18+, signed-in Codex CLI) and open the URL it prints; the Photoreal button then renders in place.

To try it without your own plan, ask it to build the bundled sample in [`assets/example.json`](skills/interior-studio/assets/example.json), a fictional study.

## License

[Interior Studio License 1.0](LICENSE). Free to use and modify. What you make with it is yours. Redistribution, resale and inclusion in paid products are not allowed. Three.js is MIT; see [THIRD-PARTY-NOTICES](skills/interior-studio/THIRD-PARTY-NOTICES.md).

Made by [DubDubDub Corp.](https://ww-w.ai)

## Antigravity · 1.3.0

Limit interactive pixel cost, reuse shadows and recover the room view after WebGL loss. High-resolution captures retain independent sizing. Document fitted furniture checks.

Python 3 builds the viewer. Photoreal editing requires a separate supported image tool.

[Antigravity ZIP](https://github.com/ww-w-ai/interior-studio/releases/download/v1.3.0/interior-studio-antigravity.zip) · [Install and verify](https://github.com/ww-w-ai/marketplace#antigravity)
