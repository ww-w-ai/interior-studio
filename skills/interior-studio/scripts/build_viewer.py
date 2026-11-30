#!/usr/bin/env python3
"""Validate a room project and build a self-contained offline viewer."""

import base64
import html
import json
import math
import os
from pathlib import Path
import re
import sys
import tempfile

ROOT = Path(__file__).resolve().parent.parent


MATERIAL_KINDS = (
    "wood", "wallpaper", "paint", "tile", "stone", "fabric", "metal", "glass", "sheer", "screen", "plain",
)
PART_SHAPES = ("box", "roundedBox", "cylinder")


class Invalid(ValueError):
    pass


def fail(path, message):
    raise Invalid(f"{path}: {message}")


def obj(value, path):
    if not isinstance(value, dict):
        fail(path, "expected an object")
    return value


def arr(value, path, minimum=0):
    if not isinstance(value, list) or len(value) < minimum:
        fail(path, f"expected an array with at least {minimum} items")
    return value


def string(value, path):
    if not isinstance(value, str) or not value.strip():
        fail(path, "expected a nonempty string")
    return value


def number(value, path, minimum=None, maximum=None):
    if (
        isinstance(value, bool)
        or not isinstance(value, (int, float))
        or not math.isfinite(value)
    ):
        fail(path, "expected a finite number")
    if minimum is not None and value < minimum:
        fail(path, f"must be >= {minimum}")
    if maximum is not None and value > maximum:
        fail(path, f"must be <= {maximum}")
    return value


def positive_number(value, path):
    value = number(value, path)
    if value <= 0:
        fail(path, "must be > 0")
    return value


def integer(value, path, minimum=0):
    if isinstance(value, bool) or not isinstance(value, int) or value < minimum:
        fail(path, f"expected an integer >= {minimum}")
    return value


def vector(value, path, n, positive=False):
    arr(value, path, n)
    if len(value) != n:
        fail(path, f"expected exactly {n} numbers")
    validate_item = positive_number if positive else number
    return [validate_item(v, f"{path}[{i}]") for i, v in enumerate(value)]


def orient(a, b, c):
    return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])


def intersects(a, b, c, d):
    def on(p, q, r):
        return (
            abs(orient(p, q, r)) < 1e-9
            and min(p[0], q[0]) - 1e-9 <= r[0] <= max(p[0], q[0]) + 1e-9
            and min(p[1], q[1]) - 1e-9 <= r[1] <= max(p[1], q[1]) + 1e-9
        )

    x, y, z, w = orient(a, b, c), orient(a, b, d), orient(c, d, a), orient(c, d, b)
    return (
        ((x > 0 > y or y > 0 > x) and (z > 0 > w or w > 0 > z))
        or on(a, b, c)
        or on(a, b, d)
        or on(c, d, a)
        or on(c, d, b)
    )


def footprint(value, path):
    points = [vector(p, f"{path}[{i}]", 2) for i, p in enumerate(arr(value, path, 3))]
    n = len(points)
    for i in range(n):
        if points[i] == points[(i + 1) % n]:
            fail(path, f"edge {i} has zero length")
        prev, current, following = points[i - 1], points[i], points[(i + 1) % n]
        if (
            abs(orient(prev, current, following)) < 1e-9
            and (prev[0] - current[0]) * (following[0] - current[0])
            + (prev[1] - current[1]) * (following[1] - current[1])
            > 0
        ):
            fail(path, f"adjacent edges overlap at vertex {i}")
        for j in range(i + 1, n):
            if j == i + 1 or (i == 0 and j == n - 1):
                continue
            if intersects(
                points[i], points[(i + 1) % n], points[j], points[(j + 1) % n]
            ):
                fail(path, f"edges {i} and {j} intersect")
    if (
        abs(
            sum(
                points[i][0] * points[(i + 1) % n][1]
                - points[(i + 1) % n][0] * points[i][1]
                for i in range(n)
            )
        )
        < 1e-9
    ):
        fail(path, "polygon has zero area")
    return points


