// Z-1-1 — одна логічна адреса, розкладка за порядком позицій у звіті.
function createReceiving({docks, wallZ, redraw, focus, photo, hover}) {
  const lanes = docks.slice(0,4).map(d => d.x);
  const center = (lanes[0]+lanes[3])/2;
  const z = wallZ-4.2;
  const capacity = lanes.length*6;
  const button = document.getElementById('receivingView');
  const pages = document.getElementById('receivingPages');
  const prev = document.getElementById('receivingPrev');
  const next = document.getElementById('receivingNext');
  let filterKey, page = 0, goods = [], matches = [], shown = [], buildPage, updateLabels;
  const pool = [];
  const targets = [];
  const owners = new WeakMap();

  function display() {
    hover(null);
    const count = Math.ceil(matches.length/capacity);
    page = Math.max(0,Math.min(page,count-1));
    pages.hidden = count <= 1;
    pages.querySelector('span').textContent = (page+1)+' / '+count;
    prev.disabled = !page;
    next.disabled = page+1 >= count;
    button.textContent = 'Надходження · Z-1-1 · '+matches.length+
      (matches.length===goods.length ? '' : ' з '+goods.length);
    shown = matches.slice(page*capacity,(page+1)*capacity).map((item,i) => {
      const lane = i%lanes.length;
      const place = Math.floor(i/lanes.length);
      return {
        x:lanes[lane]+(place%2 ? .61 : -.61), z:z+1.32*(Math.floor(place/2)-1),
        name:'Z-1-1 · рампа '+(lane+1), pallet:[item], item
      };
    });
    buildPage?.();
  }
  function filter(barcode,compare,threshold,staffOnly) {
    matches = goods.filter(item => !staffOnly && (!barcode || item.barcode===barcode) &&
      (!compare || (Number.isFinite(threshold) && compare(item.qty,threshold))));
    const key = [barcode,compare,threshold,staffOnly].join('|');
    if (filterKey !== key) page = 0;
    filterKey = key;
    display();
    return matches.length;
  }
  prev.onclick = () => {page--;display();redraw();};
  next.onclick = () => {page++;display();redraw();};
  button.onclick = () => focus(center,z);

  function build(THREE,scene,camera,banner,makeLabel,paintLabel) {
    const box = new THREE.BoxGeometry(1,1,1);
    const paint = new Map();
    function part(parent,color,x,y,z,w,h,d) {
      if (!paint.has(color)) paint.set(color,new THREE.MeshStandardMaterial({color}));
      const mesh = new THREE.Mesh(box,paint.get(color));
      mesh.position.set(x,y,z);
      mesh.scale.set(w,h,d);
      parent.add(mesh);
      return mesh;
    }
    lanes.forEach(x => {
      part(scene,0x188e88,x,.026,z,2.65,.02,4.15);
      part(scene,0x123d46,x,.039,z,2.53,.01,4.03);
      const sign = banner('НАДХОДЖЕННЯ · Z-1-1', '#126963','#ffffff',2.65,.56);
      sign.position.set(x,.05,z+2.36);
      sign.rotation.x = -Math.PI/2;
      scene.add(sign);
    });
    const template = new THREE.Group();
    for (const x of [-.43,0,.43]) part(template,0x92562d,x,.11,0,.12,.13,1.12);
    for (let j=-3;j<=3;j++) part(template,0xe6af6e,0,.20,j*.16,1.07,.06,.145);
    for (const x of [-.25,.25]) for (const depth of [-.26,.26]) {
      for (let j=0;j<3;j++) {
        part(template,j===1?0xb47339:0xcf9353,x,.38+j*.31,depth,.486,.30,.51);
      }
      part(template,0xf2c991,x,1.154,depth,.09,.012,.51);
    }
    // Спільна геометрія палети з коробками, одна сітка на позицію.
    const positions = [], normals = [], colors = [];
    const faces = box.toNonIndexed().attributes;
    for (const mesh of template.children) {
      mesh.updateMatrix();
      const point = new THREE.Vector3();
      for (let i=0; i<faces.position.count; i++) {
        point.fromBufferAttribute(faces.position,i).applyMatrix4(mesh.matrix);
        positions.push(point.x,point.y,point.z);
        point.fromBufferAttribute(faces.normal,i);
        normals.push(point.x,point.y,point.z);
        const {r,g,b} = mesh.material.color;
        colors.push(r,g,b);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    geometry.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
    geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    const material = new THREE.MeshStandardMaterial({vertexColors:true});
    function allocate() {
      const group = new THREE.Mesh(geometry,material);
      const label = makeLabel();
      label.raycast = THREE.Mesh.prototype.raycast;
      label.material.depthWrite = true;
      group.add(label);
      return {group,label};
    }
    buildPage = () => {
      targets.length = 0;
      pool.forEach(slot=>scene.remove(slot.group));
      shown.forEach((entry,i)=>{
        const slot = pool[i] ??= allocate();
        slot.group.position.set(entry.x,0,entry.z);
        scene.add(slot.group);
        slot.group.traverse(mesh=>{
          if (!mesh.isMesh) return;
          targets.push(mesh);
          owners.set(mesh,entry);
        });
      });
      updateLabels();
    };
    updateLabels = () => shown.forEach(({item},i)=>{
      const {label} = pool[i];
      const image = photo(item.barcode).image;
      const pic = image?.naturalWidth ? image : null;
      const name = item.sku || item.barcode || 'Товар без назви';
      if (label.name!==name || label.userData.qty!==item.qty ||
          label.userData.photo!==pic || label.userData.barcode!==item.barcode) {
        paintLabel(label,name,pic,item.qty,item.barcode);
        label.scale.set(1.13,2.25,1);
      }
      label.position.set(0,1.61,0);
      label.quaternion.copy(camera.quaternion);
    });
  }
  function draw(ctx,mapX,mapZ) {
    ctx.save();
    ctx.fillStyle='#125356';
    ctx.strokeStyle='#41d8ba';
    ctx.lineWidth=1;
    for (const x of lanes) {
      const left=mapX(x-1.32),top=mapZ(z-2.07);
      const w=mapX(x+1.32)-left,h=mapZ(z+2.07)-top;
      ctx.fillRect(left,top,w,h);
      ctx.strokeRect(left,top,w,h);
    }
    ctx.canvas.receivingMarkers = shown.map(entry=>{
      const x=mapX(entry.x), y=mapZ(entry.z), r=(mapX(entry.x+1)-x)/2;
      ctx.fillStyle='#e8b370';
      ctx.fillRect(x-r,y-r,2*r,2*r);
      return {x,y,r,entry};
    });
    ctx.font='bold 10px sans-serif';
    ctx.textAlign='center';
    ctx.fillStyle='#62f5d7';
    ctx.fillText('Z-1-1',mapX(center),mapZ(z+3.35));
    ctx.restore();
  }
  function marker(event) {
    const c=event.currentTarget, r=c.getBoundingClientRect();
    const x=(event.clientX-r.left)*c.width/r.width, y=(event.clientY-r.top)*c.height/r.height;
    return c.receivingMarkers?.find(m=>Math.abs(x-m.x)<=m.r && Math.abs(y-m.y)<=m.r)?.entry;
  }
  return {
    build,draw,marker,filter,set(items){goods=items;},
    hasMatches:()=>matches.length>0,view:()=>button.click(),tick:()=>updateLabels?.(),
    hits:ray=>targets.length && ray.intersectObjects(targets,false).length,
    owner:mesh=>owners.get(mesh)
  };
}
