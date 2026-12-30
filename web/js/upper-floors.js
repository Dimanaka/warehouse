// СВС, аркуш 3. u від осі 6 до 8, v від Л до Є (край сходів за Ж).
// Координати в метрах, крок Л–К–И нормалізований до сітки першого поверху.
function upperWing(xL, z6, base, levels=[2,3]) {
  const width = 12, length = 34.2;
  const X = v => xL-v, Z = u => z6+u;
  // Номер, центр знака на плані, орієнтир для приблизного напрямку огляду.
  const positions = [
    [112,11.5,31.9,7,33],[113,11.5,.65,7,2],[114,.45,6.3,3,2],
    [115,.45,7.45,3,10],[116,11.5,12.1,8,14],[117,6.8,12.6,9,18],
    [118,8.8,14.7,1,15],[119,.45,16.2,8,16],[120,.45,19.6,8,20],
    [121,8.8,21.7,1,21],[122,.45,23.9,4,28],[123,8.8,23.9,4,25],
    [124,6.75,26.4,8,30],[125,10.8,28.1,10,22],[126,.45,29.2,3,33],
    [127,11.5,31.9,7,33],[128,11.5,.65,7,2],[129,2.48,.22,1.59,1.79],
    [130,.45,3.45,4,8],[131,11.5,3.45,8,3],[132,.62,11.95,4,18],
    [133,9.1,11.95,6,18],[134,4.55,18.05,2,13],[135,5.27,18.45,8,24],
    [136,9.1,25.6,4,21],[137,.62,26.1,4,21],[138,.45,27.15,3,32],
    [139,6.5,26.55,8,30],[140,11.15,28.1,10,21]
  ];
  const stairs = [1.45,32.75];
  const lift = {w:2.4,d:2.3};
  // Wall half-width 70 mm, shaft panel half-width 60 mm.
  lift.u=width-.13-lift.w/2;
  lift.v=31.3-.13-lift.d/2;
  return levels.map(floor => {
    const rise=floor===1 ? base : 3.6;
    const y=floor===1 ? 0 : base + (floor-2)*rise;
    const cameras = positions.filter(([n]) => floor!==1 && (n<127) === (floor===2)).map(([n,u,v,a,b]) => {
      const norm = Math.hypot(a-u,b-v);
      return {id:'VK'+n, floor, x:X(v), z:Z(u), y:y+2.75,
        dx:(v-b)/norm, dz:(a-u)/norm, pitchDown:n===129 ? 39*Math.PI/180 : null, zone:floor+' поверх · Склад №1'};
    });
    const walls = [], doors = [], toilets = [];
    // Horizontal and vertical partitions with door openings.
    // Keep both jambs tied into the adjoining walls. Clear width excludes the two 7 cm returns.
    function run(vertical, line, start, end, openings) {
      const wallTo = stop => {
        if (stop>start) walls.push(vertical ? [line,start,line,stop] : [start,line,stop,line]);
      };
      for (const opening of openings) {
        const span=Math.min(1.44,end-start-.16);
        const left=Math.max(start+.08,Math.min(opening+.5-span/2,end-span-.08));
        wallTo(left);
        doors.push({vertical,line,center:left+span/2,width:span-.14});
        start=left+span;
      }
      wallTo(end);
    }
    const H=(v,a,b,...gaps)=>run(false,v,a,b,gaps);
    const V=(u,a,b,...gaps)=>run(true,u,a,b,gaps);
    // Stair doors face the corridor at the short side of each landing.
    for(const edge of [2.9,31.3]) H(edge,6.15,12,6.36);
    V(6.15,0,2.9); V(6.15,31.3,length);
    if (floor===1) {
      H(length,6.15,12); V(12,0,3.35);
      H(3.35,9.25,12); V(9.25,2.9,3.35); H(27.75,9.2,12);
      H(0,4.4,6.15); H(2.9,4.4,6.15); V(4.4,0,2.9,1.52);
      H(length,4.4,6.15); H(31.3,4.4,6.15); V(4.4,31.3,length,31.65);
      toilets.push([0,2.9],[31.3,length]);
    } else {
      H(0,0,12); H(length,0,12); V(0,0,length); V(12,0,length);
      V(4.4,30,34.2); V(6.15,30,31.3,30.1); H(30,4.4,6.15);
      toilets.push([30,length]);
    }
    if (floor===2) {
      V(6.15,2.9,4.6,3.2); V(6.15,4.6,11.5,4.95); V(6.15,11.5,13.1,11.8);
      V(7.7,2.9,11.6,3.2,10.1); H(11.6,7.7,12);
      H(6.9,0,6.15); H(13.1,0,9.35);
      // Room 8 has only the corridor entrance. The two western doors
      // in room 2 lead to a separate WC and a pair of shower stalls.
      V(4.4,0,4.6); H(4.6,2.65,6.15);
      V(2.65,0,1.5,.24); V(2.65,1.5,4.6,2.69);
      H(1.5,2.65,4.4);
      toilets.push([0,4.6,4.4],[0,1.5,2.65]);
      V(4.4,6.9,8.4,7.1); V(4.4,8.4,11.5,8.8);
      H(11.5,4.4,6.15); H(8.4,4.4,6.15);
      toilets.push([6.9,8.4],[8.4,11.5]);
      V(9.35,13.1,25.95,14.1,21,24.1);
      H(23.45,0,9.35); H(25.95,6.15,9.35);
      V(6.15,25.95,28.55); V(6.15,28.55,30,28.75); H(28.55,0,6.15);
    } else if (floor===3) {
      V(2.7,0,2.9,1.7); H(2.9,0,2.7);
      H(5.1,6.15,9.6); V(6.15,2.9,5.1,3.1);
      V(9.6,5.1,26,24.8); H(11.3,0,9.6);
      H(26.6,0,6.15); H(26,6.15,9.6); V(6.15,26,30,27.25);
    }
    for(const door of doors) {
      const {vertical,line,center}=door;
      if(!vertical && (line===2.9 || line===31.3) && center>6.15) door.label='СХОДИ';
      if(!vertical) continue;
      if (floor===2 && line===7.7) door.label='Оператор';
      else if (floor===2 && line===2.65 && center>1.5) door.label='Душові';
      else if (floor===3 && line===2.7) door.label='Серверна';
      else if (toilets.some(([a,b,left=4.4])=>center>=a && center<=b &&
        (line===left || line===left+1.75))) door.label='WC';
    }
    return {floor,y,rise,stairs,lift,cameras,walls,doors,toilets,X,Z,width,length, bounds:[],slabs:[], color:floor===2?'#39d4ca':'#b7a2ff'};
  });
}