def texture_data(value, path, project_dir):
    name = string(value, path)
    relative = Path(name)
    if (
        relative.is_absolute()
        or ".." in relative.parts
        or "\\" in name
        or re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*:", name)
    ):
        fail(path, "must be a relative local image path without traversal")
    file = (project_dir / relative).resolve()
    try:
        file.relative_to(project_dir)
    except ValueError:
        fail(path, "must resolve inside the project directory")
    types = {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
    }
    mime = types.get(file.suffix.lower())
    if not mime:
        fail(path, "expected a PNG, JPG, or WebP file")
    try:
        data = file.read_bytes()
    except OSError as exc:
        fail(path, f"cannot read texture: {exc.strerror}")
    valid = (
        (mime == "image/png" and data.startswith(b"\x89PNG\r\n\x1a\n"))
        or (mime == "image/jpeg" and data.startswith(b"\xff\xd8\xff"))
        or (mime == "image/webp" and data[:4] == b"RIFF" and data[8:12] == b"WEBP")
    )
    if not valid:
        fail(path, "file content does not match its image extension")
    return f"data:{mime};base64," + base64.b64encode(data).decode("ascii")


def validate(source, project_dir):
    p = obj(source, "project")
    if type(p.get("schemaVersion")) is not int or p["schemaVersion"] != 1:
        fail("schemaVersion", "expected 1")
    out = {"schemaVersion": 1, "title": string(p.get("title"), "title")}
    if p.get("language") not in ("ko", "en"):
        fail("language", "expected ko or en")
    out["language"] = p["language"]
    materials = obj(p.get("materials"), "materials")
    if not materials:
        fail("materials", "at least one material is required")
    clean_materials = {}
    for key, value in materials.items():
        string(key, "material key")
        path = f"materials.{key}"
        m = obj(value, path)
        color = m.get("color")
        if not isinstance(color, str) or not re.fullmatch(r"#[0-9a-fA-F]{6}", color):
            fail(path + ".color", "expected #rrggbb")
        clean = {"label": string(m.get("label"), path + ".label"), "color": color}
        if "roughness" in m:
            clean["roughness"] = number(m["roughness"], path + ".roughness", 0, 1)
        if "product" in m:
            clean["product"] = string(m["product"], path + ".product")
        if "texture" in m:
            clean["texture"] = texture_data(
                m["texture"], path + ".texture", project_dir
            )
        if "tileMm" in m:
            if isinstance(m["tileMm"], list):
                clean["tileMm"] = vector(m["tileMm"], path + ".tileMm", 2, True)
            else:
                clean["tileMm"] = positive_number(m["tileMm"], path + ".tileMm")
        if "kind" in m:
            if m["kind"] not in MATERIAL_KINDS:
                fail(path + ".kind", "expected one of " + ", ".join(MATERIAL_KINDS))
            clean["kind"] = m["kind"]
        if "grain" in m:
            if m["grain"] not in ("horizontal", "vertical"):
                fail(path + ".grain", "expected horizontal or vertical")
            clean["grain"] = m["grain"]
        if "opacity" in m:
            clean["opacity"] = number(m["opacity"], path + ".opacity", 0, 1)
        clean_materials[key] = clean
    out["materials"] = clean_materials

    def material(value, path):
        if not isinstance(value, str) or value not in materials:
            fail(path, "must reference an existing material ID")
        return value

    ids, region_ids = set(), set()

    def unique(value, path, regions=False):
        value = integer(value, path, 1) if regions else string(value, path)
        seen = region_ids if regions else ids
        if value in seen:
            fail(path, "duplicate ID")
        seen.add(value)
        return value

    rooms = []
    for ri, value in enumerate(arr(p.get("rooms"), "rooms", 1)):
        path = f"rooms[{ri}]"
        room = obj(value, path)
        poly = footprint(room.get("footprint"), path + ".footprint")
        n = len(poly)
        height = positive_number(room.get("height"), path + ".height")
        r = {
            "id": unique(room.get("id"), path + ".id"),
            "label": string(room.get("label"), path + ".label"),
            "footprint": poly,
            "height": height,
        }
        for field in ("floor", "walls", "ceiling"):
            r[field] = material(room.get(field), path + "." + field)
        if room.get("dimensionBasis") not in ("measured", "plan", "estimate"):
            fail(path + ".dimensionBasis", "expected measured, plan, or estimate")
        r["dimensionBasis"] = room["dimensionBasis"]
        if "wallMaterials" in room:
            overrides = obj(room["wallMaterials"], path + ".wallMaterials")
            r["wallMaterials"] = {}
            for k, v in overrides.items():
                if not re.fullmatch(r"0|[1-9][0-9]*", k) or int(k) >= n:
                    fail(path + ".wallMaterials", f"invalid edge index {k!r}")
                r["wallMaterials"][k] = material(v, path + ".wallMaterials." + k)
        regions = obj(room.get("regions"), path + ".regions")
        walls = arr(regions.get("walls"), path + ".regions.walls")
        if len(walls) != n:
            fail(path + ".regions.walls", f"expected {n} wall IDs")
        r["regions"] = {
            k: unique(regions.get(k), path + ".regions." + k, True)
            for k in ("floor", "ceiling")
        }
        r["regions"]["walls"] = [
            unique(v, f"{path}.regions.walls[{i}]", True) for i, v in enumerate(walls)
        ]
        if "surfaceAlternatives" in room:
            alternatives_path = path + ".surfaceAlternatives"
            alternatives = obj(room["surfaceAlternatives"], alternatives_path)
            surface_ids = {r["regions"]["floor"], r["regions"]["ceiling"]}
            surface_ids.update(r["regions"]["walls"])
            r["surfaceAlternatives"] = {}
            for region_id, choices in alternatives.items():
                if (
                    not re.fullmatch(r"[1-9][0-9]*", region_id)
                    or int(region_id) not in surface_ids
                ):
                    fail(alternatives_path, f"invalid room surface ID {region_id!r}")
                choice_path = alternatives_path + "." + region_id
                r["surfaceAlternatives"][region_id] = [
                    material(choice, f"{choice_path}[{index}]")
                    for index, choice in enumerate(arr(choices, choice_path))
                ]
        if "skirting" in room:
            sk = room["skirting"]
            if isinstance(sk, bool):
                r["skirting"] = False if sk is False else {}
            else:
                sk = obj(sk, path + ".skirting")
                r["skirting"] = {}
                if "material" in sk:
                    r["skirting"]["material"] = material(sk["material"], path + ".skirting.material")
                if "height" in sk:
                    r["skirting"]["height"] = positive_number(sk["height"], path + ".skirting.height")
        if "view" in room:
            view_path = path + ".view"
            view = obj(room["view"], view_path)
            r["view"] = {"eye": vector(view.get("eye"), view_path + ".eye", 2)}
            if "target" in view:
                r["view"]["target"] = vector(view["target"], view_path + ".target", 2)
            if "fov" in view:
                r["view"]["fov"] = number(view["fov"], view_path + ".fov", 28, 108)
        openings, per_wall = [], {}
        for i, value in enumerate(arr(room.get("openings", []), path + ".openings")):
            q = f"{path}.openings[{i}]"
            o = obj(value, q)
            wall = integer(o.get("wall"), q + ".wall")
            if wall >= n:
                fail(q + ".wall", "edge index is out of range")
            offset = number(o.get("offset"), q + ".offset", 0)
            width = positive_number(o.get("width"), q + ".width")
            h = positive_number(o.get("height"), q + ".height")
            sill = number(o.get("sill"), q + ".sill", 0)
            length = math.dist(poly[wall], poly[(wall + 1) % n])
            if offset + width > length + 1e-8 or sill + h > height + 1e-8:
                fail(q, "opening exceeds wall bounds")
            if o.get("kind") not in ("door", "window", "passage"):
                fail(q + ".kind", "expected door, window, or passage")
            for left, right, bottom, top in per_wall.setdefault(wall, []):
                if (
                    offset < right
                    and offset + width > left
                    and sill < top
                    and sill + h > bottom
                ):
                    fail(q, "opening overlaps another opening on this wall")
            per_wall[wall].append((offset, offset + width, sill, sill + h))
            opening = {
                "id": unique(o.get("id"), q + ".id"),
                "wall": wall,
                "offset": offset,
                "width": width,
                "height": h,
                "sill": sill,
                "kind": o["kind"],
            }
            if "material" in o:
                opening["material"] = material(o["material"], q + ".material")
            if "hinge" in o:
                if o["hinge"] not in ("start", "end"):
                    fail(q + ".hinge", "expected start or end")
                opening["hinge"] = o["hinge"]
            if "swing" in o:
                if o["swing"] not in ("in", "out"):
                    fail(q + ".swing", "expected in or out")
                opening["swing"] = o["swing"]
            if "mullions" in o:
                opening["mullions"] = integer(o["mullions"], q + ".mullions", 0)
            openings.append(opening)
        if "openings" in room:
            r["openings"] = openings
        parts = []
        for i, value in enumerate(arr(room.get("parts", []), path + ".parts")):
            q = f"{path}.parts[{i}]"
            part = obj(value, q)
            item = {
                "id": unique(part.get("id"), q + ".id", True),
                "label": string(part.get("label"), q + ".label"),
                "center": vector(part.get("center"), q + ".center", 3),
                "size": vector(part.get("size"), q + ".size", 3, True),
                "material": material(part.get("material"), q + ".material"),
            }
            if "rotation" in part:
                item["rotation"] = number(part["rotation"], q + ".rotation")
            if "shape" in part:
                if part["shape"] not in PART_SHAPES:
                    fail(q + ".shape", "expected one of " + ", ".join(PART_SHAPES))
                item["shape"] = part["shape"]
            if "radius" in part:
                item["radius"] = positive_number(part["radius"], q + ".radius")
            if "taper" in part:
                item["taper"] = number(part["taper"], q + ".taper", 0.05, 1)
            if "group" in part:
                item["group"] = string(part["group"], q + ".group")
            if "type" in part:
                item["type"] = string(part["type"], q + ".type")
            if "params" in part:
                item["params"] = obj(part["params"], q + ".params")
            if "materials" in part:
                slots = obj(part["materials"], q + ".materials")
                item["materials"] = {
                    string(k, q + ".materials key"): material(v, f"{q}.materials.{k}")
                    for k, v in slots.items()
                }
            if "alternatives" in part:
                item["alternatives"] = [
                    material(v, f"{q}.alternatives[{j}]")
                    for j, v in enumerate(
                        arr(part["alternatives"], q + ".alternatives")
                    )
                ]
            parts.append(item)
        if "parts" in room:
            r["parts"] = parts
        lights = []
        for i, value in enumerate(arr(room.get("lights", []), path + ".lights")):
            q = f"{path}.lights[{i}]"
            light = obj(value, q)
            item = {k: number(light.get(k), q + "." + k) for k in ("x", "z")}
            for k in ("kelvin", "lumens"):
                item[k] = positive_number(light.get(k), q + "." + k)
            if "mountHeight" in light:
                item["mountHeight"] = positive_number(
                    light["mountHeight"], q + ".mountHeight"
                )
            lights.append(item)
        if "lights" in room:
            r["lights"] = lights
        rooms.append(r)
    out["rooms"] = rooms
    return out


