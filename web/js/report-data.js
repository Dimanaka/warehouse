function warehousePayload(report) {
  const raw = report.data;
  const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
  const sections = ['persons', 'ramps', 'ready_pallets', 'numbers_delivery'];
  if (sections.every(key => report[key] == null)) return data;
  const result = Array.isArray(data) ? { cells: data } : { ...data };
  for (const key of sections) {
    if (result[key] == null && report[key] != null) result[key] = report[key];
  }
  return result;
}

function normalizeAddress(value) {
  const letters = { А:'A', В:'B', С:'C', Е:'E', Н:'H', І:'I', К:'K', М:'M' };
  return String(value).trim().toUpperCase().replace(/^[АВСЕНІКМ]/, c => letters[c]);
}

function readGoods(items, field, location, warnings, fallbackSku = '') {
  if (!Array.isArray(items)) {
    warnings.push(location + '. Поле ' + field + ' має містити масив.');
    return [];
  }
  const rows = [];
  items.forEach((row,index) => {
    const warn = reason => warnings.push(location + '. Позиція ' + field + ' №' + (index+1) + '. ' + reason);
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      warn('Очікується об’єкт товару. Позицію пропущено.');
      return;
    }
    const barcode = String(row.barcode ?? '').trim();
    const sku = String(row.sku ?? '').trim() || (items.length === 1 ? String(fallbackSku ?? '').trim() : '');
    const value = row.qty ?? 0;
    const qty = typeof value === 'number' || typeof value === 'string' && value.trim() ? Number(value) : NaN;
    if (!Number.isFinite(qty)) {
      warn('Поле qty має бути числом. Позицію пропущено.');
      return;
    }
    if (!barcode) warn(sku ? 'Відсутній штрихкод.' : 'Відсутні штрихкод і назва товару.');
    rows.push({barcode, qty, box_qty:row.box_qty, pallet_qty:row.pallet_qty, sku:sku || (barcode ? '' : 'Товар без назви')});
  });
  return rows;
}

function deliveryKey(value) {
  // У числових номерах 1С розділяє тисячі нерозривним пробілом.
  return String(value ?? '').trim().replace(/(\d)\s+(?=\d)/g,'$1').replace(/\s*\/\s*/g,'/');
}

function palletDeliveries(record) {
  const pallet = record?.pallet ?? record;
  const rows = Array.isArray(pallet) ? pallet : pallet?.goods;
  const pairs = new Map();
  function add(row) {
    const number = deliveryKey(row?.number_delivery ?? pallet?.number_delivery ?? record?.number_delivery);
    const network = String(row?.мережа ?? pallet?.мережа ?? record?.мережа ?? '').trim();
    const point = String(row?.point_delivery ?? pallet?.point_delivery ?? record?.point_delivery ?? '').trim();
    if (number || network) pairs.set(JSON.stringify([network,number,point]), {network,number,point});
  }
  if (Array.isArray(rows) && rows.length) rows.forEach(add);
  else add(pallet);
  return [...pairs.values()];
}

function deliveryDateKey(number) {
  // Номер має формат «1234 / 26.12». Рік у даних відсутній.
  const match = /\/\s*(\d{1,2})\.(\d{1,2})\s*$/.exec(number);
  if (!match) return 0;
  const day = Number(match[1]), month = Number(match[2]);
  const days = [0,31,29,31,30,31,30,31,31,30,31,30,31];
  return day > 0 && day <= days[month] ? month * 100 + day : 0;
}

function deliveryCounts(records, selectedNetwork) {
  const networks = new Map(), numbers = new Map(), points = new Map();
  const increment = (map, key) => map.set(key, (map.get(key) || 0) + 1);
  for (const record of records) {
    // Кілька товарних рядків однієї палети дають один збіг на кожному рівні.
    const names = new Set(), ids = new Set();
    for (const {network,number,point} of record.deliveries) {
      if (network) names.add(network);
      if (!number || (selectedNetwork && network !== selectedNetwork)) continue;
      ids.add(number);
      if (point) {
        if (!points.has(number)) points.set(number,new Set());
        points.get(number).add(point);
      }
    }
    names.forEach(name => increment(networks,name));
    ids.forEach(id => increment(numbers,id));
  }
  return {networks,numbers,points};
}