function buildWing(THREE, plan, banner) {
  const {floor,y,rise,X,Z,length,width,walls,bounds,color}=plan;
  const group = new THREE.Group();
  const boxes = [];
  function box(u,v,w,d,h,offset,paint,solid=false) {
    const center = new THREE.Vector3(X(v),y+offset+h/2,Z(u));
    const size = new THREE.Vector3(d,h,w);
    boxes.push({center,size,paint});
    if (solid) bounds.push(new THREE.Box3().setFromCenterAndSize(center,size));
  }
  const {stairs,lift}=plan;
  const ground = floor===1;
  // Break the slab into rectangles at the actual edges of each vertical opening.
  if (!ground) {
    const holes = stairs.map(v=>[7.4,v-1.36,11.92,v+1.36]);
    holes.push([lift.u-lift.w/2,lift.v-lift.d/2,lift.u+lift.w/2,lift.v+lift.d/2]);
    const edges = k=>[...new Set([0,k?length:width,...holes.flatMap(h=>[h[k],h[k+2]])])].sort((a,b)=>a-b);
    const us=edges(0), vs=edges(1);
    const inside=(u,v)=>holes.some(([a,b,c,d])=>u>a && u<c && v>b && v<d);
    for(let i=1;i<us.length;i++) for(let j=1;j<vs.length;j++) {
      const u=(us[i]+us[i-1])/2, v=(vs[j]+vs[j-1])/2;
      if (inside(u,v)) continue;
      box(u,v,us[i]-us[i-1],vs[j]-vs[j-1],.2,-.2,0x52667a);
      plan.slabs.push({minX:X(vs[j]),maxX:X(vs[j-1]),minZ:Z(us[i-1]),maxZ:Z(us[i])});
    }
    for (let i=0;i<12;i++) for(let j=0;j<34;j++)
      if (!holes.some(([a,b,c,d])=>i+1>a && i<c && j+1>b && j<d))
      box(i+.5,j+.5,.986,.986,.012,0,(i+j)%2?0x52667a:0x54697e);
  }
  for (const [a,b,c,d] of walls) {
    const u=(a+c)/2,v=(b+d)/2,w=c-a+.14,l=d-b+.14;
    const outer = (a===c && (a===0||a===12)) || (b===d && (b===0||b===length));
    box(u,v,w,l,rise-.26,0,ground?0x151f2d:outer?0x8394a9:0xafbecb,true);
    box(u,v,w+.02,l+.02,.06,rise-.26,outer?0x99a3ae:0xe2edf6);
    box(u,v,w+.02,l+.02,.12,.15,0x33475d);
  }
  if (!ground) for(const v of [11.4,22.8,32.8]) for(const u of [0,6,12])
    box(u===6 && v===32.8 ? 6.15 : u,u===6 && v===32.8 ? 33.93 : v,
      .4,.4,rise-.2,0,0x708497,true);
  const leaves=[],displaySigns=[];
  for(const door of plan.doors) {
    const {vertical,line,center,width}=door;
    const washroom=door.label==='WC' || door.label==='Душові';
    const paint=washroom?0x387b79:door.label==='СХОДИ'?0x315a78:0x576578;
    const panel=(offset,w,h,bottom,depth,color,normal=0)=>{
      const along=center+offset, across=line+normal;
      box(vertical?across:along,vertical?along:across,vertical?depth:w,
        vertical?w:depth,h,bottom,color);
    };
    for(const sign of [-1,1])
      panel(sign*(width/2+.015),.085,2.24,0,.19,0x384453);
    panel(0,width+.14,.10,2.19,.19,0x384453);
    panel(0,width,rise-2.49,2.29,.14,ground?0x536477:0xafbecb);
    const start=boxes.length;
    for(const sign of [-1,1]) {
      const offset=sign*width/4;
      panel(offset,width/2-.012,2.17,.01,.054,paint);
      for(const face of [-1,1]) {
        panel(offset,width*.33,.54,1.29,.014,0xa6c7d4,.032*face);
        panel(sign*.085,.035,.32,.89,.048,0xe3e8ed,.05*face);
      }
    }
    leaves.push({start,end:boxes.length,vertical,width,x:X(vertical?center:line),z:Z(vertical?line:center)});
    if(door.label) for(const face of [-1,1]) {
      const sign=banner(door.label,'#203448','#ffffff',door.label.length>5 ? .93 : .65,.22);
      sign.position.set(X(vertical?center:line)+(!vertical?face*.085:0),y+2.47,
        Z(vertical?line:center)+(vertical?face*.085:0));
      sign.rotation.y=vertical ? (face>0?0:Math.PI) : face*Math.PI/2;
      displaySigns.push(sign);
    }
  }
  const ceramics=[];
  for(const [a,b,left=4.4] of plan.toilets) {
    const shift=left-4.4;
    const len=b-a, mid=(a+b)/2;
    // Tile, dado band, wall-mounted basin, mirror, tap and porcelain bowl.
    box(5.275+shift,mid,1.6,len-.14,.009,.014,0xb1c5ca);
    for(let i=1;i<5;i++) box(4.475+shift+i*.32,mid,.009,len-.14,.003,.023,0x83999f);
    for(let v=a+.39;v<b-.08;v+=.32) box(5.275+shift,v,1.6,.009,.003,.023,0x83999f);
    const end=b>29 ? b-.08 : a+.08, dir=b>29?-1:1;
    box(5.275+shift,end,1.6,.035,1.36,0,0xd4e4e4);
    box(5.275+shift,end+dir*.023,1.6,.025,.12,1.23,0x347b84);
    const bowl=4.86+shift, sink=5.62+shift;
    box(bowl,end+dir*.13,.45,.20,.46,.41,0xe6eff5);
    box(bowl,end+dir*.14,.075,.065,.02,.87,0x687d88);
    box(bowl,end+dir*.43,.28,.37,.31,.025,0xd4dfe6);
    ceramics.push([bowl,end+dir*.44,.35,.47,.24,.61,0xf3f6f7],
      [bowl,end+dir*.44,.46,.32,.045,.44,0x8398a3]);
    box(sink,end+dir*.11,.14,.14,.75,.03,0x82959e);
    box(sink,end+dir*.25,.53,.43,.15,.74,0xe7f1f5);
    ceramics.push([sink,end+dir*.27,.887,.42,.025,.29,0x91b4c0]);
    box(sink,end+dir*.085,.035,.035,.18,.89,0x495765);
    box(sink,end+dir*.15,.035,.16,.035,1.05,0x60717e);
    box(sink,end+dir*.04,.58,.04,.76,1.19,0xe6f3f7);
    box(sink,end+dir*.065,.51,.025,.69,1.225,0x779daa);
    if(len>3.8) box(5.24+shift,end+dir*.59,.045,1.12,1.67,.12,0x839caa);
  }
  const rails=[], pipes=[];
  function tube(list,u1,v1,h1,u2,v2,h2,radius) {
    const from=new THREE.Vector3(X(v1),y+h1,Z(u1));
    const to=new THREE.Vector3(X(v2),y+h2,Z(u2));
    const direction=to.clone().sub(from);
    const size=new THREE.Vector3(radius,direction.length(),radius);
    const angle=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),direction.normalize());
    list.push(new THREE.Matrix4().compose(from.lerp(to,.5),angle,size));
  }
  if (floor===2) buildShowers(box,tube.bind(null,pipes),ceramics);
  if (floor===3) buildServerRoom(box,tube.bind(null,pipes));
  // Each landing meets the previous flight at its exact elevation.
  if (!ground) for (const v of stairs) {
    const flights=floor===2?4:2, height=floor===2?y:rise;
    const climb=height/flights, count=Math.ceil(climb/.18), tread=3.36/count;
    for(let f=0;f<flights;f++) {
      const reverse=f%2===1, start=-height+f*climb;
      for(let i=0;i<count;i++) {
        const u=7.4+(reverse?count-i-.5:i+.5)*tread;
        const top=start+(i+1)*climb/count;
        const mid=v+(reverse ? .68 : -.68);
        box(u,mid,tread,1.31,.182,top-.2,0x83898d);
        box(u,mid,tread-.012,1.31,.018,top-.018,0xd5d8d8);
        box(u+(reverse?1:-1)*(tread/2-.024),mid,.034,1.31,.008,top,0x485260);
      }
      // Twin sloping rails follow the inside edges. Keep the turning landings clear.
      const edge=v+(reverse ? .065 : -.065);
      const run=t=>reverse?10.76-3.36*t:7.4+3.36*t;
      for(const [h,r] of [[.98,.035],[.51,.018]])
        tube(rails,run(0),edge,start+h,run(1),edge,start+climb+h,r);
      for(let k=0;k<=6;k++) {
        const t=.022+.956*k/6;
        const base=start+Math.ceil(t*count)*climb/count;
        tube(rails,run(t),edge,base-.03,run(t),edge,start+climb*t+.98,.022);
      }
      if(!reverse || f<flights-1)
        box(reverse?6.8:11.34,v,reverse?1.2:1.16,2.72,.17,start+climb-.17,0xbfc5ca);
    }
  }

  // The lift enclosure continues through both slabs. Doors face the hall.
  const {u,v,w,d}=lift;
  const metal=0x566472;
  for(const side of [-1,1]) {
    box(u,v+side*d/2,w+.12,.12,rise,0,metal,true);
    box(u,v+side*1.02,.12,.15,rise,0,0x2b3744);
    box(u-w/2,v+side*.48,.09,.945,2.32,0,0x9da9b4,true);
    box(u-w/2,v+side*1.055,.17,.19,2.45,0,metal,true);
  }
  box(u+w/2,v,.12,d,rise,0,metal,true);
  box(u-w/2,v,.15,d,rise-2.32,2.32,metal,true);
  box(u-w/2-.09,v,.035,.64,.29,2.43,0x111d29);
  const display=banner('ЛІФТ  '+floor,'#111d29','#e9eff6',.61,.22);
  display.position.set(X(v),y+2.58,Z(u-w/2-.12));
  display.rotation.y=Math.PI;

  box(u-w/2-.12,v+.91,.04,.13,.31,1.05,0x243345);
  box(u-w/2-.145,v+.91,.02,.06,.06,1.21,0xffb845);

  // Sandwich panels, recessed frames and two-tone glazing on the ramp side.
  function windowUnit(v,u,offset,d,h) {
    box(u,v,.08,d,h,offset,0xe2e7ea);
    box(u+.05,v,.04,d-.18,h-.18,offset+.09,0x151f2b);
    box(u+.076,v,.018,d-.28,h-.28,offset+.14,0x405566);
    box(u+.09,v,.014,d-.28,h*.31,offset+h*.69-.14,0x50677b);
    if(d>1.2) box(u+.104,v+d*.19,.03,.055,h-.19,offset+.1,0x202a32);
    box(u+.06,v,.18,d+.04,.055,offset,0xd7dde2);
  }
  if (!ground) {
    const skin=floor===2?0x59626e:0x868f98;
    box(12.17,length/2,.12,length,rise,-.2,skin);
    for(let i=1;i<12;i++)box(12.24,i*length/12,.026,.038,rise,-.2,0x4e5964);
    for(let i=1;i<4;i++)box(12.237,length/2,.012,length,.014,i*rise/4-.2,0x495663);
    box(12.25,length/2,.13,length,.085,rise-.25,0x36424e);
    for (const [v,d,h] of [[1.5,.93,1.2],[3.7,1.35,2.05],[5.3,1.35,2.05],
      [7.8,2.32,1.13],[10.7,2.32,1.13],[13.6,2.32,1.13],[16.5,2.32,1.13],
      [19.2,1,1.14],[21.1,1,1.14],[24.3,2.45,1.15],[27.5,2.45,1.15],
      [30.4,1.25,2.05],[32.6,1.25,2.05]]) {
      if (floor===3 && (v===19.2 || v===21.1)) continue;
      windowUnit(v,12.29,1.62-h/2,d,h);
    }
  } else {
    for (const v of [7.25,17.3,22.6]) {
      box(11.94,v,.43,.43,rise-.2,0,0x868988,true);
      box(11.94,v,.58,.58,.25,rise-.46,0x939593);
      box(11.94,v,.52,.52,.2,0,0x646869);
    }
    for (const [start,end] of [[0,3.35],[27.75,34.2]]) {
      box(12.12,(start+end)/2,.21,end-start,rise-.2,0,0x1b2430,true);
      for(let a=start+.85;a<end-.4;a+=1.65) {
        windowUnit(a,12.28,.1,.96,2.27);
        windowUnit(a,12.28,4.25,.97,1.36);
      }
    }
  }
  const cubes=new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshLambertMaterial(),boxes.length);
  boxes.forEach(({center,size,paint},i)=>{
    cubes.setMatrixAt(i,new THREE.Matrix4().makeScale(size.x,size.y,size.z).setPosition(center));
    cubes.setColorAt(i,new THREE.Color(paint));
  });
  group.add(cubes,display,...displaySigns);
  if (ceramics.length) {
    const porcelain=new THREE.InstancedMesh(new THREE.SphereGeometry(.5,20,12),
      new THREE.MeshStandardMaterial({roughness:.28}),ceramics.length);
    ceramics.forEach(([u,v,h,w,t,d,color],i)=>{
      porcelain.setMatrixAt(i,new THREE.Matrix4().makeScale(d,t,w).setPosition(X(v),y+h,Z(u)));
      porcelain.setColorAt(i,new THREE.Color(color));
    });
    group.add(porcelain);
  }
  // The jambs stay visible. Retract both leaves while the user is in the doorway.
  const doorMatrix=new THREE.Matrix4();
  plan.updateDoors = (pos,dt=1)=>{
    for (const door of leaves) {
      const near=pos.y>=y && pos.y<y+2.3 && (pos.x-door.x)**2+(pos.z-door.z)**2<1.65**2;
      const target=near?1:0;
      if (target===(door.progress||0)) continue;
      door.progress=THREE.MathUtils.clamp((door.progress||0)+(near?10:-5)*dt,0,1);
      const factor=1-door.progress;
      for(let i=door.start;i<door.end;i++) {
        const {center,size}=boxes[i];
        const axis=door.vertical?'x':'z';
        const sign=Math.sign(center[axis]-door[axis]);
        const jamb=door[axis]+sign*door.width/2;
        doorMatrix.makeScale(size.x*(door.vertical?factor:1),size.y,size.z*(door.vertical?1:factor));
        doorMatrix.setPosition(center);
        doorMatrix.elements[door.vertical?12:14]=jamb+(center[axis]-jamb)*factor;
        cubes.setMatrixAt(i,doorMatrix);
      }
      cubes.instanceMatrix.needsUpdate=true;
    }
  };
  if (pipes.length) {
    const pipeMesh=new THREE.InstancedMesh(new THREE.CylinderGeometry(1,1,1,8),
      new THREE.MeshStandardMaterial({color:floor===2?0x96abba:0xaab6bf}),pipes.length);
    pipes.forEach((m,i)=>pipeMesh.setMatrixAt(i,m));
    group.add(pipeMesh);
  }
  if (rails.length) {
    const rail=new THREE.InstancedMesh(new THREE.CylinderGeometry(1,1,1,10),
      new THREE.MeshStandardMaterial({color:0x434e5b,roughness:.42,metalness:.24}),rails.length);
    rail.name='Stair handrails';
    rails.forEach((matrix,i)=>rail.setMatrixAt(i,matrix));
    group.add(rail);
  }
  if (ground) return group;
  const name=banner(floor+' ПОВЕРХ  ·  СКЛАД №1','#192c41',color,6,1.12);
  name.rotation.x=-Math.PI/2;
  name.position.set(X(18),y+.03,Z(2.9));
  group.add(name);
  return group;
}


