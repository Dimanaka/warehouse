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
  return rows.map(row => {
    const code = String(row?.cell_id ?? '').trim();
    const time = formatPersonEvent(row?.date_event);
    const stamp = time ? Date.parse(row.date_event) : NaN;
    return {code, cell:code ? resolveCell(code) : null, time, stamp};
  }).sort((a,b) => (Number.isFinite(a.stamp) ? a.stamp : Infinity) -
                   (Number.isFinite(b.stamp) ? b.stamp : Infinity));
}

function createPalletHistory(resolveCell, showTrip) {
  const dialog = document.getElementById('palletHistory');
  const form = document.getElementById('historySearch');
  const input = form.elements.pallet;
  const status = dialog.querySelector('output');
  const list = dialog.querySelector('ol');
  let request = 0;
  dialog.onclose = () => { request++; };
  form.onsubmit = async event => {
    event.preventDefault();
    const id = ++request;
    const pallet = input.value.trim();
    list.replaceChildren();
    status.textContent = pallet ? 'Завантаження…' : 'Введіть штрихкод палети.';
    if (!pallet) return;
    try {
      const response = await warehouseRequest('history', {type_request:'get_history_info', pallet});
      if (id !== request || !dialog.open) return;
      const events = palletEvents(response, resolveCell);
      status.textContent = 'Палета ' + pallet + (events.length ? ' · Подій: ' + events.length : ' · Подій не знайдено');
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
          button.onclick = () => showTrip(pallet, previous, current);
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

function renderReportPage(doc, title, subtitle, data) {
  const add = (parent, tag, text) => {
    const el = doc.createElement(tag);
    if (text !== undefined) el.textContent = text;
    parent.append(el);
    return el;
  };
  const label = key => key.replaceAll('_', ' ');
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
      const table = add(add(parent, 'section'), 'table');
      const head = add(add(table, 'thead'), 'tr');
      for (const key of keys) add(head, 'th', label(key));
      const body = add(table, 'tbody');
      for (const row of value) {
        const tr = add(body, 'tr');
        for (const key of keys) render(add(tr, 'td'), Object.hasOwn(row, key) ? row[key] : null);
      }
    } else {
      for (const [key, item] of Object.entries(value)) {
        const block = add(parent, 'article');
        add(block, 'strong', label(key));
        render(add(block, 'div'), item);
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
    td,div,li{white-space:pre-wrap;overflow-wrap:anywhere} td{min-width:6em}
    @media print{section{overflow:visible}main{margin:0;padding:0}body{font-size:10pt}}
  `);
  doc.body.replaceChildren();
  const main = add(doc.body, 'main');
  add(main, 'h1', title);
  add(main, 'h2', subtitle);
  render(main, data);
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
    if (data?.success === false || data?.ok === false) {
      throw new Error(data.message || 'Не вдалося отримати звіт.');
    }
    if (!tab.closed) renderReportPage(doc, 'Звіт по роботі за день', user, data);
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
        if (range < .1 || range > 35 || dx * cam.dx + dz * cam.dz < minCos * range * norm) continue;
        if (blocked(cam, x, z)) continue;
        hits.push({cam, distance:segment.start + segment.distance * t, range});
        break search;
      }
    }
  }
  return hits.sort((a,b) => a.distance - b.distance || a.range - b.range);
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
    document.getElementById('employeeReport').disabled = !user;
    document.getElementById('employeeWrite').disabled = !user;
    document.getElementById('employeeName').textContent = person.name;
    menu.showModal();
    menu.style.left = Math.max(0, Math.min(x, innerWidth - menu.offsetWidth)) + 'px';
    menu.style.top = Math.max(0, Math.min(y, innerHeight - menu.offsetHeight)) + 'px';
  };
}