function deliveryPercent(details, ready) {
  if (ready) return 100;
  if (!Array.isArray(details) || !details.length) return null;
  let complete = 0;
  for (const row of details) {
    if (typeof row?.ГотовностьКОтгрузке !== 'boolean') return null;
    if (row.ГотовностьКОтгрузке) complete++;
  }
  if (!complete) return 0;
  if (complete === details.length) return 100;
  // Округлення не має перетворювати часткову готовність на 0 або 100 %.
  return Math.min(99.9, Math.max(0.1, Math.round(complete * 1000 / details.length) / 10));
}

function prepareDeliveryInfo(records, warnings) {
  const info = new Map();
  if (!Array.isArray(records)) {
    warnings.push('Поле numbers_delivery має містити масив.');
    return info;
  }
  for (const record of records) {
    const number = deliveryKey(record?.number_delivery);
    if (!number) {
      warnings.push('У numbers_delivery пропущено запис без номера відвантаження.');
      continue;
    }
    let details = record.details;
    if (typeof details === 'string' && details.trim()) {
      try { details = JSON.parse(details); } catch { /* Текстові деталі відображаємо як є. */ }
    }
    const ready = record.full_ready === true;
    info.set(number, {ready, percent:deliveryPercent(details,ready), details});
  }
  return info;
}

function prepareReport(parsed, addrToIndex, codes, dockCount) {
  const persons = parsed?.persons ?? [];
  if (!Array.isArray(persons)) throw Error('Поле persons має містити масив.');
  const warnings = [];
  const workers = persons.map(record => {
    if (!record) return record;
    const worker = {...record, deliveries:palletDeliveries(record)};
    if (record.type === 'loader' || record.type === 'other') {
      const role = record.type === 'other' ? 'Комірник' : 'Вантажник';
      const pallet = record.pallet;
      worker.palletBarcode = String(pallet?.barcode ?? record.pallet_barcode ?? '').trim();
      worker.pallet = readGoods(Array.isArray(pallet) ? pallet : pallet?.goods ?? [], 'pallet',
        role + ' ' + (record.name || 'без імені') + ' · ' + record.place, warnings);
    }
    return worker;
  });
  const list = Array.isArray(parsed) ? parsed : (parsed?.cells || (parsed?.address || parsed?.code ? [parsed] : null));
  if (!Array.isArray(list)) throw Error('Очікується масив комірок або об’єкт із полем cells.');
  const incoming = [];
  let received = false, receivingBarcode = '';
  const addressCodes = new Map();
  const updates = [];
  let skippedCount = 0;
  for (const item of list) {
    if (!item || typeof item !== 'object') throw Error('Некоректний запис комірки.');
    const addressBarcode = String(item.address_barcode ?? '').trim();
    let targetIdx = -1;
    if (item.address || item.code) {
      const key = normalizeAddress(item.address || item.code)
        .replace(/^([A-Z][12])-0+(\d+)-(\d+)$/, '$1-$2-$3');
      if (key === 'Z-1-1') {
        received = true;
        receivingBarcode ||= addressBarcode;
        const rows = item.goods ?? (item.barcode || item.sku ? [item] : []);
        incoming.push(...readGoods(rows,'goods','Комірка Z-1-1',warnings,item.sku));
        continue;
      }
      if (addrToIndex.has(key)) targetIdx = addrToIndex.get(key);
    } else if (item.aisle && item.side && item.seq && item.level) {
      const built = `${String(item.aisle).toUpperCase()}${item.side}-${Number(item.seq)}-${Number(item.level)}`;
      if (addrToIndex.has(built)) targetIdx = addrToIndex.get(built);
    }
    if (targetIdx === -1) {
      skippedCount++;
      continue;
    }

    addressCodes.set(targetIdx,addressBarcode);
    if (item.goods != null) {
      const goods = readGoods(item.goods, 'goods', 'Комірка ' + codes[targetIdx], warnings, item.sku);
      if (!goods.length && (!Array.isArray(item.goods) || item.goods.length)) {
        updates.push([targetIdx, item.status || 'busy', 'Перевірте дані товару', 0, '', goods]);
        continue;
      }
      const qty = goods.reduce((sum,row) => sum + row.qty, 0);
      const sku = goods.length > 1 ? 'містить декілька товарів'
        : goods.length ? goods[0].sku || item.sku || goods[0].barcode : '';
      updates.push([targetIdx, item.status || (goods.length ? 'busy' : 'free'),
        sku, qty, goods.length === 1 ? goods[0].barcode : '', goods,
        item.goods.length === 1 ? cellPacking(goods[0],qty) : null]);
      continue;
    }
    const qty = Number(('qty' in item ? item.qty : item.quantity) ?? 0);
    const statusKey = item.status || (qty > 0 ? 'busy' : 'free');
    if (!Number.isFinite(qty)) {
      warnings.push('Комірка ' + codes[targetIdx] + '. Кількість товару має бути числом.');
      updates.push([targetIdx, item.status || 'busy', 'Перевірте дані товару', 0]);
      continue;
    }
    updates.push([targetIdx, statusKey, item.sku ?? '', qty, item.barcode ?? '', null, cellPacking(item,qty)]);
  }
  if (list.length && !updates.length && !received) throw Error('Не знайдено жодної адреси складу.');
  const cells = new Map();
  for (const row of updates) cells.set(row[0], [addressCodes.get(row[0]), ...row]);
  const nextRamps = readRampStates(parsed?.ramps ?? [], dockCount);
  const ready = prepareReadyPallets(parsed.ready_pallets ?? [],list,addrToIndex,warnings,nextRamps);
  const deliveryInfo = prepareDeliveryInfo(parsed.numbers_delivery ?? [], warnings);
  return {cells, incoming, receivingBarcode, workers, nextRamps, ready, deliveryInfo, warnings, skippedCount};
}