// Follow a nearby tread in walking mode, retaining free flight elsewhere.
function stairHeight(plans,x,z,feet) {
  for (const p of plans) {
    if (!p.toggle.checked) continue;
    const u=z-p.Z(0), v=p.X(0)-x;
    if (u<6.18 || u>12) continue;
    const center=p.stairs.find(c=>Math.abs(c-v)<1.42);
    if (center===undefined) continue;
    const flights=p.floor===2?4:2, height=p.floor===2?p.y:p.rise;
    const step=height/flights, t=Math.max(0,Math.min(1,(u-7.4)/3.36));
    for(let i=0;i<flights;i+=2) {
      const level=p.y-height+step*(i+(v<center?t:2-t));
      if (Math.abs(level-feet)<.38) return level;
    }
    if (t===0 && Math.abs(feet-p.y)<.38) return p.y;
  }
  return null;
}


// Use the same rectangles as the rendered slabs. A point footprint allows the
// last stair tread to meet the landing without catching the body on the edge.
function hitsVisibleSlab(plans,pos,eyeHeight) {
  return plans.some(p=>p.toggle.checked && pos.y-eyeHeight < p.y &&
    pos.y+.15 > p.y-.2 && p.slabs.some(s=>pos.x>=s.minX && pos.x<=s.maxX &&
      pos.z>=s.minZ && pos.z<=s.maxZ));
}


