// Рампи впорядковані за ID справа наліво при погляді з двору.
const rampStates = {
  open: { title: 'Відчинена', color: '#41e6ab' },
  close: { title: 'Зачинена', color: '#ff827a' },
  unknown: { title: 'Немає даних', color: '#b0bfd1' }
};

function readRampStates(records, count) {
  if (!Array.isArray(records)) throw Error('Поле ramps має містити масив.');
  const result = Array.from({ length: count }, () => ({
    status: 'unknown', car_number: '', weight: null, driver: '', palletCount: 0
  }));
  for (const record of records) {
    const index = Number(record?.id) - 1;
    if (!Number.isInteger(index) || index < 0 || index >= count) continue;
    const value = String(record.status).trim().toLowerCase();
    const raw = String(record.weight ?? '').trim().replace(',', '.');
    const weight = Number(raw);
    result[index] = {
      status: value === 'open' || value === 'close' ? value : 'unknown',
      car_number: String(record.car_number ?? '').trim(),
      weight: raw && Number.isFinite(weight) && weight >= 0 ? weight : null,
      driver: String(record.driver ?? '').trim(),
      palletCount: 0
    };
    if (record.plan_pallets != null || record.fact_pallets != null || record.pallets != null) {
      result[index].cargo = {plan:record.plan_pallets, fact:record.fact_pallets, legacy:record.pallets};
    }
  }
  return result;
}

function vehicleSpec(weight) {
  if (weight != null && weight <= 3.5) {
    return { van: true, scale: 1, width: 1.84, height: 2.01, length: 4.87 };
  }
  const scale = weight != null && weight <= 10 ? 0.81 : 1;
  return { van: false, scale, width: 2.62 * scale, height: 3.95 * scale, length: 10.59 * scale };
}

// Локальні координати кузова: від воріт (+Z) до кабіни.
function truckPalletPosition(truck, dockX, outerZ) {
  const {van, scale} = vehicleSpec(truck.weight);
  const width = van ? 1.36 : 2.28;
  const length = van ? 1.86 : 7.36;
  const front = van ? 2.28 : 7.80;
  const columns = Math.max(van ? 1 : 2, Math.round(Math.sqrt(truck.count * width / length)));
  const rows = Math.ceil(truck.count / columns);
  const pitch = Math.min(width / columns, length / rows, 1.12);
  const offset = (truck.slot % columns - (columns-1)/2) * width / columns;
  return {
    x:dockX + offset*scale, z:outerZ + (front - (Math.floor(truck.slot/columns)+.5)*pitch)*scale,
    y:(van ? .86 : 1.12)*scale, maxHeight:(van ? .95 : 2.62)*scale,
    size:pitch*scale, sign:offset < 0 ? -1 : 1
  };
}

function truckDetails(record) {
  const weight = record.weight == null ? '' : record.weight.toLocaleString('uk-UA') + ' т';
  const load = record.loadPercent == null ? (record.palletCount && 'Палет: ' + record.palletCount)
    : record.loadedCount + '/' + record.palletCount + ' · ' + record.loadPercent.toLocaleString('uk-UA') + '%';
  return [record.car_number, weight, load].filter(Boolean).join(' · ');
}

