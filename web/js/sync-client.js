// Зберігаємо тільки звіт, який успішно застосовано до сцени.
let reportFile;
function setReportFile(file) {
  reportFile = file;
  document.getElementById('jsonDownload').disabled = false;
}
document.getElementById('jsonDownload').onclick = () => {
  if (!reportFile) return;
  const link = document.createElement('a');
  link.href = URL.createObjectURL(reportFile);
  link.download = 'warehouse.json';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
};

function prepareFile(file,codes,dockCount) {
  return new Promise((resolve,reject) => {
    const worker = new Worker('./js/report-worker.js');
    worker.onmessage = ({data}) => {
      worker.terminate();
      if (data.error) reject(Error(data.error));
      else resolve(data.report);
    };
    worker.onerror = worker.onmessageerror = () => {
      worker.terminate();
      reject(Error('Не вдалося обробити файл у фоновому режимі.'));
    };
    worker.postMessage({file,codes,dockCount});
  });
}

async function startWarehouseSync({codes,dockCount,revision,commit}) {
  const isTestMode = location.pathname === '/test';
  if (isTestMode) document.title = 'Склад 3D (Тест)';
  const modePrefix = isTestMode ? 'Тестовий режим · ' : '';
  const el = id => document.getElementById(id);
  const status = el('syncStatus');
  let busy = false, pendingPayload = null, pendingSerialized = null, socket;
  let activePayload = null;

  let worker;
  function loadReport(payload) {
    const base = revision();
    if (!worker) {
      worker = new Worker('./js/report-worker.js');
      worker.postMessage({codes,dockCount});
    }
    return new Promise((resolve,reject) => {
      const rows = [];
      function fail(error) {
        worker.terminate();
        worker = null;
        reject(error);
      }
      worker.onerror = worker.onmessageerror = () => fail(Error('Помилка обробки оновлення. Перезапустіть server/app.py.'));
      worker.onmessage = ({data}) => {
        if (data.error) {
          fail(Error(data.error));
          return;
        }
        rows.push(...data.batch);
        if (!data.report) return;
        try {
          if (base !== revision()) throw Error('Звіт пропущено, оскільки дані змінилися під час запиту.');
          commit(data.report,rows,data.full);
          if (data.file) setReportFile(data.file);
          worker.onmessage = null;
          resolve();
        } catch (error) {
          fail(error);
        }
      };
      worker.postMessage({payload,revision:base});
    });
  }

  function display(message, error = false) {
    status.textContent = message;
    status.style.color = error ? '#fca5a5' : '#a5e7fa';
  }

  async function applyPayload(payload) {
    const serialized = JSON.stringify(payload);
    if (serialized === activePayload || serialized === pendingSerialized) return;
    if (busy) {
      pendingPayload = payload;
      pendingSerialized = serialized;
      return;
    }
    busy = true;
    activePayload = serialized;
    try {
      await loadReport(payload);
      el('syncInfo').textContent = modePrefix + 'Останній звіт · ' + new Date().toLocaleTimeString('uk-UA');
      display('Дані складу оновлено');
    } catch (error) {
      display(error.message, true);
    } finally {
      busy = false;
      activePayload = null;
      if (pendingPayload) {
        const next = pendingPayload;
        pendingPayload = null;
        pendingSerialized = null;
        applyPayload(next);
      }
    }
  }

  function connect() {
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsPath = isTestMode ? '/test/ws/report' : '/ws/report';
    socket = new WebSocket(protocol + '//' + location.host + wsPath);
    socket.onopen = () => display('З’єднання із сервером оновлень встановлено');
    socket.onmessage = event => {
      try {
        const payload = JSON.parse(event.data);
        if (isTestMode && typeof payload?.tsdSyncError === 'string') {
          display(payload.tsdSyncError, true);
          return;
        }
        applyPayload(payload);
      } catch (error) {
        display(error.message, true);
      }
    };
    socket.onerror = () => display('Помилка WebSocket-з’єднання', true);
    socket.onclose = () => {
      display('З’єднання втрачено. Повторна спроба…', true);
      const reconnectSeconds = window.warehouseConfig?.reconnectSeconds ?? 3;
      setTimeout(connect, reconnectSeconds * 1000);
    };
  }

  el('syncControls').hidden = false;
  el('syncInfo').textContent = modePrefix + 'Оновлення керує сервером';
  connect();
}