def invalid_json_constant(value):
    raise Invalid(f"JSON: invalid constant {value}")


def main():
    if len(sys.argv) != 3:
        raise Invalid("usage: python3 build_viewer.py PROJECT_JSON OUTPUT_HTML")
    source = Path(sys.argv[1]).resolve()
    output = Path(sys.argv[2]).resolve()
    if source == output or (output.exists() and os.path.samefile(source, output)):
        raise Invalid("output must not overwrite the project input")
    try:
        project = json.loads(
            source.read_text(encoding="utf-8"),
            parse_constant=invalid_json_constant,
        )
    except json.JSONDecodeError as exc:
        raise Invalid(f"JSON line {exc.lineno}, column {exc.colno}: {exc.msg}") from exc
    project = validate(project, source.parent)
    template = (ROOT / "assets/viewer.html").read_text(encoding="utf-8")
    values = {
        "/*__THREE__*/": (ROOT / "assets/three.min.js").read_text(encoding="utf-8"),
        "/*__FURNITURE__*/": (
            (ROOT / "assets/furniture.js").read_text(encoding="utf-8")
            if (ROOT / "assets/furniture.js").is_file()
            else ""
        ),
        "/*__VIEWER__*/": (ROOT / "assets/viewer.js").read_text(encoding="utf-8"),
        "__PROJECT__": json.dumps(project, ensure_ascii=True, separators=(",", ":"))
        .replace("<", "\\u003c")
        .replace(">", "\\u003e")
        .replace("&", "\\u0026"),
        "__LICENSE__": html.escape(
            (ROOT / "THIRD-PARTY-NOTICES.md").read_text(encoding="utf-8")
        ),
    }
    for marker, value in values.items():
        if template.count(marker) != 1:
            raise Invalid(f"template must contain exactly one {marker} marker")
        if marker in ("/*__THREE__*/", "/*__FURNITURE__*/", "/*__VIEWER__*/"):
            values[marker] = re.sub(r"</script", r"<\\/script", value, flags=re.I)
    markers = re.compile("|".join(re.escape(marker) for marker in values))
    template = markers.sub(lambda match: values[match.group()], template)
    output.parent.mkdir(parents=True, exist_ok=True)
    temp = None
    try:
        with tempfile.NamedTemporaryFile(
            "w",
            encoding="utf-8",
            dir=output.parent,
            prefix="." + output.name + ".",
            suffix=".tmp",
            delete=False,
        ) as f:
            temp = Path(f.name)
            f.write(template)
            f.flush()
            os.fsync(f.fileno())
        os.replace(temp, output)
        temp = None
    finally:
        if temp is not None:
            temp.unlink(missing_ok=True)
    print(f"Built {output}")


if __name__ == "__main__":
    try:
        main()
    except (Invalid, OSError, UnicodeError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        sys.exit(1)
