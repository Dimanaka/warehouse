// СВС, аркуш 3. u від осі 6 до 8, v від Л до Є (край сходів за Ж).
// Координати в метрах, крок Л–К–И нормалізований до сітки першого поверху.
function upperWing(xL, z6, base) {
  const width = 12, length = 34.2, rise = 3.6;
  const X = v => xL-v, Z = u => z6+u;
  // Номер, центр знака на плані, орієнтир для приблизного напрямку огляду.
  const positions = [
    [112,11.5,31.9,7,33],[113,11.5,.65,7,2],[114,.45,6.3,3,2],
    [115,.45,7.45,3,10],[116,11.5,12.1,8,14],[117,6.8,12.6,9,18],
    [118,8.8,14.7,1,15],[119,.45,16.2,8,16],[120,.45,19.6,8,20],
    [121,8.8,21.7,1,21],[122,.45,23.9,4,28],[123,8.8,23.9,4,25],
    [124,6.75,26.4,8,30],[125,10.8,28.1,10,22],[126,.45,29.2,3,33],
    [127,11.5,31.9,7,33],[128,11.5,.65,7,2],[129,.45,2.25,2,.4],
    [130,.45,3.45,4,8],[131,11.5,3.45,8,3],[132,.62,11.95,4,18],
    [133,9.1,11.95,6,18],[134,4.55,18.05,2,13],[135,5.27,18.45,8,24],
    [136,9.1,25.6,4,21],[137,.62,26.1,4,21],[138,.45,27.15,3,32],
    [139,6.5,26.55,8,30],[140,11.15,28.1,10,21]
  ];
  const stairs = [1.45,32.75];
  const lift = {u:10.25,v:29.65,w:2.4,d:2.3};
  return [2,3].map(floor => {
    const y = base + (floor-2)*rise;
    const cameras = positions.filter(([n]) => (n<127) === (floor===2)).map(([n,u,v,a,b]) => {
      const norm = Math.hypot(a-u,b-v);
      return {id:'VK'+n, floor, x:X(v), z:Z(u), y:y+2.75,
        dx:(v-b)/norm, dz:(a-u)/norm, zone:floor+' поверх · Склад №1'};
    });
    const walls = [];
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
        start=left+span;
      }
      wallTo(end);
    }
    const H=(v,a,b,...gaps)=>run(false,v,a,b,gaps);
    const V=(u,a,b,...gaps)=>run(true,u,a,b,gaps);
    H(0,0,12); H(length,0,12); V(0,0,length); V(12,0,length);
    for (const v of [0,31.3]) {
      V(6.15,v,v+.63); V(6.15,v+2.27,v+2.9);
      H(v ? v : 2.9,6.15,12);
    }
    V(4.4,30,34.2); V(6.15,30,31.3,30.1); H(30,4.4,6.15);
    if (floor===2) {
      V(6.15,2.9,4.6); V(6.15,4.6,11.5,4.95); V(6.15,11.5,13.1,11.8);
      V(7.7,2.9,11.6,3.2,10.1); H(11.6,7.7,12);
      H(6.9,0,6.15); H(13.1,0,9.35);
      for (const v of [0,6.9]) {
        V(4.4,v,v+1.5); V(4.4,v+1.5,v+4.6,v+1.9); H(v+4.6,4.4,6.15); H(v+1.5,4.4,6.15);
      }
      V(9.35,13.1,25.95,14.1,21,24.1);
      H(23.45,0,9.35); H(25.95,6.15,9.35);
      V(6.15,25.95,28.55); V(6.15,28.55,30,28.75); H(28.55,0,6.15);
    } else {
      V(2.7,0,2.9,1.7); H(2.9,0,2.7);
      H(5.1,6.15,9.6); V(6.15,2.9,5.1,3.1);
      V(9.6,5.1,26,24.8); H(11.3,0,9.6);
      H(26.6,0,6.15); H(26,6.15,9.6); V(6.15,26,30,27.25);
    }
    return {floor,y,rise,stairs,lift,cameras,walls,X,Z,width,length, bounds:[], color:floor===2?'#39d4ca':'#b7a2ff'};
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
      if (!inside(u,v)) box(u,v,us[i]-us[i-1],vs[j]-vs[j-1],.2,-.2,0x52667a);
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
    box(u,u===6 && v===32.8 ? 33.93 : v,.4,.4,rise-.2,0,0x708497,true);
  const rails=[];
  function tube(u1,v1,h1,u2,v2,h2,radius) {
    const from=new THREE.Vector3(X(v1),y+h1,Z(u1));
    const to=new THREE.Vector3(X(v2),y+h2,Z(u2));
    const direction=to.clone().sub(from);
    const size=new THREE.Vector3(radius,direction.length(),radius);
    const angle=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),direction.normalize());
    rails.push(new THREE.Matrix4().compose(from.lerp(to,.5),angle,size));
  }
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
        tube(run(0),edge,start+h,run(1),edge,start+climb+h,r);
      for(let k=0;k<=6;k++) {
        const t=.022+.956*k/6;
        const base=start+Math.ceil(t*count)*climb/count;
        tube(run(t),edge,base-.03,run(t),edge,start+climb*t+.98,.022);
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
  group.add(cubes,display);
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
