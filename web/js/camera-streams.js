// Camera definitions are loaded from ./data/cameras.txt (not committed to git).
const cameraStreams = (() => {
  function resolveBaseUrl(cameraUrl) {
    const raw = (cameraUrl || '').trim();
    if (!raw) return null;
    const withScheme = /^https?:\/\//i.test(raw) ? raw : 'http://' + raw;
    try {
      const base = new URL(withScheme);
      if (!base.pathname.endsWith('/')) base.pathname += '/';
      return base.href;
    } catch {
      return null;
    }
  }
  function isLocalHost(host) {
    const h = (host || '').toLowerCase();
    if (!h || h === 'localhost' || h === '::1' || h === '[::1]' || h.endsWith('.local') || !h.includes('.')) {
      return true;
    }
    const ipv4 = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
    if (!ipv4) return false;
    const [, a, b] = ipv4.map(Number);
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  function parse(text) {
    const urls = new Map();
    const cfg = window.warehouseConfig || {};
    const selectedUrl = (cfg.cameraLocalUrl && isLocalHost(location.hostname))
      ? cfg.cameraLocalUrl
      : cfg.cameraUrl;
    const baseUrl = resolveBaseUrl(selectedUrl);
    if (!baseUrl) return urls;
    for (const rawLine of text.trim().split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const parts = line.split(';').map(v => v.trim());
      const [channel, recorder, name] = parts.length >= 4 ? parts.slice(1, 4) : parts;
      const match = /^VK-?(\d+)$/i.exec(name || '');
      if (!match || !/^\d+$/.test(channel || '') || !/^\d+$/.test(recorder || '')) continue;
      const url = new URL('player/live.html', baseUrl);
      url.searchParams.set('reg', recorder);
      url.searchParams.set('ch', channel);
      urls.set(Number(match[1]), url.href);
    }
    return urls;
  }
  let urls = new Map();
  if (location.protocol !== 'file:') {
    fetch('./data/cameras.txt', { cache: 'no-store' })
      .then(response => {
        if (!response.ok) throw Error(response.status);
        return response.text();
      })
      .then(text => { urls = parse(text); })
      .catch(error => console.warn('Не вдалося завантажити параметри камер (./data/cameras.txt)', error));
  }
  return id => urls.get(Number(id.slice(2)));
})();

function recordingLocalTime(ms) {
  const date = new Date(ms);
  return new Date(ms - date.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
}

function cameraRecordingUrl(id, start, end, paddingMs = 30_000) {
  const live = cameraStreams(id);
  if (!live || !Number.isFinite(start) || !Number.isFinite(end) || end < start || (end === start && !paddingMs)) return null;
  // Preserve the displayed clock time and the recorder's required Z suffix.
  const archiveTime = ms => recordingLocalTime(ms).replace(/[-:]/g, '') + 'Z';
  const url = new URL(live);
  url.pathname = new URL('record.html', url).pathname;
  url.searchParams.set('start', archiveTime(start - paddingMs));
  url.searchParams.set('end', archiveTime(Math.ceil(end / 1000) * 1000 + paddingMs));
  return url.href;
}

// Hits are ordered by distance to the first visible point on the route.
function recordingGroups(matches, length, start, end) {
  const groups = [];
  const minute = 60000;
  for (const hit of matches) {
    const elapsed = length > 0 ? (end - start) * (hit.distance / length) : 0;
    const index = Math.min(Math.floor(elapsed / minute), Math.ceil((end - start) / minute) - 1);
    const from = start + index * minute;
    if (groups.at(-1)?.start !== from) {
      groups.push({start:from, end:Math.min(end, from + minute), hits:[]});
    }
    groups.at(-1).hits.push(hit);
  }
  return groups;
}

function recordingPeriod(start, end) {
  const format = ms => new Date(ms).toLocaleString('uk-UA', {
    day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit', second:'2-digit'
  });
  return format(start) + ' – ' + format(end);
}

function recordingButton(label, hits, start, end, events = []) {
  const recordings = hits.map(({cam}) => ({cam, url:cameraRecordingUrl(cam.id, start, end)}))
    .filter(item => item.url);
  const button = document.createElement('button');
  button.textContent = label + ' (' + recordings.length + '/' + hits.length + ')';
  button.disabled = !recordings.length;
  button.onclick = () => showRecordings(recordings, start, end, events);
  return button;
}

function showRecordings(recordings, start, end, events = []) {
  const wall = document.getElementById('recordWall');
  const grid = document.getElementById('recordGrid');
  const totals = document.getElementById('wallTotals');
  function updateTotals() {
    const expanded = totals.querySelector('details')?.open ?? true;
    const selected = events.filter(event => event.stamp >= left && event.stamp <= right);
    renderPalletSummary(totals, selected, 'Збирання за час запису');
    if (totals.firstElementChild) totals.firstElementChild.open = expanded;
    else if (events.length && !selected.length) totals.textContent = 'У цьому інтервалі немає подій палети.';
  }
  const prev = document.getElementById('wallPrev');
  const next = document.getElementById('wallNext');
  const size = 4;
  let page = 0;
  const controls = document.getElementById('wallControls');
  const from = document.getElementById('wallFrom');
  const to = document.getElementById('wallTo');
  const status = document.getElementById('wallStatus');
  const initialStart = Math.floor(start / 1000) * 1000 - 30000;
  const initialEnd = Math.ceil(end / 1000) * 1000 + 30000;
  let left = initialStart, right = initialEnd;
  function applyInterval(a, b) {
    if (!Number.isFinite(a) || !Number.isFinite(b) || a >= b) {
      status.textContent = 'Кінець має бути пізніше початку. Інтервал не змінено.';
      return;
    }
    left = a;
    right = b;
    updateTotals();
    render();
  }
  controls.onsubmit = event => {
    event.preventDefault();
    applyInterval(Date.parse(from.value), Date.parse(to.value));
  };
  controls.onclick = async event => {
    const button = event.target.closest('button[type="button"]');
    if (!button) return;
    const {pad, shift, reset, media} = button.dataset;
    if (reset !== undefined) return applyInterval(initialStart, initialEnd);
    if (pad) return applyInterval(left - pad * 1000, right + pad * 1000);
    if (shift) return applyInterval(left + shift * 1000, right + shift * 1000);
    const frames = [...grid.querySelectorAll('iframe')];
    const results = await Promise.allSettled(frames.map(async frame => {
      const video = frame.contentDocument?.querySelector('video');
      if (!video) throw Error('Video unavailable');
      return video[media]();
    }));
    if (!grid.contains(frames[0])) return;
    const count = results.filter(r => r.status === 'fulfilled').length;
    status.textContent = 'Команду виконано для ' + count + ' з ' + frames.length + ' камер.' +
      (count < frames.length ? ' Для решти скористайтеся керуванням у програвачі.' : '');
  };
  function render() {
    from.value = recordingLocalTime(left);
    to.value = recordingLocalTime(right);
    document.getElementById('wallTitle').textContent = recordingPeriod(left, right);
    status.textContent = 'Місцевий час браузера. Зміна інтервалу перезавантажує записи. Пауза й відтворення залежать від доступу до відео.';
    grid.replaceChildren();
    const pages = Math.ceil(recordings.length / size);
    prev.disabled = page === 0;
    next.disabled = page === pages - 1;
    document.getElementById('wallPage').textContent = (page + 1) + ' / ' + pages;
    for (const {cam} of recordings.slice(page * size, (page + 1) * size)) {
      const url = cameraRecordingUrl(cam.id, left, right, 0);
      const tile = document.createElement('section');
      const link = document.createElement('a');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = cam.id + ' · ' + cam.zone + ' ↗';
      const frame = document.createElement('iframe');
      frame.title = 'Архів ' + cam.id;
      frame.allow = 'autoplay; fullscreen';
      frame.referrerPolicy = 'no-referrer';
      frame.src = url;
      tile.append(link, frame);
      grid.append(tile);
    }
    wall.scrollTop = 0;
  }
  prev.onclick = () => { page--; render(); };
  next.onclick = () => { page++; render(); };
  wall.onclose = () => {
    totals.replaceChildren();
    grid.replaceChildren();
    controls.onclick = controls.onsubmit = null;
    prev.onclick = next.onclick = null;
  };
  render();
  updateTotals();
  wall.showModal();
}
