/*
 * Interior furniture builders (THREE core only, no addons).
 *
 *   window.InteriorFurniture.types                       -> list of type names
 *   window.InteriorFurniture.build(THREE, spec, getMaterial) -> THREE.Object3D
 *
 * spec = { type, size:[w,h,d] metres (bounding box), params:{}, material:id, materials:{slot:id} }
 * The returned Group has its origin at the bounding-box centre (geometry spans -h/2..h/2),
 * front faces +Z, everything casts/receives shadows. Lamps, pendants and fans set
 * group.userData.lightAnchor = [x,y,z] (group-local bulb position) for the host to attach a light.
 *
 * Materials: slot id = spec.materials[slot], else (primary slot only) spec.material, else a built-in
 * default. A slot marked "like X" falls back to slot X first. params.color '#rrggbb' tints the
 * fabric/primary default only when no id is given. Params are optional; defaults in brackets.
 *
 * TYPE            slots (primary first)         params
 * person          shirt, trousers, skin, hair   pose: standing|sitting|lying [standing]; heightMm [1700];
 *                 shoe                          color (shirt) ; trousersColor ; hairColor ; skinColor
 *                                               (sitting: seat surface at 0.26*height; lying: back on floor)
 * bed             frame, bedding, headboard     headboard: upholstered|panel|none [upholstered]; pillows [2 if w>=1.4 else 1];
 *                                               duvetColor ['#e9e6df']; frameColor ['#8a6a4f'];
 *                                               legs [true]; frameHeight [0.25]; mattressHeight [0.24]
 * nightstand      body, front, handle           drawers [2]; legs [true]; handle: knob|horizontal|none [knob]
 * sofa            fabric, cushion, legs         seats [round(w/0.75), 1..4]; arms [true]; armWidth [0.16];
 *                                               legHeight [0.12]; color ['#8c8f94']
 * armchair        fabric, cushion, legs         same as sofa (seats forced to 1)
 * coffee_table    top, legs                     shape: rect|round [rect]; base: legs|pedestal [legs]; shelf [false]
 * rug             fabric, border                shape: rect|round [rect]; color ['#cfc7b8']; borderColor ['#a99f8e']; border [true]
 * dining_table    top, legs                     shape: rect|round|oval [rect]; base: legs|pedestal [legs]
 * dining_chair    frame, seat                   upholstered [true]; color (seat fabric)
 * bar_chair       wood, back, metal             backrest [true]; footrest [true]; seatHeight [0.737*h]
 * stool           seat, legs                    round [true]; legs [4]; footrest [true]
 * desk            top, legs, drawer             drawers [0]; panelSides [false]; legs: 4|panel
 * office_chair    fabric, plastic, metal        armrests [true]; color ['#2f3237']
 * wardrobe        body, door, handle            doors [round(w/0.45), min 1]; handle: vertical|none [vertical]; plinth [0.06]
 * drawer_chest    body, front, handle           drawers [4]; legs [false]; handle: horizontal|knob|none [horizontal]
 * bookshelf       body, shelf                   shelves [round(h/0.35)]; books [true]; backPanel [true]; seed [1]
 * tv              screen, frame, stand          stand: none|legs [none]; on [false] (lit screen)
 * media_cabinet   body, front, handle           doors [3]; open [false] (open shelves); legs [true]; handle [none]
 * kitchen_base    body, door, top, handle       doors [round(w/0.45)]; sink [false]; cooktop [false]; handle: vertical|none
 * kitchen_upper   body, door, handle            doors [round(w/0.45)]; handle [vertical]
 * fridge          body, handle                  freezer: bottom|top|side|none [bottom]
 * vanity          body, top, basin              basin [true]; mirror [true if h>0.95]; doors [2]; drawers [0]
 * toilet          ceramic, seat                 -
 * shower_glass    glass, metal                  tray [false]; enclosure [true if d>0.3]; door [true]
 * curtain         fabric, rod                   panels [2]; translucent [false]; folds [10]; color ['#d8d2c6']
 * floor_lamp      metal, shade                  shade: drum|cone [drum]; lit [true]; color (shade)
 * table_lamp      base, shade                   shade: drum|cone [drum]; lit [true]
 * pendant_light   shade, cord                   shade: dome|cone|globe [dome]; lit [true]; color
 * ceiling_fan     blade, body                   blades [5]; light [true]; rodLength [auto]
 * plant           pot, leaf                     kind: bush|tree|snake [bush]; potColor
 *
 * Person and bar-chair geometry adapted from an earlier DubDubDub room-studio prototype (same copyright holder): scale-person.js (standing/seated loft sections, head,
 * hair scalp, shoes, sectionSurface) and bar-chair.js (scooped seat, splayed legs, foot ring, curved back).
 */
