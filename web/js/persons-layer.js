function formatPersonEvent(value) {
  if (typeof value !== 'string') return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2}:\d{2})(?:\.\d+)?(Z|[+-]\d{2}:\d{2})?$/.exec(value.trim());
  if (!match) return '';
  const [, year, month, day, time, zone] = match;
  const stamp = year + '-' + month + '-' + day + 'T' + time;
  const date = new Date(stamp + 'Z');
  if (!Number.isFinite(date.getTime()) || !date.toISOString().startsWith(stamp)) return '';
  return day + '.' + month + '.' + year + ' ' + time + (zone ? ' ' + zone : '');
}

function currentWorkers(records, midnight = new Date().setHours(0,0,0,0)) {
  return records.filter(record => {
    const value = record?.date_event;
    // За відсутності коректної дати немає підстав вважати подію вчорашньою.
    return !formatPersonEvent(value) || Date.parse(value.trim()) >= midnight;
  });
}

// Працівники прив’язані до місця в проході, а не до висоти полиці.
function createPersonLayer({ THREE, getScene, resolvePlace, aisleCenter, crossZ, focus, redraw, onDayChange, onContext }) {
  const roles = {
    forklift: { title: 'Карщик', color: '#ff9861' },
    loader: { title: 'Вантажник', color: '#47e4b5' },
    other: { title: 'Комірник', color: '#bc95ff' }
  };
  const visible = document.getElementById('showPersons');
  const list = document.getElementById('personList');
  // Card heights change with task text, event labels and the collapsed panel.
  const cardSizes = new ResizeObserver(() => {
    if (list.childElementCount <= 3) return;
    const first = list.children[0].getBoundingClientRect();
    const third = list.children[2].getBoundingClientRect();
    if (third.height) list.style.maxHeight = Math.ceil(third.bottom - first.top) + 'px';
  });
  const templates = new Map();
  let people = [], group;

  const animate = document.getElementById('animatePersons');
  let pendingFrame = 0;

  function identity(record) {
    const id = String(record.id ?? '').trim();
    const name = String(record.name ?? '').trim().toLowerCase();
    return id ? 'id:' + id : name ? record.type + ':' + name : null;
  }

  function standingX(cell, type) {
    const offset = type === 'forklift' ? .38 : -.52;
    return cell.isScale ? cell.pos.x : aisleCenter(cell.aisle) + (cell.side === '1' ? -offset : offset);
  }

  // Only incoming reports advance the event pair. Filters and animation frames do not.
  let events = new Map();
  function recordEvents(records) {
    const next = new Map();
    for (const record of records) {
      if (!record || !Object.hasOwn(roles, record.type)) continue;
      const key = identity(record);
      if (!key) continue;
      if (next.has(key)) {
        next.set(key, null);
        continue;
      }
      const cell = resolvePlace(record.place);
      if (!cell) {
        next.set(key, null);
        continue;
      }
      const time = formatPersonEvent(record.date_event);
      const stamp = time ? Date.parse(record.date_event) : null;
      const last = events.get(key);
      const prev = last?.current;
      const current = {cell, time, stamp, x:standingX(cell, record.type), z:cell.pos.z, lane:cell.aisle};
      if (prev && prev.cell.code === cell.code && prev.stamp === stamp) {
        next.set(key, last);
      } else {
        const ordered = prev && (prev.stamp == null || stamp == null || prev.stamp <= stamp);
        next.set(key, {previous:ordered ? prev : null, current});
      }
    }
    events = next;
  }

  function lastTrip(person) {
    const pair = events.get(person.key);
    if (!pair?.previous || pair.current.cell.code !== person.cell.code) return null;
    const {previous, current} = pair;
    const route = planRoute(previous, {
      type:person.type, cell:current.cell, targetX:current.x, targetZ:current.z
    }, 0);
    return {previous, current, route};
  }

  function palletTrip(previous, current) {
    const cell = current.cell;
    const x = standingX(cell, 'forklift'), z = cell.pos.z;
    const route = previous !== current && planRoute({
      cell:previous.cell, lane:previous.cell.aisle,
      x:standingX(previous.cell, 'forklift'), z:previous.cell.pos.z
    }, {cell, targetX:x, targetZ:z, type:'forklift'}, 0);
    // A single event or a stationary pallet still has a visible position.
    const stationary = {length:0, points:[{x, z, endX:x, endZ:z, distance:0, start:0}]};
    return {previous, current, route:route || stationary};
  }

  function planRoute(from, to, now) {
    // До іншого проходу можна дістатись через тунель 22–24.
    // У середині поперечного проїзду lane дорівнює null.
    const points = [];
    let x = from.x, z = from.z, length = 0;
    function line(endX, endZ, lane) {
      const distance = Math.hypot(endX - x, endZ - z);
      if (distance > 0.0001) {
        points.push({ x, z, endX, endZ, lane, distance, start: length });
        length += distance;
      }
      x = endX;
      z = endZ;
    }
    const aisle = to.cell.aisle;
    if (from.cell.isScale && !from.route && !to.cell.isScale) {
      line(aisleCenter(from.lane), from.z, from.lane);
    }
    if (from.lane !== aisle) {
      if (from.lane != null) line(aisleCenter(from.lane), crossZ, from.lane);
      line(aisleCenter(aisle), crossZ, null);
    }
    if (to.cell.isScale && !from.cell.isScale) {
      line(aisleCenter(aisle), to.targetZ, aisle);
    }
    line(to.targetX, to.targetZ, aisle);
    if (!points.length) return null;
    const speed = to.type === 'forklift' ? 3.2 : 1.6;
    return { points, length, start: now, duration: Math.min(12000, Math.max(650, length / speed * 1000)) };
  }

  function advance(p, now) {
    const route = p.route;
    if (!route) return;
    const progress = Math.max(0, Math.min(1, (now - route.start) / route.duration));
    const distance = route.length * progress * progress * (3 - 2 * progress);
    const segment = route.points.find(s => distance < s.start + s.distance) || route.points.at(-1);
    const ratio = (distance - segment.start) / segment.distance;
    const dx = segment.endX - segment.x, dz = segment.endZ - segment.z;
    p.x = segment.x + dx * ratio;
    p.z = segment.z + dz * ratio;
    p.lane = segment.lane;
    const facing = Math.atan2(dx, dz);
    const turn = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
    const desired = turn(facing, p.restYaw, Math.max(0, (progress - 0.85) / 0.15));
    p.yaw = turn(p.yaw, desired, 1 - Math.exp(-Math.max(0, now - p.lastTick) / 95));
    p.lastTick = now;
    if (progress >= 1) {
      p.x = p.targetX;
      p.z = p.targetZ;
      p.lane = p.cell.aisle;
      p.yaw = p.restYaw;
      p.route = null;
    }
    if (p.unit) {
      const swing = Math.sin(distance * Math.PI / 0.68) * Math.min(1, progress * 8, (1 - progress) * 8);
      p.unit.position.set(p.x, p.cell.isScale && !p.route ? 0.1 : 0.02, p.z);
      p.unit.rotation.y = p.yaw;
      for (const joint of p.joints) joint.rotation.x = swing * joint.userData.swing;
      for (const wheel of p.wheels) wheel.rotation.y = -distance / 0.21;
    }
  }

  const eventLimit = 5 * 60 * 1000;
  let beaconMaterial, queueMaterial;

  function createBeacon() {
    if (!beaconMaterial) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 128;
      const ctx = canvas.getContext('2d');
      const light = ctx.createRadialGradient(64,64,0,64,64,64);
      light.addColorStop(0, '#fff4e8');
      light.addColorStop(.18, '#ff6868');
      light.addColorStop(.38, '#ff001a');
      light.addColorStop(.42, 'rgba(255,0,18,.65)');
      light.addColorStop(1, 'rgba(255,0,18,0)');
      ctx.fillStyle = light;
      ctx.fillRect(0,0,128,128);
      beaconMaterial = new THREE.SpriteMaterial({map:new THREE.CanvasTexture(canvas), depthWrite:false});
    }
    const beacon = new THREE.Sprite(beaconMaterial);
    beacon.name = 'eventBeacon';
    beacon.visible = false;
    beacon.scale.setScalar(.85);
    return beacon;
  }

  function checkEvents() {
    const now = Date.now();
    let changed = false;
    for (const p of people) {
      if (!p.eventLabel) continue;
      const stale = now - p.eventMs > eventLimit;
      if (stale === p.stale) continue;
      p.stale = stale;
      changed = true;
      if (p.beacon) p.beacon.visible = stale;
      p.eventLabel.style.color = stale ? '#ff8585' : '#c9dbea';
      p.eventLabel.textContent = (stale ? '● Понад 5 хв без подій · ' : 'Останній запис · ') + p.eventTime;
    }
    return changed;
  }

  // Час події перевіряємо незалежно від синхронізації та руху працівників.
  let midnight = new Date().setHours(0,0,0,0);
  function checkClock() {
    const today = new Date().setHours(0,0,0,0);
    if (today !== midnight) {
      midnight = today;
      onDayChange(today);
    }
    if (checkEvents()) redraw();
  }
  setInterval(checkClock, 1000);
  document.addEventListener('visibilitychange', checkClock);

  function tick(now) {
    if (beaconMaterial) beaconMaterial.opacity = .84 + .16 * Math.sin(now * .005);
    if (queueMaterial) queueMaterial.opacity = .86 + .14 * Math.sin(now * .006);
    for (const person of people) advance(person, now);
  }

  function drawMovingPlan(now) {
    pendingFrame = 0;
    tick(now);
    redraw();
    if (people.some(p => p.route)) pendingFrame = requestAnimationFrame(drawMovingPlan);
  }

  animate.onchange = () => {
    if (!animate.checked) {
      for (const p of people) if (p.route) advance(p, p.route.start + p.route.duration + 1);
      redraw();
    }
  };

  function model(type) {
    if (templates.has(type)) return templates.get(type);
    const root = new THREE.Group();
    const paint = roles[type].color;
    const dark = '#243447';
    function part(geometry, color, x, y, z) {
      const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color }));
      mesh.position.set(x, y, z);
      root.add(mesh);
      return mesh;
    }
    function box(color, x, y, z, w, h, d) {
      return part(new THREE.BoxGeometry(w, h, d), color, x, y, z);
    }
    const driver = type === 'forklift';
    const keeper = type === 'other';
    const hip = driver ? 0.85 : 0.8;
    if (driver) {
      box(paint, 0, 0.43, -0.1, 0.84, 0.46, 1.16);
      box(dark, 0, 0.72, -0.16, 0.52, 0.14, 0.47);
      box(paint, 0, 1.98, -0.05, 0.9, 0.09, 1.08);
      for (const side of [-1, 1]) {
        for (const z of [-0.44, 0.29]) {
          const wheel = part(new THREE.CylinderGeometry(0.21, 0.21, 0.14, 16), '#101721',
            side * 0.4, 0.23, z);
          wheel.rotation.z = Math.PI / 2;
          wheel.name = 'wheel';
          const hub = box('#97aabb', 0, -side * 0.073, 0, 0.22, 0.018, 0.065);
          wheel.add(hub);
          box(dark, side * 0.36, 1.3, z, 0.05, 1.34, 0.05);
        }
        box('#60778b', side * 0.25, 1.02, 0.55, 0.07, 1.96, 0.09);
        box('#9eafbf', side * 0.25, 0.11, 0.88, 0.09, 0.06, 0.72);
      }
    }
    else {
      // Рокла з гідравлічним вузлом, ручкою та дерев’яною палетою.
      const yellow = '#ffb51c';
      box(yellow, 0, .23, .68, .58, .23, .19);
      box(dark, 0, .32, .61, .14, .38, .14);
      box(dark, 0, .69, .54, .055, .69, .055).rotation.x = -.23;
      box('#121b24', 0, 1.06, .45, .64, .065, .065);
      for (const side of [-1, 1]) {
        box(dark, side*.17, .98, .47, .045, .36, .045).rotation.z = -side*1.1;
        for (const z of [.61, 1.76]) {
          const r = z < 1 ? .095 : .055;
          part(new THREE.CylinderGeometry(r,r,.085,14), dark,
            side*(z < 1 ? .09 : .21), r, z).rotation.z = Math.PI/2;
        }
        box(yellow, side*.21, .135, 1.29, .155, .075, 1.22);
      }
      for (const x of [-.37,0,.37]) box('#996037',x,.135,1.35,.09,.15,1.1).userData.palletBase = true;
      for (let i=0;i<7;i++) box('#e1b071',0,.235,.87+i*.16,.84,.05,.14).userData.palletBase = true;
    }
    box(paint, 0, hip + 0.31, 0, 0.41, 0.6, 0.28);
    box('#e2f2ed', 0, hip + 0.22, 0, 0.42, 0.065, 0.29);
    part(new THREE.SphereGeometry(0.155, 16, 12), '#bb8566', 0, hip + 0.78, 0);
    const helmet = keeper ? '#f5f8ff' : '#ffcd52';
    part(new THREE.SphereGeometry(0.18, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2),
      helmet, 0, hip + 0.81, 0);
    if (keeper) {
      part(new THREE.CylinderGeometry(.21,.22,.035,24), helmet, 0, hip + .81, .015);
      // Світловідбивні смуги спереду й на спині, пояс і рація.
      for (const side of [-1, 1]) {
        box('#efff99', side * .12, hip + .43, 0, .055, .36, .292);
      }
      box(dark, 0, hip + .075, 0, .43, .075, .31);
      box('#192635', -.13, hip + .4, .17, .1, .15, .06);
      box('#192635', -.16, hip + .52, .17, .014, .1, .014);
      box('#65e6ff', -.13, hip + .43, .203, .065, .035, .008);
    } else {
      box(helmet, 0, hip + 0.81, 0.11, 0.36, 0.035, 0.26);
    }
    for (const side of [-1, 1]) {
      if (driver) {
        box(dark, side * 0.11, hip - 0.17, 0.31, 0.16, 0.41, 0.17);
        box(dark, side * 0.11, hip, 0.16, 0.16, 0.16, 0.42);
        box(dark, side * 0.26, hip + 0.29, 0.18, 0.12, 0.55, 0.14).rotation.x = -0.9;
      } else {
        const leg = new THREE.Group();
        leg.position.set(side * 0.11, hip, 0);
        leg.userData.swing = side * 0.42;
        leg.add(box(dark, 0, -0.36, 0, 0.16, 0.72, 0.17));
        leg.add(box('#111821', 0, -0.72, 0.045, 0.18, 0.12, 0.28));
        const arm = new THREE.Group();
        arm.position.set(side * 0.26, hip + 0.56, 0);
        arm.rotation.x = -0.94;
        arm.add(box(dark, 0, -0.27, 0.03, 0.12, 0.55, 0.14));
        root.add(leg, arm);
      }
    }
    templates.set(type, root);
    return root;
  }

  const cargoTargets = [];
  const owners = new WeakMap();
  const employees = new WeakMap();
  function employeeFor(object) {
    if (!visible.checked || !group) return;
    for (let node = object; node && node !== group; node = node.parent) {
      if (employees.has(node)) return employees.get(node);
    }
  }
  let carton;
  function addCargo(person, unit) {
    const qty = person.pallet.reduce((sum, item) => sum + Math.max(0,item.qty), 0);
    if (!qty) return;
    if (!carton) {
      carton = new THREE.Mesh(new THREE.BoxGeometry(.39,.26,.51),
        new THREE.MeshStandardMaterial({color:'#bd8046'}));
      carton.add(new THREE.Mesh(new THREE.BoxGeometry(.065,.263,.513),
        new THREE.MeshStandardMaterial({color:'#efd49f'})));
    }
    // Чотири коробки в ярусі, максимум шість ярусів.
    const volume = Math.min(24, qty / 10);
    for (let i=0; i<volume; i++) {
      const box = carton.clone();
      const fill = Math.max(.25, Math.min(1, volume-i));
      box.scale.y = fill;
      box.position.set(i%2 ? .2 : -.2, .26 + Math.floor(i/4)*.27 + fill*.13,
        i%4 < 2 ? 1.08 : 1.62);
      box.traverse(mesh => {
        cargoTargets.push(mesh);
        owners.set(mesh,person);
      });
      unit.add(box);
    }
  }
  function hitsCargo(ray) {
    return visible.checked && cargoTargets.length && ray.intersectObjects(cargoTargets,false).length;
  }

  function drawEmptyQueue(ctx, x, y, radius) {
    ctx.save();
    ctx.shadowColor = '#ff001a';
    ctx.shadowBlur = radius * .72;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    const light = ctx.createRadialGradient(x, y - radius * .35, 0, x, y, radius);
    light.addColorStop(0, '#ff6464');
    light.addColorStop(.6, '#ff001a');
    light.addColorStop(1, '#bc0015');
    ctx.fillStyle = light;
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = Math.max(1, radius / 10);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#fff';
    ctx.font = '900 ' + radius * 1.7 + 'px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('!', x, y + radius * .08);
    ctx.restore();
  }

  function createQueueBeacon() {
    if (!queueMaterial) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 128;
      drawEmptyQueue(canvas.getContext('2d'), 64, 64, 38);
      queueMaterial = new THREE.SpriteMaterial({
        map: new THREE.CanvasTexture(canvas), sizeAttenuation: false, depthWrite: false
      });
    }
    const lamp = new THREE.Sprite(queueMaterial);
    lamp.name = 'queueBeacon';
    lamp.center.set(.5, 0);
    lamp.scale.setScalar(.075);
    return lamp;
  }

  function addModel(person) {
    if (!group) return;
    const unit = model(person.type).clone();
    unit.position.set(person.x, person.cell.isScale && !person.route ? 0.1 : 0.02, person.z);
    person.unit = unit;
    employees.set(unit, person);
    if (person.type === 'loader' || person.type === 'other') addCargo(person,unit);
    person.joints = [];
    person.wheels = [];
    unit.traverse(child => {
      if (child.userData.palletBase) {
        cargoTargets.push(child);
        owners.set(child, person);
      }
      if (child.userData.swing) person.joints.push(child);
      if (child.name === 'wheel') person.wheels.push(child);
    });
    unit.rotation.y = person.yaw;
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = person.eventTime ? 256 : 208;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#0b1726';
    ctx.fillRect(0, 0, 512, canvas.height);
    ctx.fillStyle = person.role.color;
    ctx.fillRect(0, 0, 10, canvas.height);
    ctx.textAlign = 'center';
    ctx.font = 'bold 36px sans-serif';
    const empty = person.awaitCount === 0;
    ctx.fillText(person.role.title + ' · ' + person.cell.code, 256, 47, 472);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 46px sans-serif';
    ctx.fillText(person.name, 256, 104, 470);
    ctx.font = 'bold 30px sans-serif';
    ctx.fillStyle = '#e3eef9';
    ctx.fillText('Завдання · ' + person.currentTask, 256, 148, 470);
    ctx.fillStyle = empty ? '#ffcd45' : '#e3eef9';
    ctx.fillText('В очікуванні · ' + (person.awaitCount ?? '—'), 256, 188, 470);
    if (person.eventTime) {
      ctx.fillStyle = '#c9dbea';
      ctx.font = 'bold 34px sans-serif';
      ctx.fillText(person.eventTime, 256, 235, 470);
    }
    const badge = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas) }));
    const height = 1.96 * canvas.height / canvas.width;
    badge.scale.set(1.96, height, 1);
    badge.position.y = 2.115 + height / 2 + person.slot * 1.05;
    unit.add(badge);
    if (empty) {
      const lamp = createQueueBeacon();
      lamp.position.y = badge.position.y + height / 2 + (person.eventTime ? .72 : .05);
      unit.add(lamp);
    }
    if (person.eventTime) {
      person.beacon = createBeacon();
      person.beacon.position.y = badge.position.y + height / 2 + .29;
      unit.add(person.beacon);
    }
    group.add(unit);
  }

  function update(records) {
    const now = performance.now();
    tick(now);
    const previous = new Map();
    for (const p of people) {
      previous.set(p.key, previous.has(p.key) ? null : p);
    }
    // Не з'єднуємо записи різних людей з однаковим ім'ям без унікального id.
    const counts = new Map();
    for (const record of records) {
      if (!record) continue;
      const id = identity(record);
      counts.set(id, (counts.get(id) || 0) + 1);
    }
    if (getScene() && !group) {
      group = new THREE.Group();
      getScene().add(group);
    }
    if (group) {
      group.traverse(child => {
        if (child.isSprite && child.material !== beaconMaterial && child.material !== queueMaterial) {
          child.material.map.dispose();
          child.material.dispose();
        }
      });
      cargoTargets.length = 0;
      group.clear();
      group.visible = visible.checked;
    }
    people = [];
    cardSizes.disconnect();
    list.replaceChildren();
    const slots = new Map();
    for (const record of records) {
      if (!record || !Object.hasOwn(roles, record.type)) continue;
      const cell = resolvePlace(record.place);
      if (!cell) continue;
      const role = roles[record.type];
      const key = cell.isScale ? cell.code : cell.aisle + cell.side + '-' + cell.seq;
      const slot = slots.get(key) || 0;
      slots.set(key, slot + 1);
      const count = String(record.await_tasks_count ?? '').trim();
      const person = {
        currentTask: String(record.current_task ?? '').trim() || '—',
        awaitCount: /^\d+$/.test(count) ? Number(count) : null,
        pallet: record.pallet ?? [],
        palletBarcode: record.palletBarcode,
        eventTime: formatPersonEvent(record.date_event),
        cell, slot, role, type: record.type, name: String(record.name || 'Без імені'),
        user: String(record.name ?? '').trim(),
        x: standingX(cell, record.type),
        z: cell.pos.z + (slot % 2 ? 1 : -1) * Math.ceil(slot / 2) * 0.5
      };
      person.key = identity(record);
      person.targetX = person.x;
      person.targetZ = person.z;
      person.lane = cell.aisle;
      person.restYaw = cell.side === '1' ? -Math.PI / 2 : Math.PI / 2;
      person.yaw = person.restYaw;
      person.lastTick = now;
      const old = previous.get(person.key);
      if (animate.checked && person.key && counts.get(person.key) === 1 && old) {
        const sameTarget = old.targetX === person.targetX && old.targetZ === person.targetZ;
        person.route = sameTarget ? old.route : planRoute(old, person, now);
        if (person.route) {
          person.x = old.x;
          person.z = old.z;
          person.lane = old.lane;
          person.yaw = old.yaw;
        }
      }
      people.push(person);
      addModel(person);
      const button = document.createElement('button');
      button.textContent = role.title + ' · ' + person.name + ' · ' + cell.code;
      const task = document.createElement('small');
      task.style.cssText = 'display:block;margin-top:4px';
      task.textContent = 'Поточне завдання · ' + person.currentTask;
      const queue = document.createElement('small');
      queue.style.cssText = 'display:block;margin-top:4px';
      queue.textContent = 'Завдань в очікуванні · ' + (person.awaitCount ?? '—');
      if (person.awaitCount === 0) queue.style.color = '#ffcd45';
      button.append(task, queue);
      button.title = 'Правий клік — меню працівника';
      button.oncontextmenu = event => {
        event.preventDefault();
        onContext(person, event.clientX, event.clientY);
      };
      if (person.eventTime) {
        const event = document.createElement('small');
        event.style.cssText = 'display:block;margin-top:4px;color:#c9dbea';
        person.eventMs = Date.parse(record.date_event);
        person.eventLabel = event;
        button.appendChild(event);
      }
      button.style.cssText = 'text-align:left;overflow-wrap:anywhere;border-left:4px solid ' + role.color;
      button.onclick = () => {
        visible.checked = true;
        syncVisibility();
        focus(person);
      };
      list.appendChild(button);
    }
    if (list.childElementCount > 3) {
      for (let i = 0; i < 3; i++) cardSizes.observe(list.children[i]);
    } else {
      list.style.maxHeight = '';
    }
    checkEvents();
    if (!group && !pendingFrame && people.some(p => p.route)) {
      pendingFrame = requestAnimationFrame(drawMovingPlan);
    }
    const skipped = records.length - people.length;
    document.getElementById('personCount').textContent = people.length +
      (skipped ? ' · Пропущено ' + skipped : '');
    return new Set(people.map(person => person.cell));
  }

  function syncVisibility() {
    if (group) group.visible = visible.checked;
    redraw();
  }
  visible.addEventListener('change', syncVisibility);

  function draw(ctx, mapX, mapZ, detailed) {
    if (!visible.checked) return;
    ctx.save();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#07111f';
    ctx.font = 'bold 12px sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    for (const p of people) {
      const x = mapX(p.x), y = mapZ(p.z);
      const r = detailed ? 7 : 4;
      if (p.stale) {
        ctx.save();
        ctx.strokeStyle = '#ff233d';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(x, y, r + 4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      ctx.fillStyle = p.role.color;
      ctx.beginPath();
      if (p.type === 'forklift') ctx.rect(x-r, y-r, r*2, r*2);
      else if (p.type === 'other') {
        ctx.moveTo(x, y-r-1);
        ctx.lineTo(x+r+1, y);
        ctx.lineTo(x, y+r+1);
        ctx.lineTo(x-r-1, y);
        ctx.closePath();
      }
      else ctx.arc(x, y, r, 0, Math.PI*2);
      ctx.fill();
      ctx.stroke();
      if (p.awaitCount === 0) drawEmptyQueue(ctx, x, y - r - 9, detailed ? 8 : 6);
      if (detailed) {
        ctx.strokeText(p.name, x + 10, y);
        ctx.fillText(p.name, x + 10, y);
        if (p.eventTime) {
          ctx.strokeText(p.eventTime, x + 10, y + 15);
          ctx.fillText(p.eventTime, x + 10, y + 15);
        }
      }
    }
    ctx.restore();
  }
  function extendBounds(bounds) {
    if (!visible.checked) return;
    for (const person of people) {
      if (person.unit) bounds.expandByObject(person.unit);
      // Враховуємо також повороти маршруту й вантаж перед працівником.
      for (const point of person.route?.points ?? []) {
        bounds.expandByPoint(new THREE.Vector3(point.endX - 2, 0, point.endZ - 2));
        bounds.expandByPoint(new THREE.Vector3(point.endX + 2, 3, point.endZ + 2));
      }
    }
  }
  return { update, recordEvents, lastTrip, palletTrip, draw, tick, employeeFor, extendBounds, hitsCargo, cargoOwner: mesh => visible.checked && owners.get(mesh) };
}
