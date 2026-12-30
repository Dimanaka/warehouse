// Print an isolated snapshot. Never clone live players, controls or scene canvases.
function warehousePdfButton(doc, snapshot, label = 'Зберегти в PDF') {
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = 'form-pdf';
  button.textContent = label;
  button.title = 'У вікні друку виберіть «Зберегти як PDF»';
  button.setAttribute('aria-label', 'Зберегти в PDF');
  button.addEventListener('click', async event => {
    event.stopPropagation();
    const {title, parts} = snapshot();
    const frame = doc.createElement('iframe');
    frame.title = title;
    frame.style.cssText = 'position:fixed;left:-3000px;top:0;width:1100px;height:800px;border:0';
    frame.setAttribute('aria-hidden','true');
    doc.body.append(frame);
    button.disabled = true;
    try {
      const target = frame.contentDocument;
      renderWarehousePdf(target, title, parts);
      await Promise.all(Array.from(target.images, img => img.decode().catch(()=>img.remove())));
      const win = frame.contentWindow;
      win.addEventListener('afterprint', () => setTimeout(()=>frame.remove(),0), {once:true});
      win.print();
      // Some browsers omit afterprint when the dialog is cancelled.
      setTimeout(()=>frame.remove(), 300000);
    } catch {
      frame.remove();
      doc.defaultView.alert('Не вдалося підготувати форму до друку. Спробуйте ще раз.');
    } finally {
      button.disabled = false;
    }
  });
  return button;
}

function renderWarehousePdf(doc, title, parts) {
  doc.title = title;
  doc.documentElement.lang = 'uk';
  const main = doc.createElement('main');
  const add = (tag,text) => {
    const element = doc.createElement(tag);
    element.textContent = text;
    main.append(element);
  };
  add('div','Склад 3D   ·   '+new Date().toLocaleString('uk-UA'));
  add('h1',title);
  function copy(node, parent) {
    if (node.nodeType === 3) {
      parent.append(node.data);
      return;
    }
    if (node.nodeType !== 1 || node.hidden || node.style.display === 'none') return;
    if (node.matches('script,style,iframe,form,input,select,textarea,video,svg,.inspector-toggle,#routePlayback,#wallStatus,#wallPage,#routeList a,#recordWall>small,#worksPager')) return;
    const dataButton = node.matches('#rampCarList button,#taskTree button');
    if (node.matches('button') && !dataButton) return;
    if (node.matches('canvas,img')) {
      const img = doc.createElement('img');
      if (node.matches('canvas')) {
        if (!node.hasAttribute('aria-label')) return;
        img.src = node.toDataURL();
        img.className = 'qr';
      } else {
        if (!node.complete || !node.naturalWidth) return;
        img.src = node.currentSrc || node.src;
      }
      parent.append(img);
      return;
    }
    // A normal block prints all nested rows even for collapsed details.
    const tag = dataButton ? 'p' : ({dialog:'section',details:'section',summary:'h3',a:'span'})[node.localName] || node.localName;
    const el = doc.createElement(tag);
    el.className = node.className;
    if (node.colSpan>1) el.colSpan=node.colSpan;
    if (node.rowSpan>1) el.rowSpan=node.rowSpan;
    for (const child of node.childNodes) copy(child,el);
    parent.append(el);
  }
  for (const part of parts) {
    if (typeof part==='string') add('h2',part);
    else if (part) copy(part,main);
  }
  const wide = [...main.querySelectorAll('tr')].some(row=>row.cells.length>5);
  const style = doc.createElement('style');
  style.textContent = `
    @page {size:A4 ${wide?'landscape':'portrait'};margin:13mm}
    body {margin:0;color:#152a40;font:10pt/1.4 Arial,sans-serif;overflow-wrap:anywhere}
    main>div:first-child {color:#466177;font-size:9pt}
    h1 {font-size:17pt;border-bottom:2px solid #22726d;padding-bottom:5pt;margin:5pt 0}
    h2,h3,h4,header {font-size:12pt;margin:9pt 0 4pt;color:#155e60}
    h1,h2,h3,h4,header,strong {break-after:avoid}
    section,article,output,small,strong {display:block;margin:4pt 0}
    table {width:100%;border-collapse:collapse;table-layout:fixed;font-size:${wide?'8.5':'9.5'}pt}
    thead {display:table-header-group}
    td,th {padding:4pt;border:1px solid #bbc9d2;text-align:left;vertical-align:top;white-space:pre-wrap}
    tr:not(:has(.breakdown,table)),li,.goods-row,.cell-row,img {break-inside:avoid}
    .breakdown {padding:0 6pt 6pt;border-left:2px solid #22726d}
    .goods-row,.cell-row {display:flex;align-items:center;justify-content:space-between;gap:9pt;padding:5pt 0;border-bottom:1px solid #ccd6de}
    .goods-row b {white-space:nowrap}
    img {max-width:40mm;max-height:34mm;object-fit:contain}
    img.qr {width:22mm;image-rendering:pixelated}
    li {padding:3pt 0} small {color:#405970} .badge {margin-left:8pt}
  `;
  doc.head.append(style);
  doc.body.append(main);
}

function installWarehousePdf() {
  const get = id=>document.getElementById(id);
  const button = (snapshot,label)=>warehousePdfButton(document,snapshot,label);
  get('closePallet').before(button(()=>({
    title:'Лист вкладення', parts:[get('palletContents')]
  }),'PDF'));
  const inspector = get('cell-inspector');
  inspector.append(button(()=>({
    title:inspector.classList.contains('pallet-mode')?'Готові палети':'Картка комірки',
    parts:inspector.classList.contains('pallet-mode') ? [get('palletCodes')] :
      [get('inspCode').textContent+' · '+get('inspStatusBadge').textContent,
       ...inspector.querySelectorAll(':scope > :not(summary,button)')]
  })));
  for (const [id,title] of Object.entries({
    palletHistory:'Історія палети',routeDialog:'Маршрут працівника',
    recordWall:'Зведення записів камер',rampCars:'Авто на рампі',taskPicker:'Доступні задачі'
  })) {
    const dialog=get(id);
    dialog.querySelector('header').append(button(()=>({
      title, parts:[...dialog.children].filter(el=>id!=='palletHistory'||el.localName!=='header')
    }),'PDF'));
  }
  get('worksResults').append(button(()=>({
    title:'Аналіз оптимальності наборів',
    parts:[get('worksPeriod'),get('worksSaving'),get('worksMetrics'),get('worksQuality'),
      get('worksResults').querySelector('details'),
      [get('worksResults').querySelector('button.primary')?.textContent,
       get('worksPager').hidden?'':get('worksPager').querySelector('span').textContent].filter(Boolean).join(' · '),
      get('worksItems')]
  }),'PDF поточної сторінки'));
}
