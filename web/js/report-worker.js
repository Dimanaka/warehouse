// Отримуємо звіт через локальний сервер. Авторизація залишається на сервері.
importScripts('./ramps-layer.js','./packing-layer.js','./report-data.js');

let codes, addrToIndex, dockCount, previous;
self.onmessage = async ({data}) => {
  if (data.codes) {
    codes = data.codes;
    dockCount = data.dockCount;
    addrToIndex = new Map(codes.map((code,i)=>[code,i]));
    if (data.file) {
      try {
        const input = JSON.parse(await data.file.text());
        const parsed = input?.data != null ? warehousePayload(input) : input;
        postMessage({report:prepareReport(parsed,addrToIndex,codes,dockCount)});
      } catch (error) {
        postMessage({error:error.message});
      }
    }
    return;
  }
  try {
    const result = data.payload;
    if (!result || typeof result !== 'object') throw Error('Некоректні дані оновлення сервера.');
    if (result?.data == null) throw Error('У відповіді API немає даних у полі data.');
    const payload = warehousePayload(result);
    const {cells,...report} = prepareReport(payload,addrToIndex,codes,dockCount);
    const full = previous?.revision !== data.revision;
    const snapshot = {revision:data.revision+1, cells:new Map()};
    let batch = [];
    function add(row) {
      batch.push(row);
      if (batch.length === 256) {
        postMessage({batch});
        batch = [];
      }
    }
    for (const [index,row] of cells) {
      const key = JSON.stringify(row);
      snapshot.cells.set(index,key);
      if (full || previous.cells.get(index)!==key) add(row);
    }
    if (!full) {
      for (const index of previous.cells.keys()) {
        if (!cells.has(index)) add(['',index,'free']);
      }
    }
    for (const field of ['workers','nextRamps','incoming','ready']) {
      snapshot[field] = JSON.stringify(report[field]);
      if (!full && snapshot[field]===previous[field] &&
          (field!=='incoming' || report.receivingBarcode===previous.receivingBarcode)) {
        delete report[field];
      }
    }
    snapshot.receivingBarcode = report.receivingBarcode;
    snapshot.deliveryInfo = JSON.stringify([...report.deliveryInfo]);
    if (!full && snapshot.deliveryInfo === previous.deliveryInfo) delete report.deliveryInfo;
    snapshot.json = JSON.stringify(payload);
    const file = full || previous.json!==snapshot.json
      ? new Blob([snapshot.json],{type:'application/json'}) : null;
    postMessage({report,full,batch,file});
    previous = snapshot;
  } catch (error) {
    postMessage({error:error.message || 'Помилка обробки звіту.'});
  }
};