function buildShowers(box,tube,ceramics) {
  const tile=0xbad7de, grout=0x7496a6, trim=0x477d89;
  box(3.525,3.05,1.6,2.94,.014,.014,grout);
  for(let i=0;i<6;i++) for(let j=0;j<11;j++)
    box(2.86+i*.266,1.715+j*.267,.258,.259,.01,.028,tile);
  box(3.525,1.59,1.6,.035,2.32,.03,grout);
  for(let i=0;i<6;i++) for(let j=0;j<8;j++)
    box(2.86+i*.266,1.616,.258,.025,.279,.03+j*.29,j===5?trim:tile);
  box(3.525,2.1,.04,1.02,1.98,.05,trim);
  for(const u of [3.125,3.925]) {
    box(u,2.11,.749,.94,.055,.04,0xf4fafb);
    box(u,2.55,.75,.055,.08,.095,0xcedde3);
    box(u,2.12,.105,.105,.006,.095,0x465864);
    for(let i=-2;i<=2;i++) box(u+i*.019,2.12,.009,.1,.006,.101,0xc1cdd3);
    tube(u,1.69,1.04,u,1.69,2.13,.018);
    tube(u,1.69,2.13,u,1.99,2.13,.019);
    tube(u-.115,1.71,1.04,u+.115,1.71,1.04,.036);
    ceramics.push([u,1.99,2.1,.21,.055,.21,0x526b78]);
    box(u+.26,1.73,.17,.16,.035,1.33,0xf6fafa);
    box(u+.26,1.73,.055,.055,.15,1.365,0x339bb1);
  }
  box(4.31,3.62,.05,1.47,.38,.42,0x486474);
  for(let i=0;i<3;i++) box(4.13+i*.075,3.62,.065,1.5,.045,.81,0xb78055);
}

