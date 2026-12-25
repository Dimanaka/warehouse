// Відвантаження не змінює статусів і залишків у стелажах.
function createReadyLayer({THREE,getScene,resolve,center,aisleWidth,truckPosition,focus}) {
  let stacks=[], root, assets;
  const targets=[];
  const byCell=new Map();
  let visible=true;
  function setVisible(value) {
    visible=value;
    if (!root) return;
    if (visible) getScene().add(root);
    else getScene().remove(root);
  }
  const mat = (color,extra={}) => new THREE.MeshStandardMaterial({color,...extra});
  function makeAssets() {
    const {cartonMaterial,bottleGeometry,bottleMaterial}=packingAssets(THREE);
    const cube=new THREE.BoxGeometry();
    return {
      cartons:[cube,cartonMaterial], bottles:[bottleGeometry,bottleMaterial],
      wood:[cube,mat(0xbf8b50)], packs:[cube,mat(0x8c99ad)],
      straps:[cube,mat(0x008482,{roughness:.34})],
      film:[cube,mat(0xc5f6ff,{transparent:true,opacity:.19,depthWrite:false})],
      wrap:[cube,mat(0xf2ffff,{transparent:true,opacity:.25,depthWrite:false})],
      cap:[cube,mat(0xcba878)],
      hit:[cube,new THREE.MeshBasicMaterial({visible:false})],
      planned:new THREE.MeshBasicMaterial({color:0xffb42e,transparent:true,opacity:.24,depthWrite:false}),
      outline:[cube,new THREE.MeshBasicMaterial({color:0xffbe52})],
      highlight:new THREE.MeshBasicMaterial({color:0x15ff45,transparent:true,opacity:.78,depthWrite:false,fog:false})
    };
  }
  function build() {
    const scene=getScene();
    if (!scene) return;
    if (root) {
      scene.remove(root);
      root.traverse(mesh=>{
        if (mesh.isInstancedMesh) mesh.dispose?.();
        if (mesh.name==='readyLabel') {
          mesh.material.map.dispose();
          mesh.material.dispose();
          mesh.geometry.dispose();
        }
      });
    }
    root=null;
    targets.length=0;
    if (!stacks.length) return;
    assets ||= makeAssets();
    root=new THREE.Group();
    root.name='readyPallets';
    if (visible) scene.add(root);
    const parts=new Map();
    for(const stack of stacks) for(const p of stack.items) {
      const {x,y,z,sign,height,load}=p;
      const size = stack.size ?? 1;
      function add(type,cx,cy,cz,w,h,d) {
        if (!parts.has(type)) parts.set(type,[]);
        parts.get(type).push([x+(cx-x)*size,cy,z+(cz-z)*size,w*size,h,d*size]);
      }
      const hit=new THREE.Mesh(...assets.hit);
      hit.scale.set(.91*size,height+.012,.89*size);
      hit.position.set(x,y+height/2,z);
      hit.userData.ready=p;
      root.add(hit);
      targets.push(hit);
      if (p.truck?.actual === false) {
        // Порожнє місце за планом: каркас без товару, доступний для наведення.
        for (const side of [-.43,.43]) {
          for (const level of [y,y+height]) {
            add('outline',x+side,level,z,.018,.018,.86);
            add('outline',x,level,z+side,.86,.018,.018);
          }
          for (const end of [-.43,.43]) add('outline',x+side,y+height/2,z+end,.018,height,.018);
        }
        continue;
      }
      const baseHeight=.14*p.scale;
      const floor=y+baseHeight;
      for(const dz of [-.33,0,.33]) add('wood',x,y+baseHeight*.38,z+dz,.86,baseHeight*.76,.1);
      for(let i=-3;i<=3;i++) add('wood',x,y+baseHeight*.88,z+i*.122,.88,baseHeight*.24,.11);
      const slots=load.reduce((n,g)=>n+g.count,0);
      const aspect=slots ? .84/(p.naturalHeight-.14) : 1;
      const cols=Math.max(1,Math.min(slots,Math.round(Math.cbrt(slots*aspect))));
      const rows=Math.max(1,Math.min(Math.ceil(slots/cols),Math.round(Math.sqrt(slots*aspect/cols))));
      const layer=cols*rows;
      const w=.81/cols, d=.81/rows, h=(height-baseHeight-.025*p.scale)/Math.max(1,Math.ceil(slots/layer));
      function slot(i) {
        // Першим заповнюється передній ряд, пляшки займають його крайні місця.
        const index = Math.min(slots, (Math.floor(i/layer)+1)*layer)-1-i;
        return [x+sign*(.405-(Math.floor(index/cols)+.5)*d),
          floor+Math.floor(i/layer)*h,z-.405+(index%cols+.5)*w];
      }
      let i=0;
      for(const g of load) {
        for(let k=0;k<g.solid;k++) {
          const [cx,cy,cz]=slot(i++);
          add(g.generic?'packs':'cartons',cx,cy+h*.49,cz,d*.97,h*.98,w*.97);
        }
      }
      // Неповні короби розміщуємо останніми, біля видимої грані верхнього ярусу.
      for(const g of load) if(g.loose) {
        const [cx,cy,cz]=slot(i++);
        const across=Math.ceil(Math.sqrt(g.loose*w/d));
        const diameter=.93*Math.min(w/across,d/Math.ceil(g.loose/across),h*.34);
        for(let k=0;k<g.loose;k++) {
          add('bottles',cx+sign*(d/2-(Math.floor(k/across)+.5)*diameter*1.04),cy,
            cz-w/2+(k%across+.5)*w/across,diameter,Math.min(h*.99,diameter*4),diameter);
        }
      }
      if (slots) {
        const cargo=height-baseHeight;
        add('film',x,floor+cargo/2,z,.828,cargo,.828);
        // Захисний лист та перекриття шарів пакувальної плівки.
        add('cap',x,y+height-.013*p.scale,z,.83,.024*p.scale,.83);
        for(let j=1;j<=4;j++) add('wrap',x,floor+cargo*j/5,z,.831,.022*p.scale,.831);
        for(const offset of [-.29,.29]) {
          for(const edge of [-.417,.417]) {
            add('straps',x+edge,floor+cargo/2,z+offset,.009,cargo,.031);
            add('straps',x+offset,floor+cargo/2,z+edge,.031,cargo,.009);
          }
          add('straps',x,y+height,z+offset,.84,.008,.031);
          add('straps',x+offset,y+height,z,.031,.008,.84);
        }
      }
      const canvas=document.createElement('canvas');
      canvas.width=512;canvas.height=144;
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='#063d45';ctx.fillRect(0,0,512,144);
      ctx.fillStyle='#74ffdb';ctx.font='bold 43px monospace';
      ctx.fillText(p.barcode || p.cell,12,54,485);
      ctx.fillStyle='white';ctx.font='bold 39px sans-serif';
      ctx.fillText(p.delivery || p.cell,12,117,485);
      const label=new THREE.Mesh(new THREE.PlaneGeometry(.51*size,Math.min(.145,height*.55)),
        new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(canvas)}));
      label.name='readyLabel';
      label.userData.ready=p;
      label.position.set(x+sign*.46*size,y+Math.min(.19,height/2),z);
      label.rotation.y=sign*Math.PI/2;
      root.add(label);
    }
    const matrix=new THREE.Matrix4();
    for(const [type,instances] of parts) {
      const mesh=new THREE.InstancedMesh(...assets[type],instances.length);
      mesh.name='ready-'+type;
      instances.forEach(([x,y,z,w,h,d],i)=>mesh.setMatrixAt(i,matrix.makeScale(w,h,d).setPosition(x,y,z)));
      root.add(mesh);
    }
  }

  function setReadiness(deliveryInfo) {
    for (const stack of stacks) {
      stack.readyCount=0;
      for (const p of stack.items) {
        p.fullReady=p.truck?.actual ?? p.deliveries.some(({number})=>deliveryInfo.get(number)?.ready === true);
        if (p.fullReady) stack.readyCount++;
      }
    }
    // Оболонка для наведення охоплює всю палету, включно з верхньою гранню.
    for (const hit of targets) {
      const p=hit.userData.ready;
      hit.material=p.truck?.actual === false ? assets.planned : p.fullReady ? assets.highlight : assets.hit[1];
    }
  }

  function update(records,deliveryInfo) {
    const groups=new Map();
    byCell.clear();
    for(const record of records) {
      const truck=record.truck;
      const m=truck ? null : resolve(record.cell);
      const key=truck ? 'truck-'+truck.index+'-'+truck.slot : m.aisle+m.side+'-'+m.seq;
      if (!groups.has(key)) {
        if (truck) groups.set(key,{...truckPosition(truck),items:[]});
        else {
          const sign=m.side==='1'?1:-1;
          groups.set(key,{x:center(m.aisle)-sign*(aisleWidth/2-.5),z:m.pos.z,sign,items:[]});
        }
      }
      const stack=groups.get(key);
      const sign=stack.sign;
      const load=record.goods.map(g=>{
        const generic=g.generic;
        const solid=generic?1:g.boxes, loose=generic?0:g.bottles;
        return {generic,solid,loose,count:solid+Number(loose>0)};
      });
      const fill=record.goods.reduce((sum,g,j)=>sum+(g.capacity?g.qty/g.capacity:load[j].count/12),0);
      const naturalHeight=.14+(load.length?Math.max(.28,Math.min(1.38,fill*1.25)):0);
      const status=truck?.actual == null ? '' : truck.actual ? 'Завантажено' : 'За планом';
      const place=truck ? ['Рампа №'+(truck.index+1),truck.car,status].filter(Boolean).join(' · ') : record.cell;
      const name=[record.barcode,place,record.delivery].filter(Boolean).join(' · ');
      const item={...record,sign,load,naturalHeight,name,pallet:record.goods,x:stack.x,z:stack.z};
      stack.items.push(item);
      if (!truck) {
        if (!byCell.has(record.cell)) byCell.set(record.cell,[]);
        byCell.get(record.cell).push(item);
      }
    }
    stacks=[...groups.values()];
    for(const stack of stacks) {
      const scale=Math.min(1,(stack.maxHeight ?? 7.3)/stack.items.reduce((sum,p)=>sum+p.naturalHeight,0));
      let y=stack.y ?? .06;
      for(const p of stack.items) {
        p.scale=scale;
        p.y=y;
        p.height=p.naturalHeight*scale;
        y+=p.height;
      }
    }
    build();
    setReadiness(deliveryInfo);
  }
  function draw(ctx,mapX,mapZ) {
    ctx.canvas.readyMarkers=[];
    if (!visible) return;
    ctx.save();
    ctx.font='bold 9px sans-serif';ctx.textAlign='center';
    for(const stack of stacks) {
      const x=mapX(stack.x),y=mapZ(stack.z);
      if (stack.items[0].truck) {
        const size=Math.max(1,Math.abs(mapX(stack.x+stack.size)-x)*.85);
        ctx.fillStyle=stack.readyCount?'#00c943':stack.items[0].truck.actual === false?'#ffbe52':'#ad651f';
        ctx.fillRect(x-size/2,y-size/2,size,size);
        ctx.canvas.readyMarkers.push({x,y,stack,radius:size/2});
        continue;
      }
      ctx.fillStyle='#0e817c';ctx.fillRect(x-5,y-5,10,10);
      if (stack.readyCount) {
        ctx.fillStyle='#00c943';
        ctx.fillRect(x-5,y-5,Math.max(2,10*stack.readyCount/stack.items.length),10);
      }
      ctx.fillStyle='#fff';ctx.fillText(stack.items.length,x,y+3);
      ctx.canvas.readyMarkers.push({x,y,stack});
    }
    ctx.restore();
  }
  function marker(e) {
    if (!visible) return;
    const c=e.currentTarget, r=c.getBoundingClientRect();
    const x=(e.clientX-r.left)*c.width/r.width,y=(e.clientY-r.top)*c.height/r.height;
    return c.readyMarkers?.find(m=>Math.abs(x-m.x)<=(m.radius??5)&&Math.abs(y-m.y)<=(m.radius??5))?.stack;
  }
  function matches() {
    return visible ? stacks.flatMap(stack=>stack.items) : [];
  }
  function atCell(code) {
    return visible ? byCell.get(code) ?? [] : [];
  }
  return {update,draw,marker,setVisible,setReadiness,matches,atCell,focus,hits:ray=>visible && targets.length && ray.intersectObjects(targets,false).length};
}
