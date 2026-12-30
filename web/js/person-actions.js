function addBarcodeCopy(holder, value) {
  const code = String(value ?? '').trim();
  if (!code) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.copyBarcode = code;
  button.title = 'Скопіювати в буфер обміну';
  button.setAttribute('aria-label', 'Скопіювати штрихкод ' + code);
  holder.append(button);
}

// Delegation also handles the cloned packing list in a separate window.
function enableBarcodeCopy(doc) {
  const css = doc.createElement('style');
  css.textContent = `
    button[data-copy-barcode] { display:inline-flex; align-items:center; justify-content:center;
      width:25px !important; height:25px; margin-left:4px; padding:0; vertical-align:middle;
      color:inherit; background:transparent; border:1px solid currentColor; border-radius:5px;
      font:18px/1 system-ui; cursor:pointer }
    button[data-copy-barcode]::before { content:"⧉" }
    button[data-copy-barcode]:hover { background:#4598da38 }
    button[data-copy-barcode][data-copied]::before { content:"✓" }
  `;
  doc.head.append(css);
  doc.addEventListener('click', async event => {
    const button = event.target.closest('button[data-copy-barcode]');
    if (!button) return;
    event.stopPropagation();
    const code = button.dataset.copyBarcode;
    const view = doc.defaultView;
    try {
      await view.navigator.clipboard.writeText(code);
    } catch {
      // Local HTTP deployments may not expose the Clipboard API.
      const field = doc.createElement('textarea');
      field.value = code;
      field.readOnly = true;
      field.style.cssText = 'position:fixed;left:0;top:0;opacity:0;pointer-events:none';
      (button.closest('dialog') || doc.body).append(field);
      let copied = false;
      try {
        field.select();
        copied = doc.execCommand('copy');
      } catch { /* Offer manual copying below. */ }
      finally {
        field.remove();
        button.focus({preventScroll:true});
      }
      if (!copied) {
        view.prompt('Скопіюйте штрихкод за допомогою Ctrl+C', code);
        return;
      }
    }
    button.dataset.copied = 'true';
    button.title = 'Штрихкод скопійовано';
    view.setTimeout(() => {
      delete button.dataset.copied;
      button.title = 'Скопіювати в буфер обміну';
    }, 1600);
  }, true);
}

async function warehouseRequest(action, payload) {
  let response, data;
  const apiPrefix = location.pathname === '/test' ? '/test/api/' : '/api/';
  try {
    response = await fetch(apiPrefix + action, {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(payload)
    });
    data = await response.json();
  } catch {
    throw new Error('Не отримано відповіді сервера. Результат запиту невідомий.');
  }
  if (!response.ok || data?.error) {
    throw new Error(data?.error || data?.message || 'Система відхилила запит.');
  }
  // Disna може повертати в полі data серіалізований JSON.
  if (typeof data?.data === 'string') {
    try { data.data = JSON.parse(data.data); } catch { /* Звичайний текст. */ }
  }
  return data;
}

function palletEvents(response, resolveCell) {
  const rows = response?.data ?? response;
  if (!Array.isArray(rows)) throw new Error('Очікувався список подій палети.');
  const events = new Map();
  for (const row of rows) {
    const code = String(row?.cell_id ?? '').trim();
    const time = formatPersonEvent(row?.date_event);
    const stamp = time ? Date.parse(row.date_event) : NaN;
    const key = code && Number.isFinite(stamp) ? JSON.stringify([code, stamp]) : Symbol();
    if (!events.has(key)) {
      events.set(key, {code, cell:code ? resolveCell(code) : null, time, stamp, items:[]});
    }
    const [doc, worker, good] = [row?.doc_number, row?.worker, row?.good].map(v => String(v ?? '').trim());
    const raw = String(row?.qty ?? '').trim().replace(',', '.');
    const qty = raw && Number.isFinite(Number(raw)) ? Number(raw) : null;
    if (doc || worker || good || qty !== null) events.get(key).items.push({doc, worker, good, qty});
  }
  return [...events.values()].sort((a,b) => (Number.isFinite(a.stamp) ? a.stamp : Infinity) -
                   (Number.isFinite(b.stamp) ? b.stamp : Infinity));
}