function createRampCarPicker(toast) {
  const dialog = document.getElementById('rampCars');
  const title = document.getElementById('rampCarTitle');
  const list = document.getElementById('rampCarList');
  const status = dialog.querySelector('output');
  const close = dialog.querySelector('button');
  const search = dialog.querySelector('input');
  let session = 0, saving = false;
  close.onclick = () => dialog.close();
  dialog.oncancel = event => { if (saving) event.preventDefault(); };
  search.oninput = () => {
    const query = search.value.trim().toLowerCase();
    let count = 0;
    for (const button of list.children) {
      button.hidden = !button.textContent.toLowerCase().includes(query);
      if (!button.hidden) count++;
    }
    status.textContent = count ? 'Виберіть авто, щоб одразу призначити його на рампу.' : 'За запитом нічого не знайдено.';
  };

  async function assign(rampId, car) {
    if (saving || !dialog.open) return;
    saving = true;
    close.disabled = search.disabled = true;
    for (const button of list.children) button.disabled = true;
    status.textContent = 'Призначення авто…';
    try {
      const result = await warehouseRequest('ramp', {
        type_request:'set_car_to_ramp', doc_id:car.doc_id, ramp_id:rampId
      });
      const confirmed = warehouseResult(result);
      if (confirmed === true) {
        dialog.close();
        toast('Авто призначено на рампу №' + rampId);
      } else {
        status.textContent = result?.message || (confirmed === false
          ? 'Система відхилила призначення авто.' : 'Система не підтвердила призначення. Перевірте стан рампи.');
      }
    } catch (error) {
      status.textContent = error.message;
    } finally {
      saving = false;
      close.disabled = search.disabled = false;
      for (const button of list.children) button.disabled = false;
    }
  }

  return async rampId => {
    if (dialog.open || saving) return;
    const current = ++session;
    title.textContent = 'Рампа №' + rampId + ' · Призначити авто';
    status.textContent = 'Завантаження списку авто…';
    list.replaceChildren();
    search.value = '';
    search.hidden = true;
    dialog.showModal();
    try {
      const result = await warehouseRequest('ramp', {type_request:'get_cars_to_ramp'});
      if (!dialog.open || current !== session) return;
      if (!Array.isArray(result?.data)) throw Error(result?.message || 'Система не повернула список авто.');
      for (const car of result.data) {
        if (typeof car?.route_doc !== 'string' || !car.route_doc.trim() ||
            typeof car.doc_id !== 'string' || !car.doc_id.trim()) continue;
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = car.route_doc;
        button.onclick = () => assign(rampId, car);
        list.appendChild(button);
      }
      if (!list.children.length) {
        status.textContent = result.data.length ? 'У списку немає коректних записів авто.' : 'Немає доступних авто.';
        return;
      }
      search.hidden = false;
      search.oninput();
      search.focus();
    } catch (error) {
      if (current === session) status.textContent = error.message;
    }
  };
}