function prepareReadyPallets(records,cells,addresses,warnings,ramps=[]) {
  if (!Array.isArray(records)) throw Error('Поле ready_pallets має містити масив.');
  if (!records.length && !ramps.some(r => r.cargo)) return [];
  const catalog = new Map();
  for (const cell of cells) {
    for (const item of Array.isArray(cell.goods) ? cell.goods : [cell]) {
      const code = String(item?.barcode ?? '').trim();
      if (!code) continue;
      const product = catalog.get(code) || {};
      product.sku ||= String(item.sku ?? cell.sku ?? '').trim();
      for (const field of ['box_qty','pallet_qty']) {
        const n = Number(item[field]);
        if (Number.isSafeInteger(n) && n>0) product[field] ||= n;
      }
      catalog.set(code,product);
    }
  }
  function prepare(record,index,onTruck) {
    const p = record?.pallet ?? record;
    if (!p || typeof p !== 'object' || Array.isArray(p)) {
      warnings.push('Некоректну палету №' + (index+1) + ' пропущено.');
      return;
    }
    const barcode = String(p?.barcode ?? '').trim();
    const cell = normalizeAddress(p?.cell ?? '').replace(/^([A-Z][12])-0+(\d+)-/, '$1-$2-');
    const title = 'Палета ' + (barcode || '№'+(index+1));
    if (!onTruck && !addresses.has(cell)) {
      warnings.push(title + ' · невідома комірка ' + cell);
      return;
    }
    const totals = new Map();
    for (const row of readGoods(p.goods,'goods',title,warnings)) {
      if (!Number.isSafeInteger(row.qty) || row.qty<0) {
        warnings.push(title+' · некоректна кількість для '+row.barcode);
        continue;
      }
      if (!row.qty) continue;
      const key = row.barcode || Symbol();
      if (totals.has(key)) totals.get(key).qty += row.qty;
      else totals.set(key,row);
    }
    const goods = [];
    for (const row of totals.values()) {
      const product = catalog.get(row.barcode);
      const box = product?.box_qty || 0;
      const boxes = box ? Math.floor(row.qty/box) : null;
      const bottles = box ? row.qty%box : null;
      const generic = !box || boxes+bottles>4096;
      if (box && generic) warnings.push(title+' · '+row.barcode+' · понад 4096 об’єктів. Показано умовний пакунок.');
      if (!box) warnings.push(title+' · '+row.barcode+' · немає box_qty. Показано умовний пакунок.');
      goods.push({barcode:row.barcode,sku:row.sku || product?.sku || '',qty:row.qty,
        box,capacity:product?.pallet_qty || 0,boxes,bottles,generic});
    }
    return {barcode,cell,delivery:String(p.point_delivery ?? '').trim(),deliveries:palletDeliveries(record),goods};
  }
  const ready = [], loaded = new Set();
  const palletCode = r => String((r?.pallet ?? r)?.barcode ?? '').trim();
  const byBarcode = new Map(records.map(r=>[palletCode(r),r]));
  ramps.forEach((ramp,index) => {
    if (!ramp.cargo) return;
    const {plan,fact,legacy} = ramp.cargo;
    delete ramp.cargo;
    const title = 'Рампа №' + (index+1) + ' · ';
    const scans = new Set();
    if (fact != null && !Array.isArray(fact)) warnings.push(title+'fact_pallets має містити масив.');
    for (const value of Array.isArray(fact) ? fact : []) {
      const code = typeof value === 'string' ? value.trim() : '';
      if (code) scans.add(code);
      else warnings.push(title+'Пропущено некоректний штрихкод у fact_pallets.');
    }
    // Для старого формату pallets без плану зберігаємо показ усього вантажу.
    const hasPlan = Array.isArray(plan) && plan.length > 0;
    const source = hasPlan ? plan : plan == null && Array.isArray(legacy) ? legacy : [];
    if (plan != null && !Array.isArray(plan)) warnings.push(title+'plan_pallets має містити масив.');
    if (legacy != null && !Array.isArray(legacy)) warnings.push(title+'pallets має містити масив.');
    const slots = [], seen = new Set();
    for (const record of source) {
      const code = palletCode(record);
      if (code && seen.has(code)) continue;
      const p = prepare(record,slots.length,true);
      if (!p) continue;
      if (code) seen.add(code);
      slots.push(p);
    }
    for (const barcode of scans) {
      if (seen.has(barcode)) continue;
      if (hasPlan) {
        warnings.push(title+'Палета '+barcode+' відсутня у плані завантаження.');
        continue;
      }
      slots.push(prepare(byBarcode.get(barcode) ?? {barcode,goods:[]},slots.length,true));
    }
    ramp.palletCount = slots.length;
    ramp.loadedCount = 0;
    slots.forEach((p,i) => {
      const actual = hasPlan || fact != null ? scans.has(p.barcode) : undefined;
      if (actual !== false) {
        if (p.barcode) loaded.add(p.barcode);
        ramp.loadedCount++;
      }
      ready.push({...p, truck: {index, slot:i, count:slots.length, weight:ramp.weight, car:ramp.car_number, actual}});
    });
    if (hasPlan && slots.length) {
      const rounded = Math.round(1000*ramp.loadedCount/slots.length)/10;
      ramp.loadPercent = ramp.loadedCount === slots.length ? 100 : Math.min(99.9,rounded);
    }
  });
  records.forEach((record,i) => {
    // При одночасній присутності в обох списках фізична палета вже в авто.
    const barcode = palletCode(record);
    if (barcode && loaded.has(barcode)) return;
    const p = prepare(record,i,false);
    if (p) ready.push(p);
  });
  return ready;
}
