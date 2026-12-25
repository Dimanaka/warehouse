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
  function parse(text) {
    const urls = new Map();
    const baseUrl = resolveBaseUrl(window.warehouseConfig?.cameraUrl);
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

function cameraRecordingUrl(id, start, end) {
  const live = cameraStreams(id);
  if (!live || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  const utc = ms => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const url = new URL(live);
  url.pathname = new URL('record.html', url).pathname;
  const paddingMs = 30_000;
  url.searchParams.set('start', utc(start - paddingMs));
  url.searchParams.set('end', utc(Math.ceil(end / 1000) * 1000 + paddingMs));
  return url.href;
}