function buildServerRoom(box,tube) {
  const black=0x151c24, steel=0x4e5966;
  // Equipment faces the camera near the opposite corner of room 2.1.
  const u=1.26,v=1.78,front=v-.39;
  box(1.35,1.45,2.54,2.74,.015,.015,0x50555e);
  box(u,v,.69,.78,2.06,.05,black,true);
  for(const side of [-1,1]) {
    box(u+side*.336,v,.036,.83,2.17,.04,steel);
    box(u+side*.303,front-.025,.024,.06,2.06,.07,0x858c93);
  }
  for(let i=0;i<19;i++) {
    box(u+.357,v,.014,.7,.062,.28+i*.091,0x202930);
    for(let j=0;j<4;j++) box(u+.366,v-.24+j*.16,.009,.12,.025,.3+i*.091,0x0b121a);
  }
  for(let i=0;i<22;i++) {
    const h=.21+i*.083;
    box(u,front-.024,.58,.05,.071,h,i%4===0?0x838d9a:0x303940);
    for(let j=0;j<12;j++) {
      const port=u-.246+j*.044;
      box(port,front-.054,.034,.014,.032,h+.015,0x060c12);
      if((i+j)%4===0)box(port,front-.062,.012,.009,.009,h+.052,i%3?0x58ff9b:0xffb353);
    }
  }
  for(let i=0;i<14;i++) {
    const side=i%2?1:-1, height=.56+i*.105;
    let last=[u+side*(.03+i%5*.048),front-.06,height];
    for(let j=1;j<=10;j++) {
      const t=j/10;
      const next=[last[0]+(u+side*.36-last[0])/(11-j),
        front-.06+.10*t-.12*Math.sin(t*Math.PI),height-.16*t-.16*Math.sin(t*Math.PI)];
      tube(...last,...next,.006);
      last=next;
    }
  }
  box(u+.14,front-.23,.27,.32,.37,.04,0x222c37);
  box(u+.14,front-.396,.12,.012,.046,.28,0x5db4d4);
  // Workstation along the side wall.
  for(const z of [.16,.55]) for(const x of [.57,1.31]) box(z,x,.036,.036,.71,.03,steel);
  box(.35,.94,.52,.86,.045,.74,0x68727a);
  box(.27,.94,.14,.25,.025,.79,black);
  box(.24,.94,.04,.051,.29,.8,black);
  box(.25,.94,.05,.61,.38,.984,black);
  box(.28,.94,.012,.565,.332,1.008,0xe8f7ff);
  box(.45,.94,.15,.44,.022,.787,black);
  for(let i=0;i<5;i++)box(.395+i*.028,.94,.014,.395,.006,.809,steel);
  tube(.115,.13,.04,.115,.13,3.28,.043);
}


// Only the corridor directly in front of the lift, never the adjacent stairs or WC.
function liftLanding(plans,visible,pos) {
  return plans.find(p=>{
    const {lift,X,Z,y}=p;
    const front=Z(lift.u-lift.w/2);
    return visible[p.floor-1].checked && pos.y>=y+.5 && pos.y<=y+2.9 &&
      Math.abs(pos.x-X(lift.v))<=lift.d/2 && pos.z>=front-3 && pos.z<front;
  });
}

function liftDestination(plan,eyeHeight) {
  const {X,Z,y,lift}=plan;
  const front=Z(lift.u-lift.w/2);
  return {x:X(lift.v),y:y+eyeHeight+.03,z:front-2.25,front};
}
