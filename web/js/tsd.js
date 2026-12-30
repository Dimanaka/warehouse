// Loaded only by the loopback test workstation.
function setupWarehouseTsd({canvas,scanTarget,keys,enter,leave}) {
  if (location.href.split(/[?#]/)[0] !== 'http://127.0.0.1:8765/test') return;
  const launch = document.createElement('button');
  launch.textContent = 'Режим працівника · ТСД';
  launch.className = 'primary';
  launch.style.cssText = 'width:100%;margin-top:8px';
  document.getElementById('receivingView').before(launch);
  const style = document.createElement('style');
  style.textContent = `
    #tsd {position:fixed;z-index:60;right:12px;bottom:10px;background:#111c25;
      color:#def4ff;border:2px solid #455867;border-radius:22px;padding:12px;
      width:min(92vw,348px,calc(56.25dvh - 84px));min-width:235px;
      max-height:calc(100dvh - 60px);overflow:auto;box-shadow:0 8px 32px #0009;font-size:12px}
    #tsd header,#tsd nav,#tsd form{display:flex;gap:5px;align-items:center}
    #tsd header strong{flex:1;color:#62e6cb;letter-spacing:1px}
    #tsd button{padding:6px;cursor:pointer}
    #tsd canvas{display:block;width:100%;touch-action:none;cursor:pointer;background:#070e16;margin:7px 0}
    #tsd nav button{flex:1}
    #tsd output{display:block;margin:6px 0;overflow-wrap:anywhere;line-height:1.35}
    #tsd form input{min-width:0}
    #tsd.compact{width:250px}
    #tsd.compact > :not(header){display:none}
    #tsd [data-choices] button{display:block;width:100%;text-align:left;margin-top:3px}
    body.tsd-on #crosshair{border-color:#6affdb;box-shadow:0 0 0 2px #123}
    body.tsd-on #minimap-box{display:none!important}
    body.tsd-on:not(.panel-closed) #tsd{right:380px}
    @media(max-width:760px){body.tsd-on:not(.panel-closed) #tsd{display:none}}
  `;
  document.head.append(style);
  const panel = document.createElement('aside');
  panel.id = 'tsd';
  panel.hidden = true;
  panel.innerHTML = `
    <header><strong>SAT · ТЕСТ</strong>
      <button data-start title="Відкрити SAT">SAT</button>
      <button data-mini title="Згорнути або розгорнути">−</button>
      <button data-close aria-label="Закрити ТСД">✕</button></header>
    <canvas width="540" height="960" aria-label="Екран Android"></canvas>
    <nav><button data-back>Назад</button><button data-scan>F · ШК</button>
      <button data-good>G · Товар</button></nav>
    <output role="status"></output>
    <div data-choices></div>
    <form><input aria-label="Штрихкод" placeholder="Ввести ШК вручну" required maxlength="128" autocomplete="off">
      <button class="primary">Скан</button></form>
    <output>Tab · приціл / курсор</output>`;
  document.body.append(panel);
  const get = s => panel.querySelector(s);
  const screen = get('canvas'), status = get('output'), choices = get('[data-choices]');
  const ctx = screen.getContext('2d');
  let socket, timer, down, compact = false, lastError = '';
  function send(data) {
    if (socket?.readyState !== WebSocket.OPEN) {
      status.textContent = 'Немає зв’язку. Натисніть SAT для повторного підключення.';
      return false;
    }
    socket.send(JSON.stringify(data));
    return true;
  }
  function frame() {
    if (panel.hidden) return;
    if (compact || document.hidden) timer = setTimeout(frame,500);
    else send({op:'frame'});
  }
  function connect() {
    clearTimeout(timer);
    socket?.close();
    lastError = '';
    status.textContent = 'Підключаю емулятор…';
    const ws = socket = new WebSocket('ws://127.0.0.1:8765/test/terminal');
    ws.onopen = () => {
      if (socket !== ws) return;
      status.textContent = 'F · комірка або палета. G · товар. До 5 м.';
      frame();
    };
    ws.onmessage = async event => {
      if (socket !== ws) return;
      if (typeof event.data === 'string') {
        const reply = JSON.parse(event.data);
        if (reply.error) status.textContent = lastError = reply.error;
        if (reply.ok === 'scan') status.textContent = 'ШК передано. Перевірте відповідь SAT.';
        return;
      }
      try {
        const bitmap = await createImageBitmap(event.data);
        if (socket === ws) ctx.drawImage(bitmap,0,0,screen.width,screen.height);
        bitmap.close();
      } finally {
        if (socket === ws && !panel.hidden) timer = setTimeout(frame,90);
      }
    };
    ws.onclose = () => {
      if (socket !== ws) return;
      clearTimeout(timer);
      ctx.clearRect(0,0,screen.width,screen.height);
      status.textContent = lastError || 'Немає зв’язку. Перевірте емулятор і закрийте інші сеанси ТСД.';
    };
  }
  function scan(code) {
    choices.replaceChildren();
    if (!code) { status.textContent = 'Штрихкод відсутній у звіті.'; return; }
    if (send({op:'scan',code:String(code)})) status.textContent = 'Передаю ШК…';
  }
  function aim(product) {
    choices.replaceChildren();
    const hit = scanTarget();
    if (!hit) { status.textContent = 'Наведіть центр прицілу на комірку чи палету з відстані до 5 м.'; return; }
    if (!product) return scan(hit.code);
    const goods = hit.goods.filter(item => item.barcode);
    if (goods.length < 2) return scan(goods[0]?.barcode);
    document.exitPointerLock?.();
    status.textContent = 'Виберіть товар · ' + hit.name;
    for (const item of goods) {
      const button = document.createElement('button');
      button.textContent = [item.sku,item.barcode].filter(Boolean).join(' · ');
      button.onclick = () => scan(item.barcode);
      choices.append(button);
    }
    choices.scrollIntoView({block:'nearest'});
  }
  const coords = event => {
    const r = screen.getBoundingClientRect();
    const clamp = x => Math.max(0, Math.min(1,x));
    return {x:clamp((event.clientX-r.left)/r.width), y:clamp((event.clientY-r.top)/r.height)};
  };
  screen.onpointerdown = e => {
    if (e.button !== 0) return;
    screen.setPointerCapture(e.pointerId);
    down = coords(e);
  };
  screen.onpointercancel = () => { down = null; };
  screen.onpointerup = e => {
    if (!down) return;
    const end = coords(e);
    const swipe = Math.hypot(end.x-down.x,end.y-down.y) > .025;
    send({op:swipe?'swipe':'tap',...down,x2:end.x,y2:end.y});
    down = null;
  };
  get('form').onsubmit = e => {
    e.preventDefault();
    scan(get('input').value.trim());
    get('input').value = '';
    get('input').blur();
  };
  get('[data-start]').onclick = () => socket?.readyState === WebSocket.OPEN ? send({op:'start'}) : connect();
  get('[data-back]').onclick = () => send({op:'back'});
  get('[data-scan]').onclick = () => aim(false);
  get('[data-good]').onclick = () => aim(true);
  function toggleMini() {
    compact = panel.classList.toggle('compact');
    get('[data-mini]').textContent = compact ? '+' : '−';
  }
  get('[data-mini]').onclick = toggleMini;
  get('[data-close]').onclick = () => {
    panel.hidden = true;
    document.body.classList.remove('tsd-on');
    clearTimeout(timer);
    socket?.close();
    socket = null;
    ctx.clearRect(0,0,screen.width,screen.height);
    choices.replaceChildren();
    get('input').value = '';
    keys.clear();
    leave();
  };
  launch.onclick = () => {
    if (compact) toggleMini();
    if (!panel.hidden) return;
    panel.hidden = false;
    document.body.classList.add('tsd-on');
    keys.clear();
    enter();
    connect();
  };
  window.addEventListener('keydown', e => {
    if (panel.hidden || document.querySelector('dialog[open]') || e.ctrlKey || e.altKey || e.metaKey ||
        e.target.matches('input,textarea,select') || !['Tab','KeyF','KeyG'].includes(e.code)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    if (e.code === 'Tab') {
      keys.clear();
      if (document.pointerLockElement) document.exitPointerLock();
      else canvas.requestPointerLock?.();
    } else {
      if (compact) toggleMini();
      aim(e.code === 'KeyG');
    }
  },true);
}
