importScripts('./report-data.js');

const clean = value => String(value ?? '').trim();
const byTime = (a, b) => a.time - b.time;

function analyzeWorks(rows, cells, crossZ, scales) {
  const base = {...scales, code:'Ваги'};
  const layout = new Map(cells.map(c => [c.code, c]));
  const routes = new Map(), frequency = new Map(), tasks = new Set();
  let skipped = 0, unknown = 0, ties = 0, legs = 0;
  for (const row of rows) {
    const task = clean(row?.task), worker = clean(row?.worker), type = clean(row?.type_worker);
    const time = Date.parse(clean(row?.date_event));
    if (!task || !worker || !Number.isFinite(time)) { skipped++; continue; }
    const key = JSON.stringify([task, worker, type]);
    if (!routes.has(key)) routes.set(key, {task, worker, type, stops:[]});
    tasks.add(task);
    const address = clean(row.cell_id).toUpperCase();
    const cell = address === 'ВЕСЫ' || address === 'ВАГИ' ? base :
      layout.get(normalizeAddress(address).replace(/^([A-Z][12])-0*(\d+)-0*(\d+)$/, '$1-$2-$3'));
    const good = clean(row.good);
    if (good && cell !== base) frequency.set(good, (frequency.get(good) || 0) + 1);
    if (!cell) unknown++;
    else if (cell !== base) {
      if (!cell.visits) {
        cell.good = good;
        cell.visits = 0;
        cell.quantity = 0;
      }
      if (cell.good !== good) cell.mixed = true;
      cell.visits++;
      const qty = clean(row.qty).replace(',', '.');
      if (qty && Number.isFinite(Number(qty))) cell.quantity += Number(qty);
      else cell.incomplete = true;
    }
    routes.get(key).stops.push({time, cell});
  }
  function distance(a,b) {
    if (a.aisle === b.aisle) return Math.abs(a.z - b.z);
    // G–M opens directly into the scales hall. A–F is behind the dividing wall.
    if ((a === base && b.zone === 'GM') || (b === base && a.zone === 'GM')) {
      return Math.abs(a.x - b.x) + Math.abs(a.z - b.z);
    }
    return Math.abs(a.z - crossZ) + Math.abs(a.x - b.x) + Math.abs(b.z - crossZ);
  }
  function connect(a,b) {
    if (!a.edges) a.edges = new Map();
    a.edges.set(b, (a.edges.get(b) || 0) + 1);
  }
  // Unknown addresses and simultaneous scans at distinct locations break the chain.
  let before = 0;
  for (const route of routes.values()) {
    const stops = route.stops.sort(byTime);
    route.before = 0;
    route.legs = [];
    let previous = base;
    const sequence = [base.code];
    function visit(cell) {
      if (previous !== cell) sequence.push(cell?.code || '?');
      // Keep only adjacent pairs, never bridge an unresolved stop.
      if (previous && cell && previous !== cell) {
        connect(previous,cell);
        connect(cell,previous);
        route.before += distance(previous,cell);
        route.legs.push(previous,cell);
        legs++;
      }
      previous = cell;
    }
    for (let i = 0; i < stops.length;) {
      let j = i + 1, cell = stops[i].cell;
      let ambiguous = false;
      while (j < stops.length && stops[j].time === stops[i].time) {
        if (stops[j].cell !== cell) ambiguous = true;
        j++;
      }
      if (ambiguous) { cell = null; ties++; }
      visit(cell);
      i = j;
    }
    visit(base);
    before += route.before;
    route.count = stops.length;
    route.sequence = sequence;
    delete route.stops;
  }

  // Only historically single-product slots and confirmed empty locations can participate.
  const pools = new Map();
  for (const c of cells) {
    if (c.excluded || c.mixed || !(c.visits ? c.good : c.empty)) continue;
    const key = c.zone + '/' + c.level;
    if (!pools.has(key)) pools.set(key, []);
    pools.get(key).push(c);
  }
  function gain(a,b) {
    let saved = 0;
    if (a.edges) for (const [neighbor, count] of a.edges) {
      // The edge between two exchanged products has unchanged length.
      if (neighbor !== b) saved += count * (distance(a,neighbor) - distance(b,neighbor));
    }
    return saved;
  }
  const suggestions = [];
  for (const pool of pools.values()) {
    const nearby = new Map();
    for (const a of pool) {
      if (!a.edges) continue;
      let partner, weight = -1;
      for (const [other, count] of a.edges) {
        const cost = count * distance(a,other);
        if (cost > weight) { partner = other; weight = cost; }
      }
      // Bound expensive edge re-scoring in large zones.
      if (pool.length > 100 && !nearby.has(partner)) {
        const ranked = pool.map(cell => ({cell, d:distance(cell,partner)}));
        ranked.sort((u,v) => u.d - v.d);
        nearby.set(partner, ranked.slice(0,64).map(r => r.cell));
      }
      const candidates = nearby.get(partner) || pool;
      const options = [];
      for (const b of candidates) {
        if (a === b || a.good === b.good) continue;
        const saved = gain(a,b) + gain(b,a);
        if (saved > 0.05) options.push({a,b,saved});
      }
      // Several goods may compete for the same slot near the scales.
      options.sort((u,v) => v.saved - u.saved);
      suggestions.push(...options.slice(0,16));
    }
  }
  const moves = [], locked = new Set();
  const describe = c => ({code:c.code, good:c.good, visits:c.visits, saved:gain(c,c.to),
    scaleLegs:c.edges?.get(base) || 0, toScales:distance(c,base),
    qty:c.incomplete ? null : c.quantity, total:frequency.get(c.good)});
  // For equal savings, give priority to the more frequently requested product.
  suggestions.sort((u,v) => v.saved - u.saved || frequency.get(v.a.good) - frequency.get(u.a.good));
  for (const {a,b,saved} of suggestions) {
    if (locked.has(a) || locked.has(b)) continue;
    // Disjoint affected edges make the combined savings additive.
    for (const c of [a,b]) {
      locked.add(c);
      if (c.edges) for (const neighbor of c.edges.keys()) locked.add(neighbor);
    }
    a.to = b;
    b.to = a;
    let reason;
    for (const c of [a,b]) {
      if (!c.edges) continue;
      for (const [neighbor, count] of c.edges) {
        if (neighbor === c.to) continue;
        const drop = distance(c,neighbor) - distance(c.to,neighbor);
        if (drop > 0 && (!reason || count * drop > reason.count * reason.drop)) {
          reason = {from:c.code, near:neighbor.code, count, drop};
        }
      }
    }
    const move = {a:describe(a), b:describe(b), saved, reason, improved:0, worse:0};
    a.move = b.move = move;
    moves.push(move);
  }
  let after = 0, improved = 0, worse = 0;
  const details = [];
  for (const route of routes.values()) {
    const pairs = route.legs;
    const impact = new Map();
    let predicted = 0;
    for (let i=0; i<pairs.length; i+=2) {
      const a = pairs[i], b = pairs[i+1];
      const next = distance(a.to || a, b.to || b);
      predicted += next;
      const move = a.move || b.move;
      if (move) impact.set(move, (impact.get(move) || 0) + distance(a,b) - next);
    }
    for (const [move, change] of impact) {
      if (change > 0.001) move.improved++;
      if (change < -0.001) move.worse++;
    }
    after += predicted;
    route.after = predicted;
    route.legs = pairs.length / 2;
    route.saved = route.before - predicted;
    route.proposed = route.sequence.map(code => layout.get(code)?.to?.code || code);
    if (route.saved > 0.001) improved++;
    if (route.saved < -0.001) worse++;
    details.push(route);
  }
  details.sort((a,b) => Math.abs(b.saved) - Math.abs(a.saved) || b.before - a.before);
  return {summary:{before, after, improved, worse, legs, tasks:tasks.size, routes:details.length,
    rows:rows.length, skipped, unknown, ties, goods:frequency.size, moves:moves.length}, moves, details};
}

let result;
self.onmessage = async ({data}) => {
  if (data.page !== undefined) {
    const {page, section} = data;
    postMessage({page, section, items:result[section].slice(page*10, page*10+10)});
    return;
  }
  try {
    const response = await fetch(data.url, {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data.request)
    });
    const payload = await response.json();
    if (!response.ok || payload?.status === false || payload?.error) {
      throw Error(payload?.error || payload?.message || payload?.errors?.[0] || 'Сервер відхилив запит.');
    }
    let rows = payload?.data ?? payload;
    if (typeof rows === 'string') rows = JSON.parse(rows);
    if (!Array.isArray(rows)) throw Error('Очікувався масив виконаних робіт.');
    postMessage({progress:'Отримано рядків: ' + rows.length + '. Порівнюю маршрути…'});
    result = analyzeWorks(rows, data.cells, data.crossZ, data.scales);
    postMessage({summary:result.summary});
  } catch (error) {
    postMessage({error:error instanceof SyntaxError ? 'Некоректний JSON у відповіді.' : error.message});
  }
};