function groupedPalletItems(events) {
  const groups = new Map();
  for (const event of events) {
    for (const {doc, worker, good, qty} of event.items) {
      const key = JSON.stringify([doc, worker]);
      if (!groups.has(key)) groups.set(key, {doc, worker, goods:new Map()});
      const goods = groups.get(key).goods;
      if (!goods.has(good)) goods.set(good, {total:0, known:0, missing:false});
      const item = goods.get(good);
      if (qty === null) item.missing = true;
      else {
        item.total += qty;
        item.known++;
      }
    }
  }
  return [...groups.values()];
}

function renderPalletSummary(container, events, title) {
  container.replaceChildren();
  const groups = groupedPalletItems(events);
  if (!groups.length) return;
  const details = document.createElement('details');
  details.className = 'pickingSummary';
  details.open = true;
  const summary = document.createElement('summary');
  summary.textContent = title;
  const body = document.createElement('div');
  for (const {doc, worker, goods} of groups) {
    const heading = document.createElement('div');
    heading.textContent = 'Документ ' + (doc || '—') + ' · Працівник ' + (worker || '—');
    const table = document.createElement('table');
    const header = table.createTHead().insertRow();
    for (const text of ['Товар', 'Кількість']) {
      const th = document.createElement('th');
      th.textContent = text;
      header.append(th);
    }
    const rows = table.createTBody();
    for (const [name, item] of goods) {
      const tr = rows.insertRow();
      tr.insertCell().textContent = name || '—';
      tr.insertCell().textContent = item.known
        ? item.total.toLocaleString('uk-UA', {maximumFractionDigits:9}) + (item.missing ? ' + ?' : '') : '—';
    }
    body.append(heading, table);
  }
  details.append(summary, body);
  container.append(details);
}

function createPalletHistory(resolveCell, showTrip) {
  const dialog = document.getElementById('palletHistory');
  const form = document.getElementById('historySearch');
  const input = form.elements.pallet;
  const status = dialog.querySelector('output');
  const list = dialog.querySelector('ol');
  const totals = document.getElementById('historyTotals');
  let request = 0;
  dialog.onclose = () => { request++; };
  form.onsubmit = async event => {
    event.preventDefault();
    const id = ++request;
    const pallet = input.value.trim();
    totals.replaceChildren();
    list.replaceChildren();
    status.textContent = pallet ? 'Завантаження…' : 'Введіть штрихкод палети.';
    if (!pallet) return;
    try {
      const response = await warehouseRequest('history', {type_request:'get_history_info', pallet});
      if (id !== request || !dialog.open) return;
      const events = palletEvents(response, resolveCell);
      renderPalletSummary(totals, events, 'Збирання за всю історію палети');
      status.textContent = 'Палета ' + pallet + (events.length ? ' · Подій: ' + events.length : ' · Подій не знайдено');
      addBarcodeCopy(status, pallet);
      for (const [index, current] of events.entries()) {
        const row = document.createElement('li');
        const description = document.createElement('span');
        description.textContent = (current.code || 'Без адреси') + ' · ' +
          (Number.isFinite(current.stamp) ? current.time : 'Некоректний час') +
          (current.cell ? '' : ' · Адресу не знайдено на плані');
        row.append(description);
        function addButton(text, previous) {
          const button = document.createElement('button');
          button.textContent = text;
          button.onclick = () => showTrip(pallet, previous, current, events);
          row.append(button);
        }
        if (current.cell && Number.isFinite(current.stamp)) {
          addButton('Камери', current);
          const previous = events[index - 1];
          if (previous?.cell && previous.stamp < current.stamp) {
            addButton('Від ' + previous.code + ' →', previous);
          }
        }
        list.append(row);
      }
    } catch (error) {
      if (id === request) status.textContent = error.message;
    }
  };
  return (code = '') => {
    totals.replaceChildren();
    list.replaceChildren();
    status.textContent = '';
    input.value = code;
    dialog.showModal();
    input.focus();
    if (code) form.requestSubmit();
  };
}