function createRampLayer(docks, wallZ, outerZ, visit, chooseCar) {
  let states = readRampStates([], docks.length);
  const controls = document.getElementById('rampList');
  const buttons = docks.map((dock, i) => {
    const button = document.createElement('button');
    button.onclick = () => visit(i, states[i]);
    button.title = 'Правий клік — призначити авто';
    button.oncontextmenu = event => {
      event.preventDefault();
      chooseCar(i);
    };
    button.style.cssText = 'font-size:11px;padding:7px 2px;white-space:pre-line;overflow-wrap:anywhere;line-height:1.45';
    controls.appendChild(button);
    return button;
  });
  const gates = [];
  const legend = document.getElementById('loadLegend');
  function updateLegend() {
    legend.hidden = !states.some((r,i) => r.loadPercent != null && (!docks[i].leased || leasedVisible));
  }
  const progress = docks.map(() => {
    const bar = document.createElement('progress');
    bar.max = 100;
    bar.style.cssText = 'display:block;width:100%;height:8px;margin-top:5px;accent-color:#22c55e';
    bar.setAttribute('aria-label','Завантаження автомобіля');
    return bar;
  });
  let leasedVisible = false;
  function showLeased(visible) {
    leasedVisible = visible;
    updateLegend();
    docks.forEach((dock, i) => {
      if (dock.leased) buttons[i].hidden = !visible;
    });
  }
  function update(next) {
    next.forEach((record, i) => {
      const { status } = record;
      const { title, color } = rampStates[status];
      const heading = '№ ' + (i + 1) + (docks[i].small ? ' (мала)' : '') + ' · ' + title + (docks[i].leased ? '\nАРЕНДА' : '');
      buttons[i].textContent = record.car_number || record.palletCount
        ? [heading, truckDetails(record), record.driver].filter(Boolean).join('\n') : heading;
      if (record.loadPercent != null) {
        progress[i].value = record.loadPercent;
        buttons[i].appendChild(progress[i]);
      }
      buttons[i].style.color = color;
      buttons[i].style.borderColor = docks[i].leased ? '#ffcc59' : color;
      if (docks[i].leased) buttons[i].style.background = '#522627';
      if (gates[i]) gates[i].set(record);
    });
    states = next;
    updateLegend();
  }

  function draw(ctx, mapX, mapZ, detailed) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 11px sans-serif';
    docks.forEach(({ x, width: gateWidth }, i) => {
      if (docks[i].leased && !leasedVisible) return;
      const cx = mapX(x), y = mapZ(outerZ);
      const width = mapX(x + gateWidth / 2) - mapX(x - gateWidth / 2);
      const state = rampStates[states[i].status];
      if (docks[i].leased) {
        const height = mapZ(outerZ + 14) - y;
        ctx.save();
        ctx.translate(cx, y);
        ctx.beginPath();
        ctx.rect(-width / 2, 0, width, height);
        ctx.clip();
        ctx.fillStyle = '#572929';
        ctx.fillRect(-width / 2, 0, width, height);
        ctx.strokeStyle = '#ac5347';
        ctx.lineWidth = 2;
        for (let j = -width; j < height; j += 8) {
          ctx.beginPath();
          ctx.moveTo(-width / 2, j + width);
          ctx.lineTo(width / 2, j);
          ctx.stroke();
        }
        ctx.restore();
      }
      ctx.fillStyle = state.color;
      ctx.fillRect(cx - width / 2, y - 3, width, 4);
      if (states[i].car_number || states[i].palletCount) {
        const spec = vehicleSpec(states[i].weight);
        const w = width / gateWidth * spec.width, length = mapZ(outerZ + spec.length) - y;
        ctx.fillStyle = spec.van ? '#2187b8' : '#cbd5e1';
        ctx.fillRect(cx - w / 2, y + 2, w, length * 0.72);
        ctx.fillStyle = '#348bca';
        ctx.fillRect(cx - w / 2, y + 2 + length * 0.72, w, length * 0.25);
      }
      if (docks[i].leased) {
        ctx.fillStyle = '#ffcf64';
        ctx.fillText('АРЕНДА', cx, mapZ(outerZ + 13.5), width);
      }
      ctx.fillStyle = '#f1f5f9';
      ctx.fillText(String(i + 1), cx, y - 10);
      if (detailed) {
        ctx.fillStyle = state.color;
        ctx.fillText(state.title, cx, mapZ(outerZ + 11.5), width * 1.4);
      }
    });
    ctx.restore();
  }

  function build(THREE, scene, wallH, obstacles, leasedGroup, leasedObstacles) {
    const steel = 0x455b70, dark = 0x142232, yellow = 0xffc442;
    const cube = new THREE.BoxGeometry(1, 1, 1);
    const finish = new THREE.MeshStandardMaterial({ roughness: 0.75 });
    // Об'єднуємо деталі кожного нерухомого або рухомого вузла в один виклик малювання.
    function boxes(parent, parts) {
      const batch = new THREE.InstancedMesh(cube, finish, parts.length);
      const transform = new THREE.Object3D();
      parts.forEach(([color, x, y, z, w, h, d, tilt = 0], i) => {
        transform.position.set(x, y, z);
        transform.rotation.x = tilt;
        transform.scale.set(w, h, d);
        transform.updateMatrix();
        batch.setMatrixAt(i, transform.matrix);
        batch.setColorAt(i, new THREE.Color(color));
      });
      parent.add(batch);
      return batch;
    }

    function shell(unit, parts, loaded) {
      const panels = boxes(unit, parts);
      if (!loaded) return;
      panels.material = new THREE.MeshStandardMaterial({
        transparent:true, opacity:.12, depthWrite:false, roughness:.45
      });
      panels.raycast = () => {};
    }

    function compactVan(loaded) {
      const unit = new THREE.Group();
      unit.name = 'compactVan';
      const paint = 0x2187b8, trim = 0x172535, glass = 0x203d52;
      function profile(points, width, x, color, bevel) {
        const outline = new THREE.Shape(points.map(([z,y]) => new THREE.Vector2(z,y)));
        const geometry = new THREE.ExtrudeGeometry(outline, {
          depth: width, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4,
          bevelEnabled: bevel > 0
        });
        const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: 0.48 }));
        mesh.rotation.y = -Math.PI / 2;
        mesh.position.x = x + width / 2;
        unit.add(mesh);
      }
      const rear = loaded ? [[0.29,0.38],[0.29,0.8],[2.34,0.8],[2.34,1.88]]
        : [[0.29,0.38],[0.29,1.63],[0.36,1.82],[0.54,1.88]];
      profile([...rear,[3.01,1.88],
        [3.2,1.81],[3.87,1.1],[4.52,0.99],[4.75,0.83],[4.75,0.39],
        [4.31,0.39],[4.24,0.62],[4.08,0.76],[3.88,0.81],[3.68,0.76],
        [3.52,0.62],[3.45,0.39],[1.5,0.39],[1.43,0.62],[1.27,0.76],
        [1.07,0.81],[0.87,0.76],[0.71,0.62],[0.64,0.39]], 1.68, 0, paint, 0.065);
      const parts = [
        [trim,0,0.34,2.45,1.45,0.23,3.98],
        [glass,0,1.49,3.605,1.61,0.91,0.045,-0.756],
        [trim,0,0.445,4.795,1.78,0.24,0.12],
        [trim,0,0.735,4.824,0.9,0.24,0.045],
        [0xb8ced8,0,0.80,4.85,0.89,0.033,0.02],
        [trim,0,0.42,0.24,1.78,0.22,0.12],
        [trim,0,1.08,0.215,0.02,1.43,0.02],
        [0xdee6ea,0,0.72,0.21,0.5,0.12,0.02]
      ];
      if (loaded) {
        shell(unit, [
          [paint,0,1.89,1.31,1.79,.08,2.1],
          [paint,-.86,1.35,1.31,.06,1.05,2.1],
          [paint,.86,1.35,1.31,.06,1.05,2.1]
        ], true);
        parts.push([steel,0,.83,1.31,1.64,.06,2.05]);
      }
      for (const side of [-1,1]) {
        const x = side * 0.914;
        profile([[2.36,1.09],[2.36,1.77],[3.06,1.77],[3.68,1.09]], 0.016,x,glass,0.009);
        if (!loaded) profile([[1.24,1.09],[1.24,1.77],[2.26,1.77],[2.26,1.09]], 0.016,x,glass,0.009);
        parts.push(
          [trim,x,0.49,2.47,0.04,0.12,1.92],
          [trim,x,0.91,0.88,0.03,0.035,1.1],
          [trim,x,0.98,2.31,0.036,0.14,0.018],
          [trim,x,0.94,2.51,0.045,0.05,0.18],
          [trim,x,0.94,1.39,0.045,0.05,0.18],
          [trim,side*0.66,1.98,1.73,0.055,0.06,2.25],
          [trim,side*0.98,1.13,3.45,0.2,0.05,0.06],
          [trim,side*1.06,1.19,3.48,0.14,0.13,0.2],
          [0xfff7d6,side*0.658,0.765,4.815,0.345,0.15,0.048],
          [0xffb12e,side*0.818,0.765,4.842,0.05,0.15,0.015],
          [glass,side*0.38,1.41,0.215,0.69,0.59,0.024],
          [0xe33533,side*0.79,1.21,0.222,0.112,0.84,0.054]
        );
        for (const z of [1.07,3.88]) {
          for (const [radius,depth,color] of [[0.338,0.22,0x10171e],[0.211,0.235,0xbac7d3],[0.09,0.245,steel]]) {
            const wheel = new THREE.Mesh(new THREE.CylinderGeometry(radius,radius,depth,24),
              new THREE.MeshStandardMaterial({ color }));
            wheel.rotation.z = Math.PI / 2;
            wheel.position.set(side * 0.803, 0.35, z);
            unit.add(wheel);
          }
        }
      }
      boxes(unit, parts);
      return unit;
    }

    function truck(index, loaded) {
      const unit = new THREE.Group();
      const cab = [0x187ace, 0x008580, 0xc34b32, 0x3757ba][index % 4];
      const white = 0xe4e9ef, glass = 0x193449;
      const panels = [[white, 0, 3.86, 4.12, 2.56, 0.12, 7.72]];
      const parts = [
        [dark, 0, 0.66, 5.25, 1.82, 0.36, 9.56],
        [steel, 0, 1.01, 4.12, 2.54, 0.21, 7.72],
        [white, 0, 2.45, 7.93, 2.55, 2.8, 0.1],
        [cab, 0, 1.38, 9.29, 2.46, 1.3, 2.32],
        [cab, 0, 2.51, 9.12, 2.45, 1.04, 2.04],
        [cab, 0, 3.19, 9.04, 2.47, 0.4, 2],
        [cab, 0, 3.54, 8.86, 2.37, 0.35, 1.44],
        [glass, 0, 2.52, 10.27, 2.22, 0.91, 0.08, -0.25],
        [dark, 0, 1.38, 10.47, 1.52, 0.85, 0.09],
        [steel, 0, 0.76, 10.47, 2.43, 0.29, 0.16],
        [white, 0, 0.8, 10.56, 0.57, 0.14, 0.02],
        [steel, 0, 1.04, 0.08, 2.24, 0.1, 0.62]
      ];
      for (let i = 0; i < 5; i++) parts.push([steel, 0, 1.1 + i * 0.14, 10.53, 1.43, 0.04, 0.035]);
      const tire = new THREE.CylinderGeometry(0.5, 0.5, 0.32, 24);
      const hub = new THREE.CylinderGeometry(0.26, 0.26, 0.35, 16);
      const rubber = new THREE.MeshStandardMaterial({ color: 0x101820 });
      const alloy = new THREE.MeshStandardMaterial({ color: 0x9eb0bb });
      for (const side of [-1, 1]) {
        panels.push([white, side * 1.23, 2.46, 4.11, 0.1, 2.8, 7.7]);
        parts.push(
          [steel, side * 1.23, 3.83, 4.11, .08, .09, 7.7],
          [cab, side * 1.29, 1.6, 4.11, 0.04, 0.35, 7.67],
          [steel, side * 1.29, 2.48, 0.3, 0.08, 2.87, 0.12],
          [glass, side * 1.24, 2.54, 9.42, 0.05, 0.79, 1.28],
          [dark, side * 1.39, 2.63, 9.96, 0.31, 0.06, 0.1],
          [dark, side * 1.52, 2.5, 9.96, 0.13, 0.42, 0.19],
          [0xfff1bc, side * 0.99, 1.15, 10.48, 0.38, 0.23, 0.07],
          [yellow, side * 1.13, 1.43, 10.48, 0.13, 0.13, 0.07],
          [0xe04238, side * 1.05, 0.93, 0.22, 0.28, 0.14, 0.08]
        );
        for (const z of [1.71, 2.87, 9.15]) {
          for (const [geometry, material] of [[tire, rubber], [hub, alloy]]) {
            const wheel = new THREE.Mesh(geometry, material);
            wheel.rotation.z = Math.PI / 2;
            wheel.position.set(side * 1.09, 0.52, z);
            unit.add(wheel);
          }
        }
      }
      shell(unit, panels, loaded);
      boxes(unit, parts);
      return unit;
    }

    docks.forEach(({ x, width }, index) => {
      const root = new THREE.Group();
      root.position.set(x, 0, outerZ);
      const leased = docks[index].leased;
      (leased ? leasedGroup : scene).add(root);
      if (docks[index].leased) {
        boxes(root, [[0x702a27, 0, 0.007, 7, 3.85, 0.012, 14]]);
      }
      const lintel = wallH - 4.25;
      const frame = [
        [0x283240, 0, 4.25 + lintel / 2, -0.25, 4.4, lintel, 0.5],
        [steel, 0, 4.33, 0.19, 4.94, 0.32, 0.55],
        [steel, 0, 0.05, -0.35, 4.4, 0.09, 1.32],
        [yellow, 0, 0.025, -1.14, 4.66, 0.03, 0.15]
      ];
      for (const side of [-1, 1]) {
        frame.push([dark, side * 2.2, 2.14, 0.14, 0.38, 4.28, 0.52],
          [yellow, side * 2.24, 0.65, 0.65, 0.2, 1.3, 0.2],
          [dark, side * 1.64, 0.48, 0.16, 0.36, 0.96, 0.42]);
        for (let k = 0; k < 3; k++) frame.push([dark, side * 2.24, 0.25 + k * 0.36, 0.65, 0.21, 0.14, 0.21]);
      }
      const laneHalf = docks[index].small ? 1.25 : 1.85;
      boxes(root, [-1,1].map(side => [0xf8d361, side*laneHalf, 0.021, 6, 0.11, 0.025, 11.4]));
      const widthScale = width / 4.4;
      boxes(root, frame).scale.x = widthScale;
      const canopy = boxes(root, [
        [dark, 0, 4.71, 0.79, 5.38, 0.14, 1.98],
        [yellow, 0, 4.72, 1.79, 5.38, 0.1, 0.05],
        [0xeff6ff, 0, 4.62, 1.44, 3.38, 0.06, 0.12]
      ]);
      canopy.scale.x = widthScale;
      const shutter = [[0x74889d, 0, 2.13, -0.21, 4.4, 4.24, 0.18]];
      for (let k = 1; k < 12; k++) shutter.push([steel, 0, k * 0.35, -0.21, 4.4, 0.035, 0.21]);
      for (const offset of [-1.28, 0, 1.28]) shutter.push([dark, offset, 1.93, -0.21, 0.95, 0.24, 0.23]);
      const door = boxes(root, shutter);
      door.scale.x = widthScale;
      const vehicles = new Map();
      let vehicle;
      const plate = document.createElement('canvas');
      plate.width = 512;
      plate.height = 96;
      const plateCtx = plate.getContext('2d');
      const plateMap = new THREE.CanvasTexture(plate);
      const numberPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.88, 0.165),
        new THREE.MeshBasicMaterial({ map: plateMap }));

      const sign = document.createElement('canvas');
      sign.width = 768;
      sign.height = 300;
      const ctx = sign.getContext('2d');
      const map = new THREE.CanvasTexture(sign);
      const material = new THREE.MeshBasicMaterial({ map });
      for (const side of [-1, 1]) {
        const panel = new THREE.Mesh(new THREE.PlaneGeometry(5.1 * widthScale, 1.99), material);
        panel.userData.rampIndex = index;
        panel.position.set(0, 6.1, side > 0 ? 0.06 : -0.56);
        panel.rotation.y = side > 0 ? 0 : Math.PI;
        root.add(panel);
      }
      const light = new THREE.MeshBasicMaterial();
      for (const side of [-1, 1]) {
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.5, 0.08), light);
        lamp.position.set(side * width / 2, 2.8, 0.42);
        root.add(lamp);
      }
      const doorBounds = new THREE.Box3();
      const vehicleBounds = new THREE.Box3();
      (leased ? leasedObstacles : obstacles).push(doorBounds, vehicleBounds, new THREE.Box3(
        new THREE.Vector3(x - width / 2, 4.25, wallZ),
        new THREE.Vector3(x + width / 2, wallH, outerZ)));
      let previous;
      gates.push({ set(record) {
        const { status, weight, car_number, driver } = record;
        if (previous && Object.keys(record).every(key => previous[key] === record[key])) return;
        previous = record;
        if (status === 'open') {
          root.remove(door);
          doorBounds.makeEmpty();
        } else {
          if (!door.parent) root.add(door);
          doorBounds.min.set(x - width / 2, 0, wallZ);
          doorBounds.max.set(x + width / 2, 4.25, outerZ);
        }
        const loaded = record.palletCount > 0;
        canopy.visible = !loaded;
        if (car_number || loaded) {
          const spec = vehicleSpec(weight);
          vehicleBounds.min.set(x - spec.width / 2, 0, outerZ);
          vehicleBounds.max.set(x + spec.width / 2, spec.height, outerZ + spec.length);
          const key = [spec.van,loaded].join('/');
          if (!vehicles.has(key)) vehicles.set(key, spec.van ? compactVan(loaded) : truck(index,loaded));
          const next = vehicles.get(key);
          if (vehicle && vehicle !== next) root.remove(vehicle);
          vehicle = next;
          if (!vehicle.parent) root.add(vehicle);
          vehicle.scale.setScalar(spec.scale);
          if (numberPlate.parent !== vehicle) vehicle.add(numberPlate);
          numberPlate.scale.setScalar(spec.van ? 0.68 : 1);
          numberPlate.position.set(0, spec.van ? 0.45 : 0.8, spec.van ? 4.86 : 10.58);
          plateCtx.fillStyle = '#f8fafc';
          plateCtx.fillRect(0, 0, 512, 96);
          plateCtx.fillStyle = '#0a1726';
          plateCtx.font = 'bold 74px sans-serif';
          plateCtx.textAlign = 'center';
          plateCtx.textBaseline = 'middle';
          plateCtx.fillText(car_number, 256, 51, 488);
          plateMap.needsUpdate = true;
        } else {
          if (vehicle) root.remove(vehicle);
          vehicleBounds.makeEmpty();
        }
        const { color, title } = rampStates[status];
        light.color.set(color);
        ctx.fillStyle = '#0a1726';
        ctx.fillRect(0, 0, 768, sign.height);
        ctx.fillStyle = docks[index].leased ? '#ffbd51' : color;
        ctx.fillRect(0, 0, 197, sign.height);
        ctx.fillStyle = '#0a1726';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = 'bold 126px sans-serif';
        ctx.fillText(String(index + 1).padStart(2, '0'), 98, 154);
        ctx.fillStyle = color;
        ctx.font = 'bold 72px sans-serif';
        const showInfo = Boolean(car_number || loaded);
        ctx.fillText(title, 482, showInfo ? 62 : 154, 530);
        if (showInfo) {
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 58px sans-serif';
          ctx.fillText(truckDetails(record), 482, 158, 532);
          ctx.fillStyle = '#c7d9ea';
          ctx.font = '48px sans-serif';
          ctx.fillText(driver, 482, 243, 532);
        }
        map.needsUpdate = true;
      }});
    });
    update(states);
  }
  update(states);
  return { build, update, draw, showLeased };
}
