(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const ui = Object.fromEntries([
    'project-title', 'views', 'plan-button', 'room-button', 'stage-title', 'numbers-button', 'reset-button',
    'viewport', 'plan', 'labels', 'status', 'room-label', 'room-select', 'dimension-basis', 'room-dimensions',
    'finish-label', 'region-select', 'finish', 'swatch', 'finish-name', 'finish-product', 'part-dimensions',
    'alternatives-label', 'alternatives', 'lighting', 'lighting-label', 'lights-button', 'temperature',
  ].map((id) => [id, $(id)]));
  const project = JSON.parse($('interior-data').textContent);
  const labels = {
    en: {
      views: 'View', plan: 'Floor plan', room: 'Room view', roomLabel: 'Room', finish: 'Finish',
      number: 'Numbers', reset: 'Reset view', floor: 'Floor', wall: 'Wall', ceiling: 'Ceiling',
      pick: 'Choose a surface or part', measured: 'Dimensions measured on site', planBasis: 'Dimensions from plan',
      estimate: 'Estimated dimensions', spans: 'Max. spans (X × Z)', ceilingHeight: 'Ceiling height', partSize: 'W × H × D', options: 'Preview a finish', original: 'Original',
      lighting: 'Recessed lighting', lights: 'Lights', temperature: 'Color temperature', designed: 'As specified',
      planHint: 'Select a room on the plan, then open Room view.',
      roomHint: 'Drag to look around. Shift-drag to move. Scroll to zoom. Use two fingers to move or zoom on touchscreens. Arrow keys and +/− also work.',
      fallback: '3D rendering is unavailable. The floor plan and finish controls still work.',
    },
    ko: {
      views: '보기', plan: '평면도', room: '실내 보기', roomLabel: '공간', finish: '마감재',
      number: '번호', reset: '시점 초기화', floor: '바닥', wall: '벽', ceiling: '천장',
      pick: '면 또는 부재 선택', measured: '현장 실측 치수', planBasis: '도면 기준 치수',
      estimate: '추정 치수', spans: '최대 폭 (X × Z)', ceilingHeight: '천장 높이', partSize: '너비 × 높이 × 깊이', options: '마감재 미리보기', original: '기본 마감재',
      lighting: '매입 조명', lights: '조명', temperature: '색온도', designed: '설계값',
      planHint: '평면도에서 공간을 선택한 뒤 실내 보기를 여세요.',
      roomHint: '드래그로 둘러보고 Shift와 드래그로 이동합니다. 스크롤로 배율을 조절합니다. 터치 화면에서는 두 손가락으로 이동하거나 배율을 조절할 수 있습니다. 방향키와 +/− 키도 사용할 수 있습니다.',
      fallback: '3D를 표시할 수 없습니다. 평면도와 마감재는 계속 확인할 수 있습니다.',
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
    lights: true, kelvin: 0, previews: new Map() };
  const render = { renderer: null, scene: null, camera: null, meshes: [], pins: [], lamps: [], materials: new Map(), frame: 0 };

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

  function edgeFor(room, index) {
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
    return state.numbers ? `${region.id} · ${region.label}` : region.label;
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
          const finish = threeMaterial(choice);
          for (const mesh of render.meshes) if (mesh.userData.region === region.id) mesh.material = finish;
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
    ui['stage-title'].textContent = inRoom ? state.room.label : s.plan;
    ui['room-select'].value = state.room.id;
    ui['dimension-basis'].textContent = s[state.room.dimensionBasis === 'plan' ? 'planBasis' : state.room.dimensionBasis];
    const [x1,z1,x2,z2] = bounds(state.room.footprint);
    ui['room-dimensions'].replaceChildren(`${s.spans} · ${measure(x2-x1,z2-z1)}`,document.createElement('br'),
      `${s.ceilingHeight} · ${measure(state.room.height)}`);
    ui.status.textContent = state.failed ? s.fallback : (inRoom ? s.roomHint : s.planHint);
    ui.lighting.hidden = !inRoom || !state.room.lights?.length;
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
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = .065;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFShadowMap;
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    const canvas = renderer.domElement;
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', s.room);
    canvas.addEventListener('webglcontextlost', (event) => { event.preventDefault(); fail3D(); });
    canvas.addEventListener('webglcontextrestored', () => { state.failed = false; syncUI(); });
    ui.viewport.insertBefore(canvas,ui.labels);
    render.renderer = renderer;
    render.camera = new T.PerspectiveCamera(70,1,.025,100);
    Object.assign(render, { ray: new T.Raycaster(), direction: new T.Vector3(), projected: new T.Vector3() });
    connectCamera(canvas);
  }

  function threeMaterial(id) {
    if (render.materials.has(id)) return render.materials.get(id);
    const input = project.materials[id];
    const material = new T.MeshStandardMaterial({ color:input.color, roughness:input.roughness ?? .83, side:T.DoubleSide });
    if (input.texture) {
      material.map = new T.TextureLoader().load(input.texture,redraw);
      material.map.colorSpace = T.SRGBColorSpace;
      material.map.wrapS = material.map.wrapT = T.RepeatWrapping;
      material.map.repeat.setScalar(1000/(input.tileMm || 600));
      material.map.anisotropy = Math.min(8,render.renderer.capabilities.getMaxAnisotropy());
      material.color.set(0xffffff);
    }
    render.materials.set(id,material);
    return material;
  }

  function mesh(geometry, material, id) {
    const node = new T.Mesh(geometry,material);
    node.userData.region = id;
    node.receiveShadow = true;
    node.castShadow = true;
    render.scene.add(node);
    if (id !== undefined) render.meshes.push(node);
    return node;
  }

  function box([x,y,z],[w,h,d],angle,material,id) {
    const geometry = new T.BoxGeometry(mm(w),mm(h),mm(d));
    const uv = geometry.attributes.uv;
    const scales = [[d,h],[d,h],[w,d],[w,d],[w,h],[w,h]];
    for (let i=0;i<uv.count;i++) {
      const [u,v] = scales[Math.floor(i/4)];
      uv.setXY(i,uv.getX(i)*mm(u),uv.getY(i)*mm(v));
    }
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
        if (opening.kind !== 'window') continue;
        const windowGlass = new T.MeshStandardMaterial({ color:0xb4d8e5, transparent:true, opacity:.22,
          side:T.DoubleSide, depthWrite:false, roughness:.2 });
        const t = opening.offset+opening.width/2;
        const glass = box([x+dx*t,opening.sill+opening.height/2,z+dz*t],[opening.width,opening.height,8],angle,windowGlass);
        glass.castShadow = false;
      }
    }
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

  function addLights(room) {
    render.ambient = new T.HemisphereLight(0xf6f8f5,0xa29a88,room.lights?.length ? 16 : 21);
    render.scene.add(render.ambient);
    for (const [index,lamp] of (room.lights || []).entries()) {
      const height = lamp.mountHeight ?? room.height;
      const x = mm(lamp.x), y = mm(height), z = mm(lamp.z);
      const color = kelvinColor(lamp.kelvin);
      const fixture = new T.MeshStandardMaterial({color:0xf5f4e9,roughness:.72,emissive:color,emissiveIntensity:.4});
      const disk = mesh(new T.CylinderGeometry(.044,.044,.008,24),fixture);
      disk.position.set(x,y-.005,z);
      disk.castShadow = false;
      const angle = rad(46);
      const intensity = lamp.lumens / (2 * Math.PI * (1 - Math.cos(angle)));
      const light = new T.SpotLight(color,intensity,0,angle,.6,2);
      light.position.set(x,y-.012,z);
      light.target.position.set(x,0,z);
      light.castShadow = index < 6;
      light.shadow.mapSize.set(512,512);
      light.shadow.camera.near = .08;
      light.shadow.camera.far = Math.max(4,y*2);
      light.shadow.normalBias = .014;
      render.scene.add(light,light.target);
      render.lamps.push({ lamp, light, fixture, intensity });
    }
    updateLights();
  }

  function updateLights() {
    for (const {lamp,light,fixture,intensity} of render.lamps) {
      const color = kelvinColor(state.kelvin || lamp.kelvin);
      light.color.copy(color);
      light.intensity = state.lights ? intensity : 0;
      fixture.emissive.copy(color);
      fixture.emissiveIntensity = state.lights ? 35 : 0;
    }
    if (render.lamps.length) render.ambient.intensity = state.lights ? 16 : 5;
    syncUI();
    redraw();
  }

  function buildRoom(room) {
    if (render.scene) render.scene.traverse((node) => {
      node.geometry?.dispose();
      node.shadow?.dispose();
      if (node.material && node.userData.region === undefined) node.material.dispose();
    });
    render.scene = new T.Scene();
    render.scene.background = new T.Color(0xb9c9cb);
    render.pins = [];
    render.meshes = [];
    render.lamps = [];
    ui.labels.replaceChildren();
    flatSurface(room,0,room.regions.floor);
    flatSurface(room,room.height,room.regions.ceiling);
    const [cx,cz] = interiorPoint(room);
    addPin(room.regions.floor,cx,8,cz);
    addPin(room.regions.ceiling,cx,room.height-8,cz);
    addWalls(room);
    for (const part of room.parts || []) {
      const [x,y,z] = part.center;
      box(part.center,part.size,rad(part.rotation || 0),threeMaterial(materialFor(part)),part.id);
      addPin(part.id,x,y+part.size[1]/2+10,z);
    }
    addLights(room);
    resetPose();
  }

  function enterRoom() {
    if (state.failed) return;
    try {
      initRenderer();
      state.view = 'room';
      buildRoom(state.room);
      syncUI();
      resize();
    } catch (error) {
      console.error(error);
      fail3D();
    }
  }

  const pose = { x:0, z:0, height:0, yaw:0, pitch:0, fov:70 };

  function resetPose() {
    const room = state.room;
    const [cx,cz] = interiorPoint(room,true);
    const [floorX,floorZ] = interiorPoint(room);
    const features = (room.parts || []).filter((part) => inside(part.center[0],part.center[2],room.footprint));
    let targetX = floorX, targetZ = floorZ;
    if (features.length) {
      const [sumX,sumZ] = features.reduce(([x,z],part) => [x+part.center[0],z+part.center[2]],[0,0]);
      const proposedX = .65*floorX+.35*sumX/features.length;
      const proposedZ = .65*floorZ+.35*sumZ/features.length;
      if (inside(proposedX,proposedZ,room.footprint)) { targetX = proposedX; targetZ = proposedZ; }
    }
    const [x1,z1,x2,z2] = bounds(room.footprint);
    const span = Math.hypot(x2-x1,z2-z1);
    let best = {x:cx,z:cz,score:0};
    for (let i=0;i<20;i++) for (let j=0;j<20;j++) {
      const x = x1+(x2-x1)*(i+.5)/20, z = z1+(z2-z1)*(j+.5)/20;
      const dist = Math.hypot(x-targetX,z-targetZ);
      if (dist < 200 || clearance(x,z,room,true) < 260) continue;
      if ([.2,.4,.6,.8].some((f) => clearance(x+(targetX-x)*f,z+(targetZ-z)*f,room) < 70)) continue;
      const score = dist/span+.07*(z-z1)/(z2-z1)+.03*(x-x1)/(x2-x1);
      if (score > best.score) best = {x,z,score};
    }
    const toTarget = Math.hypot(targetX-best.x,targetZ-best.z);
    const yaw = toTarget > 100 ? Math.atan2(targetX-best.x,targetZ-best.z) : Math.PI;
    Object.assign(pose,{x:best.x,z:best.z,height:Math.min(1580,room.height*.64),yaw,pitch:-.14,fov:72});
    redraw();
  }

  function resize() {
    if (state.view === 'plan') { drawPlan(); return; }
    const {width,height} = ui.viewport.getBoundingClientRect();
    if (!width || !height) return;
    render.renderer.setSize(width,height,false);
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
        visible = !ray.intersectObjects(render.meshes,false).length;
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
      if (state.view !== 'room') return;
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
      } catch (error) {
        console.error(error);
        fail3D();
      }
    });
  }

  function rotate(dx,dy) {
    pose.yaw += dx*.006;
    pose.pitch = clamp(pose.pitch+dy*.006,-1.48,1.48);
  }

  function zoom(delta) {
    pose.fov = clamp(pose.fov*Math.exp(delta*.0014),28,98);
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
    const hit = render.ray.intersectObjects(render.meshes,false)[0];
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
  for (const [id,key] of Object.entries({ 'plan-button':'plan','room-button':'room','numbers-button':'number','reset-button':'reset',
    'room-label':'roomLabel','finish-label':'finish','alternatives-label':'options','lighting-label':'lighting','lights-button':'lights' })) {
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
  ui['numbers-button'].addEventListener('click',() => {
    state.numbers = !state.numbers;
    selectRegion(state.selected,true);
    syncUI();
    if (state.view === 'plan') drawPlan();
    else redraw();
  });
  ui['lights-button'].addEventListener('click',() => { state.lights = !state.lights; updateLights(); });
  ui.temperature.addEventListener('change',(event) => { state.kelvin = Number(event.target.value); updateLights(); });
  if (typeof ResizeObserver === 'function') new ResizeObserver(resize).observe(ui.viewport);
  else window.addEventListener('resize',resize);
  selectRegion(null,true);
  enterPlan();
})();
