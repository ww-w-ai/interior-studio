(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const ui = Object.fromEntries([
    'project-title', 'views', 'plan-button', 'room-button', 'stage-title', 'numbers-button', 'reset-button',
    'save-button', 'viewport', 'plan', 'labels', 'status', 'room-label', 'room-select', 'dimension-basis', 'room-dimensions',
    'finish-label', 'region-select', 'finish', 'swatch', 'finish-name', 'finish-product', 'part-dimensions',
    'alternatives-label', 'alternatives', 'lighting', 'lighting-label', 'lights-button', 'temperature',
    'display', 'display-label', 'doors-button', 'person-button',
  ].map((id) => [id, $(id)]));
  const project = JSON.parse($('interior-data').textContent);
  const labels = {
    en: {
      views: 'View', plan: 'Floor plan', room: 'Room view', roomLabel: 'Room', finish: 'Finish',
      number: 'Numbers', reset: 'Reset view', save: 'Photoreal render', floor: 'Floor', wall: 'Wall', ceiling: 'Ceiling',
      pick: 'Choose a surface or part', measured: 'Dimensions measured on site', planBasis: 'Dimensions from plan',
      estimate: 'Estimated dimensions', spans: 'Max. spans (X × Z)', ceilingHeight: 'Ceiling height', partSize: 'W × H × D', options: 'Preview a finish', original: 'Original',
      lighting: 'Recessed lighting', lights: 'Lights', temperature: 'Color temperature', designed: 'As specified',
      planHint: 'Select a room on the plan, then open Room view.',
      roomHint: 'Drag to look around. Shift-drag to move. Scroll to zoom. Use two fingers to move or zoom on touchscreens. Arrow keys and +/− also work.',
      fallback: '3D rendering is unavailable. The floor plan and finish controls still work.',
      saveNote: 'Image saved. Give it to Claude or Codex in your chat and it will be turned into a photoreal image.',
      sending: 'Sending the view to Codex…', queued: 'Waiting in queue', working: 'Codex is rendering…', done: 'Done in',
      failed: 'Photoreal render failed', saveOnly: 'Save the image instead', capture: 'Captured view', aiEdited: 'AI-edited render',
      downloadResult: 'Download the AI-edited render',
      display: 'Display', doors: 'Open doors', person: 'Scale person (170 cm)',
      poses: { standing: 'standing', seated: 'sitting', lying: 'lying' },
    },
    ko: {
      views: '보기', plan: '평면도', room: '실내 보기', roomLabel: '공간', finish: '마감재',
      number: '번호', reset: '시점 초기화', save: '화면 실사 렌더링', floor: '바닥', wall: '벽', ceiling: '천장',
      pick: '면 또는 부재 선택', measured: '현장 실측 치수', planBasis: '도면 기준 치수',
      estimate: '추정 치수', spans: '최대 폭 (X × Z)', ceilingHeight: '천장 높이', partSize: '너비 × 높이 × 깊이', options: '마감재 미리보기', original: '기본 마감재',
      lighting: '매입 조명', lights: '조명', temperature: '색온도', designed: '설계값',
      planHint: '평면도에서 공간을 선택한 뒤 실내 보기를 여세요.',
      roomHint: '드래그로 둘러보고 Shift와 드래그로 이동합니다. 스크롤로 배율을 조절합니다. 터치 화면에서는 두 손가락으로 이동하거나 배율을 조절할 수 있습니다. 방향키와 +/− 키도 사용할 수 있습니다.',
      fallback: '3D를 표시할 수 없습니다. 평면도와 마감재는 계속 확인할 수 있습니다.',
      saveNote: '저장한 이미지를 Claude/Codex 대화에 주면 실사로 바꿔 드립니다.',
      sending: 'Codex로 화면을 보내는 중…', queued: '대기 중', working: 'Codex가 렌더링 중…', done: '완료,',
      failed: '실사 렌더링 실패', saveOnly: '이미지만 저장', capture: '캡처한 화면', aiEdited: 'AI 편집 렌더',
      downloadResult: 'AI 편집 렌더 내려받기',
      display: '표시', doors: '문 열기', person: '비교용 인물 (170 cm)',
      poses: { standing: '서 있음', seated: '앉음', lying: '누움' },
    },
  };
  const s = labels[project.language] || labels.en;
  const formatNumber = new Intl.NumberFormat(project.language === 'ko' ? 'ko-KR' : 'en-US',{maximumFractionDigits:1});
  const measure = (...values) => `${values.map((value) => formatNumber.format(value)).join(' × ')} mm`;
  const T = globalThis.THREE;
  const NS = 'http://www.w3.org/2000/svg';
  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
  const mm = (value) => value / 1000;
  const rad = (value) => value * Math.PI / 180;
  const roomById = new Map(project.rooms.map((room) => [room.id, room]));
  const state = { room: project.rooms[0], view: 'plan', selected: null, numbers: false, failed: !T,
    lights: true, kelvin: 0, doors: false, person: false, previews: new Map() };
  const render = { renderer: null, scene: null, camera: null, meshes: [], pins: [], lamps: [], materials: new Map(), frame: 0,
    leaves: [], decor: new Map(), person: null, glow: [], model: null };

  function option(value, title) {
    const node = document.createElement('option');
    node.value = value;
    node.textContent = title;
    return node;
  }

  function svg(name, attributes = {}, title) {
    const node = document.createElementNS(NS, name);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    if (title !== undefined) node.textContent = title;
    return node;
  }

  function activate(node, callback) {
    node.addEventListener('click', callback);
    node.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        callback(event);
      }
    });
  }

  const regionsByRoom = new Map(project.rooms.map((room) => {
    const surface = (id,label,material) => ({ id,label,material,alternatives:room.surfaceAlternatives?.[id] });
    return [room.id, [
      surface(room.regions.floor,s.floor,room.floor),
      ...room.regions.walls.map((id,edge) => surface(id,`${s.wall} ${edge+1}`,room.wallMaterials?.[edge] ?? room.walls)),
      surface(room.regions.ceiling,s.ceiling,room.ceiling),
      ...(room.parts || []),
    ]];
  }));
  const regionMap = new Map([...regionsByRoom.values()].flat().map((region) => [region.id, region]));
  const materialFor = (region) => state.previews.get(region.id) ?? region.material;

  function bounds(points) {
    return points.reduce(([minX, minZ, maxX, maxZ], [x,z]) =>
      [Math.min(x,minX), Math.min(z,minZ), Math.max(x,maxX), Math.max(z,maxZ)],
    [Infinity, Infinity, -Infinity, -Infinity]);
  }

  function inside(x, z, points) {
    let hit = false;
    for (let a = 0, b = points.length - 1; a < points.length; b = a++) {
      const [ax, az] = points[a];
      const [bx, bz] = points[b];
      if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) hit = !hit;
    }
    return hit;
  }

  const edgeCache = new WeakMap();
  function edgeFor(room, index) {
    let list = edgeCache.get(room);
    if (!list) edgeCache.set(room, list = []);
    return list[index] ??= computeEdge(room, index);
  }

  function computeEdge(room, index) {
    const [x, z] = room.footprint[index];
    const [ex, ez] = room.footprint[(index + 1) % room.footprint.length];
    const length = Math.hypot(ex-x, ez-z);
    const dx = (ex-x)/length, dz = (ez-z)/length;
    const inward = inside((x+ex)/2 - dz*.25, (z+ez)/2 + dx*.25, room.footprint) ? 1 : -1;
    return { index, x, z, length, dx, dz, nx: -dz*inward, nz: dx*inward };
  }

  function clearance(x, z, room, parts = false) {
    if (!inside(x,z,room.footprint)) return -Infinity;
    let dist = Infinity;
    for (const [index] of room.footprint.entries()) {
      const edge = edgeFor(room,index);
      const t = clamp((x-edge.x)*edge.dx+(z-edge.z)*edge.dz,0,edge.length);
      dist = Math.min(dist, Math.hypot(x-edge.x-edge.dx*t,z-edge.z-edge.dz*t));
    }
    if (parts) for (const part of room.parts || []) {
      const [cx,,cz] = part.center;
      const [width,,depth] = part.size;
      const angle = rad(part.rotation || 0);
      const localX = (x-cx)*Math.cos(angle) - (z-cz)*Math.sin(angle);
      const localZ = (x-cx)*Math.sin(angle) + (z-cz)*Math.cos(angle);
      dist = Math.min(dist, Math.max(Math.abs(localX)-width/2, Math.abs(localZ)-depth/2));
    }
    return dist;
  }

  function interiorPoint(room, avoidParts = false) {
    const [x1,z1,x2,z2] = bounds(room.footprint);
    let best = [(x1+x2)/2,(z1+z2)/2];
    let max = clearance(...best,room,avoidParts);
    for (let i=0;i<24;i++) for (let j=0;j<24;j++) {
      const point = [x1+(i+.5)*(x2-x1)/24,z1+(j+.5)*(z2-z1)/24];
      const score = clearance(...point,room,avoidParts);
      if (score > max) { max = score; best = point; }
    }
    return best;
  }

  function labelFor(region) {
    const name = region.group ? `${region.group} · ${region.label}` : region.label;
    return state.numbers ? `${region.id} · ${name}` : name;
  }

  function selectRegion(id, updateOptions = false) {
    state.selected = id;
    if (updateOptions) {
      ui['region-select'].replaceChildren(option('',s.pick),
        ...regionsByRoom.get(state.room.id).map((r) => option(r.id,labelFor(r))));
    }
    ui['region-select'].value = id ?? '';
    for (const pin of render.pins) pin.node.setAttribute('aria-pressed', pin.id === id);
    for (const mark of ui.plan.querySelectorAll('.plan-mark')) mark.setAttribute('aria-pressed', Number(mark.dataset.region) === id);
    updateFinish();
  }

  function swatch(element, material) {
    element.style.backgroundColor = material.color;
    element.style.backgroundImage = material.texture ? `url("${material.texture}")` : '';
  }

  function updateFinish() {
    const region = regionMap.get(state.selected);
    ui.finish.hidden = !region;
    if (!region) return;
    const id = materialFor(region);
    const material = project.materials[id];
    ui['finish-name'].textContent = material.label;
    ui['finish-product'].hidden = !material.product;
    ui['finish-product'].textContent = material.product || '';
    ui['part-dimensions'].hidden = !region.size;
    ui['part-dimensions'].textContent = region.size ? `${s.partSize} · ${measure(...region.size)}` : '';
    swatch(ui.swatch,material);
    const choices = [...new Set(region.alternatives || [])].filter((choice) => choice !== region.material);
    ui['alternatives-label'].hidden = !choices.length;
    ui.alternatives.replaceChildren(...(choices.length ? [region.material,...choices] : []).map((choice) => {
      const node = document.createElement('button');
      const icon = document.createElement('span');
      node.type = 'button';
      node.setAttribute('aria-pressed', choice === id);
      icon.className = 'finish-swatch';
      icon.setAttribute('aria-hidden','true');
      swatch(icon,project.materials[choice]);
      node.append(icon,choice === region.material ? s.original : project.materials[choice].label);
      node.addEventListener('click', () => {
        if (choice === region.material) state.previews.delete(region.id);
        else state.previews.set(region.id, choice);
        if (state.view === 'room') {
          if (render.meshes.some((mesh) => mesh.userData.region === region.id && mesh.userData.typed)) {
            // Typed furniture resolves several material slots, so rebuild it and keep the camera.
            const keep = {...pose};
            buildRoom(state.room);
            Object.assign(pose,keep);
          } else {
            const finish = threeMaterial(choice);
            for (const mesh of render.meshes) if (mesh.userData.region === region.id) mesh.material = finish;
          }
          render.renderer.shadowMap.needsUpdate = true;
          redraw();
        } else drawPlan();
        updateFinish();
        ui.alternatives.querySelector('[aria-pressed="true"]')?.focus();
      });
      return node;
    }));
  }

  function changeRoom(room) {
    if (state.room === room) return;
    state.room = room;
    selectRegion(null, true);
    if (state.view === 'room') enterRoom();
    else { drawPlan(); syncUI(); }
  }

  function makePlanMark(room, id, x, z, dx = 0, dy = 0) {
    const region = regionMap.get(id);
    const mark = svg('g',{ class:'plan-mark', transform:`translate(${x+dx} ${z+dy})`, role:'button', tabindex:0,
      'aria-pressed':state.selected === id, 'aria-label':labelFor(region), 'data-region':id });
    mark.append(svg('circle',{r:10}),svg('text',{'font-size':String(id).length > 3 ? 7 : 9},id),svg('title',{},labelFor(region)));
    activate(mark,(event) => {
      event.stopPropagation();
      changeRoom(room);
      selectRegion(id);
      const replacement = ui.plan.querySelector(`[data-region="${id}"]`);
      replacement?.focus();
    });
    return mark;
  }

  function drawPlan() {
    const { width, height } = ui.viewport.getBoundingClientRect();
    if (!width || !height) return;
    const [x1,z1,x2,z2] = bounds(project.rooms.flatMap((room) => room.footprint));
    const scale = Math.min((width-32)/(x2-x1),(height-32)/(z2-z1));
    const x = (n) => width/2 +(n-(x1+x2)/2)*scale;
    const z = (n) => height/2 +(n-(z1+z2)/2)*scale;
    ui.plan.setAttribute('viewBox',`0 0 ${width} ${height}`);
    const marks = [];
    const groups = project.rooms.map((room) => {
      const selected = room === state.room;
      const outline = selected ? '#344d3f' : '#81897e';
      const group = svg('g',{ class:'plan-room', role:'button', tabindex:0,'aria-label':room.label,'aria-pressed':selected });
      const floor = project.materials[materialFor(regionMap.get(room.regions.floor))];
      group.append(svg('polygon',{ class:'room-shape', points:room.footprint.map(([a,b]) => `${x(a)},${z(b)}`).join(' '),
        fill:floor.color,'fill-opacity':selected ? .68 : .42,stroke:outline,'stroke-width':selected ? 2.5 : 1.5,'stroke-linejoin':'round' }));
      for (const part of room.parts || []) {
        const [cx,,cz] = part.center;
        const [w,,d] = part.size;
        group.append(svg('rect',{x:x(cx)-w*scale/2,y:z(cz)-d*scale/2,width:w*scale,height:d*scale,
          transform:`rotate(${-part.rotation || 0} ${x(cx)} ${z(cz)})`,fill:project.materials[materialFor(part)].color,
          'fill-opacity':.85,stroke:outline,'stroke-width':.6}));
        if (selected && state.numbers) marks.push(makePlanMark(room,part.id,x(cx),z(cz)));
      }
      for (const opening of room.openings || []) {
        const edge = edgeFor(room,opening.wall);
        const xStart = x(edge.x+edge.dx*opening.offset), zStart = z(edge.z+edge.dz*opening.offset);
        const xEnd = x(edge.x+edge.dx*(opening.offset+opening.width));
        const zEnd = z(edge.z+edge.dz*(opening.offset+opening.width));
        group.append(svg('line',{x1:xStart,y1:zStart,x2:xEnd,y2:zEnd,
          stroke:opening.kind === 'window' ? '#647e89' : '#eae9df', 'stroke-width':4}));
        if (opening.kind === 'window') group.append(svg('line',{x1:xStart,y1:zStart,x2:xEnd,y2:zEnd,stroke:'#eae9df','stroke-width':1}));
      }
      const [lx,lz] = interiorPoint(room);
      const textWidth = Math.max(22,(bounds(room.footprint)[2]-bounds(room.footprint)[0])*scale-16);
      const textAttrs = {x:x(lx),y:z(lz),'text-anchor':'middle','dominant-baseline':'central','font-size':13,class:'room-label'};
      if ([...room.label].length*8 > textWidth) Object.assign(textAttrs,{textLength:textWidth,lengthAdjust:'spacingAndGlyphs'});
      group.append(svg('text',textAttrs,room.label),svg('title',{},room.label));
      if (selected && state.numbers) {
        marks.push(makePlanMark(room,room.regions.floor,x(lx),z(lz),-13,21));
        marks.push(makePlanMark(room,room.regions.ceiling,x(lx),z(lz),13,21));
        for (const [idx] of room.footprint.entries()) {
          const edge = edgeFor(room,idx);
          marks.push(makePlanMark(room,room.regions.walls[idx],x(edge.x+edge.dx*edge.length/2),z(edge.z+edge.dz*edge.length/2),edge.nx*12,edge.nz*12));
        }
      }
      activate(group,() => {
        const changed = room !== state.room;
        changeRoom(room);
        if (changed) ui.plan.querySelector('[aria-pressed="true"]')?.focus();
      });
      group.addEventListener('dblclick',() => { if (!state.failed) enterRoom(); });
      return group;
    });
    ui.plan.replaceChildren(...groups,...marks);
  }

  function syncUI() {
    const inRoom = state.view === 'room';
    ui.plan.toggleAttribute('hidden', inRoom);
    ui.labels.hidden = !inRoom || !state.numbers;
    if (render.renderer) render.renderer.domElement.hidden = !inRoom;
    ui['plan-button'].setAttribute('aria-pressed', !inRoom);
    ui['room-button'].setAttribute('aria-pressed', inRoom);
    ui['room-button'].disabled = state.failed;
    ui['numbers-button'].setAttribute('aria-pressed', state.numbers);
    ui['reset-button'].hidden = !inRoom;
    ui['save-button'].hidden = !inRoom;
    ui['stage-title'].textContent = inRoom ? state.room.label : s.plan;
    ui['room-select'].value = state.room.id;
    ui['dimension-basis'].textContent = s[state.room.dimensionBasis === 'plan' ? 'planBasis' : state.room.dimensionBasis];
    const [x1,z1,x2,z2] = bounds(state.room.footprint);
    ui['room-dimensions'].replaceChildren(`${s.spans} · ${measure(x2-x1,z2-z1)}`,document.createElement('br'),
      `${s.ceilingHeight} · ${measure(state.room.height)}`);
    ui.status.textContent = state.failed ? s.fallback : (inRoom ? s.roomHint : s.planHint);
    ui.lighting.hidden = !inRoom || !state.room.lights?.length;
    ui.display.hidden = !inRoom;
    ui['doors-button'].hidden = !(state.room.openings || []).some((o) => o.kind === 'door');
    ui['doors-button'].setAttribute('aria-pressed', state.doors);
    ui['person-button'].setAttribute('aria-pressed', !!state.person);
    ui['person-button'].textContent = state.person ? `${s.person} · ${s.poses[state.person]}` : s.person;
    ui['lights-button'].setAttribute('aria-pressed', state.lights);
    ui.temperature.value = state.kelvin;
    ui.temperature.disabled = !state.lights;
  }

  function enterPlan() {
    state.view = 'plan';
    syncUI();
    drawPlan();
  }

  function fail3D() {
    state.failed = true;
    enterPlan();
  }

  function initRenderer() {
    if (render.renderer) return;
    const renderer = new T.WebGLRenderer({ antialias: true, powerPreference:'low-power' });
    renderer.outputColorSpace = T.SRGBColorSpace;
    // Neutral tone mapping keeps material colours true; ACES is the fallback on older builds. Exposure is set per room.
    renderer.toneMapping = T.NeutralToneMapping ?? T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    let restoreRoom = null;
    const canvas = renderer.domElement;
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', s.room);
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      restoreRoom = state.view === 'room' ? {room: state.room, pose: {...pose}} : null;
      fail3D();
    });
    canvas.addEventListener('webglcontextrestored', () => {
      state.failed = false;
      renderer.shadowMap.autoUpdate = false;
      renderer.shadowMap.needsUpdate = true;
      if (restoreRoom?.room === state.room) {
        enterRoom();
        if (!state.failed) {
          Object.assign(pose,restoreRoom.pose);
          redraw();
        }
      } else syncUI();
      restoreRoom = null;
    });
    ui.viewport.insertBefore(canvas,ui.labels);
    render.renderer = renderer;
    render.camera = new T.PerspectiveCamera(70,1,.025,100);
    Object.assign(render, { ray: new T.Raycaster(), direction: new T.Vector3(), projected: new T.Vector3() });
    connectCamera(canvas);
  }

  // ---- Material kinds and procedural textures -------------------------------------------------
  // A material's `kind` (or one inferred from its label/product/id) picks a texture when no file is given.
  const KIND_WORDS = [
    ['screen', /screen|\btv\b|monitor|디스플레이|모니터|텔레비전/i],
    ['sheer', /sheer|curtain|커튼|쉬어|레이스/i],
    ['glass', /glass|유리|글라스/i],
    ['tile', /tile|타일|porcelain|포셀린|mosaic/i],
    ['stone', /stone|marble|granite|quartz|terrazzo|대리석|석재|인조석|상판/i],
    ['wallpaper', /wallpaper|wall paper|silk|벽지|실크|합지/i],
    ['wood', /wood|oak|walnut|maple|plywood|veneer|laminate|flooring|마루|원목|오크|월넛|합판|무늬목/i],
    ['fabric', /fabric|linen|cloth|upholster|sofa|bedding|패브릭|침구|쇼파|소파|러그|rug|carpet/i],
    ['metal', /metal|steel|chrome|brass|aluminum|stainless|금속|스틸|크롬|황동|스테인리스/i],
    ['paint', /paint|plaster|stucco|도장|페인트|미장|수성/i],
  ];
  const KIND_DEFAULTS = {
    wood: {roughness:.6, tile:[1200,1200]}, wallpaper: {roughness:.92, tile:[400,400]}, tile: {roughness:.4, tile:[300,300]},
    stone: {roughness:.35, tile:[1200,1200]}, fabric: {roughness:.96, tile:[240,240]}, paint: {roughness:.9, tile:[1000,1000]},
    metal: {roughness:.38, metalness:.55}, glass: {roughness:.06, opacity:.25}, sheer: {roughness:.95, opacity:.6, tile:[600,600]},
    screen: {roughness:.1, metalness:.2},
  };
  const kindOf = (id) => {
    const m = project.materials[id];
    if (m.kind) return m.kind;
    const text = `${id} ${m.label} ${m.product || ''}`;
    return KIND_WORDS.find(([, re]) => re.test(text))?.[0] || 'plain';
  };
  const tilePitch = (input, kind) => {
    const t = input.tileMm ?? KIND_DEFAULTS[kind]?.tile;
    return Array.isArray(t) ? t : [t || 600, t || 600];
  };

  function noiseCanvas(size, draw) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const g = canvas.getContext('2d');
    draw(g, size);
    return canvas;
  }

  function rng(seed) {
    let s = seed >>> 0;
    return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  }

  /** Greyscale multiply map; its mean stays near 0.95 so the material colour keeps its own brightness. */
  function proceduralCanvas(kind, input, pitch) {
    const rand = rng(kind.length * 7919 + input.color.charCodeAt(2));
    const grey = (v) => { const c = Math.round(clamp(v,0,1) * 255); return `rgb(${c},${c},${c})`; };
    if (kind === 'wood') return noiseCanvas(512, (g, n) => {
      const planks = 6, ph = n / planks;
      for (let p = 0; p < planks; p++) {
        const tone = .86 + rand()*.12, offset = rand()*n;
        g.fillStyle = grey(tone); g.fillRect(0, p*ph, n, ph);
        for (let i = 0; i < 38; i++) {
          const y = p*ph + rand()*ph, len = 60 + rand()*260, x = rand()*n;
          g.strokeStyle = grey(tone - .05 - rand()*.08); g.lineWidth = .6 + rand()*1.4;
          g.beginPath(); g.moveTo(x, y);
          g.bezierCurveTo(x+len*.3, y+(rand()-.5)*3, x+len*.6, y+(rand()-.5)*3, x+len, y+(rand()-.5)*2); g.stroke();
          if (x+len > n) { g.beginPath(); g.moveTo(x-n, y); g.lineTo(x-n+len, y); g.stroke(); }
        }
        g.fillStyle = grey(.62); g.fillRect(offset, p*ph, 2, ph);
        g.fillStyle = grey(.62); g.fillRect(0, p*ph, n, 1.5);
      }
    });
    if (kind === 'wallpaper' || kind === 'fabric') return noiseCanvas(256, (g, n) => {
      g.fillStyle = grey(.95); g.fillRect(0, 0, n, n);
      const step = kind === 'fabric' ? 2 : 4;
      for (let y = 0; y < n; y += step) { g.fillStyle = grey(.955 + rand()*.04); g.fillRect(0, y, n, step/2); }
      for (let x = 0; x < n; x += step) { g.fillStyle = grey(.955 + rand()*.04); g.fillRect(x, 0, step/2, n); }
      for (let i = 0; i < 500; i++) { g.fillStyle = grey(.93 + rand()*.06); g.fillRect(rand()*n, rand()*n, 1 + rand()*3, 1); }
    });
    if (kind === 'tile') {
      const aspect = pitch[1] / pitch[0];
      const w = 256, h = Math.round(256*aspect);
      const canvas = document.createElement('canvas');
      canvas.width = w*2; canvas.height = h*2;
      const g = canvas.getContext('2d');
      const grout = Math.max(2, Math.round(w*.014));
      g.fillStyle = grey(.78); g.fillRect(0, 0, w*2, h*2);
      for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
        g.fillStyle = grey(.93 + (rand()-.5)*.07);
        g.fillRect(i*w + grout/2, j*h + grout/2, w - grout, h - grout);
        for (let k = 0; k < 160; k++) {
          g.fillStyle = grey(.86 + rand()*.12);
          g.fillRect(i*w + rand()*w, j*h + rand()*h, 1 + rand()*2, 1 + rand()*2);
        }
      }
      return canvas;
    }
    if (kind === 'stone') return noiseCanvas(512, (g, n) => {
      g.fillStyle = grey(.95); g.fillRect(0, 0, n, n);
      for (let i = 0; i < 18; i++) {
        g.strokeStyle = grey(.82 + rand()*.1); g.lineWidth = .5 + rand()*1.8;
        g.beginPath(); let x = rand()*n, y = rand()*n; g.moveTo(x, y);
        for (let s = 0; s < 6; s++) { x += (rand()-.4)*120; y += (rand()-.5)*120; g.lineTo(x, y); }
        g.stroke();
      }
    });
    if (kind === 'sheer') return noiseCanvas(256, (g, n) => {
      g.fillStyle = grey(.9); g.fillRect(0, 0, n, n);
      for (let x = 0; x < n; x += 6) {
        const wave = .55 + rand()*.45;
        const gradient = g.createLinearGradient(x, 0, x+6, 0);
        gradient.addColorStop(0, grey(.45*wave)); gradient.addColorStop(.5, grey(wave)); gradient.addColorStop(1, grey(.45*wave));
        g.fillStyle = gradient; g.fillRect(x, 0, 6, n);
      }
    });
    if (kind === 'paint') return noiseCanvas(256, (g, n) => {
      g.fillStyle = grey(.985); g.fillRect(0, 0, n, n);
      for (let i = 0; i < 500; i++) { g.fillStyle = grey(.965 + rand()*.03); g.fillRect(rand()*n, rand()*n, 1 + rand()*3, 1 + rand()*3); }
    });
    return null;
  }

  const proceduralCache = new Map();
  function proceduralTexture(kind, input) {
    const pitch = tilePitch(input, kind);
    const key = `${kind}|${pitch}`;
    if (proceduralCache.has(key)) return proceduralCache.get(key);
    const canvas = proceduralCanvas(kind, input, pitch);
    if (!canvas) return null;
    const map = new T.CanvasTexture(canvas);
    map.colorSpace = kind === 'sheer' ? T.NoColorSpace : T.SRGBColorSpace;
    map.wrapS = map.wrapT = T.RepeatWrapping;
    // One canvas spans a full pitch; tile canvases hold 2x2 tiles.
    const span = kind === 'tile' ? 2 : 1;
    map.repeat.set(1000/(pitch[0]*span), 1000/(pitch[1]*span));
    map.anisotropy = Math.min(8, render.renderer.capabilities.getMaxAnisotropy());
    const entry = {map, key};
    proceduralCache.set(key, entry);
    return entry;
  }

  function threeMaterial(id) {
    if (render.materials.has(id)) return render.materials.get(id);
    const input = project.materials[id];
    const kind = kindOf(id);
    const defaults = KIND_DEFAULTS[kind] || {};
    const material = new T.MeshStandardMaterial({ color:input.color, roughness:input.roughness ?? defaults.roughness ?? .83,
      metalness:defaults.metalness ?? 0, side:T.DoubleSide });
    const opacity = input.opacity ?? defaults.opacity;
    if (opacity !== undefined && opacity < 1) {
      material.transparent = true;
      material.opacity = opacity;
      material.depthWrite = false;
    }
    if (input.texture) {
      const pitch = tilePitch(input, kind);
      material.map = new T.TextureLoader().load(input.texture,redraw);
      material.map.colorSpace = T.SRGBColorSpace;
      material.map.wrapS = material.map.wrapT = T.RepeatWrapping;
      material.map.repeat.set(1000/pitch[0],1000/pitch[1]);
      material.map.anisotropy = Math.min(8,render.renderer.capabilities.getMaxAnisotropy());
      material.color.set(0xffffff);
    } else if (!['screen','glass','metal','plain'].includes(kind)) {
      const procedural = proceduralTexture(kind,input);
      if (procedural) {
        if (kind === 'sheer') { material.alphaMap = procedural.map; material.opacity = opacity ?? .6; material.alphaTest = 0; }
        else material.map = procedural.map;
        if (kind === 'wallpaper' || kind === 'fabric') { material.bumpMap = procedural.map; material.bumpScale = .15; }
      }
    }
    if (input.grain === 'vertical' && material.map) {
      material.map.center.set(.5,.5);
      material.map.rotation = Math.PI/2;
    }
    render.materials.set(id,material);
    return material;
  }

  function mesh(geometry, material, id) {
    const node = new T.Mesh(geometry,material);
    node.userData.region = id;
    node.userData.edge = render.buildEdge;
    node.receiveShadow = true;
    node.castShadow = true;
    render.scene.add(node);
    if (id !== undefined) render.meshes.push(node);
    return node;
  }

  function boxGeometry(w,h,d) {
    const geometry = new T.BoxGeometry(mm(w),mm(h),mm(d));
    const uv = geometry.attributes.uv;
    const scales = [[d,h],[d,h],[w,d],[w,d],[w,h],[w,h]];
    for (let i=0;i<uv.count;i++) {
      const [u,v] = scales[Math.floor(i/4)];
      uv.setXY(i,uv.getX(i)*mm(u),uv.getY(i)*mm(v));
    }
    return geometry;
  }

  /** Box with rounded vertical and horizontal edges: a bevelled extrusion of a plan rectangle. */
  function roundedBoxGeometry(w,h,d,radius) {
    const r = clamp(radius,1,Math.min(w,h,d)/2*.98);
    const iw = mm(w-2*r)/2, id = mm(d-2*r)/2, depth = mm(h-2*r);
    const shape = new T.Shape();
    shape.moveTo(-iw,-id); shape.lineTo(iw,-id); shape.lineTo(iw,id); shape.lineTo(-iw,id); shape.closePath();
    const geometry = new T.ExtrudeGeometry(shape,{ depth, bevelEnabled:true, bevelSize:mm(r), bevelThickness:mm(r),
      bevelSegments:3, curveSegments:4 });
    geometry.translate(0,0,-depth/2);
    geometry.rotateX(-Math.PI/2);
    const uv = geometry.attributes.uv, position = geometry.attributes.position;
    for (let i=0;i<uv.count;i++) uv.setXY(i,position.getX(i)+position.getZ(i)*.37,position.getY(i)+position.getZ(i)*.21);
    return geometry;
  }

  function cylinderGeometry(w,h,d,taper = 1) {
    const geometry = new T.CylinderGeometry(.5*taper,.5,mm(h),32,1);
    geometry.scale(mm(w),1,mm(d));
    return geometry;
  }

  function box([x,y,z],[w,h,d],angle,material,id,shape = 'box',radius = 0,taper = 1) {
    const geometry = shape === 'cylinder' ? cylinderGeometry(w,h,d,taper)
      : shape === 'roundedBox' && radius > 0 ? roundedBoxGeometry(w,h,d,radius) : boxGeometry(w,h,d);
    const node = mesh(geometry,material,id);
    node.rotation.y = angle;
    node.position.set(mm(x),mm(y),mm(z));
    return node;
  }

  function flatSurface(room,height,id) {
    const points = room.footprint.map(([x,z]) => new T.Vector2(mm(x),-mm(z)));
    const geometry = new T.ShapeGeometry(new T.Shape(points));
    const region = regionMap.get(id);
    const node = mesh(geometry,threeMaterial(materialFor(region)),id);
    node.rotation.x = -Math.PI/2;
    node.position.y = mm(height);
    node.castShadow = false;
  }

  function wallSections(room,edge,openings) {
    const breaks = [...new Set([0,edge.length,...openings.flatMap((o) => [o.offset,o.offset+o.width])])].sort((a,b)=>a-b);
    const segments = [];
    for (let i=1;i<breaks.length;i++) {
      const [start,end] = [breaks[i-1],breaks[i]];
      const middle = (start+end)/2;
      const holes = openings.filter((o) => o.offset < middle && middle < o.offset+o.width).sort((a,b)=>a.sill-b.sill);
      let y = 0;
      for (const hole of holes) {
        if (y < hole.sill) segments.push([start,end,y,hole.sill]);
        y = Math.max(y,hole.sill+hole.height);
      }
      if (y < room.height) segments.push([start,end,y,room.height]);
    }
    return segments;
  }

  function addPin(id, x, y, z) {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = 'pin';
    node.textContent = id;
    node.setAttribute('aria-label',`${id} · ${regionMap.get(id).label}`);
    node.title = regionMap.get(id).label;
    node.setAttribute('aria-pressed', id === state.selected);
    node.addEventListener('click',() => selectRegion(id));
    ui.labels.append(node);
    render.pins.push({ id, node, position:new T.Vector3(mm(x),mm(y),mm(z)) });
  }

  function addWalls(room) {
    for (const [index] of room.footprint.entries()) {
      const edge = edgeFor(room,index);
      const {x,z,dx,dz,nx,nz} = edge;
      render.buildEdge = index;
      const id = room.regions.walls[index];
      const material = threeMaterial(materialFor(regionMap.get(id)));
      const openings = (room.openings || []).filter((o) => o.wall === index);
      const angle = -Math.atan2(dz,dx);
      const segments = wallSections(room,edge,openings);
      let bestArea = 0, pin = null;
      for (const [left,right,bottom,top] of segments) {
        const u = (left+right)/2;
        const y = (bottom+top)/2;
        box([x+dx*u,y,z+dz*u],[right-left,top-bottom,90],angle,material,id);
        const area = (right-left)*(top-bottom);
        if (area >= bestArea) { bestArea = area; pin = [x+dx*u+nx*50,y,z+dz*u+nz*50]; }
      }
      if (pin) addPin(id,...pin);
      for (const opening of openings) {
        if (opening.kind === 'window') addWindow(room,edge,opening,angle);
        else if (opening.kind === 'door') addDoor(room,edge,opening,angle);
        if (opening.kind !== 'window') addBeyond(edge,opening,angle);
      }
      addSkirting(room,edge,segments,angle,material);
    }
    render.buildEdge = undefined;
  }

  const WALL = 90;

  /** Decorative materials made per build from project materials or neutral defaults. */
  function decorMaterial(key, spec, projectId) {
    if (projectId) return threeMaterial(projectId);
    if (!render.decor.has(key)) render.decor.set(key,new T.MeshStandardMaterial({ side:T.DoubleSide, ...spec }));
    return render.decor.get(key);
  }
  const frameMaterial = (id) => decorMaterial('frame',{color:0xeeece6,roughness:.55},id);
  const doorMaterial = (id) => decorMaterial('door',{color:0xe9e4d8,roughness:.62},id);
  const metalMaterial = () => decorMaterial('metal',{color:0xc9c8c2,roughness:.32,metalness:.35});

  /** Place a box in a wall's local frame: u along the wall from its first vertex, y up, v out of the wall plane toward the room. */
  function wallBox(edge,u,y,v,w,h,d,angle,material,id) {
    const node = box([edge.x+edge.dx*u+edge.nx*v,y,edge.z+edge.dz*u+edge.nz*v],[w,h,d],angle,material,id);
    node.castShadow = node.receiveShadow = true;
    return node;
  }

  function addSkirting(room,edge,segments,angle,wallMaterial) {
    const option = room.skirting;
    if (option === false) return;
    if (!option && ['tile','stone','glass','wood'].includes(kindOf(materialFor(regionMap.get(room.regions.walls[edge.index]))))) return;
    const height = option?.height ?? 80, thickness = 14;
    const material = decorMaterial('skirting',{color:0xf1eee6,roughness:.5},option?.material);
    for (const [left,right,bottom] of segments) {
      if (bottom > 0) continue;
      const node = wallBox(edge,(left+right)/2,height/2,WALL/2+thickness/2,right-left,height,thickness,angle,material);
      node.castShadow = false;
    }
  }

  function addWindow(room,edge,o,angle) {
    const frame = frameMaterial(o.material);
    const t = 38, depth = WALL+16;
    const mid = o.offset+o.width/2, cy = o.sill+o.height/2;
    for (const [u,y,w,h] of [[o.offset+t/2,cy,t,o.height],[o.offset+o.width-t/2,cy,t,o.height],
      [mid,o.sill+t/2,o.width,t],[mid,o.sill+o.height-t/2,o.width,t]]) wallBox(edge,u,y,0,w,h,depth,angle,frame);
    const bars = o.mullions ?? (o.width > 1400 ? Math.min(3,Math.floor(o.width/900)) : 0);
    for (let i=1;i<=bars;i++) wallBox(edge,o.offset+o.width*i/(bars+1),cy,0,28,o.height-2*t,50,angle,frame);
    // Interior stool.
    wallBox(edge,mid,o.sill-12,WALL/2+30,o.width+70,24,90,angle,frame);
    const glass = decorMaterial('glass',{color:0xcfe4ee,transparent:true,opacity:.16,depthWrite:false,roughness:.1,metalness:0});
    const pane = wallBox(edge,mid,cy,0,o.width-2*t,o.height-2*t,5,angle,glass);
    pane.castShadow = false;
    pane.renderOrder = 2;
    addSkyPane(edge,o,mid,cy,angle);
    render.glow.push({ x:edge.x+edge.dx*mid, z:edge.z+edge.dz*mid, y:cy, nx:edge.nx, nz:edge.nz, area:o.width*o.height/1e6 });
  }

  /** A plain lit backdrop behind doors and passages, so an open door shows a neutral space instead of the sky. */
  function addBeyond(edge,o,angle) {
    const backdrop = decorMaterial('beyond',{color:0xcfc7b8,roughness:1});
    const node = wallBox(edge,o.offset+o.width/2,o.sill+o.height/2,-1600,o.width+4000,o.height+1800,40,angle,backdrop);
    node.castShadow = node.receiveShadow = false;
  }

  function addDoor(room,edge,o,angle) {
    const casing = frameMaterial(o.material);
    const leafMaterial = doorMaterial(o.material);
    const t = 36, depth = WALL+16;
    const cy = o.sill+o.height/2;
    wallBox(edge,o.offset+t/2,cy,0,t,o.height,depth,angle,casing);
    wallBox(edge,o.offset+o.width-t/2,cy,0,t,o.height,depth,angle,casing);
    wallBox(edge,o.offset+o.width/2,o.sill+o.height-t/2,0,o.width,t,depth,angle,casing);
    const leafWidth = o.width-2*t-4, leafHeight = o.height-t-3;
    const hingeStart = (o.hinge ?? 'start') === 'start';
    const sign = hingeStart ? 1 : -1;
    const pivot = new T.Group();
    const hingeU = hingeStart ? o.offset+t+2 : o.offset+o.width-t-2;
    pivot.position.set(mm(edge.x+edge.dx*hingeU),mm(o.sill),mm(edge.z+edge.dz*hingeU));
    pivot.rotation.y = angle;
    pivot.userData.base = angle;
    const leaf = new T.Mesh(boxGeometry(leafWidth,leafHeight,40),leafMaterial);
    leaf.position.set(mm(sign*leafWidth/2),mm(leafHeight/2),0);
    leaf.castShadow = leaf.receiveShadow = true;
    pivot.add(leaf);
    // Vertical lever handle on both faces, 1,000 mm above the floor, on the free edge.
    const handleY = Math.min(1000-o.sill,leafHeight-250);
    for (const face of [-1,1]) {
      const stem = new T.Mesh(boxGeometry(14,14,30),metalMaterial());
      stem.position.set(mm(sign*(leafWidth-55)),mm(handleY),mm(face*32));
      const lever = new T.Mesh(boxGeometry(16,150,16),metalMaterial());
      lever.position.set(mm(sign*(leafWidth-55)),mm(handleY-55),mm(face*52));
      pivot.add(stem,lever);
    }
    // Local +z of the pivot points out of the wall on one side; the leaf swings into the room unless swing is "out".
    const inward = (edge.nx*-edge.dz+edge.nz*edge.dx) > 0 ? 1 : -1;
    const swing = (o.swing ?? 'in') === 'in' ? inward : -inward;
    render.leaves.push({ pivot, opening:o, angle:-sign*swing*Math.PI/2 });
    render.scene.add(pivot);
    pivot.traverse((n) => { if (n.isMesh) n.userData.region = undefined; });
  }

  function updateDoors() {
    if (render.renderer) render.renderer.shadowMap.needsUpdate = true;
    for (const {pivot,angle} of render.leaves) pivot.rotation.y = pivot.userData.base + (state.doors ? angle : 0);
  }

  function kelvinColor(kelvin) {
    // Planckian-locus xy approximation, converted to linear sRGB and normalized.
    const t = clamp(kelvin,1667,25000);
    const x = t <= 4000 ? -.2661239e9/t**3-.2343589e6/t**2+.8776956e3/t+.179910
      : -3.0258469e9/t**3+2.1070379e6/t**2+.2226347e3/t+.240390;
    const y = t <= 2222 ? -1.1063814*x**3-1.34811020*x**2+2.18555832*x-.20219683
      : t <= 4000 ? -.9549476*x**3-1.37418593*x**2+2.09137015*x-.16748867
      : 3.0817580*x**3-5.8733867*x**2+3.75112997*x-.37001483;
    const X = x/y, Z = (1-x-y)/y;
    const components = [3.2406*X-1.5372-.4986*Z,-.9689*X+1.8758+.0415*Z,.0557*X-.2040+1.0570*Z];
    const max = Math.max(...components);
    return new T.Color().setRGB(...components.map((component) => Math.max(0,component/max)));
  }

  // ---- Lighting -----------------------------------------------------------------------------
  // Physically motivated and exposure-normalised. Direct light comes from the spot lights; indirect light uses the
  // integrating-room formula E = flux * rho / (A * (1 - rho)), which sums every bounce for a closed box of average
  // reflectance rho and total surface area A. Hemisphere light carries it with floor/ceiling colour bleeding, and a
  // few shadowless point lights give it a centre-to-corner gradient. Exposure is chosen so the room's mean surface
  // reads at mid grey whatever lumens the project states.
  const DAY_LUMENS_PER_M2 = 1800;
  const TARGET_MEAN = .5;

  const luminance = (c) => .2126*c.r + .7152*c.g + .0722*c.b;

  function lightModel(room) {
    const poly = room.footprint;
    let area = 0, perimeter = 0;
    const walls = [];
    poly.forEach(([x,z],i) => {
      const [nx,nz] = poly[(i+1) % poly.length];
      area += x*nz - nx*z;
      const length = Math.hypot(nx-x,nz-z)/1000;
      perimeter += length;
      walls.push([length*room.height/1000,room.wallMaterials?.[i] ?? room.walls]);
    });
    area = Math.abs(area)/2e6;
    const surfaces = [[area,materialFor(regionMap.get(room.regions.floor))],[area,materialFor(regionMap.get(room.regions.ceiling))],
      ...walls.map(([a,id],i) => [a,materialFor(regionMap.get(room.regions.walls[i]))])];
    const total = surfaces.reduce((sum,[a]) => sum+a,0);
    const mean = new T.Color(0,0,0);
    const tint = (ids) => {
      const c = new T.Color(0,0,0);
      let weight = 0;
      for (const [a,id] of ids) { c.r += new T.Color(project.materials[id].color).r*a; c.g += new T.Color(project.materials[id].color).g*a;
        c.b += new T.Color(project.materials[id].color).b*a; weight += a; }
      c.multiplyScalar(1/Math.max(weight,1e-6));
      return c;
    };
    for (const [a,id] of surfaces) {
      const c = new T.Color(project.materials[id].color);
      mean.r += c.r*a/total; mean.g += c.g*a/total; mean.b += c.b*a/total;
    }
    const rho = clamp(luminance(mean),.12,.78);
    const normalise = (c) => { const l = Math.max(luminance(c),1e-4); return new T.Color(c.r/l,c.g/l,c.b/l).lerp(new T.Color(1,1,1),.35); };
    const windows = (room.openings || []).filter((o) => o.kind === 'window').reduce((sum,o) => sum+o.width*o.height/1e6,0);
    const lampFlux = (room.lights || []).reduce((sum,l) => sum+l.lumens,0);
    const dayFlux = windows*DAY_LUMENS_PER_M2;
    const design = lampFlux+dayFlux > 0 ? lampFlux+dayFlux : area*110;
    return { area, total, rho, lampFlux, dayFlux, design, windows,
      exposure: TARGET_MEAN*Math.PI*(1-rho)*total/(rho*design),
      wallTint: normalise(tint(surfaces.slice(2))), floorTint: normalise(tint(surfaces.slice(0,1))),
      ceilingTint: normalise(tint(surfaces.slice(1,2))) };
  }

  const DAYLIGHT = new T.Color(.86,.92,1);

  function addLights(room) {
    const model = lightModel(room);
    render.model = model;
    render.renderer.toneMappingExposure = model.exposure;
    render.ambient = new T.HemisphereLight(0xffffff,0xffffff,1);
    render.scene.add(render.ambient);
    render.bounce = [];
    const [bx,bz] = interiorPoint(room);
    const centres = [[bx,bz]];
    const [x1,z1,x2,z2] = bounds(room.footprint);
    if (model.area > 22) for (const f of [[.22,.5],[.78,.5],[.5,.22],[.5,.78]]) {
      const p = [x1+(x2-x1)*f[0],z1+(z2-z1)*f[1]];
      if (clearance(p[0],p[1],room) > 600 && Math.hypot(p[0]-bx,p[1]-bz) > 1800) centres.push(p);
      if (centres.length >= 2) break;
    }
    for (const [x,z] of centres) {
      const point = new T.PointLight(0xffffff,1,0,2);
      point.position.set(mm(x),mm(room.height*.55),mm(z));
      render.scene.add(point);
      render.bounce.push(point);
    }
    for (const [index,lamp] of (room.lights || []).entries()) {
      const height = lamp.mountHeight ?? room.height;
      const x = mm(lamp.x), y = mm(height), z = mm(lamp.z);
      const color = kelvinColor(lamp.kelvin);
      const fixture = new T.MeshStandardMaterial({color:0xf5f4e9,roughness:.72,emissive:color,emissiveIntensity:1});
      const disk = mesh(new T.CylinderGeometry(.044,.044,.008,24),fixture);
      disk.position.set(x,y-.005,z);
      disk.castShadow = false;
      // 120 degree beam: a wide, soft downlight rather than a hard pool.
      const angle = rad(60);
      const intensity = lamp.lumens / (2 * Math.PI * (1 - Math.cos(angle))) * .85;
      const light = new T.SpotLight(color,intensity,0,angle,1,2);
      light.position.set(x,y-.012,z);
      light.target.position.set(x,0,z);
      light.castShadow = index < 4;
      light.shadow.mapSize.set(512,512);
      light.shadow.camera.near = .08;
      light.shadow.camera.far = Math.max(4,y*2);
      light.shadow.normalBias = .02;
      light.shadow.radius = 4;
      render.scene.add(light,light.target);
      render.lamps.push({ lamp, light, fixture, intensity });
    }
    // Daylight: a soft spill from every window plus the sky dome seen through the glass.
    // At most two spill lights (the largest windows) keep the fragment shader affordable on weak GPUs.
    const spillSources = [...render.glow].sort((a,b) => b.area-a.area).slice(0,2);
    const spillScale = render.glow.reduce((sum,g) => sum+g.area,0) / Math.max(1e-6,spillSources.reduce((sum,g) => sum+g.area,0));
    render.spill = spillSources.map((g) => {
      const light = new T.SpotLight(DAYLIGHT,1,0,rad(75),1,1.5);
      light.position.set(mm(g.x-g.nx*400),mm(g.y),mm(g.z-g.nz*400));
      light.target.position.set(mm(g.x+g.nx*2500),mm(g.y*.35),mm(g.z+g.nz*2500));
      render.scene.add(light,light.target);
      return { light, area:g.area*spillScale };
    });
    updateLights(false);
  }

  function updateLights(sync = true) {
    if (render.renderer) render.renderer.shadowMap.needsUpdate = true;
    const model = render.model;
    if (!model) return;
    const on = state.lights;
    let tint = new T.Color(0,0,0);
    for (const {lamp,light,fixture,intensity} of render.lamps) {
      const color = kelvinColor(state.kelvin || lamp.kelvin);
      light.color.copy(color).lerp(new T.Color(1,1,1),.3);
      light.intensity = on ? intensity : 0;
      fixture.emissive.copy(color);
      // Glow reads as a bright disc through the tone mapper regardless of exposure.
      fixture.emissiveIntensity = on ? 2.5/Math.max(model.exposure,1e-4) : 0;
      tint.add(color.clone().multiplyScalar(lamp.lumens));
    }
    const lampFlux = on ? model.lampFlux : 0;
    const flux = lampFlux + model.dayFlux;
    // Never fully black: keep a trickle so a windowless room stays legible with the lights off.
    const effective = Math.max(flux,model.design*.04);
    const bounce = effective*model.rho/(model.total*(1-model.rho));
    if (model.lampFlux) tint.multiplyScalar(1/model.lampFlux); else tint.set(1,1,1);
    const mix = new T.Color().copy(tint).multiplyScalar(lampFlux).add(DAYLIGHT.clone().multiplyScalar(model.dayFlux));
    mix.multiplyScalar(1/Math.max(lampFlux+model.dayFlux,1e-6));
    if (lampFlux+model.dayFlux <= 0) mix.set(1,1,1);
    // The eye adapts to the dominant light: keep the kelvin cast on indirect light gentle.
    mix.lerp(new T.Color(1,1,1),.55);
    render.ambient.color.copy(model.wallTint).lerp(model.ceilingTint,.35).multiply(mix);
    render.ambient.groundColor.copy(model.floorTint).multiply(mix);
    render.ambient.intensity = bounce*.72;
    const share = bounce*.28*9/render.bounce.length;
    for (const point of render.bounce) { point.color.copy(model.wallTint).multiply(mix); point.intensity = share; }
    for (const {light,area} of render.spill) {
      const cone = 2*Math.PI*(1-Math.cos(rad(75)));
      light.intensity = area*DAY_LUMENS_PER_M2*.7/cone;
    }
    if (sync) { syncUI(); redraw(); }
  }

  // ---- Sky behind windows, scale person, furniture ------------------------------------------------
  /** A sky-gradient panel just outside a window, so sky shows only through window openings and never at the frame edge. */
  function addSkyPane(edge,o,mid,cy,angle) {
    const width = o.width+600, height = o.height+600;
    const geometry = new T.PlaneGeometry(mm(width),mm(height),1,12);
    const top = new T.Color(0x78aee0), horizon = new T.Color(0xdcebf4), ground = new T.Color(0xb9c4b4);
    const colors = [], position = geometry.attributes.position;
    for (let i=0;i<position.count;i++) {
      const h = (cy+position.getY(i)*1000-1600)/1000;
      const c = h >= 0 ? horizon.clone().lerp(top,Math.pow(Math.min(1,h/5),.55)) : horizon.clone().lerp(ground,Math.min(1,-h/3));
      colors.push(c.r,c.g,c.b);
    }
    geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    const pane = new T.Mesh(geometry,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,fog:false,toneMapped:false}));
    pane.position.set(mm(edge.x+edge.dx*mid-edge.nx*250),mm(cy),mm(edge.z+edge.dz*mid-edge.nz*250));
    pane.rotation.y = angle;
    pane.userData.edge = render.buildEdge;
    render.scene.add(pane);
  }

  /** The furniture library's person (170 cm), dropped onto the floor; null when the library is absent or fails. */
  function libraryPerson(poseName) {
    const library = globalThis.InteriorFurniture;
    if (!library?.build) return null;
    try {
      const names = { standing:'standing', seated:'sitting', lying:'lying' };
      const size = poseName === 'lying' ? [.55,.3,1.7] : poseName === 'seated' ? [.6,1.3,.9] : [.55,1.7,.35];
      const object = library.build(T,{ type:'person', size, params:{ pose:names[poseName], heightMm:1700 }, material:undefined, materials:undefined },() => null);
      if (!object) return null;
      const group = new T.Group();
      group.add(object);
      const box = new T.Box3().setFromObject(object);
      object.position.y -= box.min.y;
      return group;
    } catch (error) {
      console.warn('Library person failed; using the built-in figure.',error);
      return null;
    }
  }

  function createPerson(pose) {
    const group = new T.Group();
    const cloth = new T.MeshStandardMaterial({color:0x4d6a78,roughness:.85});
    const trousers = new T.MeshStandardMaterial({color:0x3a3f46,roughness:.85});
    const skin = new T.MeshStandardMaterial({color:0xc39378,roughness:.7});
    const hair = new T.MeshStandardMaterial({color:0x3a312b,roughness:.9});
    const part = (geometry,material,x,y,z,rx = 0,rz = 0) => {
      const m = new T.Mesh(geometry,material);
      m.position.set(x,y,z); m.rotation.x = rx; m.rotation.z = rz;
      m.castShadow = m.receiveShadow = true;
      group.add(m);
      return m;
    };
    const capsule = (r,l) => new T.CapsuleGeometry(r,l,4,12);
    if (pose === 'lying') {
      // Supine, feet toward -z, 1.70 m long.
      part(capsule(.15,.42),cloth,0,.2,.15,Math.PI/2);          // torso
      part(new T.SphereGeometry(.105,20,14),skin,0,.2,.50);      // head
      part(new T.SphereGeometry(.108,20,14),hair,0,.215,.515).scale.set(1,.9,1);
      for (const s of [-1,1]) { part(capsule(.065,.78),trousers,s*.1,.1,-.45,Math.PI/2); part(capsule(.045,.5),cloth,s*.24,.1,.2,Math.PI/2); }
      group.position.y = 0;
      return group;
    }
    const seated = pose === 'seated';
    const seat = seated ? .45 : 0;
    const legTop = seated ? seat : .88;
    for (const s of [-1,1]) {
      if (seated) {
        part(capsule(.07,.36),trousers,s*.1,seat+.07,.2,Math.PI/2);       // thigh
        part(capsule(.055,.38),trousers,s*.1,seat/2,.4);                  // shin
      } else part(capsule(.065,.72),trousers,s*.1,.45,0);
      part(new T.BoxGeometry(.1,.07,.26),new T.MeshStandardMaterial({color:0x2b2926,roughness:.8}),s*.1,.04,seated ? .45 : .05);
    }
    const base = seated ? seat+.1 : legTop;
    part(capsule(.17,.4),cloth,0,base+.32,0);
    for (const s of [-1,1]) part(capsule(.045,.5),cloth,s*.235,base+.37,0,0,s*.06);
    part(capsule(.05,.08),skin,0,base+.7,0);
    const headY = seated ? base+.82 : 1.59;
    part(new T.SphereGeometry(.105,20,14),skin,0,headY,0);
    if (seated) {
      const wood = new T.MeshStandardMaterial({color:0xb08a62,roughness:.6});
      part(new T.BoxGeometry(.44,.04,.44),wood,0,seat-.02,.05);
      part(new T.BoxGeometry(.44,.4,.03),wood,0,seat+.2,-.16);
      for (const sx of [-1,1]) for (const sz of [-1,1]) part(new T.BoxGeometry(.035,seat-.04,.035),wood,sx*.19,(seat-.04)/2,.05+sz*.19);
    }
    part(new T.SphereGeometry(.108,20,14),hair,0,headY+.015,-.01).scale.set(1,.9,1);
    return group;
  }

  const PERSON_POSES = ['standing','seated','lying'];

  function addPerson(room) {
    if (render.renderer) render.renderer.shadowMap.needsUpdate = true;
    if (render.person) render.scene.remove(render.person);
    render.person = null;
    if (!state.person) return;
    const person = libraryPerson(state.person) || createPerson(state.person);
    // Stand it in the clearest floor spot ahead of the camera, facing the viewer.
    const [x1,z1,x2,z2] = bounds(room.footprint);
    let best = null;
    for (let i=0;i<24;i++) for (let j=0;j<24;j++) {
      const x = x1+(x2-x1)*(i+.5)/24, z = z1+(z2-z1)*(j+.5)/24;
      const dist = Math.hypot(x-pose.x,z-pose.z);
      const c = clearance(x,z,room,true);
      if (c < 380 || dist < 1500) continue;
      const bearing = Math.abs(Math.atan2(Math.sin(Math.atan2(x-pose.x,z-pose.z)-pose.yaw),Math.cos(Math.atan2(x-pose.x,z-pose.z)-pose.yaw)));
      const score = Math.min(c,900)/900 - bearing*.7 - Math.abs(dist-3000)/6000;
      if (!best || score > best.score) best = {x,z,score};
    }
    if (!best) { const [px,pz] = interiorPoint(room,true); best = {x:px,z:pz}; }
    person.position.set(mm(best.x),0,mm(best.z));
    person.rotation.y = Math.atan2(pose.x-best.x,pose.z-best.z);
    render.scene.add(person);
    render.person = person;
  }

  /** Parts with a library `type` become real furniture; any failure falls back to the plain box. */
  function addPart(part) {
    const [x,y,z] = part.center;
    const materialId = materialFor(part);
    const library = globalThis.InteriorFurniture;
    if (part.type && library?.build) {
      try {
        const spec = { type:part.type, size:part.size.map(mm), params:part.params || {}, material:materialId, materials:part.materials };
        const object = library.build(T,spec,(id) => project.materials[id] ? threeMaterial(id === part.material ? materialId : id) : null);
        if (object) {
          object.position.set(mm(x),mm(y),mm(z));
          object.rotation.y = rad(part.rotation || 0);
          object.traverse((n) => {
            if (!n.isMesh) return;
            n.userData.region = part.id;
            n.userData.typed = true;
            n.castShadow = n.receiveShadow = true;
            render.meshes.push(n);
          });
          render.scene.add(object);
          return;
        }
      } catch (error) {
        console.warn(`Furniture type "${part.type}" failed; using a box.`,error);
      }
    }
    box(part.center,part.size,rad(part.rotation || 0),threeMaterial(materialId),part.id,part.shape,part.radius,part.taper);
  }

  function buildRoom(room) {
    if (render.scene) render.scene.traverse((node) => {
      node.geometry?.dispose();
      node.shadow?.dispose();
      if (node.material && node.userData.region === undefined && !Array.isArray(node.material)) node.material.dispose();
    });
    render.scene = new T.Scene();
    render.scene.background = new T.Color(0xd8d2c8);
    render.pins = [];
    render.meshes = [];
    render.lamps = [];
    render.leaves = [];
    render.decor = new Map();
    render.glow = [];
    ui.labels.replaceChildren();
    flatSurface(room,0,room.regions.floor);
    flatSurface(room,room.height,room.regions.ceiling);
    const [cx,cz] = interiorPoint(room);
    addPin(room.regions.floor,cx,8,cz);
    addPin(room.regions.ceiling,cx,room.height-8,cz);
    addWalls(room);
    const pinned = new Set();
    for (const part of room.parts || []) {
      addPart(part);
      // One pin per furniture group keeps multi-part items readable.
      if (part.group && pinned.has(part.group)) continue;
      if (part.group) pinned.add(part.group);
      const [x,y,z] = part.center;
      addPin(part.id,x,y+part.size[1]/2+10,z);
    }
    addLights(room);
    updateDoors();
    resetPose();
    addPerson(room);
  }

  function enterRoom() {
    if (state.failed) return;
    try {
      initRenderer();
      state.view = 'room';
      syncUI();
      resize();
      buildRoom(state.room);
      resize();
    } catch (error) {
      console.error(error);
      fail3D();
    }
  }

  // ---- Camera ------------------------------------------------------------------------------------
  const EYE = 1600;
  const pose = { x:0, z:0, height:EYE, yaw:0, pitch:0, fov:72 };
  const angleDiff = (a,b) => Math.atan2(Math.sin(a-b),Math.cos(a-b));

  /**
   * Opening camera: scored like a real-estate photographer choosing a spot. Candidates are each doorway (up to
   * 600 mm outside, looking in), each interior corner and mid-wall points. Each aims at the room's main parts (or
   * its centre) and is scored by analytic visibility of sampled floor and parts, with penalties for near occluders,
   * a part filling the frame and walls close ahead. Vertical FOV stays 55-75 deg and pitch within 8 deg.
   */
  const poseCache = new Map();
  const NO_PART = /rug|curtain|lamp|plant|tv|mirror|picture/;

  function partFrame(part) {
    const a = rad(part.rotation || 0), c = Math.cos(a), s = Math.sin(a);
    return { cx:part.center[0], cy:part.center[1], cz:part.center[2], hx:part.size[0]/2, hy:part.size[1]/2, hz:part.size[2]/2, c, s };
  }

  /** True when the 3D segment p->q crosses the part's box (slab test in the part's local frame). */
  function segmentHitsBox(f,px,py,pz,qx,qy,qz) {
    const toLocal = (x,y,z) => [(x-f.cx)*f.c-(z-f.cz)*f.s,y-f.cy,(x-f.cx)*f.s+(z-f.cz)*f.c];
    const p = toLocal(px,py,pz), q = toLocal(qx,qy,qz), h = [f.hx-8,f.hy-8,f.hz-8];
    let t0 = 0, t1 = 1;
    for (let i=0;i<3;i++) {
      const d = q[i]-p[i];
      if (Math.abs(d) < 1e-9) { if (Math.abs(p[i]) > h[i]) return false; continue; }
      let a = (-h[i]-p[i])/d, b = (h[i]-p[i])/d;
      if (a > b) [a,b] = [b,a];
      t0 = Math.max(t0,a); t1 = Math.min(t1,b);
      if (t0 > t1) return false;
    }
    return true;
  }

  function boxDistance(f,x,y,z) {
    const lx = (x-f.cx)*f.c-(z-f.cz)*f.s, ly = y-f.cy, lz = (x-f.cx)*f.s+(z-f.cz)*f.c;
    return Math.hypot(Math.max(Math.abs(lx)-f.hx,0),Math.max(Math.abs(ly)-f.hy,0),Math.max(Math.abs(lz)-f.hz,0));
  }

  /** First wall hit along a plan ray, ignoring door and passage openings. Returns Infinity when nothing is hit. */
  function wallDistance(room,ox,oz,dx,dz) {
    let best = Infinity;
    for (const [index] of room.footprint.entries()) {
      const e = edgeFor(room,index);
      const den = dx*e.dz-dz*e.dx;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((e.x-ox)*e.dz-(e.z-oz)*e.dx)/den;
      const u = ((e.x-ox)*dz-(e.z-oz)*dx)/den;
      if (t <= 0 || t >= best || u < 0 || u > e.length) continue;
      if ((room.openings || []).some((o) => o.wall === index && o.kind !== 'window' && u > o.offset+30 && u < o.offset+o.width-30)) continue;
      best = t;
    }
    return best;
  }

  /** Does the plan segment (ex,ez)->(sx,sz) cross a wall other than an opening or the `skip` edge (hidden when standing outside)? */
  function segmentBlockedByWalls(room,ex,ez,sx,sz,skip = -1) {
    const dx = sx-ex, dz = sz-ez;
    for (const [index] of room.footprint.entries()) {
      if (index === skip) continue;
      const e = edgeFor(room,index);
      const den = dx*e.dz-dz*e.dx;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((e.x-ex)*e.dz-(e.z-ez)*e.dx)/den;
      const u = ((e.x-ex)*dz-(e.z-ez)*dx)/den;
      if (t <= 1e-4 || t >= 1-1e-4 || u < 0 || u > e.length) continue;
      if ((room.openings || []).some((o) => o.wall === index && o.kind !== 'window' && u > o.offset+30 && u < o.offset+o.width-30)) continue;
      return true;
    }
    return false;
  }

  /** First hit of a ray on a part's box: distance along the ray and the local face (axis and sign) it enters through. */
  function rayBox(f,ox,oy,oz,dx,dy,dz) {
    const o = [(ox-f.cx)*f.c-(oz-f.cz)*f.s,oy-f.cy,(ox-f.cx)*f.s+(oz-f.cz)*f.c];
    const d = [dx*f.c-dz*f.s,dy,dx*f.s+dz*f.c], h = [f.hx,f.hy,f.hz];
    let t0 = 0, t1 = Infinity, face = -1;
    for (let i=0;i<3;i++) {
      if (Math.abs(d[i]) < 1e-9) { if (Math.abs(o[i]) > h[i]) return null; continue; }
      let a = (-h[i]-o[i])/d[i], b = (h[i]-o[i])/d[i], sign = d[i] > 0 ? 0 : 1;
      if (a > b) { [a,b] = [b,a]; sign = 1-sign; }
      if (a > t0) { t0 = a; face = i*2+sign; }
      t1 = Math.min(t1,b);
      if (t0 > t1) return null;
    }
    return face < 0 ? null : { t:t0, face };
  }

  /** Largest share of a ray grid whose first hit within 1.5 m is the same wall or part face. */
  function surfaceShare(room,occluders,ox,oz,eyeH,fwdX,fwdZ,pitch,tW,tH,skip) {
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const counts = new Map();
    let total = 0;
    for (const gx of [-.9,-.6,-.3,0,.3,.6,.9]) for (const gy of [-.8,-.4,0,.4,.8]) {
      total++;
      const rx = -fwdZ*gx*tW, rz = fwdX*gx*tW;
      const dx = fwdX*cp+rx-fwdX*sp*gy*tH, dy = sp+cp*gy*tH, dz = fwdZ*cp+rz-fwdZ*sp*gy*tH;
      const len = Math.hypot(dx,dy,dz), ux = dx/len, uy = dy/len, uz = dz/len;
      let bestT = 1500, key = null;
      for (const {f,part} of occluders) {
        const hit = rayBox(f,ox,eyeH,oz,ux,uy,uz);
        if (hit && hit.t < bestT) { bestT = hit.t; key = `${part.id}:${hit.face}`; }
      }
      const horizontal = Math.hypot(ux,uz);
      if (horizontal > 1e-6) for (const [index] of room.footprint.entries()) {
        if (index === skip) continue;
        const e = edgeFor(room,index);
        const den = ux*e.dz-uz*e.dx;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((e.x-ox)*e.dz-(e.z-oz)*e.dx)/den, u = ((e.x-ox)*uz-(e.z-oz)*ux)/den;
        if (t <= 0 || t >= bestT || u < 0 || u > e.length) continue;
        const y = eyeH+uy*t;
        if (y < 0 || y > room.height) continue;
        if ((room.openings || []).some((o) => o.wall === index && o.kind !== 'window' && u > o.offset+30 && u < o.offset+o.width-30)) continue;
        bestT = t; key = `wall${index}`;
      }
      if (key) counts.set(key,(counts.get(key) || 0)+1);
    }
    return Math.max(0,...counts.values())/total;
  }

  function chooseCamera(room,aspect) {
    const poly = room.footprint;
    const [x1,z1,x2,z2] = bounds(poly);
    const area = polygonArea(poly);
    const small = area < 3e6;
    const eyeH = Math.min(small ? 1400 : EYE,room.height-250);
    const frames = (room.parts || []).map((part) => ({ part, f:partFrame(part) }));
    const occluders = frames.filter(({part}) => part.center[1]+part.size[1]/2 > 60 && !(part.type && /rug/.test(part.type)));
    const volume = ({part}) => part.size[0]*part.size[1]*part.size[2];
    // The room's subject (bed, sofa) counts most; a bulky wardrobe must not outweigh it.
    const solid = frames.filter(({part}) => !(part.type && NO_PART.test(part.type)) && Math.min(...part.size) > 150
      && inside(part.center[0],part.center[2],poly));
    // Full-height built-ins (wardrobes, tall units) are never aim targets; their fronts are rewarded separately.
    const tall = solid.filter(({part}) => part.size[1] >= 1900);
    for (const t of tall) {
      const probe = (sign) => [t.part.center[0]+sign*t.f.s*(t.f.hz+350),t.part.center[2]+sign*t.f.c*(t.f.hz+350)];
      const [a,b] = [probe(1),probe(-1)];
      const sign = clearance(a[0],a[1],room) >= clearance(b[0],b[1],room) ? 1 : -1;
      t.n = [sign*t.f.s,sign*t.f.c];
    }
    const mains = solid.filter((m) => !tall.includes(m)).sort((a,b) => volume(b)-volume(a)).slice(0,4);
    for (const m of mains) m.subject = !!m.part.type && /bed|sofa/.test(m.part.type);
    const weight = (m) => Math.cbrt(volume(m))*(m.subject ? 1.6 : 1);
    const floor = interiorPoint(room);
    const aims = [];
    if (mains.length) {
      const total = mains.reduce((sum,m) => sum+weight(m),0);
      const ax = mains.reduce((sum,m) => sum+weight(m)*m.part.center[0],0)/total;
      const az = mains.reduce((sum,m) => sum+weight(m)*m.part.center[2],0)/total;
      aims.push([ax,az]);
      aims.push([.5*ax+.5*floor[0],.5*az+.5*floor[1]]);
    }
    aims.push(floor);
    for (const t of tall) aims.push([.5*t.part.center[0]+.5*floor[0],.5*t.part.center[2]+.5*floor[1]]);

    const samples = [];
    const step = Math.max(250,Math.sqrt((x2-x1)*(z2-z1)/64));
    for (let x=x1+step/2;x<x2;x+=step) for (let z=z1+step/2;z<z2;z+=step) {
      if (clearance(x,z,room) < 100) continue;
      if (occluders.some(({f,part}) => part.center[1]-part.size[1]/2 < 100 && boxDistance(f,x,0,z) < 80)) continue;
      samples.push([x,z]);
    }
    if (!samples.length) samples.push(floor);

    const candidates = [];
    const nearWall = small ? 240 : 300;
    for (const [index,o] of (room.openings || []).entries()) {
      if (o.kind === 'window') continue;
      const e = edgeFor(room,o.wall);
      const hole = [e.x+e.dx*(o.offset+30),e.z+e.dz*(o.offset+30),e.x+e.dx*(o.offset+o.width-30),e.z+e.dz*(o.offset+o.width-30)];
      const outs = area < 9e6 ? [900,750,600,350,-300,-450,-700] : [600,350,-300,-450,-700];
      for (const out of outs) for (const side of [.5,.3,.7]) {
        const t = o.offset+o.width*side;
        candidates.push({x:e.x+e.dx*t+e.nx*-out,z:e.z+e.dz*t+e.nz*-out,bonus:out < 0 ? .06 : .02,door:o,outside:out > 0,hole});
      }
    }
    poly.forEach(([x,z],i) => {
      const [px,pz] = poly[(i+poly.length-1)%poly.length], [nx,nz] = poly[(i+1)%poly.length];
      const a = [px-x,pz-z], b = [nx-x,nz-z], la = Math.hypot(...a), lb = Math.hypot(...b);
      let bx = a[0]/la+b[0]/lb, bz = a[1]/la+b[1]/lb;
      const length = Math.hypot(bx,bz);
      if (length < .2) return;
      bx /= length; bz /= length;
      for (const inset of [350,550,800]) for (const flip of [1,-1]) candidates.push({x:x+bx*inset*flip,z:z+bz*inset*flip,bonus:.02});
    });
    poly.forEach(([x,z],i) => {
      const [nx,nz] = poly[(i+1)%poly.length], e = edgeFor(room,i);
      for (const t of [.25,.5,.75]) candidates.push({x:x+(nx-x)*t+e.nx*nearWall,z:z+(nz-z)*t+e.nz*nearWall,bonus:0});
    });

    const fovs = [55,65,75], pitches = [-3,-8];
    let best = null;
    for (const c of candidates) {
      const inRoom = inside(c.x,c.z,poly);
      if (c.outside ? inRoom : !inRoom) continue;
      if (inRoom && clearance(c.x,c.z,room) < (c.door ? 120 : nearWall-20)) continue;
      let blockedByPart = false, penalty = 0;
      for (const {f} of occluders) {
        const d = boxDistance(f,c.x,eyeH,c.z);
        if (d <= 0) { blockedByPart = true; break; }
        if (d < 500) penalty += .25*(1-d/500)+.1;
      }
      if (blockedByPart) continue;
      for (const aim of aims) {
        const dist = Math.hypot(aim[0]-c.x,aim[1]-c.z);
        if (dist < 400) continue;
        const yaw = Math.atan2(aim[0]-c.x,aim[1]-c.z);
        const fwdX = Math.sin(yaw), fwdZ = Math.cos(yaw);
        let ahead = 0;
        if (inRoom) for (const k of [-.5,-.25,0,.25,.5]) {
          const a = yaw+k;
          if (wallDistance(room,c.x,c.z,Math.sin(a),Math.cos(a)) < 1000) ahead++;
        }
        // Visibility per target, independent of lens: [bearing, down-angle, weight, kind].
        const seen = [];
        for (const [sx,sz] of samples) {
          if (segmentBlockedByWalls(room,c.x,c.z,sx,sz,c.outside ? c.door.wall : -1)) continue;
          if (occluders.some(({f}) => segmentHitsBox(f,c.x,eyeH,c.z,sx,0,sz))) continue;
          const d = Math.hypot(sx-c.x,sz-c.z);
          seen.push([Math.atan2(Math.sin(Math.atan2(sx-c.x,sz-c.z)-yaw),Math.cos(Math.atan2(sx-c.x,sz-c.z)-yaw)),Math.atan2(eyeH,d)]);
        }
        const partSeen = [];
        for (const m of mains) {
          const p = m.part, w = weight(m);
          for (const ty of [Math.min(p.center[1]+p.size[1]/2-40,p.center[1]+p.size[1]*.25),p.center[1]]) {
            const tx = p.center[0], tz = p.center[2];
            if (segmentBlockedByWalls(room,c.x,c.z,tx,tz,c.outside ? c.door.wall : -1)) continue;
            if (occluders.some((o) => o.part !== p && segmentHitsBox(o.f,c.x,eyeH,c.z,tx,ty,tz))) continue;
            const d = Math.hypot(tx-c.x,tz-c.z);
            partSeen.push({w,part:p,subject:m.subject,bearing:angleDiff(Math.atan2(tx-c.x,tz-c.z),yaw),down:Math.atan2(eyeH-ty,d)});
          }
        }
        const tallSeen = [];
        for (const t of tall) {
          const p = t.part, tx = p.center[0], tz = p.center[2];
          if (segmentBlockedByWalls(room,c.x,c.z,tx,tz,c.outside ? c.door.wall : -1)) continue;
          if (occluders.some((o) => o.part !== p && segmentHitsBox(o.f,c.x,eyeH,c.z,tx,1200,tz))) continue;
          const d = Math.hypot(c.x-tx,c.z-tz);
          if (d < 1) continue;
          tallSeen.push({front:((c.x-tx)*t.n[0]+(c.z-tz)*t.n[1])/d,bearing:angleDiff(Math.atan2(tx-c.x,tz-c.z),yaw),down:Math.atan2(eyeH-1200,d)});
        }
        for (const fov of fovs) for (const pitchDeg of pitches) {
          const vh = rad(fov)/2, hh = Math.atan(Math.tan(vh)*aspect), pitch = rad(pitchDeg);
          const inFrame = (bearing,down) => Math.abs(bearing) < hh*.96 && Math.abs(-down-pitch) < vh*.96;
          let floorSeen = 0;
          for (const [b,dn] of seen) if (inFrame(b,dn)) floorSeen++;
          let partScore = 0, partTotal = 0;
          for (const m of mains) partTotal += weight(m);
          const framed = new Set(); for (const s of partSeen) if (inFrame(s.bearing,s.down)) { partScore += s.w/2; framed.add(s.part); }
          const partsInFrame = framed.size;
          const floorFrac = floorSeen/samples.length;
          let score = (mains.length ? .35*floorFrac+.5*(partScore/partTotal)+.15*(partsInFrame/mains.length) : floorFrac)+c.bonus-penalty-.06*ahead-.2*(fov-55)/20*.4;
          // A bed or sofa room must show its subject.
          if (mains.some((m) => m.subject) && !partSeen.some((s) => s.subject && inFrame(s.bearing,s.down))) score -= .3;
          // A built-in's front seen at an angle is good; standing beside it, side-on, is not.
          for (const s of tallSeen) if (inFrame(s.bearing,s.down)) score += s.front > .25 ? .05+.1*Math.min(1,(s.front-.25)/.35) : s.front < .15 ? -.15 : 0;
          if (tall.length && !tallSeen.some((s) => s.front > .25 && inFrame(s.bearing,s.down))) score -= .12;
          if (best && score <= best.score) continue; // the penalties below can only lower it
          // Penalise one part filling more than 30% of the frame.
          const tH = Math.tan(vh), tW = Math.tan(hh);
          const cp = Math.cos(pitch), sp = Math.sin(pitch);
          const fx = fwdX*cp, fy = sp, fz = fwdZ*cp, rx = -fwdZ, rz = fwdX;
          // Any single surface (wall or part face) covering over 20% of the frame within 1.5 m is a strong fault.
          const share = surfaceShare(room,occluders,c.x,c.z,eyeH,fwdX,fwdZ,pitch,tW,tH,c.outside ? c.door.wall : -1);
          if (share > .2) score -= Math.min(.9,(share-.2)*3);
          if (best && score <= best.score) continue;
          for (const {f,part} of occluders) {
            if (part.center[1]-part.size[1]/2 > 100 && part.size[1] < 700) continue;
            let lo = [Infinity,Infinity], hi = [-Infinity,-Infinity], close = false;
            for (const sx of [-1,1]) for (const sy of [-1,1]) for (const sz of [-1,1]) {
              const lx = sx*f.hx, lz = sz*f.hz;
              const dx = f.cx+lx*f.c+lz*f.s-c.x, dy = f.cy+sy*f.hy-eyeH, dz = f.cz-lx*f.s+lz*f.c-c.z;
              const fw = dx*fx+dy*fy+dz*fz;
              if (fw < 150) { close = true; continue; }
              const px = (dx*rx+dz*rz)/(fw*tW);
              const up = (dy*cp-(dx*fwdX+dz*fwdZ)*sp)/(fw*tH);
              lo = [Math.min(lo[0],px),Math.min(lo[1],up)]; hi = [Math.max(hi[0],px),Math.max(hi[1],up)];
            }
            if (close) { if (boxDistance(f,c.x,eyeH,c.z) < 700) score -= .3; continue; }
            const w = Math.max(0,Math.min(1,hi[0])-Math.max(-1,lo[0])), h = Math.max(0,Math.min(1,hi[1])-Math.max(-1,lo[1]));
            const frac = w*h/4;
            if (frac > .3) score -= Math.min(.6,.05+(frac-.3)*2.2);
          }
          if (!best || score > best.score) best = {x:c.x,z:c.z,yaw,pitch,fov,score,door:c.outside ? c.door : null,outside:!!c.outside};
        }
      }
    }
    if (!best) {
      const [cx,cz] = interiorPoint(room,true);
      best = {x:cx,z:cz,yaw:Math.atan2(floor[0]-cx,floor[1]-cz),pitch:rad(-5),fov:75,score:0,door:null,outside:false};
    }
    best.height = eyeH;
    return best;
  }

  function resetPose() {
    const room = state.room;
    const [floorX,floorZ] = interiorPoint(room);
    const aspect = render.camera ? render.camera.aspect : 1.7;
    const small = polygonArea(room.footprint) < 4e6;
    if (room.view?.eye) {
      // Author-chosen opening view: eye and target in plan millimetres, optional vertical FOV in degrees.
      const [ex,ez] = room.view.eye, [tx,tz] = room.view.target || [floorX,floorZ];
      const height = Math.min(EYE,room.height-250);
      const dist = Math.max(1500,Math.hypot(tx-ex,tz-ez));
      Object.assign(pose,{x:ex,z:ez,height,yaw:Math.atan2(tx-ex,tz-ez),pitch:-Math.atan2(height-1000,dist)*.8,
        fov:clamp(room.view.fov ?? (small ? 100 : 80),28,108)});
      showDoorLeaf(null);
    } else {
      const key = `${room.id}|${aspect.toFixed(1)}`;
      let best = poseCache.get(key);
      if (!best) poseCache.set(key,best = chooseCamera(room,aspect));
      Object.assign(pose,{x:best.x,z:best.z,height:best.height,yaw:best.yaw,pitch:best.pitch,fov:best.fov});
      showDoorLeaf(best.door);
    }
    if (render.scene) addPerson(room);
    redraw();
  }

  /** Standing outside a doorway, its wall and door leaf are hidden so they do not cover the view into the room. */
  function showDoorLeaf(hidden) {
    if (render.renderer) render.renderer.shadowMap.needsUpdate = true;
    for (const leaf of render.leaves) leaf.pivot.visible = leaf.opening !== hidden;
    // The camera stands outside that wall, so the wall is cut away like a photographer in the doorway.
    render.scene?.traverse((node) => { if (node.userData.edge !== undefined) node.visible = !hidden || node.userData.edge !== hidden.wall; });
  }

  function polygonArea(points) {
    let a = 0;
    points.forEach(([x,z],i) => { const [nx,nz] = points[(i+1)%points.length]; a += x*nz-nx*z; });
    return Math.abs(a)/2;
  }

  function resize() {
    if (state.view === 'plan') { drawPlan(); return; }
    const {width,height} = ui.viewport.getBoundingClientRect();
    if (!width || !height) return;
    // Cap the display buffer independently of PNG capture. Never resize on pointer-up.
    const ratio = Math.min(window.devicePixelRatio || 1, 1.25, Math.sqrt(1250000 / (width * height)));
    const renderer = render.renderer;
    const size = renderer.getSize(new T.Vector2());
    if (size.x !== width || size.y !== height || renderer.getPixelRatio() !== ratio)
      renderer.setDrawingBufferSize(width, height, ratio);
    render.camera.aspect = width/height;
    redraw();
  }

  function drawPins() {
    const {camera, projected, direction, ray} = render;
    for (const pin of render.pins) {
      projected.copy(pin.position).project(camera);
      let visible = projected.z > -1 && projected.z < 1 && Math.abs(projected.x) < .96 && Math.abs(projected.y) < .94;
      if (visible) {
        direction.subVectors(pin.position,camera.position);
        ray.far = direction.length() - .022;
        ray.set(camera.position,direction.normalize());
        visible = !ray.intersectObjects(render.meshes,false).some((h) => h.object.visible);
      }
      pin.node.hidden = !visible;
      if (visible) {
        pin.node.style.left = `${(projected.x+1)*50}%`;
        pin.node.style.top = `${(1-projected.y)*50}%`;
      }
    }
  }

  function redraw() {
    if (state.view !== 'room' || render.frame || !render.scene) return;
    render.frame = requestAnimationFrame(() => {
      render.frame = 0;
      if (state.view === 'room') paint();
    });
  }

  function paint() {
    const {camera,renderer,scene} = render;
    camera.position.set(mm(pose.x),mm(pose.height),mm(pose.z));
    camera.fov = pose.fov;
    const horizontal = Math.cos(pose.pitch);
    camera.lookAt(camera.position.x+Math.sin(pose.yaw)*horizontal,
      camera.position.y+Math.sin(pose.pitch),camera.position.z+Math.cos(pose.yaw)*horizontal);
    camera.updateProjectionMatrix();
    try {
      renderer.render(scene,camera);
      if (state.numbers) drawPins();
      return true;
    } catch (error) {
      console.error(error);
      fail3D();
      return false;
    }
  }

  // Render and read the canvas in the same task so the PNG is never blank. Number pins are DOM overlays and are not included.
  // Largest frame an image-editing model accepts (gpt-image-2: long edge <= 3840, sides multiple of 16,
  // <= 8,294,400 px), at the on-screen aspect, so the photoreal pass starts from full resolution.
  const CAPTURE = {maxEdge: 3840, maxPixels: 8294400, step: 16};

  function captureSize(aspect, limit) {
    const floorStep = (v) => Math.max(CAPTURE.step, Math.floor(v/CAPTURE.step)*CAPTURE.step);
    const edge = Math.min(CAPTURE.maxEdge, limit);
    let w = Math.min(edge, Math.sqrt(CAPTURE.maxPixels*aspect));
    let h = w/aspect;
    if (h > edge) { h = edge; w = h*aspect; }
    return {w: floorStep(w), h: floorStep(h)};
  }

  function captureView() {
    if (state.view !== 'room' || !render.scene) return null;
    const {renderer,camera} = render;
    const canvas = renderer.domElement;
    const old = renderer.getSize(new THREE.Vector2());
    const oldRatio = renderer.getPixelRatio();
    const {w,h} = captureSize(old.x/old.y, renderer.capabilities.maxTextureSize || CAPTURE.maxEdge);
    const aspect = camera.aspect;
    try {
      renderer.setDrawingBufferSize(w,h,1);
      camera.aspect = w/h;
      return paint() ? {data:canvas.toDataURL('image/png'),w,h} : null;
    } finally {
      renderer.setDrawingBufferSize(old.x,old.y,oldRatio);
      camera.aspect = aspect;
      if (!renderer.getContext().isContextLost()) paint();
    }
  }

  // Companion server (scripts/photoreal_server.mjs) injects a per-run token into the page it serves.
  const companion = globalThis.__INTERIOR_PHOTOREAL__;
  const hasCompanion = !!(companion && typeof companion.token === 'string' && /^https?:$/.test(location.protocol));

  function saveView() {
    const shot = captureView();
    if (!shot) return;
    if (hasCompanion) return photoreal(shot);
    download(shot.data);
    note(s.saveNote);
  }

  function note(text) { ui.status.textContent = text; }

  /** Finishes and lights of the current room, as the companion's edit prompt needs them. */
  function roomContext() {
    const room = state.room;
    const found = new Map();
    const add = (id,surface) => {
      const m = project.materials[id];
      if (!m) return;
      const entry = found.get(id) || {label:m.label,product:m.product || m.label,color:m.color,surfaces:[]};
      if (!entry.surfaces.includes(surface)) entry.surfaces.push(surface);
      found.set(id,entry);
    };
    add(materialFor({id:room.regions.floor,material:room.floor}),s.floor);
    add(materialFor({id:room.regions.ceiling,material:room.ceiling}),s.ceiling);
    room.regions.walls.forEach((id,i) => add(materialFor({id,material:room.wallMaterials?.[i] ?? room.walls}),s.wall));
    for (const part of room.parts || []) add(materialFor(part),part.label);
    const finishes = [...found.values()].map((f) => ({label:`${f.label} (${f.surfaces.join(', ')})`,product:f.product,color:f.color}));
    const lamps = room.lights || [];
    const lights = state.lights && lamps.length ? {count:lamps.length,kelvin:state.kelvin || lamps[0].kelvin} : null;
    return {finishes,lights};
  }

  let panel = null;
  function ensurePanel() {
    if (panel) return panel;
    panel = document.createElement('section');
    panel.className = 'photoreal';
    panel.setAttribute('aria-live','polite');
    ui.status.after(panel);
    return panel;
  }

  async function photoreal(shot) {
    const box = ensurePanel();
    box.hidden = false;
    box.textContent = '';
    const line = document.createElement('p');
    line.className = 'photoreal-line';
    box.append(line);
    ui['save-button'].disabled = true;
    const headers = {'x-photoreal-token':companion.token,'x-photoreal-context':encodeURIComponent(JSON.stringify(roomContext()))};
    try {
      line.textContent = s.sending;
      const blob = await (await fetch(shot.data)).blob();
      const res = await fetch('/photoreal',{method:'POST',headers:{...headers,'content-type':'image/png'},body:blob});
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
      let job = await res.json();
      const started = Date.now();
      while (job.status === 'queued' || job.status === 'running') {
        const elapsed = Math.round((Date.now()-started)/1000);
        line.textContent = job.status === 'queued' ? `${s.queued} (${job.queuedAhead})` : `${s.working} ${elapsed}s`;
        await new Promise((r) => setTimeout(r,2000));
        const poll = await fetch(`/photoreal-job/${job.id}`,{headers:{'x-photoreal-token':companion.token}});
        if (!poll.ok) throw new Error(`HTTP ${poll.status}`);
        job = await poll.json();
      }
      if (job.status !== 'done') throw new Error(job.error || s.failed);
      line.textContent = `${s.done} ${job.seconds}s${job.warning ? ` (${job.warning})` : ''}`;
      showResult(box,job);
    } catch (error) {
      line.textContent = `${s.failed}: ${error.message}`;
      const keep = document.createElement('button');
      keep.type = 'button';
      keep.textContent = s.saveOnly;
      keep.addEventListener('click',() => { download(shot.data); note(s.saveNote); });
      box.append(keep);
    } finally {
      ui['save-button'].disabled = false;
    }
  }

  function showResult(box,job) {
    const grid = document.createElement('div');
    grid.className = 'photoreal-grid';
    for (const [url,caption] of [[job.captureUrl,s.capture],[job.resultUrl,s.aiEdited]]) {
      const figure = document.createElement('figure');
      const img = document.createElement('img');
      img.src = url;
      img.alt = caption;
      const cap = document.createElement('figcaption');
      cap.textContent = caption;
      figure.append(img,cap);
      grid.append(figure);
    }
    const link = document.createElement('a');
    link.href = job.resultUrl;
    link.download = job.resultUrl.split('/').pop();
    link.textContent = s.downloadResult;
    box.append(grid,link);
  }

  function download(data) {
    const link = document.createElement('a');
    const now = new Date();
    const pad = (n) => String(n).padStart(2,'0');
    const stamp = `${now.getFullYear()}${pad(now.getMonth()+1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
    const slug = (text) => text.trim().replace(/[^\p{L}\p{N}]+/gu,'-').replace(/^-+|-+$/g,'') || 'view';
    link.download = `${slug(project.title)}-${slug(state.room.label)}-${stamp}.png`;
    link.href = data;
    document.body.append(link);
    link.click();
    link.remove();
  }

  function rotate(dx,dy) {
    pose.yaw += dx*.006;
    pose.pitch = clamp(pose.pitch+dy*.006,-1.48,1.48);
  }

  function zoom(delta) {
    pose.fov = clamp(pose.fov*Math.exp(delta*.0014),28,108);
  }

  function pan(dx,dz) {
    const scale = 5.5;
    const x = (Math.cos(pose.yaw)*dx + Math.sin(pose.yaw)*dz)*scale;
    const z = (-Math.sin(pose.yaw)*dx + Math.cos(pose.yaw)*dz)*scale;
    const minClear = Math.min(155,clearance(pose.x,pose.z,state.room,true));
    const count = Math.max(1,Math.ceil(Math.hypot(x,z)/80));
    for (let i=0;i<count;i++) {
      const nextX = pose.x+x/count, nextZ = pose.z+z/count;
      if (clearance(nextX,nextZ,state.room,true) < minClear) break;
      pose.x = nextX;
      pose.z = nextZ;
    }
  }

  function clickSurface(event,canvas) {
    const rect = canvas.getBoundingClientRect();
    const point = new T.Vector2(2*(event.clientX-rect.left)/rect.width-1,1-2*(event.clientY-rect.top)/rect.height);
    render.ray.far = Infinity;
    render.ray.setFromCamera(point,render.camera);
    const hit = render.ray.intersectObjects(render.meshes,false).find((h) => h.object.visible);
    if (hit) selectRegion(hit.object.userData.region);
  }

  function connectCamera(canvas) {
    const pointers = new Map();
    const span = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
    canvas.addEventListener('pointerdown',(event) => {
      if (event.button !== 0 || pointers.size >= 2 || (pointers.size && event.pointerType !== 'touch')) return;
      canvas.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId,{x:event.clientX,y:event.clientY,total:0});
      if (pointers.size === 2) for (const pointer of pointers.values()) pointer.total = Infinity;
    });
    canvas.addEventListener('pointermove',(event) => {
      const previous = pointers.get(event.pointerId);
      if (!previous) return;
      const next = {x:event.clientX,y:event.clientY,total:previous.total};
      const dx = next.x-previous.x, dy = next.y-previous.y;
      next.total += Math.hypot(dx,dy);
      pointers.set(event.pointerId,next);
      if (next.total < 3) return;
      if (pointers.size === 2) {
        const other = [...pointers.values()].find((pointer) => pointer !== next);
        const ratio = Math.max(4,span(previous,other))/Math.max(4,span(next,other));
        zoom(Math.log(ratio)/.0014);
        pan(dx/2,dy/2);
      } else if (event.shiftKey) pan(dx,dy);
      else rotate(dx,dy);
      redraw();
    });
    canvas.addEventListener('pointerup',(event) => {
      if (pointers.get(event.pointerId)?.total < 3) clickSurface(event,canvas);
      pointers.delete(event.pointerId);
    });
    canvas.addEventListener('lostpointercapture',(event) => pointers.delete(event.pointerId));
    canvas.addEventListener('wheel',(event) => {
      event.preventDefault();
      zoom(event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1));
      redraw();
    },{passive:false});
    canvas.addEventListener('keydown',(event) => {
      const arrows = {ArrowLeft:[-18,0],ArrowRight:[18,0],ArrowUp:[0,-18],ArrowDown:[0,18]};
      if (arrows[event.key]) {
        const [dx,dy] = arrows[event.key];
        if (event.shiftKey) pan(-dx,-dy);
        else rotate(-dx,-dy);
      } else if (event.key === '+' || event.key === '=') zoom(-105);
      else if (event.key === '-') zoom(105);
      else return;
      event.preventDefault();
      redraw();
    });
  }

  document.documentElement.lang = project.language === 'ko' ? 'ko' : 'en';
  document.title = project.title;
  ui['project-title'].textContent = project.title;
  ui.views.setAttribute('aria-label',s.views);
  ui.plan.setAttribute('aria-label',s.plan);
  for (const [id,key] of Object.entries({ 'plan-button':'plan','room-button':'room','numbers-button':'number','reset-button':'reset','save-button':'save',
    'room-label':'roomLabel','finish-label':'finish','alternatives-label':'options','lighting-label':'lighting','lights-button':'lights','display-label':'display','doors-button':'doors' })) {
    ui[id].textContent = s[key];
  }
  ui['room-select'].append(...project.rooms.map((room) => option(room.id,room.label)));
  const temperatures = [...new Set([2700,3000,3500,4000,5000,6500,...project.rooms.flatMap((room) => (room.lights || []).map((light) => light.kelvin))])].sort((a,b) => a-b);
  ui.temperature.setAttribute('aria-label',s.temperature);
  ui.temperature.append(option(0,s.designed),...temperatures.map((value)=>option(value,`${value} K`)));
  ui['room-select'].addEventListener('change',(event)=>changeRoom(roomById.get(event.target.value)));
  ui['region-select'].addEventListener('change',(event)=>selectRegion(event.target.value === '' ? null : Number(event.target.value)));
  ui['plan-button'].addEventListener('click',enterPlan);
  ui['room-button'].addEventListener('click',()=> { if (state.view !== 'room') enterRoom(); });
  ui['reset-button'].addEventListener('click',resetPose);
  ui['save-button'].addEventListener('click',saveView);
  ui['numbers-button'].addEventListener('click',() => {
    state.numbers = !state.numbers;
    selectRegion(state.selected,true);
    syncUI();
    if (state.view === 'plan') drawPlan();
    else redraw();
  });
  ui['lights-button'].addEventListener('click',() => { state.lights = !state.lights; updateLights(); });
  ui['doors-button'].addEventListener('click',() => { state.doors = !state.doors; updateDoors(); syncUI(); redraw(); });
  ui['person-button'].addEventListener('click',() => {
    const next = state.person ? PERSON_POSES.indexOf(state.person)+1 : 0;
    state.person = PERSON_POSES[next] ?? null;
    if (render.scene) addPerson(state.room);
    syncUI();
    redraw();
  });
  ui.temperature.addEventListener('change',(event) => { state.kelvin = Number(event.target.value); updateLights(); });
  if (typeof ResizeObserver === 'function') new ResizeObserver(resize).observe(ui.viewport);
  else window.addEventListener('resize',resize);
  selectRegion(null,true);
  enterPlan();
})();
