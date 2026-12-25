// Місткості вказані у штуках. Для неповного короба відводимо одне місце.
function cellPacking(item, qty) {
  const positiveInt = v => (typeof v === 'number' || typeof v === 'string') &&
    Number.isSafeInteger(Number(v)) && Number(v) > 0;
  if (!positiveInt(qty) || !positiveInt(item?.box_qty) || !positiveInt(item?.pallet_qty)) return null;
  const box = Number(item.box_qty), pallet = Number(item.pallet_qty);
  if (qty > pallet || box > pallet) return null;
  const boxes = Math.floor(qty / box), bottles = qty % box;
  return {box,pallet,boxes,bottles,slots:Math.ceil(pallet / box),fill:qty / pallet};
}

function createPackingLayer(THREE,scene,cargo) {
  const matrix = new THREE.Matrix4();
  const hidden = new THREE.Matrix4().makeScale(0,0,0);
  // Спільні геометрії для всіх видимих місць.
  function batch(name,geo,material) {
    let mesh;
    return {
      reset(size) {
        if (!mesh || mesh.instanceMatrix.count < size) {
          if (mesh) { scene.remove(mesh); mesh.dispose?.(); }
          mesh = new THREE.InstancedMesh(geo,material,Math.max(1,size));
          mesh.name = name;
          mesh.frustumCulled = false;
          scene.add(mesh);
        }
        mesh.count = 0;
        mesh.instanceMatrix.needsUpdate = true;
      },
      add(x,y,z,w,h,d) {
        matrix.makeScale(w,h,d).setPosition(x,y,z);
        mesh.setMatrixAt(mesh.count++,matrix);
      }
    };
  }
  const {cartonMaterial,bottleGeometry,bottleMaterial}=packingAssets(THREE);
  const cartons=batch('packedBoxes',new THREE.BoxGeometry(),cartonMaterial);
  const base=batch('packedBases',new THREE.BoxGeometry(),new THREE.MeshStandardMaterial({color:0xb78048}));
  const bottles=batch('packedBottles',bottleGeometry,bottleMaterial);

  function build(m) {
    const p=m.packing, sign=m.side==='1'?1:-1;
    const width=.53, depth=.96, height=.72;
    const floor=m.pos.y-.32, front=m.pos.x+sign*depth/2, left=m.pos.z+sign*.43;
    base.add(m.pos.x,floor-.03,left-sign*width/2,depth,.06,width);
    // Пропорції сітки залежать від місткості повної палети, а не від залишку.
    const cols=Math.max(1,Math.round(Math.cbrt(p.slots*width*width/(depth*height))));
    const rows=Math.max(1,Math.round(Math.sqrt(p.slots*depth/(cols*height))));
    const perLayer=cols*rows;
    const w=width/cols, d=depth/rows, h=height/Math.ceil(p.slots/perLayer);
    const firstTop=Math.floor(p.boxes/perLayer)*perLayer;
    for(let i=0;i<p.boxes;i++) {
      // Залишок завжди на передньому краї верхнього ярусу.
      const slot=i+(p.bottles && i>=firstTop ? 1 : 0);
      cartons.add(front-sign*(Math.floor(slot/cols)%rows+.5)*d,
        floor+(Math.floor(slot/perLayer)+.5)*h,left-sign*(slot%cols+.5)*w,d*.965,h*.965,w*.965);
    }
    if (!p.bottles) return;
    const across=Math.max(1,Math.ceil(Math.sqrt(p.box*w/d)));
    const diameter=Math.min(w/across,d/Math.ceil(p.box/across),h*.34)*.91;
    const bh=Math.min(h*.98,diameter*4);
    for(let i=0;i<p.bottles;i++) {
      bottles.add(front-sign*(Math.floor(i/across)+.5)*diameter*1.08,
        floor+Math.floor(p.boxes/perLayer)*h,left-sign*(i%across+.5)*w/across,diameter,bh,diameter);
    }
  }

  // Деталізуємо лише найближчі комірки, на відстані залишаємо індикатор заповнення.
  let active = new Map();
  function update(nearby) {
    const next=new Map();
    let boxes=0, loose=0;
    for(const m of nearby.keys()) {
      const p=m.packing;
      if (!p || p.boxes+p.bottles>4096) continue;
      boxes+=p.boxes; loose+=p.bottles;
      next.set(m,p);
    }
    if (active.size===next.size && [...next].every(([m,p])=>active.get(m)===p)) return;
    for(const [m,p] of active) cargo.setMatrixAt(p.index,p.matrix);
    cartons.reset(boxes); bottles.reset(loose); base.reset(next.size);
    for(const [m,p] of next) {
      cargo.setMatrixAt(p.index,hidden);
      build(m);
    }
    cargo.instanceMatrix.needsUpdate=true;
    active=next;
  }
  return {update, has:m=>active.has(m), reset(){active.clear();cartons.reset(0);bottles.reset(0);base.reset(0);}};
}

function packingAssets(THREE) {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=128;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#c98c51'; ctx.fillRect(0,0,128,128);
  ctx.fillStyle='#f0c48a'; ctx.fillRect(54,0,20,128);
  ctx.fillStyle='#895931'; ctx.fillRect(63,0,2,128);
  ctx.fillStyle='#fff4dd'; ctx.fillRect(10,74,35,33);
  ctx.fillStyle='#43382d';
  for(let i=0;i<7;i++) ctx.fillRect(14+i*4,79,1+i%3,18);
  // Профіль пляшки від дна до кришки, радіус та висота нормовані.
  const profile=[[0,0],[.42,0],[.5,.04],[.5,.19],[.5,.2],[.5,.54],[.5,.55],
    [.5,.65],[.44,.71],[.18,.81],[.18,.92],[.22,.93],[.22,1],[0,1]];
  const geometry=new THREE.LatheGeometry(profile.map(([r,y])=>new THREE.Vector2(r,y)),12);
  const colors=[];
  const position=geometry.attributes.position;
  for(let i=0;i<position.count;i++) {
    const y=position.getY(i);
    const c=new THREE.Color(y>.925?0xffba38:y>.195&&y<.545?0xfff2d1:0x06705e);
    colors.push(c.r,c.g,c.b);
  }
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  return {
    cartonMaterial:new THREE.MeshStandardMaterial({map:new THREE.CanvasTexture(canvas),roughness:.85}),
    bottleGeometry:geometry,
    bottleMaterial:new THREE.MeshStandardMaterial({vertexColors:true,roughness:.32})
  };
}
