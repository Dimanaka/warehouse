function setupWorksPanel(getLayout) {
  const byId = id => document.getElementById(id);
  const panel = byId('side-panel');
  const tabs = byId('panelPages').querySelectorAll('button');
  for (const tab of tabs) tab.onclick = () => {
    for (const other of tabs) {
      const active = tab === other;
      byId(other.getAttribute('aria-controls')).hidden = !active;
      other.setAttribute('aria-pressed', String(active));
      other.classList.toggle('primary', active);
    }
    panel.scrollTop = 0;
  };
  const form = byId('worksForm'), cancel = byId('worksCancel');
  const status = byId('worksStatus'), results = byId('worksResults');
  const items = byId('worksItems'), pager = byId('worksPager');
  const [prev,next] = pager.querySelectorAll('button');
  const {date_begin:begin,date_end:end} = form.elements;
  const today = new Date();
  end.value = recordingLocalTime(today.getTime()).slice(0,10);
  today.setDate(today.getDate() - 6);
  begin.value = recordingLocalTime(today.getTime()).slice(0,10);
  const number = n => n.toLocaleString('uk-UA', {maximumFractionDigits:1});
  const meters = n => number(n) + ' м';
  let worker, stats, section, page;
  function busy(active) {
    begin.disabled = end.disabled = form.querySelector('button').disabled = active;
    cancel.hidden = !active;
  }
  function stop(message) {
    worker?.terminate();
    worker = null;
    busy(false);
    results.hidden = true;
    status.textContent = message;
  }
  cancel.onclick = () => stop('Аналіз скасовано.');
  function requestPage(key, index) {
    if (index < 0 || (index > 0 && index*10 >= (key === 'moves' ? stats.moves : stats.routes))) return;
    section = key;
    page = index;
    byId('worksMoves').classList.toggle('primary', key === 'moves');
    byId('worksTasks').classList.toggle('primary', key === 'details');
    worker.postMessage({section, page});
  }
  byId('worksMoves').onclick = () => requestPage('moves',0);
  byId('worksTasks').onclick = () => requestPage('details',0);
  prev.onclick = () => requestPage(section,page-1);
  next.onclick = () => requestPage(section,page+1);

  function renderPage(data) {
    if (data.section !== section || data.page !== page) return;
    items.replaceChildren();
    const count = section === 'moves' ? stats.moves : stats.routes;
    pager.hidden = count <= 10;
    prev.disabled = page === 0;
    next.disabled = (page+1)*10 >= count;
    pager.querySelector('span').textContent = (page+1) + ' / ' + Math.ceil(count/10);
    if (!count) items.textContent = 'Серед перевірених варіантів немає перестановок зі скороченням шляху.';
    for (const item of data.items) {
      const article = document.createElement('article');
      function line(tag, text) {
        const node = document.createElement(tag);
        node.textContent = text;
        article.append(node);
        return node;
      }
      if (section === 'moves') {
        const {a,b,saved,reason} = item;
        line('strong', (b.good ? 'Обмін' : 'Перенесення') + ' · економія ' + meters(saved) + ' за період');
        for (const [cell,target] of [[a,b],[b,a]]) {
          if (!cell.good) continue;
          line('div', '«' + cell.good + '» ' + cell.code + ' → ' + target.code +
            (target.good ? '' : ' (вільна)'));
          line('small', 'Звернень тут: ' + number(cell.visits) + ' із ' +
            number(cell.total) + ' до товару. Кількість за звітом: ' + (cell.qty === null ? '—' : number(cell.qty)));
          if (cell.scaleLegs) line('small', 'Переходів до або від ваг: ' + number(cell.scaleLegs) +
            '. Відстань: ' + meters(cell.toScales) + ' → ' + meters(target.toScales) + '.');
          const impact = cell.saved < 0 ? 'Додатковий шлях: ' : 'Скорочення шляху: ';
          line('small', impact + meters(Math.abs(cell.saved))).classList.toggle('loss', cell.saved < 0);
        }
        if (reason.near !== 'Ваги') line('div', 'Переходів між ' + reason.from + ' і ' + reason.near +
          ': ' + number(reason.count) + '. Кожен стане коротшим на ' + meters(reason.drop) + '.');
        line('small', 'Від цієї зміни коротших маршрутів: ' + number(item.improved) +
          ', довших: ' + number(item.worse) + '.');
      } else {
        line('div', item.task + ' · ' + item.worker + (item.type ? ' · ' + item.type : ''));
        line('small', 'Подій: ' + number(item.count) + ' · Переходів: ' + number(item.legs));
        const text = item.legs ? meters(item.before) + ' → ' + meters(item.after) : 'Недостатньо переходів';
        const metric = line('strong', text);
        if (item.saved < -0.001) metric.className = 'loss';
        const sequence = line('details','');
        const title = document.createElement('summary');
        title.textContent = 'Порядок комірок';
        sequence.append(title, 'За звітом: ' + item.sequence.join(' → '));
        if (item.proposed.some((code,i) => code !== item.sequence[i])) {
          const proposal = document.createElement('div');
          proposal.textContent = 'Після зміни: ' + item.proposed.join(' → ');
          sequence.append(proposal);
        }
      }
      items.append(article);
    }
    if (panel.scrollTop > items.offsetTop) panel.scrollTop = items.offsetTop - 90;
  }

  form.onsubmit = event => {
    event.preventDefault();
    if (begin.value > end.value) {
      status.textContent = 'Дата кінця має бути не раніше дати початку.';
      return;
    }
    stop('Завантажую роботи за період…');
    if (location.protocol === 'file:') return stop('Для аналізу відкрийте склад через сервер.');
    busy(true);
    const request = {type_request:'get_works_info_by_period', date_begin:begin.value, date_end:end.value};
    try {
      const active = new Worker('./js/works-worker.js');
      worker = active;
      active.onerror = () => {
        if (worker === active) stop('Помилка обробки. Спробуйте коротший період або перевірте доступ до сервера.');
      };
      active.onmessage = ({data}) => {
        if (worker !== active) return;
        if (data.error) return stop(data.error);
        if (data.progress) { status.textContent = data.progress; return; }
        if (data.items) return renderPage(data);
        stats = data.summary;
        if (!stats.rows) return stop('У вибраному періоді немає робіт.');
        if (!stats.routes) return stop('Не знайдено рядків із задачею, працівником і коректним часом.');
        busy(false);
        status.textContent = '';
        results.hidden = false;
        byId('worksPeriod').textContent = request.date_begin + ' — ' + request.date_end;
        const saved = stats.before - stats.after;
        byId('worksSaving').textContent = stats.before > 0 ?
          'Можна скоротити шлях на ' + meters(saved) + ' (' + number(100*saved/stats.before) + '%)' :
          'Недостатньо переходів для оцінки відстані';
        byId('worksMetrics').textContent = [
          'Ваги → комірки → ваги за період: ' + meters(stats.before) + ' → ' + meters(stats.after),
          'Задач: ' + number(stats.tasks) + ' · Товарів: ' + number(stats.goods),
          'Переходів: ' + number(stats.legs) + ' · Пропозицій: ' + stats.moves,
          'Маршрутів: ' + number(stats.routes) + '. Коротших: ' + stats.improved + ', довших: ' + stats.worse
        ].join('\n');
        byId('worksQuality').textContent = 'Рядків: ' + number(stats.rows) + '. Пропущено: ' +
          number(stats.skipped) + '. Невідомих адрес: ' + number(stats.unknown) +
          '. Збігів часу в різних місцях: ' + number(stats.ties) + '.';
        requestPage('moves',0);
      };
      active.postMessage({url:location.pathname.startsWith('/test') ? '/test/api/works' : '/api/works',
        request, ...getLayout()});
    } catch (error) { stop(error.message); }
  };
}