(function () {
  'use strict';

  var TYPES = ['person', 'bed', 'nightstand', 'sofa', 'armchair', 'coffee_table', 'rug', 'dining_table',
    'dining_chair', 'bar_chair', 'stool', 'desk', 'office_chair', 'wardrobe', 'drawer_chest', 'bookshelf',
    'tv', 'media_cabinet', 'kitchen_base', 'kitchen_upper', 'fridge', 'vanity', 'toilet', 'shower_glass',
    'curtain', 'floor_lamp', 'table_lamp', 'pendant_light', 'ceiling_fan', 'plant'];

  var BUILDERS = {};

  /* ------------------------------------------------------------------ context */
  function makeCtx(T, spec, getMaterial) {
    var p = spec.params || {};
    var size = spec.size || [1, 1, 1];
    var own = new Map();
    var geoCache = new Map();

    function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
    function hexToRgb(hex) {
      var c = new T.Color(hex); return [c.r, c.g, c.b];
    }
    function shade(hex, f) { // f>0 lighten, f<0 darken
      var c = new T.Color(hex);
      if (f >= 0) c.lerp(new T.Color('#ffffff'), f); else c.lerp(new T.Color('#000000'), -f);
      return '#' + c.getHexString();
    }
    function std(color, o) {
      o = o || {};
      var key = JSON.stringify([color, o]);
      if (own.has(key)) return own.get(key);
      var m = new T.MeshStandardMaterial({
        color: color, roughness: o.rough != null ? o.rough : 0.75, metalness: o.metal || 0,
        transparent: !!o.opacity, opacity: o.opacity != null ? o.opacity : 1,
        emissive: o.emissive || '#000000', emissiveIntensity: o.emissiveIntensity != null ? o.emissiveIntensity : 1,
        side: o.double ? T.DoubleSide : T.FrontSide, depthWrite: o.opacity ? false : true
      });
      own.set(key, m);
      return m;
    }
    // Resolve a material slot. def = default colour; o.primary uses spec.material; o.like = fallback slot.
    function slot(name, def, o) {
      o = o || {};
      var ids = spec.materials || {};
      var id = ids[name];
      if (id == null && o.like) id = ids[o.like] != null ? ids[o.like] : (o.likePrimary ? spec.material : undefined);
      if (id == null && o.primary) id = spec.material;
      if (id != null && id !== '' && typeof getMaterial === 'function') {
        var m = getMaterial(id);
        if (m) return o.opacity ? translucent(m, o.opacity) : m;
      }
      return std(o.tint || def, o);
    }
    function translucent(m, opacity) {
      var key = 'tr:' + m.uuid + ':' + opacity;
      if (own.has(key)) return own.get(key);
      var c = m.clone(); c.transparent = true; c.opacity = opacity; c.side = T.DoubleSide; c.depthWrite = false;
      own.set(key, c); return c;
    }

    function rbox(w, h, d, r) {
      r = Math.min(r || 0, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4);
      if (!(r > 0.003)) return new T.BoxGeometry(w, h, d);
      var key = 'rb' + [w, h, d, r].map(function (v) { return v.toFixed(4); }).join(',');
      if (geoCache.has(key)) return geoCache.get(key);
      var sw = w - 2 * r, sh = h - 2 * r, c = r * 0.6, x = sw / 2, y = sh / 2;
      var s = new T.Shape();
      s.moveTo(-x + c, -y); s.lineTo(x - c, -y); s.quadraticCurveTo(x, -y, x, -y + c);
      s.lineTo(x, y - c); s.quadraticCurveTo(x, y, x - c, y); s.lineTo(-x + c, y);
      s.quadraticCurveTo(-x, y, -x, y - c); s.lineTo(-x, -y + c); s.quadraticCurveTo(-x, -y, -x + c, -y);
      var g = new T.ExtrudeGeometry(s, {
        depth: Math.max(d - 2 * r, 0.0005), bevelEnabled: true, bevelThickness: r, bevelSize: r,
        bevelSegments: 2, curveSegments: 2, steps: 1
      });
      g.translate(0, 0, -(d - 2 * r) / 2);
      geoCache.set(key, g);
      return g;
    }
    function put(parent, geo, mat, x, y, z) {
      var m = new T.Mesh(geo, mat);
      m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
      parent.add(m); return m;
    }
    /** box with bottom-centre at (x, yb, z) */
    function box(parent, w, h, d, x, yb, z, mat, r) {
      return put(parent, rbox(w, h, d, r || 0), mat, x, yb + h / 2, z);
    }
    function cyl(parent, rt, rb, h, x, yb, z, mat, seg) {
      return put(parent, new T.CylinderGeometry(rt, rb, h, seg || 14), mat, x, yb + h / 2, z);
    }
    function ball(parent, r, x, y, z, mat, ws, hs) {
      return put(parent, new T.SphereGeometry(r, ws || 10, hs || 8), mat, x, y, z);
    }
    function rodBetween(parent, a, b, r, mat, seg) { // cylinder from point a to b
      var va = new T.Vector3(a[0], a[1], a[2]), vb = new T.Vector3(b[0], b[1], b[2]);
      var len = va.distanceTo(vb);
      var m = new T.Mesh(new T.CylinderGeometry(r, r, len, seg || 8), mat);
      m.position.copy(va).add(vb).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
      m.castShadow = m.receiveShadow = true; parent.add(m); return m;
    }
    function legs4(parent, hx, hz, h, rt, rb, mat, yb, splay) {
      for (var sx = -1; sx <= 1; sx += 2) for (var sz = -1; sz <= 1; sz += 2) {
        var m = cyl(parent, rt, rb, h, sx * hx, yb || 0, sz * hz, mat, 10);
        if (splay) { m.rotation.z = -sx * splay; m.rotation.x = sz * splay; }
      }
    }
    // Merge many (geometry,[r,g,b]) boxes into one vertex-coloured BufferGeometry.
    function mergeColored(list) {
      var pos = [], nor = [], col = [], idx = [], off = 0;
      list.forEach(function (it) {
        var g = it.geo.index ? it.geo : it.geo; var p3 = g.attributes.position, n3 = g.attributes.normal;
        var m = it.matrix; var v = new T.Vector3(), nv = new T.Vector3(); var nm = new T.Matrix3().getNormalMatrix(m);
        for (var i = 0; i < p3.count; i++) {
          v.fromBufferAttribute(p3, i).applyMatrix4(m); pos.push(v.x, v.y, v.z);
          nv.fromBufferAttribute(n3, i).applyMatrix3(nm).normalize(); nor.push(nv.x, nv.y, nv.z);
          col.push(it.color[0], it.color[1], it.color[2]);
        }
        for (var j = 0; j < g.index.count; j++) idx.push(g.index.getX(j) + off);
        off += p3.count;
      });
      var out = new T.BufferGeometry();
      out.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      out.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
      out.setAttribute('color', new T.Float32BufferAttribute(col, 3));
      out.setIndex(idx);
      return out;
    }
    /** Lofted surface. rows[i]; pointFn(row, angle, i) -> [x,y,z]; centerFn(row, i) -> [x,y,z]. */
    function loft(rows, sides, pointFn, centerFn) {
      var positions = [], indices = [], n = rows.length, r, s;
      for (r = 0; r < n; r++) for (s = 0; s < sides; s++) {
        var q = pointFn(rows[r], s / sides * Math.PI * 2, r); positions.push(q[0], q[1], q[2]);
        if (r === n - 1) continue;
        var lo = r * sides + s, nx = r * sides + (s + 1) % sides, up = lo + sides, un = nx + sides;
        indices.push(lo, nx, up, nx, un, up);
      }
      var bottom = positions.length / 3, top = bottom + 1;
      var c0 = centerFn(rows[0], 0), c1 = centerFn(rows[n - 1], n - 1);
      positions.push(c0[0], c0[1], c0[2], c1[0], c1[1], c1[2]);
      for (s = 0; s < sides; s++) {
        var nx2 = (s + 1) % sides, tr = (n - 1) * sides;
        indices.push(bottom, nx2, s, top, tr + s, tr + nx2);
      }
      var g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
      g.setIndex(indices); g.computeVertexNormals();
      return g;
    }
    function lathe(parent, pts, mat, x, y, z, seg) {
      var g = new T.LatheGeometry(pts.map(function (q) { return new T.Vector2(q[0], q[1]); }), seg || 20);
      return put(parent, g, mat, x, y, z);
    }

    return {
      T: T, p: p, W: size[0], H: size[1], D: size[2], spec: spec, clamp: clamp, shade: shade, hexToRgb: hexToRgb,
      std: std, slot: slot, rbox: rbox, put: put, box: box, cyl: cyl, ball: ball, rodBetween: rodBetween,
      legs4: legs4, mergeColored: mergeColored, loft: loft, lathe: lathe, translucent: translucent
    };
  }

  /* ------------------------------------------------------------------ shared: cabinets */
  /**
   * Front rows over a carcass. o: {x,y,w,h,d, front, handleMat, handle, gap, sections:[{kind:'doors'|'drawers', n, h}]}
   * y = bottom of the first section; sections stack upward.
   */
  function addFronts(c, g, o) {
    var gap = o.gap != null ? o.gap : 0.003, th = 0.018, zf = o.d / 2 + th / 2 - 0.002, y = o.y;
    o.sections.forEach(function (sec) {
      var n = Math.max(1, sec.n | 0), i;
      if (sec.kind === 'drawers') {
        var fh = sec.h / n;
        for (i = 0; i < n; i++) {
          var yb = y + i * fh + gap / 2;
          c.box(g, o.w - gap * 2, fh - gap, th, o.x, yb, zf, o.front, 0);
          handle(c, g, o, 'horizontal', o.x, yb + (fh - gap) / 2, zf + th / 2, o.w - gap * 2, fh - gap, 0);
        }
      } else {
        var fw = o.w / n;
        for (i = 0; i < n; i++) {
          var xc = o.x - o.w / 2 + fw * (i + 0.5);
          c.box(g, fw - gap, sec.h - gap, th, xc, y + gap / 2, zf, o.front, 0);
          var side = n === 1 ? 1 : (i % 2 === 0 ? 1 : -1); // handle on the meeting edge
          if (n > 1 && i === n - 1 && n % 2 === 1) side = -1;
          handle(c, g, o, 'vertical', xc + side * (fw / 2 - 0.035), y + sec.h / 2, zf + th / 2, fw - gap, sec.h - gap, side);
        }
      }
      y += sec.h;
    });
  }
  function handle(c, g, o, defaultKind, x, yc, z, fw, fh) {
    var kind = o.handle || defaultKind;
    if (kind === 'none') return;
    if (kind === 'knob') { c.cyl(g, 0.012, 0.014, 0.02, x, yc - 0.01, z + 0.02, o.handleMat, 8).rotation.x = Math.PI / 2; return; }
    var horizontal = (o.handle ? o.handle === 'horizontal' : defaultKind === 'horizontal');
    if (o.handle === 'vertical') horizontal = false;
    if (horizontal) {
      var len = Math.min(0.2, fw * 0.45);
      c.box(g, len, 0.012, 0.016, x, yc - 0.006, z, o.handleMat, 0);
    } else {
      var l2 = Math.min(0.6, Math.max(0.12, fh * 0.35));
      c.box(g, 0.012, l2, 0.016, x, yc - l2 / 2, z, o.handleMat, 0);
    }
  }
  /** Carcass box + legs/plinth. Returns y of carcass top. */
  function carcass(c, g, o) {
    var legH = o.legs ? (o.legH || 0.12) : 0, plinth = o.plinth || 0;
    var yb = legH || plinth;
    if (plinth && !legH) c.box(g, o.w - 0.04, plinth, o.d - 0.04, o.x || 0, 0, -0.01, c.slot('plinth', '#2a2a2a'), 0);
    c.box(g, o.w, o.h - yb, o.d, o.x || 0, yb, 0, o.body, o.round || 0);
    if (legH) c.legs4(g, o.w / 2 - 0.06, o.d / 2 - 0.06, legH, 0.016, 0.011, c.slot('legs', '#3a2f28'), 0, 0.0);
    return yb;
  }

  /* ------------------------------------------------------------------ person */
  var PH = 1.7; // authored person height in room-studio
  var HEAD = [
    [1.475, 0.008, 0.038, 0.024, 0.033], [1.488, 0.008, 0.029, 0.043, 0.050],
    [1.512, 0.008, 0.021, 0.057, 0.065], [1.540, 0.008, 0.017, 0.065, 0.075],
    [1.567, 0.008, 0.016, 0.070, 0.078], [1.588, 0.008, 0.014, 0.071, 0.076],
    [1.612, 0.008, 0.012, 0.073, 0.077], [1.642, 0.008, 0.010, 0.072, 0.074],
    [1.661, 0.008, 0.009, 0.063, 0.064], [1.680, 0.008, 0.009, 0.041, 0.043],
    [1.689, 0.008, 0.009, 0.017, 0.017]
  ];
  BUILDERS.person = function (c, g) {
    var T = c.T, p = c.p, pose = p.pose || 'standing';
    var shirt = c.slot('shirt', '#3e6570', { primary: true, tint: p.color });
    var trousers = c.slot('trousers', '#323940', { tint: p.trousersColor });
    var skin = c.slot('skin', '#bc896e', { rough: 0.7, tint: p.skinColor });
    var hairM = c.slot('hair', '#3d342e', { rough: 0.9, tint: p.hairColor });
    var shoeM = c.slot('shoe', '#49423d');
    var soleM = c.std('#33302e');
    var lipM = c.std('#a87563'), eyeM = c.std('#d8d0c6'), irisM = c.std('#3a2f2a');
    var seated = pose === 'sitting' || pose === 'seated', lying = pose === 'lying';
    var scale = (p.heightMm || 1700) / 1000 / PH;
    var body = new T.Group(); g.add(body);

    function ellipse(row, a) { return [row[1] + row[3] * Math.sin(a), row[0], row[2] + row[4] * Math.cos(a)]; }
    function vloft(parent, mat, rows, sides) {
      var m = new T.Mesh(c.loft(rows, sides || 16, ellipse, function (r) { return [r[1], r[0], r[2]]; }), mat);
      m.castShadow = m.receiveShadow = true; parent.add(m); return m;
    }
    var SIDE = new T.Vector3(1, 0, 0);
    // limb along stations [x,y,z,rw,rd]; section frame perpendicular to the joint path
    function bent(parent, mat, st, sides) {
      var cen = st.map(function (s) { return new T.Vector3(s[0], s[1], s[2]); });
      var fr = cen.map(function (_, i) {
        var t = cen[Math.min(i + 1, cen.length - 1)].clone().sub(cen[Math.max(i - 1, 0)]).normalize();
        var d = SIDE.clone().cross(t).normalize();
        return { d: d, w: t.clone().cross(d) };
      });
      var m = new T.Mesh(c.loft(st, sides || 12, function (s, a, i) {
        return cen[i].clone().addScaledVector(fr[i].w, s[3] * Math.sin(a)).addScaledVector(fr[i].d, s[4] * Math.cos(a)).toArray();
      }, function (s, i) { return cen[i].toArray(); }), mat);
      m.castShadow = m.receiveShadow = true; parent.add(m); return m;
    }
    function oval(parent, mat, x, y, z, rx, ry, rz, tilt) {
      var m = c.ball(parent, 1, x, y, z, mat, 10, 8); m.scale.set(rx, ry, rz); m.rotation.z = tilt || 0; m.castShadow = false; return m;
    }
    function shoe(parent, side, footX, step, mat) {
      vloft(parent, soleM, [
        [0.000, footX + side * 0.009, step + 0.058, 0.048, 0.111], [0.005, footX + side * 0.009, step + 0.058, 0.051, 0.116],
        [0.018, footX + side * 0.009, step + 0.058, 0.052, 0.116], [0.024, footX + side * 0.009, step + 0.057, 0.050, 0.114]]);
      vloft(parent, mat, [
        [0.018, footX + side * 0.009, step + 0.057, 0.050, 0.114], [0.036, footX + side * 0.007, step + 0.056, 0.049, 0.109],
        [0.051, footX + side * 0.005, step + 0.049, 0.047, 0.094], [0.071, footX, step + 0.021, 0.043, 0.068],
        [0.091, footX, step + 0.003, 0.039, 0.049]]);
    }

    // torso group (hips, shirt, neck, head) so the seated pose can drop it onto the seat
    var torso = new T.Group(); body.add(torso);
    if (seated) torso.position.y = -0.335;
    vloft(torso, trousers, [[0.779, 0.001, -0.009, 0.128, 0.069], [0.816, 0.001, -0.012, 0.149, 0.094],
      [0.874, 0.004, -0.016, 0.158, 0.108], [0.921, 0.006, -0.011, 0.150, 0.101], [0.969, 0.007, -0.002, 0.137, 0.091]], 18);
    vloft(torso, shirt, [
      [0.915, 0.003, -0.009, 0.153, 0.104], [0.941, 0.005, -0.009, 0.155, 0.103], [0.996, 0.007, -0.004, 0.145, 0.096],
      [1.071, 0.009, -0.002, 0.142, 0.095], [1.161, 0.010, -0.004, 0.152, 0.103], [1.244, 0.009, -0.006, 0.172, 0.110],
      [1.315, 0.007, -0.013, 0.183, 0.100], [1.355, 0.006, -0.015, 0.184, 0.083], [1.385, 0.005, -0.014, 0.150, 0.066],
      [1.411, 0.004, -0.006, 0.080, 0.061], [1.420, 0.004, 0.000, 0.060, 0.056]], 20);
    vloft(torso, skin, [[1.399, 0.004, 0.002, 0.057, 0.051], [1.426, 0.004, 0.004, 0.049, 0.045],
      [1.460, 0.005, 0.007, 0.048, 0.047], [1.496, 0.007, 0.012, 0.054, 0.053]], 12);
    vloft(torso, skin, HEAD, 24);
    // hair scalp, ported: follows the head and drops from the temples to the nape
    var hairRows = [0, 0.075, 0.20, 0.36, 0.52, 0.66, 0.78, 0.87, 0.93, 0.992].map(function (t) { return [-0.15 * (1 - t), 0.008, 0.009, t]; });
    hairRows[hairRows.length - 1][0] = 0;
    var scalp = c.loft(hairRows, 28, function (row, angle) {
      var t = row[3], fwd = Math.cos(angle), tem = Math.sin(angle);
      var line = 1.571 + 0.054 * fwd + 0.014 * fwd * fwd + 0.004 * tem;
      var y = line + (PH - line) * t;
      var near = -1; for (var k = 0; k < HEAD.length; k++) if (HEAD[k][0] >= y) { near = k; break; }
      var from = near < 0 ? HEAD[HEAD.length - 1] : HEAD[Math.max(near - 1, 0)];
      var to = near < 0 ? [PH, 0.008, 0.009, 0, 0] : HEAD[near];
      var w = to[0] === from[0] ? 0 : (y - from[0]) / (to[0] - from[0]);
      var sw = (0.004 + Math.sin(t * Math.PI) * 0.005) * (1 - Math.pow(t, 5));
      var rw = from[3] + (to[3] - from[3]) * w + sw, rd = from[4] + (to[4] - from[4]) * w + sw;
      var cz = from[2] + (to[2] - from[2]) * w, cx = row[1] - Math.sin(t * Math.PI) * 0.004;
      return [cx + rw * Math.sin(angle), y, cz + rd * Math.cos(angle)];
    }, function (row) { return [row[1], PH, row[2]]; });
    var hm = new T.Mesh(scalp, hairM); hm.castShadow = hm.receiveShadow = true; torso.add(hm);
    [-1, 1].forEach(function (s) {
      oval(torso, skin, 0.008 + s * 0.070, 1.562, 0.018, 0.010, 0.021, 0.014, s * 0.12);
      if (lying) oval(torso, lipM, 0.008 + s * 0.028, 1.581, 0.085, 0.011, 0.002, 0.003, 0);
      else { oval(torso, eyeM, 0.008 + s * 0.028, 1.581, 0.085, 0.011, 0.0045, 0.004, s * 0.05); oval(torso, irisM, 0.008 + s * 0.027, 1.581, 0.0885, 0.004, 0.004, 0.002, 0); }
      oval(torso, hairM, 0.008 + s * 0.027, 1.594, 0.086, 0.013, 0.0026, 0.003, -s * 0.11);
    });
    oval(torso, skin, 0.008, 1.564, 0.092, 0.008, 0.020, 0.008, -0.04);
    oval(torso, skin, 0.008, 1.549, 0.101, 0.012, 0.007, 0.009, 0);
    oval(torso, lipM, 0.008, 1.520, 0.089, 0.014, 0.0026, 0.003, 0);

    if (!seated) {
      [-1, 1].forEach(function (side) {
        var step = side < 0 ? 0.024 : -0.029, reach = side < 0 ? 0.031 : -0.015;
        var footX = side < 0 ? -0.109 : 0.116, kneeX = side < 0 ? -0.094 : 0.084;
        vloft(body, trousers, [
          [0.072, footX, step - 0.006, 0.047, 0.049], [0.115, footX, step - 0.011, 0.048, 0.049],
          [0.236, footX * 0.96, step - 0.019, 0.053, 0.050], [0.359, kneeX, step * 0.8 - 0.015, 0.059, 0.061],
          [0.481, kneeX, step * 0.7 + 0.013, 0.060, 0.065], [0.579, side * 0.083, step * 0.5 + 0.013, 0.066, 0.071],
          [0.704, side * 0.079, step * 0.2 - 0.006, 0.075, 0.082], [0.804, side * 0.071, -0.013, 0.079, 0.085],
          [0.862, side * 0.069, -0.013, 0.074, 0.083]], 14);
        shoe(body, side, footX, step, lying ? skin : shoeM);
        vloft(torso, skin, [
          [0.855, side * 0.207, reach + 0.012, 0.017, 0.021], [0.915, side * 0.213, reach + 0.003, 0.024, 0.023],
          [0.993, side * 0.221, reach * 0.55 - 0.002, 0.031, 0.033], [1.060, side * 0.223, reach * 0.25 - 0.015, 0.034, 0.037],
          [1.119, side * 0.219, -0.016, 0.037, 0.040], [1.208, side * 0.195, -0.020, 0.044, 0.044],
          [1.281, side * 0.174, -0.019, 0.049, 0.047]], 12);
        vloft(torso, shirt, [
          [1.166, side * 0.211, -0.016, 0.043, 0.046], [1.193, side * 0.204, -0.017, 0.046, 0.048],
          [1.250, side * 0.188, -0.019, 0.052, 0.054], [1.307, side * 0.169, -0.019, 0.055, 0.060],
          [1.351, side * 0.145, -0.019, 0.058, 0.058], [1.369, side * 0.130, -0.018, 0.056, 0.050]], 12);
        vloft(torso, skin, [
          [0.809, side * 0.201, reach + 0.004, 0.006, 0.009], [0.828, side * 0.206, reach + 0.010, 0.016, 0.018],
          [0.857, side * 0.207, reach + 0.012, 0.020, 0.025], [0.882, side * 0.210, reach + 0.009, 0.021, 0.024],
          [0.906, side * 0.212, reach + 0.004, 0.022, 0.021]], 10);
      });
    } else {
      [-1, 1].forEach(function (s) {
        var st = s < 0 ? -0.01 : 0.014;
        // thigh forward along the seat, shin down to the floor
        bent(body, trousers, [
          [s * 0.075, 0.52, -0.02, 0.080, 0.085], [s * 0.085, 0.52, 0.08, 0.076, 0.080], [s * 0.092, 0.515, 0.22, 0.068, 0.070],
          [s * 0.098, 0.51, 0.36, 0.062, 0.062], [s * 0.102, 0.485, 0.435 + st, 0.058, 0.058], [s * 0.104, 0.36, 0.455 + st, 0.052, 0.053],
          [s * 0.106, 0.22, 0.46 + st, 0.049, 0.050], [s * 0.108, 0.10, 0.455 + st, 0.047, 0.047]], 14);
        shoe(body, s, s * 0.108, 0.405 + st, shoeM);
        bent(torso, skin, [
          [s * 0.174, 1.281, -0.019, 0.049, 0.047], [s * 0.195, 1.208, -0.02, 0.044, 0.044], [s * 0.219, 1.119, -0.016, 0.037, 0.040],
          [s * 0.222, 1.03, 0.0, 0.034, 0.036],
          [s * 0.205, 0.97, 0.10, 0.031, 0.031], [s * 0.178, 0.945, 0.22, 0.026, 0.026], [s * 0.168, 0.935, 0.29, 0.022, 0.022]], 12);
        vloft(torso, shirt, [
          [1.166, s * 0.211, -0.016, 0.043, 0.046], [1.193, s * 0.204, -0.017, 0.046, 0.048],
          [1.250, s * 0.188, -0.019, 0.052, 0.054], [1.307, s * 0.169, -0.019, 0.055, 0.060],
          [1.351, s * 0.145, -0.019, 0.058, 0.058], [1.369, s * 0.130, -0.018, 0.056, 0.050]], 12);
        oval(torso, skin, s * 0.166, 0.93, 0.325, 0.026, 0.014, 0.045, 0);
      });
    }

    if (lying) {
      body.rotation.x = -Math.PI / 2; // face up, head toward -Z
      body.updateMatrixWorld(true);
      var b = new T.Box3().setFromObject(body);
      body.position.y = -b.min.y;
    }
    g.scale.setScalar(scale);
    return { recentre: true };
  };

  /* ------------------------------------------------------------------ bed */
  BUILDERS.bed = function (c, g) {
    var W = c.W, H = c.H, D = c.D, p = c.p, T = c.T;
    var headboard = p.headboard || 'upholstered';
    var frameH = p.frameHeight != null ? p.frameHeight : 0.25, matH = p.mattressHeight != null ? p.mattressHeight : 0.24;
    var topMax = headboard === 'none' ? H : Math.min(H * 0.6, 0.62);
    var k = Math.min(1, (topMax - 0.03) / (frameH + matH)); frameH *= k; matH *= k;
    var frame = c.slot('frame', p.frameColor || '#8a6a4f', { primary: true, tint: p.frameColor, rough: 0.6 });
    var head = c.slot('headboard', '#b9b2a6', { like: 'frame', tint: headboard === 'upholstered' ? (p.headboardColor || '#b9b2a6') : undefined });
    var bedding = c.slot('bedding', '#e9e6df', { tint: p.duvetColor || '#e9e6df', rough: 0.95 });
    var pillowM = c.slot('pillow', '#f3f1ec', { rough: 0.95, tint: p.pillowColor });
    var mattressM = c.std('#f1efe9', { rough: 0.95 });
    var legsOn = p.legs !== false, legH = legsOn ? Math.min(0.1, frameH * 0.4) : 0;
    var fw = W - 0.02;
    // base frame: rails and slat deck
    c.box(g, fw, frameH - legH, D - 0.04, 0, legH, 0.02 * 0, frame, 0.01);
    if (legsOn) c.legs4(g, fw / 2 - 0.05, D / 2 - 0.07, legH, 0.03, 0.022, frame, 0);
    var mTop = frameH + matH;
    c.box(g, W - 0.1, matH, D - 0.2, 0, frameH, 0.03, mattressM, 0.05);
    // headboard
    if (headboard !== 'none') {
      var th = headboard === 'upholstered' ? 0.1 : 0.045;
      var hb = c.box(g, W, H - legH * 0.4, th, 0, legH * 0.4, -D / 2 + th / 2, head, headboard === 'upholstered' ? 0.04 : 0.006);
      if (headboard === 'upholstered') { // tufted channels
        for (var i = 1; i < 4; i++) c.box(g, 0.012, (H - mTop) * 0.55, 0.01, -W / 2 + W * i / 4, mTop + 0.1, -D / 2 + th, c.std('#a39c90'), 0);
      }
    }
    // duvet draped over the lower two thirds of the bed
    var dz0 = -D / 2 + 0.62, dz1 = D / 2 - 0.0;
    c.box(g, W - 0.06 + 0.1, matH * 0.45, dz1 - dz0, 0, mTop - matH * 0.45 + 0.07 * 0 - 0.0 + 0.0, (dz0 + dz1) / 2, bedding, 0.03).position.y += 0.0;
    c.box(g, W - 0.06, 0.05, dz1 - dz0 - 0.04, 0, mTop + matH * 0.0 - 0.0 + 0.0, (dz0 + dz1) / 2, bedding, 0.02).position.y += 0.0;
    // folded duvet edge
    c.box(g, W - 0.08, 0.07, 0.17, 0, mTop - 0.0, dz0 + 0.1, bedding, 0.03);
    // pillows
    var np = p.pillows != null ? p.pillows : (W >= 1.4 ? 2 : 1);
    var pw = Math.min(0.62, (W - 0.12) / Math.max(np, 1) - 0.03);
    for (var j = 0; j < np; j++) {
      var px = (j - (np - 1) / 2) * (pw + 0.04);
      var pm = c.box(g, pw, 0.14, 0.4, px, mTop - 0.01, -D / 2 + 0.34, pillowM, 0.05); pm.rotation.x = -0.12;
    }
  };

  /* ------------------------------------------------------------------ generic cabinet types */
  BUILDERS.nightstand = function (c, g) {
    var W = c.W, H = c.H, D = c.D, p = c.p, legs = p.legs !== false;
    var body = c.slot('body', '#c8b9a2', { primary: true, tint: p.color, rough: 0.6 });
    var front = c.slot('front', '#c8b9a2', { like: 'body', likePrimary: true, rough: 0.6 });
    var hm = c.slot('handle', '#2b2b2b', { metal: 0.6, rough: 0.4 });
    var yb = carcass(c, g, { w: W, h: H, d: D - 0.018, body: body, legs: legs, legH: Math.min(0.14, H * 0.28), round: 0.006 });
    var n = p.drawers != null ? p.drawers : 2;
    addFronts(c, g, { x: 0, y: yb + 0.02, w: W - 0.03, h: 0, d: D - 0.018, front: front, handleMat: hm, handle: p.handle || 'knob', gap: 0.004,
      sections: [{ kind: 'drawers', n: n, h: H - yb - 0.04 }] });
  };
  BUILDERS.drawer_chest = function (c, g) {
    var W = c.W, H = c.H, D = c.D, p = c.p, legs = !!p.legs;
    var body = c.slot('body', '#b79c7c', { primary: true, tint: p.color, rough: 0.6 });
    var front = c.slot('front', '#b79c7c', { like: 'body', likePrimary: true, rough: 0.6 });
    var hm = c.slot('handle', '#2b2b2b', { metal: 0.6, rough: 0.4 });
    var yb = carcass(c, g, { w: W, h: H, d: D - 0.018, body: body, legs: legs, legH: 0.12, round: 0.006 });
    addFronts(c, g, { x: 0, y: yb + 0.02, w: W - 0.04, d: D - 0.018, front: front, handleMat: hm, handle: p.handle || 'horizontal', gap: 0.004,
      sections: [{ kind: 'drawers', n: p.drawers != null ? p.drawers : 4, h: H - yb - 0.04 }] });
  };
  BUILDERS.media_cabinet = function (c, g) {
    var W = c.W, H = c.H, D = c.D, p = c.p, legs = p.legs !== false;
    var body = c.slot('body', '#7a6049', { primary: true, tint: p.color, rough: 0.6 });
    var front = c.slot('front', '#7a6049', { like: 'body', likePrimary: true, rough: 0.6 });
    var hm = c.slot('handle', '#222', { metal: 0.6, rough: 0.4 });
    var legH = legs ? Math.min(0.12, H * 0.3) : 0;
    var n = p.doors != null ? p.doors : 3;
    if (p.open) {
      var yb = legH, t = 0.02, ih = H - yb;
      c.box(g, W, t, D, 0, H - t, 0, body, 0.004); c.box(g, W, t, D, 0, yb, 0, body, 0.004);
      for (var i = 0; i <= n; i++) c.box(g, t, ih, D, -W / 2 + t / 2 + (W - t) * i / n, yb, 0, body, 0);
      c.box(g, W, ih, 0.01, 0, yb, -D / 2 + 0.005, body, 0);
      c.box(g, W - 0.04, 0.012, D - 0.04, 0, yb + ih / 2, 0, body, 0);
      if (legs) c.legs4(g, W / 2 - 0.08, D / 2 - 0.06, legH, 0.02, 0.014, c.slot('legs', '#222'), 0);
      return;
    }
    var y0 = carcass(c, g, { w: W, h: H, d: D - 0.018, body: body, legs: legs, legH: legH, round: 0.006 });
    addFronts(c, g, { x: 0, y: y0 + 0.01, w: W - 0.02, d: D - 0.018, front: front, handleMat: hm, handle: p.handle || 'none', gap: 0.004,
      sections: [{ kind: 'doors', n: n, h: H - y0 - 0.02 }] });
  };
  BUILDERS.wardrobe = function (c, g) {
    var W = c.W, H = c.H, D = c.D, p = c.p;
    var body = c.slot('body', '#e3ded4', { primary: true, tint: p.color, rough: 0.6 });
    var door = c.slot('door', '#e3ded4', { like: 'body', likePrimary: true, rough: 0.55 });
    var hm = c.slot('handle', '#5a5a5a', { metal: 0.7, rough: 0.35 });
    var plinth = p.plinth != null ? p.plinth : 0.06;
    var y0 = carcass(c, g, { w: W, h: H, d: D - 0.018, body: body, plinth: plinth });
    var n = p.doors != null ? p.doors : Math.max(1, Math.round(W / 0.45));
    addFronts(c, g, { x: 0, y: y0 + 0.003, w: W - 0.004, d: D - 0.018, front: door, handleMat: hm, handle: p.handle || 'vertical', gap: 0.004,
      sections: [{ kind: 'doors', n: n, h: H - y0 - 0.006 }] });
  };
  BUILDERS.kitchen_base = function (c, g) {
    var W = c.W, H = c.H, D = c.D, p = c.p;
    var body = c.slot('body', '#d9d4ca', { primary: true, tint: p.color, rough: 0.55 });
    var door = c.slot('door', '#d9d4ca', { like: 'body', likePrimary: true, rough: 0.5 });
    var top = c.slot('top', '#4d4a46', { rough: 0.35 });
    var hm = c.slot('handle', '#8a8a8a', { metal: 0.8, rough: 0.3 });
    var topT = 0.04, plinth = 0.1;
    c.box(g, W - 0.04, plinth, D - 0.08, 0, 0, -0.02, c.std('#2a2a2a'), 0);
    c.box(g, W, H - topT - plinth, D - 0.02, 0, plinth, -0.01, body, 0);
    var n = p.doors != null ? p.doors : Math.max(1, Math.round(W / 0.45));
    addFronts(c, g, { x: 0, y: plinth + 0.003, w: W - 0.004, d: D - 0.02 - 0.0, front: door, handleMat: hm, handle: p.handle || 'vertical', gap: 0.004,
      sections: [{ kind: 'doors', n: n, h: H - topT - plinth - 0.006 }] });
    c.box(g, W, topT, D, 0, H - topT, 0, top, 0);
    var steel = c.std('#b8bcc0', { metal: 0.9, rough: 0.3 });
    if (p.sink) {
      var sw = Math.min(0.7, W - 0.12), sd = Math.min(0.4, D - 0.2);
      c.box(g, sw + 0.03, 0.006, sd + 0.03, 0, H, 0.02, steel, 0);
      c.box(g, sw, 0.004, sd, 0, H + 0.003, 0.02, c.std('#6d7176', { metal: 0.9, rough: 0.4 }), 0);
      c.cyl(g, 0.014, 0.016, 0.28, 0, H, -D / 2 + 0.07, steel, 10);
      c.box(g, 0.02, 0.02, 0.16, 0, H + 0.26, -D / 2 + 0.14, steel, 0);
    }
    if (p.cooktop) {
      var cw = Math.min(0.58, W - 0.06), cd = Math.min(0.5, D - 0.1);
      c.box(g, cw, 0.008, cd, 0, H, 0.0, c.std('#101215', { rough: 0.15, metal: 0.2 }), 0);
      [[-1, -1, 0.07], [1, -1, 0.055], [-1, 1, 0.055], [1, 1, 0.075]].forEach(function (b) {
        var ring = c.cyl(g, b[2], b[2], 0.006, b[0] * cw * 0.23, H + 0.008, b[1] * cd * 0.22, c.std('#2a2c30', { rough: 0.5 }), 20);
        c.cyl(g, b[2] * 0.55, b[2] * 0.55, 0.008, b[0] * cw * 0.23, H + 0.008, b[1] * cd * 0.22, c.std('#5a5d62', { metal: 0.6 }), 16);
      });
    }
  };
  BUILDERS.kitchen_upper = function (c, g) {
    var W = c.W, H = c.H, D = c.D, p = c.p;
    var body = c.slot('body', '#d9d4ca', { primary: true, tint: p.color, rough: 0.55 });
    var door = c.slot('door', '#d9d4ca', { like: 'body', likePrimary: true, rough: 0.5 });
    var hm = c.slot('handle', '#8a8a8a', { metal: 0.8, rough: 0.3 });
    c.box(g, W, H, D - 0.018, 0, 0, -0.009, body, 0);
    var n = p.doors != null ? p.doors : Math.max(1, Math.round(W / 0.45));
    addFronts(c, g, { x: 0, y: 0.003, w: W - 0.004, d: D - 0.018 - 0.0, front: door, handleMat: hm, handle: p.handle || 'vertical', gap: 0.004,
      sections: [{ kind: 'doors', n: n, h: H - 0.006 }] });
  };
  BUILDERS.fridge = function (c, g) {
    var W = c.W, H = c.H, D = c.D, p = c.p, kind = p.freezer || 'bottom';
    var body = c.slot('body', '#d6d9dc', { primary: true, tint: p.color, metal: 0.12, rough: 0.4 });
    var hm = c.slot('handle', '#8b8f94', { metal: 0.8, rough: 0.3 });
    var dark = c.std('#3a3c40');
    c.box(g, W - 0.02, 0.05, D - 0.06, 0, 0, -0.01, dark, 0);
    var bh = H - 0.05, th = 0.018;
    c.box(g, W, bh, D - th, 0, 0.05, -th / 2, body, 0.012);
    var zf = D / 2 - th / 2 + 0.001, y0 = 0.05;
    function door(x, yb, w, h) { c.box(g, w, h, th, x, yb, zf, body, 0.008); }
    var gp = 0.004;
    if (kind === 'side') {
      door(-W / 4, y0 + gp / 2, W / 2 - gp, bh - gp); door(W / 4, y0 + gp / 2, W / 2 - gp, bh - gp);
      c.box(g, 0.02, bh * 0.5, 0.03, -0.035, y0 + bh * 0.25, D / 2 + 0.012, hm, 0.006);
      c.box(g, 0.02, bh * 0.5, 0.03, 0.035, y0 + bh * 0.25, D / 2 + 0.012, hm, 0.006);
    } else if (kind === 'none') {
      door(0, y0 + gp / 2, W - gp, bh - gp);
      c.box(g, 0.022, bh * 0.45, 0.03, W / 2 - 0.05, y0 + bh * 0.3, D / 2 + 0.012, hm, 0.006);
    } else {
      var split = kind === 'top' ? bh * 0.3 : bh * 0.68; // lower door height for 'bottom' freezer is 0.32
      var lowH = kind === 'top' ? bh - bh * 0.3 : bh * 0.32, upH = bh - lowH;
      door(0, y0 + gp / 2, W - gp, lowH - gp); door(0, y0 + lowH + gp / 2, W - gp, upH - gp);
      c.box(g, 0.022, upH * 0.5, 0.03, -W / 2 + 0.06, y0 + lowH + upH * 0.35, D / 2 + 0.012, hm, 0.006);
      c.box(g, 0.022, lowH * 0.45, 0.03, -W / 2 + 0.06, y0 + lowH * 0.25, D / 2 + 0.012, hm, 0.006);
    }
  };
  BUILDERS.vanity = function (c, g) {
    var W = c.W, H = c.H, D = c.D, p = c.p;
    var body = c.slot('body', '#d8d3c8', { primary: true, tint: p.color, rough: 0.55 });
    var top = c.slot('top', '#f3f2ef', { rough: 0.25 });
    var basinM = c.slot('basin', '#fbfbfa', { rough: 0.15 });
    var hm = c.std('#8a8a8a', { metal: 0.8, rough: 0.3 });
    var mirror = p.mirror != null ? p.mirror : H > 0.95;
    var cabH = mirror ? Math.min(0.85, H * 0.5) : H;
    var legH = 0.1, topT = 0.03;
    c.box(g, W - 0.04, cabH - topT - legH, D - 0.06, 0, legH, -0.01, body, 0.004);
    c.legs4(g, W / 2 - 0.08, D / 2 - 0.1, legH, 0.014, 0.01, c.std('#2b2b2b'), 0);
    var drawers = p.drawers || 0, doors = p.doors != null ? p.doors : (drawers ? 0 : 2);
    var secs = [];
    if (drawers) secs.push({ kind: 'drawers', n: drawers, h: (cabH - topT - legH) * 0.9 });
    else secs.push({ kind: 'doors', n: doors || 1, h: cabH - topT - legH - 0.02 });
    addFronts(c, g, { x: 0, y: legH + 0.01, w: W - 0.06, d: D - 0.06 - 0.0, front: body, handleMat: hm, handle: 'vertical', gap: 0.004, sections: secs });
    c.box(g, W, topT, D, 0, cabH - topT, 0, top, 0.004);
    if (p.basin !== false) {
      var bw = Math.min(0.5, W * 0.7), bd = Math.min(0.36, D - 0.15);
      var rim = c.box(g, bw, 0.02, bd, 0, cabH, 0.03, basinM, 0.02);
      c.box(g, bw - 0.08, 0.004, bd - 0.08, 0, cabH + 0.021, 0.03, c.std('#d6dbdd', { rough: 0.2 }), 0);
      c.cyl(g, 0.012, 0.014, 0.17, 0, cabH, -D / 2 + 0.06, hm, 10);
      c.box(g, 0.02, 0.02, 0.1, 0, cabH + 0.15, -D / 2 + 0.1, hm, 0);
    }
    if (mirror) {
      var my = cabH + 0.25; var mh = H - my;
      if (mh > 0.2) {
        c.box(g, W * 0.85, mh, 0.025, 0, my, -D / 2 + 0.0125, c.std('#8a8a8a', { metal: 0.6 }), 0);
        c.box(g, W * 0.85 - 0.03, mh - 0.03, 0.005, 0, my + 0.015, -D / 2 + 0.032, c.std('#e4eff2', { metal: 0.2, rough: 0.08, emissive: '#9fb4bb', emissiveIntensity: 0.35 }), 0);
      }
    }
  };

  /* ------------------------------------------------------------------ seating */
  function sofaLike(c, g, defaultSeats) {
    var W = c.W, H = c.H, D = c.D, p = c.p;
    var seats = defaultSeats || Math.max(1, Math.min(4, p.seats || Math.round(W / 0.75)));
    var fabric = c.slot('fabric', '#8c8f94', { primary: true, tint: p.color, rough: 0.95 });
    var cush = c.slot('cushion', '#9a9da2', { like: 'fabric', likePrimary: true, rough: 0.95, tint: p.color ? c.shade(p.color, 0.08) : undefined });
    var legM = c.slot('legs', '#3a2f28', { rough: 0.5 });
    var arms = p.arms !== false, armW = arms ? Math.min(p.armWidth != null ? p.armWidth : 0.16, W * 0.2) : 0;
    var legH = p.legHeight != null ? p.legHeight : 0.12, baseH = 0.14, seatT = Math.min(0.17, H * 0.2);
    var innerW = W - armW * 2, seatTop = legH + baseH + seatT;
    var backD = 0.2;
    c.box(g, innerW, baseH, D, 0, legH, 0, fabric, 0.02);
    c.legs4(g, W / 2 - 0.08, D / 2 - 0.08, legH, 0.025, 0.016, legM, 0);
    // back frame
    c.box(g, innerW, H - legH - 0.02, backD, 0, legH + 0.02, -D / 2 + backD / 2, fabric, 0.05);
    // arms
    if (arms) [-1, 1].forEach(function (s) {
      var ah = Math.min(H * 0.72, seatTop + 0.22) - legH;
      c.box(g, armW, ah, D, s * (W / 2 - armW / 2), legH, 0, fabric, 0.05);
    });
    // seat cushions
    var cw = innerW / seats, cdepth = D - backD + 0.02;
    for (var i = 0; i < seats; i++) {
      var cx = -innerW / 2 + cw * (i + 0.5);
      c.box(g, cw - 0.012, seatT, cdepth, cx, legH + baseH, (D / 2 - cdepth / 2) + 0.0, cush, 0.04);
      var bh = Math.max(0.25, H - seatTop - 0.06);
      var pivot = new c.T.Group(); pivot.position.set(cx, seatTop - 0.01, -D / 2 + backD + 0.0); pivot.rotation.x = -0.2; g.add(pivot);
      var bm = c.box(pivot, cw - 0.012, bh, 0.16, 0, 0, 0.0, cush, 0.05);
    }
  }
  BUILDERS.sofa = function (c, g) { sofaLike(c, g, 0); };
  BUILDERS.armchair = function (c, g) { sofaLike(c, g, 1); };

  BUILDERS.dining_chair = function (c, g) {
    var W = c.W, H = c.H, D = c.D, p = c.p;
    var frame = c.slot('frame', '#8a6a4f', { primary: true, rough: 0.6 });
    var seatM = p.upholstered === false ? frame : c.slot('seat', '#bdb5a6', { rough: 0.95, tint: p.color });
    var seatY = Math.min(0.46, H * 0.54);
    c.legs4(g, W / 2 - 0.035, D / 2 - 0.035, seatY - 0.04, 0.017, 0.013, frame, 0);
    c.box(g, W, 0.04, D, 0, seatY - 0.04, 0, frame, 0.01);
    c.box(g, W - 0.04, 0.04, D - 0.04, 0, seatY, 0, seatM, 0.015);
    [-1, 1].forEach(function (s) { c.box(g, 0.035, H - seatY, 0.035, s * (W / 2 - 0.0275), seatY, -D / 2 + 0.0275, frame, 0.004); });
    c.box(g, W - 0.04, 0.09, 0.025, 0, H - 0.12, -D / 2 + 0.03, frame, 0.008);
    c.box(g, W - 0.04, 0.09, 0.025, 0, H - 0.25, -D / 2 + 0.03, frame, 0.008);
  };

  BUILDERS.bar_chair = function (c, g) {
    // Ported from room-studio bar-chair.js: scooped superellipse seat, splayed tapered legs,
    // closed foot ring, curved back. Authored facing -Z, then turned to face +Z.
    var T = c.T, p = c.p, w = c.W, d = c.D, h = c.H;
    var wood = c.slot('wood', '#4a3426', { primary: true, rough: 0.55 });
    var backM = c.slot('back', '#f1efea', { rough: 0.6 });
    var metal = c.slot('metal', '#2e2e2e', { metal: 0.7, rough: 0.35 });
    var seatY = p.seatHeight != null ? p.seatHeight : h * 0.737;
    var k = seatY / 0.7;
    var root = new T.Group(); g.add(root);
    var legHeight = seatY - 0.026;
    var footX = w / 2 - 0.022, footZ = d / 2 - 0.0105, hipX = w / 2 - 0.073, hipZ = d / 2 - 0.124;
    [-1, 1].forEach(function (sx) { [-1, 1].forEach(function (sz) {
      var geo = new T.CylinderGeometry(0.019, 0.0105, legHeight, 10, 3, false);
      var pos = geo.attributes.position;
      for (var i = 0; i < pos.count; i++) {
        var y = pos.getY(i) + legHeight / 2, t = y / legHeight;
        pos.setXYZ(i, pos.getX(i) + sx * (footX + (hipX - footX) * t), y, pos.getZ(i) + sz * (footZ + (hipZ - footZ) * t));
      }
      geo.computeVertexNormals(); c.put(root, geo, wood, 0, 0, 0);
    }); });
    if (p.footrest !== false) {
      var fy = 0.384 * seatY, t0 = fy / legHeight, fx = footX + (hipX - footX) * t0, fz = footZ + (hipZ - footZ) * t0, r = 0.012;
      var path = new T.CurvePath();
      var P = function (x, z) { return new T.Vector3(x, fy, z); };
      var line = function (a, b) { path.add(new T.LineCurve3(P(a[0], a[1]), P(b[0], b[1]))); };
      var bend = function (a, b, cc) { path.add(new T.QuadraticBezierCurve3(P(a[0], a[1]), P(b[0], b[1]), P(cc[0], cc[1]))); };
      line([-fx + r, -fz], [fx - r, -fz]); bend([fx - r, -fz], [fx, -fz], [fx, -fz + r]);
      line([fx, -fz + r], [fx, fz - r]); bend([fx, fz - r], [fx, fz], [fx - r, fz]);
      line([fx - r, fz], [-fx + r, fz]); bend([-fx + r, fz], [-fx, fz], [-fx, fz - r]);
      line([-fx, fz - r], [-fx, -fz + r]); bend([-fx, -fz + r], [-fx, -fz], [-fx + r, -fz]);
      c.put(root, new T.TubeGeometry(path, 32, 0.004, 6, true), metal, 0, 0, 0);
    }
    // scooped seat
    var segs = 32, prof = [[0, -0.009], [0.2, -0.009], [0.4, -0.0088], [0.6, -0.008], [0.8, -0.005], [0.94, 0], [1, -0.003],
      [1, -0.020], [0.96, -0.026], [0.8, -0.030], [0.4, -0.031], [0, -0.031]];
    var vs = [], idx = [], sp = function (v) { return (v < 0 ? -1 : 1) * Math.pow(Math.abs(v), 0.74); };
    prof.forEach(function (q) { for (var i = 0; i <= segs; i++) {
      var a = i * Math.PI * 2 / segs; vs.push(sp(Math.cos(a)) * q[0] * w / 2, seatY + q[1], -0.023 + sp(Math.sin(a)) * q[0] * (d / 2 - 0.058));
    } });
    for (var j = 0; j < prof.length - 1; j++) for (var i2 = 0; i2 < segs; i2++) {
      var a0 = j * (segs + 1) + i2, b0 = a0 + 1, c0 = b0 + segs + 1, e0 = a0 + segs + 1; idx.push(a0, b0, c0, a0, c0, e0);
    }
    var sg = new T.BufferGeometry(); sg.setAttribute('position', new T.Float32BufferAttribute(vs, 3)); sg.setIndex(idx); sg.computeVertexNormals();
    c.put(root, sg, wood, 0, 0, 0);
    if (p.backrest !== false) {
      var half = w / 2 - 0.066, bottom = seatY - 0.003, top = h - 0.003;
      var sh = new T.Shape();
      sh.moveTo(-half, bottom); sh.lineTo(half, bottom);
      sh.bezierCurveTo(half - 0.014, bottom + 0.09 * k, half - 0.026, top - 0.034, half - 0.05, top - 0.008);
      sh.quadraticCurveTo(half - 0.06, top, 0, top); sh.quadraticCurveTo(-half + 0.06, top, -half + 0.05, top - 0.008);
      sh.bezierCurveTo(-half + 0.026, top - 0.034, -half + 0.014, bottom + 0.09 * k, -half, bottom);
      var bg = new T.ExtrudeGeometry(sh, { depth: 0.004, steps: 1, curveSegments: 8, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 1 });
      var bp = bg.attributes.position;
      for (var m = 0; m < bp.count; m++) {
        var x = bp.getX(m), y = Math.min(h, bp.getY(m)), tt = Math.max(0, Math.min(1, (y - bottom) / (h - bottom)));
        bp.setY(m, y); bp.setZ(m, 0.135 + (d / 2 - 0.148) * tt - 0.04 * Math.pow(x / half, 2) + bp.getZ(m));
      }
      bg.computeVertexNormals(); c.put(root, bg, backM, 0, 0, 0);
    }
    root.rotation.y = Math.PI;
  };

  BUILDERS.stool = function (c, g) {
    var W = c.W, H = c.H, D = c.D, p = c.p;
    var seat = c.slot('seat', '#b08c63', { primary: true, rough: 0.65 });
    var legM = c.slot('legs', '#2e2e2e', { metal: 0.6, rough: 0.4 });
    var round = p.round !== false, t = 0.04, ny = p.legs || (round ? 3 : 4);
    if (round) {
      var s = c.cyl(g, W / 2, W / 2 * 0.97, t, 0, H - t, 0, seat, 24); s.scale.z = D / W;
    } else c.box(g, W, t, D, 0, H - t, 0, seat, 0.01);
    for (var i = 0; i < ny; i++) {
      var a = i / ny * Math.PI * 2 + Math.PI / 4;
      var top = [Math.cos(a) * W * 0.34, H - t, Math.sin(a) * D * 0.34], bot = [Math.cos(a) * W * 0.46, 0, Math.sin(a) * D * 0.46];
      c.rodBetween(g, bot, top, 0.014, legM, 8);
    }
    if (p.footrest !== false) {
      var ring = new c.T.Mesh(new c.T.TorusGeometry(W * 0.41, 0.006, 6, 24), legM);
      ring.rotation.x = Math.PI / 2; ring.position.y = H * 0.36; ring.scale.y = D / W; ring.castShadow = true; g.add(ring);
    }
  };

  BUILDERS.office_chair = function (c, g) {
    var W = c.W, H = c.H, D = c.D, p = c.p;
    var fabric = c.slot('fabric', '#2f3237', { primary: true, tint: p.color, rough: 0.9 });
    var plastic = c.slot('plastic', '#1f2124', { rough: 0.5 });
    var metal = c.slot('metal', '#8a8d92', { metal: 0.8, rough: 0.35 });
    var seatY = Math.min(0.48, H * 0.46);
    var starR = Math.min(W, D) * 0.48;
    for (var i = 0; i < 5; i++) {
      var a = i / 5 * Math.PI * 2;
      var x = Math.cos(a) * starR, z = Math.sin(a) * starR;
      c.rodBetween(g, [0, 0.075, 0], [x, 0.055, z], 0.018, metal, 6);
      c.cyl(g, 0.022, 0.022, 0.045, x, 0.01, z, plastic, 8);
      c.ball(g, 0.02, x, 0.02, z, plastic, 8, 6);
    }
    c.cyl(g, 0.03, 0.03, seatY - 0.12 - 0.05, 0, 0.075, 0, metal, 10);
    c.cyl(g, 0.05, 0.05, 0.05, 0, seatY - 0.09, 0, plastic, 10);
    c.box(g, W * 0.82, 0.09, D * 0.82, 0, seatY - 0.07, 0.0, fabric, 0.04);
    var backH = H - seatY - 0.02;
    var pivot = new c.T.Group(); pivot.position.set(0, seatY - 0.01, -D * 0.38); pivot.rotation.x = -0.1; g.add(pivot);
    c.box(pivot, 0.05, 0.2, 0.04, 0, 0, -0.03, plastic, 0.01);
    c.box(pivot, W * 0.78, backH, 0.07, 0, 0.12 * 0.0 + 0.04, -0.06, fabric, 0.03);
    if (p.armrests !== false) [-1, 1].forEach(function (s) {
      c.box(g, 0.035, 0.2, 0.035, s * W * 0.42, seatY - 0.02, -0.02, plastic, 0.005);
      c.box(g, 0.06, 0.035, D * 0.36, s * W * 0.42, seatY + 0.18, 0.0, plastic, 0.012);
    });
  };

  /* ------------------------------------------------------------------ tables, desk, rug */
  function topAndLegs(c, g, o) { // generic table: top thickness, legs/pedestal, round/oval/rect
    var W = c.W, H = c.H, D = c.D, p = c.p;
    var top = c.slot('top', o.topColor, { primary: true, tint: p.color, rough: o.rough || 0.55 });
    var legM = c.slot('legs', o.legColor, { like: 'top', rough: 0.55, metal: o.legMetal || 0 });
    var shape = p.shape || 'rect', t = o.thick;
    if (shape === 'round' || shape === 'oval') {
      var m = c.cyl(g, W / 2, W / 2, t, 0, H - t, 0, top, 32); m.scale.z = D / W;
    } else c.box(g, W, t, D, 0, H - t, 0, top, 0.006);
    if (p.base === 'pedestal') {
      c.cyl(g, 0.05, 0.07, H - t - 0.03, 0, 0.03, 0, legM, 14);
      var b = c.cyl(g, Math.min(W, D) * 0.28, Math.min(W, D) * 0.3, 0.03, 0, 0, 0, legM, 24);
    } else {
      var lx = shape === 'rect' ? W / 2 - 0.06 : W * 0.3, lz = shape === 'rect' ? D / 2 - 0.06 : D * 0.3;
      c.legs4(g, lx, lz, H - t, o.legR, o.legR * 0.7, legM, 0);
      if (o.apron && shape === 'rect') c.box(g, W - 0.14, 0.07, D - 0.14, 0, H - t - 0.07, 0, top, 0);
    }
  }
  BUILDERS.dining_table = function (c, g) { topAndLegs(c, g, { thick: 0.04, topColor: '#b08c63', legColor: '#8a6a4f', legR: 0.035, apron: true }); };
  BUILDERS.coffee_table = function (c, g) {
    topAndLegs(c, g, { thick: 0.035, topColor: '#a8845c', legColor: '#2e2a26', legR: 0.025 });
    if (c.p.shelf && c.p.shape !== 'round') c.box(g, c.W - 0.16, 0.02, c.D - 0.16, 0, c.H * 0.3, 0, c.slot('top', '#a8845c'), 0);
  };
  BUILDERS.desk = function (c, g) {
    var W = c.W, H = c.H, D = c.D, p = c.p;
    var top = c.slot('top', '#d1bf9f', { primary: true, tint: p.color, rough: 0.55 });
    var legM = c.slot('legs', '#2e2e2e', { rough: 0.45, metal: 0.4 });
    var drawerM = c.slot('drawer', '#bfae8f', { like: 'top', likePrimary: true });
    var t = 0.03;
    c.box(g, W, t, D, 0, H - t, 0, top, 0.004);
    var drawers = p.drawers || 0;
    if (p.legs === 'panel' || p.panelSides) {
      [-1, 1].forEach(function (s) { c.box(g, 0.03, H - t, D - 0.06, s * (W / 2 - 0.04), 0, 0, top, 0); });
      c.box(g, W - 0.1, H * 0.35, 0.02, 0, H - t - H * 0.35, -D / 2 + 0.05, top, 0);
    } else {
      c.legs4(g, W / 2 - 0.05, D / 2 - 0.05, H - t, 0.026, 0.02, legM, 0);
      c.box(g, W - 0.12, 0.05, 0.02, 0, H - t - 0.05, -D / 2 + 0.05, legM, 0);
    }
    if (drawers) {
      var dw = Math.min(0.42, W * 0.3), dh = H - t - 0.08;
      c.box(g, dw, dh, D - 0.08, W / 2 - dw / 2 - 0.05, 0.08, 0, drawerM, 0.004);
      var n = Math.max(1, drawers);
      for (var i = 0; i < n; i++) {
        var fh = (dh - 0.04) / n;
        c.box(g, dw - 0.03, fh - 0.006, 0.016, W / 2 - dw / 2 - 0.05, 0.1 + i * fh, D / 2 - 0.04 + 0.008, drawerM, 0);
        c.box(g, 0.12, 0.012, 0.014, W / 2 - dw / 2 - 0.05, 0.1 + i * fh + fh / 2, D / 2 - 0.04 + 0.022, c.std('#222', { metal: 0.6 }), 0);
      }
    }
  };
  BUILDERS.rug = function (c, g) {
    var W = c.W, H = Math.max(c.H, 0.012), D = c.D, p = c.p;
    var main = c.slot('fabric', p.color || '#cfc7b8', { primary: true, tint: p.color || '#cfc7b8', rough: 1 });
    var border = c.slot('border', p.borderColor || '#a99f8e', { tint: p.borderColor || '#a99f8e', rough: 1 });
    if (p.shape === 'round') {
      var a = c.cyl(g, W / 2, W / 2, H, 0, 0, 0, p.border === false ? main : border, 40); a.scale.z = D / W;
      if (p.border !== false) { var b = c.cyl(g, W / 2 - 0.06, W / 2 - 0.06, H * 1.4, 0, 0, 0, main, 40); b.scale.z = (D - 0.12) / (W - 0.12); }
    } else {
      c.box(g, W, H, D, 0, 0, 0, p.border === false ? main : border, Math.min(0.004, H / 3));
      if (p.border !== false) c.box(g, W - 0.12, H * 1.4, D - 0.12, 0, 0, 0, main, 0);
    }
  };

  /* ------------------------------------------------------------------ bookshelf, tv */
  BUILDERS.bookshelf = function (c, g) {
    var W = c.W, H = c.H, D = c.D, p = c.p, T = c.T;
    var body = c.slot('body', '#c9b79a', { primary: true, tint: p.color, rough: 0.6 });
    var shelfM = c.slot('shelf', '#c9b79a', { like: 'body', likePrimary: true, rough: 0.6 });
    var t = 0.022, n = Math.max(1, p.shelves != null ? p.shelves : Math.round(H / 0.35));
    [-1, 1].forEach(function (s) { c.box(g, t, H, D, s * (W / 2 - t / 2), 0, 0, body, 0); });
    if (p.backPanel !== false) c.box(g, W - 2 * t, H - 0.04, 0.01, 0, 0.04, -D / 2 + 0.005, shelfM, 0);
    var inner = W - 2 * t, pitch = (H - t) / n, books = [];
    var rnd = (function (s) { return function () { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; })(Math.floor((p.seed || 1) * 7919) % 2147483646 + 1);
    var pal = ['#8a3b32', '#2f4a5e', '#d8c9a3', '#4d6b4a', '#c58a3a', '#3b3b3f', '#7d5a7a', '#e4e0d6', '#a24b2e', '#5b7f86'];
    for (var i = 0; i <= n; i++) {
      var y = i * pitch; c.box(g, inner, t, D - 0.01, 0, y, 0.005, shelfM, 0);
      if (p.books !== false && i < n && !(i === n - 1 && n > 3 && rnd() < 0.5)) {
        var x = -inner / 2 + 0.02, yb = y + t, space = pitch - t - 0.04, limit = inner * (0.55 + rnd() * 0.4);
        while (x < -inner / 2 + limit) {
          var bw = 0.022 + rnd() * 0.03, bh = Math.min(space, 0.18 + rnd() * 0.14), bd = Math.min(D - 0.08, 0.16 + rnd() * 0.12);
          if (x + bw > inner / 2 - 0.01) break;
          var col = c.hexToRgb(pal[Math.floor(rnd() * pal.length)]);
          var m = new T.Matrix4().makeTranslation(x + bw / 2, yb + bh / 2, D / 2 - bd / 2 - 0.02);
          books.push({ geo: new T.BoxGeometry(bw, bh, bd), matrix: m, color: col });
          x += bw + 0.002;
        }
      }
    }
    if (books.length) {
      var mesh = new T.Mesh(c.mergeColored(books), c.std('#ffffff', { rough: 0.8 }));
      mesh.material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
      mesh.castShadow = mesh.receiveShadow = true; g.add(mesh);
    }
  };
  BUILDERS.tv = function (c, g) {
    var W = c.W, H = c.H, D = c.D, p = c.p;
    var frame = c.slot('frame', '#111214', { rough: 0.4 });
    var screen = p.on ? c.std('#2d3a52', { emissive: '#3a5a8a', emissiveIntensity: 0.9, rough: 0.2 })
      : c.slot('screen', '#0b0d12', { primary: true, rough: 0.12, metal: 0.4 });
    var legsOn = p.stand === 'legs', standH = legsOn ? Math.min(0.1, H * 0.12) : 0;
    var sh = H - standH, th = Math.min(D, 0.04);
    c.box(g, W, sh, th, 0, standH, legsOn ? 0 : -D / 2 + th / 2, frame, 0.008);
    c.box(g, W - 0.024, sh - 0.024, 0.004, 0, standH + 0.012, (legsOn ? 0 : -D / 2 + th / 2) + th / 2 + 0.0005, screen, 0);
    if (legsOn) {
      var fm = c.slot('stand', '#1c1c1e', { metal: 0.6, rough: 0.4 });
      c.box(g, Math.min(W * 0.4, 0.5), 0.015, Math.min(D, 0.22), 0, 0, 0, fm, 0.004);
      c.box(g, 0.05, standH, 0.03, 0, 0.0, 0, fm, 0);
    }
  };

  /* ------------------------------------------------------------------ bath */
  BUILDERS.toilet = function (c, g) {
    var W = c.W, H = c.H, D = c.D, T = c.T;
    var cer = c.slot('ceramic', '#f4f4f2', { primary: true, rough: 0.12 });
    var seatM = c.slot('seat', '#fafaf8', { rough: 0.2 });
    var tankD = 0.2, bowlD = D - tankD + 0.02, bowlZ = D / 2 - bowlD / 2;
    var seatY = Math.min(0.42, H * 0.52);
    // pedestal and bowl as extruded ovals
    function oval(w, d, h, y, mat, z, taper) {
      var s = new T.Shape(); s.absellipse(0, 0, w / 2, d / 2, 0, Math.PI * 2, false, 0);
      var geo = new T.ExtrudeGeometry(s, { depth: h, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 2, curveSegments: 20 });
      geo.rotateX(Math.PI / 2); // extrude down: shape plane XZ
      geo.translate(0, h, 0);
      var m = c.put(g, geo, mat, 0, y, z); return m;
    }
    c.cyl(g, W * 0.2, W * 0.28, seatY * 0.55, 0, 0, bowlZ - 0.04, cer, 18).scale.z = 1.4;
    oval(W * 0.8, bowlD * 0.92, seatY * 0.55, seatY * 0.45, cer, bowlZ);
    oval(W * 0.78, bowlD * 0.9, 0.025, seatY, seatM, bowlZ + 0.0);
    // lid
    var lid = oval(W * 0.72, bowlD * 0.84, 0.02, seatY + 0.03, seatM, bowlZ + 0.0);
    // tank
    c.box(g, W * 0.82, H - seatY * 0.6 - 0.02, tankD - 0.02, 0, seatY * 0.6, -D / 2 + tankD / 2, cer, 0.02);
    c.box(g, W * 0.86, 0.025, tankD, 0, H - 0.025, -D / 2 + tankD / 2, cer, 0.01);
    c.cyl(g, 0.022, 0.022, 0.012, 0, H, -D / 2 + tankD / 2, c.std('#c9ccd0', { metal: 0.8 }), 12);
  };
  BUILDERS.shower_glass = function (c, g) {
    var W = c.W, H = c.H, D = c.D, p = c.p;
    var glass = c.slot('glass', '#bfe0e8', { primary: true, opacity: 0.28, rough: 0.05, double: true });
    var metal = c.slot('metal', '#b8bcc0', { metal: 0.9, rough: 0.3 });
    var th = 0.01, gy = p.tray ? 0.05 : 0.0, gh = H - gy - 0.0;
    var enclosure = p.enclosure != null ? p.enclosure : D > 0.3;
    var panel = function (w, x, z, rotY) {
      var grp = new c.T.Group(); grp.position.set(x, 0, z); grp.rotation.y = rotY || 0; g.add(grp);
      var gm = c.box(grp, w, gh, th, 0, gy, 0, glass, 0); gm.castShadow = false;
      c.box(grp, w, 0.02, 0.02, 0, H - 0.02, 0, metal, 0); c.box(grp, w, 0.02, 0.02, 0, gy, 0, metal, 0);
      c.box(grp, 0.02, gh, 0.02, -w / 2, gy, 0, metal, 0); c.box(grp, 0.02, gh, 0.02, w / 2, gy, 0, metal, 0);
      return grp;
    };
    if (enclosure) {
      var f = panel(W, 0, D / 2 - 0.01, 0); var s = panel(D, W / 2 - 0.01, 0, -Math.PI / 2);
      if (p.door !== false) c.box(f, 0.012, 0.6, 0.03, W * 0.25, H * 0.45, 0.02, metal, 0.004);
    } else {
      var f2 = panel(W, 0, 0, 0);
      if (p.door !== false) c.box(f2, 0.012, 0.6, 0.03, W * 0.3, H * 0.45, 0.02, metal, 0.004);
    }
    if (p.tray) c.box(g, W, 0.05, enclosure ? D : 0.1, 0, 0, enclosure ? 0 : 0, c.std('#f4f4f2', { rough: 0.2 }), 0.01);
  };

  /* ------------------------------------------------------------------ soft furnishing & lights */
  BUILDERS.curtain = function (c, g) {
    var W = c.W, H = c.H, D = c.D, p = c.p, T = c.T;
    var panels = p.panels || 2, folds = p.folds || 10;
    var fabric = c.slot('fabric', p.color || '#d8d2c6', { primary: true, tint: p.color || '#d8d2c6', rough: 0.95, opacity: p.translucent ? 0.55 : 0, double: true });
    var rodM = c.slot('rod', '#2e2e2e', { metal: 0.7, rough: 0.4 });
    var rodY = H - 0.03, h = H - 0.08, pw = W / panels;
    var rod = c.rodBetween(g, [-W / 2, rodY, D / 2 - 0.03], [W / 2, rodY, D / 2 - 0.03], 0.012, rodM, 8);
    [-1, 1].forEach(function (s) { c.ball(g, 0.022, s * W / 2, rodY, D / 2 - 0.03, rodM, 8, 6); });
    for (var i = 0; i < panels; i++) {
      var gx = new T.PlaneGeometry(pw - 0.01, h, folds * 4, 1), pos = gx.attributes.position;
      for (var k = 0; k < pos.count; k++) {
        var u = (pos.getX(k) / (pw - 0.01) + 0.5) * folds * Math.PI * 2, v = pos.getY(k) / h + 0.5;
        pos.setZ(k, Math.sin(u) * (D / 2 - 0.02) * (0.55 + 0.45 * (1 - v) * 0 + 0.45));
      }
      gx.computeVertexNormals();
      var m = c.put(g, gx, fabric, -W / 2 + pw * (i + 0.5), 0.0 + h / 2, 0.0 + 0.0);
      m.castShadow = !p.translucent; m.position.z = 0;
      // hang rings tie fabric to rod
    }
  };
  function lampShade(c, g, kind, rb, rt, h, y, mat) {
    var geo = new c.T.CylinderGeometry(kind === 'cone' ? rt * 0.55 : rt, rb, h, 24, 1, true);
    return c.put(g, geo, mat, 0, y + h / 2, 0);
  }
  BUILDERS.floor_lamp = function (c, g) {
    var W = c.W, H = c.H, p = c.p, lit = p.lit !== false;
    var metal = c.slot('metal', '#2b2b2b', { primary: true, metal: 0.7, rough: 0.35 });
    var shadeM = c.slot('shade', '#f0e6d2', { tint: p.color, rough: 0.9, double: true, emissive: lit ? '#ffd9a0' : undefined, emissiveIntensity: lit ? 0.55 : 1 });
    var sh = Math.min(0.32, H * 0.2), r = W / 2;
    c.cyl(g, W * 0.3, W * 0.32, 0.025, 0, 0, 0, metal, 24);
    c.cyl(g, 0.012, 0.012, H - sh - 0.03, 0, 0.02, 0, metal, 8);
    lampShade(c, g, p.shade, r, r * 0.8, sh, H - sh, shadeM);
    c.ball(g, 0.035, 0, H - sh * 0.5, 0, c.std('#fff3d6', { emissive: '#ffe2a8', emissiveIntensity: 1.2 }), 8, 6).castShadow = false;
    c.cyl(g, 0.01, 0.01, 0.05, 0, H - sh - 0.02, 0, metal, 6);
    g.userData.lightAnchor = [0, H - sh * 0.5, 0];
  };
  BUILDERS.table_lamp = function (c, g) {
    var W = c.W, H = c.H, p = c.p, lit = p.lit !== false;
    var base = c.slot('base', '#c9c2b4', { primary: true, rough: 0.35 });
    var shadeM = c.slot('shade', '#f0e6d2', { tint: p.color, rough: 0.9, double: true, emissive: lit ? '#ffd9a0' : undefined, emissiveIntensity: lit ? 0.5 : 1 });
    var sh = H * 0.42, bh = H - sh;
    c.lathe(g, [[0.001, 0], [W * 0.2, 0], [W * 0.22, 0.01], [W * 0.26, bh * 0.4], [W * 0.18, bh * 0.8], [0.012, bh * 0.95], [0.012, bh]], base, 0, 0, 0, 16);
    lampShade(c, g, p.shade, W / 2, W * 0.36, sh, bh - 0.02, shadeM);
    c.ball(g, 0.03, 0, bh + sh * 0.35, 0, c.std('#fff3d6', { emissive: '#ffe2a8', emissiveIntensity: 1.2 }), 8, 6).castShadow = false;
    g.userData.lightAnchor = [0, bh + sh * 0.35, 0];
  };
  BUILDERS.pendant_light = function (c, g) {
    var W = c.W, H = c.H, p = c.p, lit = p.lit !== false;
    var shadeM = c.slot('shade', p.color || '#e8e2d6', { primary: true, tint: p.color, rough: 0.5, double: true });
    var cord = c.slot('cord', '#1d1d1d', { rough: 0.7 });
    var kind = p.shade || 'dome', sh = kind === 'globe' ? W : Math.min(W * 0.55, H * 0.5);
    var glow = c.std('#fff3d6', { emissive: '#ffe2a8', emissiveIntensity: lit ? 1.3 : 0.2 });
    c.cyl(g, 0.03, 0.03, 0.025, 0, H - 0.025, 0, cord, 10);
    c.cyl(g, 0.004, 0.004, H - sh - 0.02, 0, sh, 0, cord, 5);
    var by = sh * 0.55;
    if (kind === 'globe') {
      var s = c.ball(g, W / 2, 0, W / 2, 0, c.std('#f4f1ea', { emissive: lit ? '#ffe2a8' : '#000000', emissiveIntensity: 0.55, opacity: 0.85, rough: 0.3 }), 20, 14); s.castShadow = false;
      by = W / 2;
    } else if (kind === 'cone') {
      c.put(g, new c.T.CylinderGeometry(0.03, W / 2, sh, 24, 1, true), shadeM, 0, sh / 2, 0);
      c.ball(g, 0.04, 0, sh * 0.3, 0, glow, 8, 6).castShadow = false;
    } else {
      c.put(g, new c.T.SphereGeometry(W / 2, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), shadeM, 0, sh * 0.3 - 0.0 + 0.0, 0).position.y = sh;
      c.ball(g, 0.045, 0, sh - 0.04, 0, glow, 8, 6).castShadow = false;
      by = sh - 0.04;
    }
    g.userData.lightAnchor = [0, by, 0];
  };
  BUILDERS.ceiling_fan = function (c, g) {
    var W = c.W, H = c.H, p = c.p, n = p.blades || 5, T = c.T;
    var blade = c.slot('blade', '#d8d2c6', { primary: true, rough: 0.6 });
    var bodyM = c.slot('body', '#f2f2ef', { rough: 0.4 });
    var rod = p.rodLength != null ? p.rodLength : Math.max(0, H - 0.14);
    var top = H;
    c.cyl(g, 0.1, 0.1, 0.02, 0, top - 0.02, 0, bodyM, 20);
    if (rod > 0.02) c.cyl(g, 0.02, 0.02, rod, 0, top - 0.02 - rod, 0, bodyM, 8);
    var my = top - 0.02 - rod - 0.09;
    var motor = c.cyl(g, 0.11, 0.115, 0.09, 0, my, 0, bodyM, 24);
    var bladeY = my + 0.02, len = W / 2 - 0.14;
    for (var i = 0; i < n; i++) {
      var a = i / n * Math.PI * 2, pivot = new T.Group(); pivot.rotation.y = a; pivot.position.y = bladeY; g.add(pivot);
      c.box(pivot, 0.12, 0.012, 0.04, 0.17, -0.005, 0, bodyM, 0);
      var b = c.box(pivot, len, 0.012, 0.15, 0.14 + len / 2, 0, 0, blade, 0.004); b.rotation.x = 0.1;
    }
    if (p.light !== false) {
      c.cyl(g, 0.09, 0.07, 0.02, 0, my - 0.02, 0, bodyM, 20);
      c.put(g, new T.SphereGeometry(0.085, 14, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), c.std('#f6f2e8', { emissive: '#ffe2a8', emissiveIntensity: 0.8, opacity: 0.9, double: true }), 0, my - 0.02, 0).castShadow = false;
      g.userData.lightAnchor = [0, my - 0.07, 0];
    }
  };

  BUILDERS.plant = function (c, g) {
    var W = c.W, H = c.H, p = c.p, T = c.T, kind = p.kind || 'bush';
    var pot = c.slot('pot', p.potColor || '#b9825d', { tint: p.potColor, rough: 0.7 });
    var leaf = c.slot('leaf', '#4f7d45', { primary: true, rough: 0.8 });
    var leaf2 = c.slot('leaf', '#3f6a3a', { primary: true, rough: 0.8, tint: '#3f6a3a' });
    var potH = Math.min(H * (kind === 'tree' ? 0.22 : 0.3), 0.4), potR = Math.min(W * 0.28, 0.2);
    c.lathe(g, [[0.001, 0], [potR * 0.72, 0], [potR * 0.8, 0.01], [potR, potH], [potR * 1.04, potH + 0.008], [potR * 0.96, potH + 0.01], [potR * 0.9, potH]], pot, 0, 0, 0, 18);
    c.cyl(g, potR * 0.92, potR * 0.92, 0.01, 0, potH - 0.02, 0, c.std('#3a2c22', { rough: 1 }), 14);
    var rnd = (function (s) { return function () { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; })(7);
    var fh = H - potH;
    if (kind === 'snake') {
      for (var i = 0; i < 9; i++) {
        var a = i / 9 * Math.PI * 2 + rnd() * 0.5, r = potR * 0.6, lh = fh * (0.55 + 0.45 * rnd()), lw = 0.05 + 0.02 * rnd();
        var l = c.box(g, lw, lh, 0.012, Math.cos(a) * r, potH, Math.sin(a) * r, i % 2 ? leaf : leaf2, 0);
        l.rotation.order = 'YXZ'; l.rotation.y = -a + Math.PI / 2; l.rotation.x = -(0.08 + 0.12 * rnd());
      }
    } else if (kind === 'tree') {
      var tr = fh * 0.55;
      c.cyl(g, 0.015, 0.025, tr, 0, potH, 0, c.std('#6b4f3a', { rough: 0.9 }), 8);
      for (var j = 0; j < 7; j++) {
        var ang = j / 7 * Math.PI * 2, rr = W * 0.22 * (j ? 1 : 0.1), yy = potH + tr + (fh - tr) * (0.25 + 0.5 * rnd());
        var s = c.put(g, new T.IcosahedronGeometry(W * (0.2 + 0.07 * rnd()), 1), j % 2 ? leaf : leaf2, Math.cos(ang) * rr, yy, Math.sin(ang) * rr);
      }
    } else {
      for (var k = 0; k < 8; k++) {
        var ang2 = k / 8 * Math.PI * 2 + rnd(), rr2 = k ? W * 0.2 * (0.5 + rnd() * 0.5) : 0, yy2 = potH + fh * (k ? 0.3 + 0.35 * rnd() : 0.55);
        c.put(g, new T.IcosahedronGeometry(W * (0.17 + 0.07 * rnd()), 1), k % 2 ? leaf : leaf2, Math.cos(ang2) * rr2, yy2, Math.sin(ang2) * rr2);
      }
    }
  };

  /* ------------------------------------------------------------------ entry */
  function build(THREE, spec, getMaterial) {
    var fn = BUILDERS[spec.type];
    if (!fn) throw new Error('InteriorFurniture: unknown type "' + spec.type + '"');
    var size = spec.size || [1, 1, 1];
    var c = makeCtx(THREE, spec, getMaterial);
    var root = new THREE.Group(); root.name = spec.type;
    var inner = new THREE.Group(); root.add(inner);
    var res = fn(c, inner) || {};
    root.userData.furnitureType = spec.type;
    if (res.recentre) {
      var b = new THREE.Box3().setFromObject(inner), ctr = b.getCenter(new THREE.Vector3());
      inner.position.sub(ctr);
    } else {
      inner.position.y = -size[1] / 2;
    }
    if (inner.userData.lightAnchor) {
      var a = inner.userData.lightAnchor; root.userData.lightAnchor = [a[0], a[1] + inner.position.y, a[2]];
    }
    root.traverse(function (o) { if (o.isMesh) { o.castShadow = o.castShadow !== false; o.receiveShadow = true; } });
    return root;
  }

  window.InteriorFurniture = { types: TYPES.slice(), build: build };
})();