function warehouseResult(data) {
  const value = data?.success ?? data?.ok ?? data?.status ?? data?.result;
  if (value == null && data?.data != null) return warehouseResult(data.data);
  if (value == null && data?.message != null) return warehouseResult(data.message);
  const status = String(value ?? data).trim().toLowerCase();
  if (['true','1','ok','success','успіх','так'].includes(status)) return true;
  if (['false','0','error','failed','failure','ні','помилка'].includes(status)) return false;
  return null;
}

function employeeReportData(response) {
  const key = Object.keys(response ?? {}).find(name => name.toLowerCase() === 'data');
  if (!key) return [];
  const value = response[key];
  if (typeof value === 'string' && /^[\[{]/.test(value.trim())) {
    try { return JSON.parse(value); } catch { /* Keep a plain text report readable. */ }
  }
  return value ?? [];
}

function employeeReportLabel(key) {
  const words = key.replace(/_+/g, ' ')
    .replace(/([\p{Ll}\d])(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2')
    .trim().split(/\s+/);
  return words.map((word,i) => {
    if (/^\p{Lu}{2,}$/u.test(word)) return word;
    return i ? word.toLowerCase() : word.charAt(0).toUpperCase() + word.slice(1);
  }).join(' ');
}

function renderReportPage(doc, title, subtitle, data, employee = false) {
  const add = (parent, tag, text) => {
    const el = doc.createElement(tag);
    if (text !== undefined) el.textContent = text;
    parent.append(el);
    return el;
  };
  const label = employee ? employeeReportLabel : key => key.replaceAll('_', ' ');
  const nested = item => item !== null && typeof item === 'object';
  function showDetails(parent, key, item) {
    const details = add(parent, 'details');
    const count = Array.isArray(item) ? ' (' + item.length + ')' : '';
    add(details, 'summary', label(key) + count);
    render(add(details, 'div'), item);
  }
  function render(parent, value) {
    if (value === null || value === undefined || value === '') {
      parent.textContent = '—';
    } else if (typeof value !== 'object') {
      parent.textContent = typeof value === 'boolean' ? (value ? 'Так' : 'Ні') : String(value);
    } else if (!Object.keys(value).length) {
      parent.textContent = 'Немає даних';
    } else if (Array.isArray(value)) {
      if (!value.every(row => row && typeof row === 'object' && !Array.isArray(row))) {
        const list = add(parent, 'ol');
        for (const row of value) render(add(list, 'li'), row);
        return;
      }
      const keys = [...new Set(value.flatMap(row => Object.keys(row)))];
      if (!keys.length) return void add(parent, 'p', 'Немає даних');
      // Keep summary columns aligned even when only some records contain detail rows.
      const columns = employee ? keys.filter(key => !value.some(row => nested(row[key])) ||
        value.some(row => Object.hasOwn(row,key) && row[key] != null && !nested(row[key]))) : keys;
      const table = add(add(parent, 'section'), 'table');
      const head = add(add(table, 'thead'), 'tr');
      for (const key of columns) add(head, 'th', label(key));
      if (!columns.length) add(head, 'th', 'Деталі');
      const body = add(table, 'tbody');
      for (const row of value) {
        if (columns.length) {
          const tr = add(body, 'tr');
          for (const key of columns) {
            const item = Object.hasOwn(row,key) ? row[key] : null;
            render(add(tr, 'td'), employee && nested(item) ? null : item);
          }
        }
        if (employee) {
          const children = Object.entries(row).filter(([,item]) => nested(item));
          if (!children.length && columns.length) continue;
          const cell = add(add(body, 'tr'), 'td');
          cell.colSpan = columns.length || 1;
          cell.className = 'breakdown';
          if (!children.length) cell.textContent = '—';
          for (const [key,item] of children) showDetails(cell,key,item);
        }
      }
    } else {
      const entries = Object.entries(value);
      const hasTotals = employee && entries.some(([,item]) => item != null && !nested(item));
      for (const [key, item] of entries) {
        if (hasTotals && nested(item)) continue;
        const block = add(parent, 'article');
        add(block, 'strong', label(key));
        render(add(block, 'div'), item);
      }
      if (hasTotals) for (const [key,item] of entries) {
        if (nested(item)) showDetails(parent,key,item);
      }
    }
  }
  doc.documentElement.lang = 'uk';
  add(doc.head, 'style', `
    body{margin:0;background:#f1f5f9;color:#16283d;font:15px/1.55 system-ui}
    main{max-width:1180px;margin:4vh auto;padding:3vw;background:white;border-radius:16px}
    h1{margin:0;font-size:26px} h2{margin:0 0 24px;color:#126550;font-size:20px}
    article{padding:10px 0;border-top:1px solid #dde5ed} strong{color:#47617b}
    section{overflow:auto;margin:8px 0} table{width:100%;border-collapse:collapse}
    th,td{padding:9px 12px;text-align:left;vertical-align:top;border-bottom:1px solid #dde5ed}
    th{background:#16354e;color:white} tr:nth-child(even){background:#f5f8fa}
    td.breakdown{padding:0 12px 8px 24px;background:#f0f7fa;border-left:3px solid #228477}
    details{margin:6px 0} summary{cursor:pointer;color:#126550;font-weight:600;padding:4px 0}
    details>div{padding-left:12px;border-left:2px solid #c7dfdf}
    details table{background:white;font-size:14px} details th{background:#376278}
    td,div,li{white-space:pre-wrap;overflow-wrap:anywhere} td{min-width:6em}
    @media print{section{overflow:visible}main{margin:0;padding:0}body{font-size:10pt}}
  `);
  doc.body.replaceChildren();
  const main = add(doc.body, 'main');
  add(main, 'h1', title);
  add(main, 'h2', subtitle);
  render(main, data);
  if (doc.defaultView) {
    const pdf = warehousePdfButton(doc,()=>({
      title, parts:[...main.children].filter(el=>!el.matches('button,h1'))
    }));
    pdf.style.cssText='float:right;padding:9px 15px;border:0;border-radius:6px;background:#126550;color:white;cursor:pointer';
    main.prepend(pdf);
  }
}

function openDeliveryReport(number, point, details, toast) {
  const tab = window.open('about:blank', '_blank');
  if (!tab) return toast('Дозвольте відкриття нової вкладки для звіту.');
  tab.opener = null;
  tab.document.title = 'Відвантаження № ' + number;
  const columns = new Map([
    ['Товар', 'Товар'],
    ['ПланПоЗаказу', 'План за замовленням'],
    ['ПланПоСкладу', 'План складу'],
    ['ФактПоСкладу', 'Факт складу'],
    ['ГотовностьКОтгрузке', 'Готовність до відвантаження']
  ]);
  function formatRow(row) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return row;
    const keys = [...columns.keys()].filter(key => Object.hasOwn(row,key));
    const extra = Object.keys(row).filter(key => !columns.has(key));
    return Object.fromEntries([...keys,...extra].map(key => [columns.get(key) ?? key, row[key]]));
  }
  const data = Array.isArray(details) ? details.map(formatRow) : formatRow(details);
  renderReportPage(tab.document, 'Деталі відвантаження', ['№ ' + number, point].filter(Boolean).join(' · '), data);
}

async function openEmployeeReport(user, toast) {
  const tab = window.open('about:blank', '_blank');
  if (!tab) return toast('Дозвольте відкриття нової вкладки для звіту.');
  tab.opener = null;
  const doc = tab.document;
  doc.title = 'Звіт по роботі · ' + user;
  doc.body.textContent = 'Завантаження звіту…';
  try {
    const data = await warehouseRequest('employee', {type_request:'day_report', user});
    if (data?.success === false || data?.ok === false || data?.status === false || data?.Status === false) {
      throw new Error(data.message || data.Message || 'Не вдалося отримати звіт.');
    }
    if (!tab.closed) renderReportPage(doc, 'Звіт по роботі за день', user, employeeReportData(data), true);
  } catch (error) {
    if (!tab.closed) doc.body.textContent = error.message;
  }
}

// Approximate horizontal coverage until per-camera lens parameters are available.
function routeCameras(route, cameras, blocked) {
  const minCos = Math.cos(Math.PI / 4);
  const hits = [];
  for (const cam of cameras) {
    if (cam.exterior) continue;
    const norm = Math.hypot(cam.dx, cam.dz);
    search: for (const segment of route.points) {
      const steps = Math.max(1, Math.ceil(segment.distance / .5));
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const x = segment.x + (segment.endX - segment.x) * t;
        const z = segment.z + (segment.endZ - segment.z) * t;
        const dx = x - cam.x, dz = z - cam.z;
        const range = Math.hypot(dx, dz);
        if (cam.sees ? !cam.sees(x,z) : (range < .1 || range > 35 || dx * cam.dx + dz * cam.dz < minCos * range * norm)) continue;
        if (blocked(cam, x, z)) continue;
        hits.push({cam, distance:segment.start + segment.distance * t, range});
        break search;
      }
    }
  }
  return hits.sort((a,b) => a.distance - b.distance || a.range - b.range);
}

function taskDeliveryTime(number, today) {
  const key = deliveryDateKey(number);
  if (!key) return Infinity;
  const month = Math.floor(key / 100) - 1, day = key % 100;
  let nearest = Infinity;
  for (const offset of [-1,0,1]) {
    const date = new Date(today.getFullYear() + offset, month, day);
    if (date.getMonth() === month && Math.abs(date - today) < Math.abs(nearest - today)) {
      nearest = date.getTime();
    }
  }
  return nearest;
}

function groupAvailableTasks(response, today = new Date()) {
  const rows = response?.data ?? response;
  if (response?.status === false || !Array.isArray(rows)) {
    throw Error(response?.message || response?.errors?.[0] || 'Не вдалося отримати перелік задач.');
  }
  const networks = new Map();
  const compare = new Intl.Collator('uk', {numeric:true}).compare;
  for (const row of rows) {
    const doc = row?.doc_number;
    if (!Number.isSafeInteger(doc) && !(typeof doc === 'string' && doc.trim())) continue;
    const network = String(row.мережа ?? '').trim() || 'Без мережі';
    const number = String(row.number_delivery ?? '').trim() || 'Без номера відвантаження';
    if (!networks.has(network)) networks.set(network, new Map());
    const deliveries = networks.get(network);
    if (!deliveries.has(number)) {
      deliveries.set(number, {number, time:taskDeliveryTime(number,today), tasks:[]});
    }
    const guid = typeof row.doc_guid === 'string' ? row.doc_guid.trim() : '';
    deliveries.get(number).tasks.push({doc, guid, point:String(row.point_delivery ?? '').trim()});
  }
  return [...networks].sort(([a],[b]) => compare(a,b)).map(([name, deliveries]) => ({
    name, deliveries:[...deliveries.values()].sort((a,b) => a.time - b.time || compare(a.number,b.number))
  }));
}

function createTaskPicker(toast) {
  const dialog = document.getElementById('taskPicker');
  const tree = document.getElementById('taskTree');
  const status = dialog.querySelector('output');
  const close = dialog.querySelector('button');
  let revision = 0;
  dialog.oncancel = event => { if (close.disabled) event.preventDefault(); };
  function branch(parent, label, expanded) {
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = label;
    details.open = expanded;
    details.append(summary);
    parent.append(details);
    return details;
  }
  async function assign(user, doc, guid) {
    if (close.disabled || !guid) return;
    const publicMessage = text => String(text).replaceAll(guid, '№ ' + doc);
    close.disabled = true;
    tree.inert = true;
    dialog.scrollTop = 0;
    status.textContent = 'Призначення задачі № ' + doc + '…';
    try {
      const response = await warehouseRequest('employee', {type_request:'set_task_for_user', doc_guid:guid, user});
      const result = warehouseResult(response);
      if (result === true) {
        dialog.close();
        toast('Задачу № ' + doc + ' призначено · ' + user);
        return;
      }
      status.textContent = publicMessage(response?.message || response?.errors?.[0] ||
        (result === false ? 'Система відхилила призначення.' : 'Система не підтвердила призначення.'));
    } catch (error) {
      status.textContent = publicMessage(error.message);
    } finally {
      close.disabled = false;
      tree.inert = false;
    }
  }
  return async (user, workerType) => {
    const id = ++revision;
    document.getElementById('taskTitle').textContent = 'Призначити задачу · ' + user;
    tree.replaceChildren();
    status.textContent = 'Завантаження вільних задач…';
    dialog.showModal();
    dialog.scrollTop = 0;
    try {
      const response = await warehouseRequest('employee', {
        type_request:'get_unuse_tasks', type_worker:workerType
      });
      if (id !== revision || !dialog.open) return;
      const groups = groupAvailableTasks(response);
      status.textContent = groups.length ? 'Розгорніть відвантаження й натисніть задачу, щоб одразу призначити її.' :
        'Немає доступних задач із номером документа.';
      for (const group of groups) {
        const network = branch(tree, group.name, groups.length === 1);
        for (const delivery of group.deliveries) {
          const node = branch(network, delivery.number + ' · задач: ' + delivery.tasks.length, group.deliveries.length === 1);
          for (const {doc, guid, point} of delivery.tasks) {
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = (point || 'Без точки доставки') + ' · № ' + doc;
            button.disabled = !guid;
            if (!guid) button.textContent += ' · Призначення недоступне';
            button.onclick = () => assign(user, doc, guid);
            node.append(button);
          }
        }
      }
    } catch (error) {
      if (id === revision) status.textContent = error.message;
    }
  };
}

function createEmployeeActions(toast, showRoute) {
  const menu = document.getElementById('employeeMenu');
  const dialog = document.getElementById('employeeMessage');
  const form = dialog.querySelector('form');
  const {mode, message} = form.elements;
  const output = form.querySelector('output');
  const cancel = form.querySelector('[type=button]');
  const send = form.querySelector('[type=submit]');
  let user, pending = false;
  menu.onclick = e => { if (e.target === menu) menu.close(); };
  let selectedPerson;
  const openTasks = createTaskPicker(toast);
  const assign = document.getElementById('employeeAssign');
  assign.onclick = () => {
    menu.close();
    openTasks(user, selectedPerson.type);
  };
  document.getElementById('employeeRoute').onclick = () => {
    menu.close();
    showRoute(selectedPerson);
  };
  document.getElementById('employeeReport').onclick = () => {
    menu.close();
    openEmployeeReport(user, toast);
  };
  const needsText = type => ['text', 'speech', 'alert'].includes(type);
  function syncMode() {
    const required = needsText(mode.value);
    document.getElementById('employeeText').hidden = !required;
    message.required = required;
    message.disabled = !required || pending;
    mode.disabled = send.disabled = cancel.disabled = pending;
  }
  mode.onchange = syncMode;
  document.getElementById('employeeWrite').onclick = () => {
    menu.close();
    form.reset();
    output.textContent = '';
    document.getElementById('messageTitle').textContent = 'Повідомлення для ' + user;
    syncMode();
    dialog.showModal();
  };
  cancel.onclick = () => dialog.close();
  dialog.oncancel = e => { if (pending) e.preventDefault(); };
  form.onsubmit = async e => {
    e.preventDefault();
    if (pending) return;
    const type = mode.value;
    const text = needsText(type) ? message.value.trim() : '';
    if (needsText(type) && !text) {
      output.textContent = 'Введіть текст повідомлення.';
      return message.focus();
    }
    pending = true;
    syncMode();
    output.textContent = 'Надсилання…';
    try {
      const data = await warehouseRequest('employee', {type_request:'send_message', user, type, text});
      const result = warehouseResult(data);
      if (result === true) {
        dialog.close();
        const query = type === 'ping' || type === 'battery';
        if (query) toast(data?.message || 'Запит надіслано');
        else toast(type === 'signal' ? 'Сигнал надіслано' : 'Повідомлення надіслано');
      } else {
        output.textContent = data?.message || (result === false
          ? 'Система відхилила повідомлення.' : 'Система не підтвердила надсилання.');
      }
    } catch (error) {
      output.textContent = error.message;
    } finally {
      pending = false;
      syncMode();
    }
  };
  return (person, x, y) => {
    selectedPerson = person;
    user = person.user;
    assign.disabled = !user || !person.type;
    document.getElementById('employeeReport').disabled = !user;
    document.getElementById('employeeWrite').disabled = !user;
    document.getElementById('employeeName').textContent = person.name;
    menu.showModal();
    menu.style.left = Math.max(0, Math.min(x, innerWidth - menu.offsetWidth)) + 'px';
    menu.style.top = Math.max(0, Math.min(y, innerHeight - menu.offsetHeight)) + 'px';
  };
}
