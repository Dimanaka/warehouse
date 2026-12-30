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
  return [2,3].map(floor => {
    const y = base + (floor-2)*rise;
    const cameras = positions.filter(([n]) => (n<127) === (floor===2)).map(([n,u,v,a,b]) => {
      const norm = Math.hypot(a-u,b-v);
      return {id:'VK'+n, floor, x:X(v), z:Z(u), y:y+2.75,
        dx:(v-b)/norm, dz:(a-u)/norm, zone:floor+' поверх · Склад №1'};
    });
    const walls = [];
    // Horizontal and vertical partitions with door openings.
    function run(vertical, line, start, end, openings) {
      for (const stop of [...openings,end]) {
        if (stop>start) walls.push(vertical ? [line,start,line,stop] : [start,line,stop,line]);
        start=stop+1;
      }
    }
    const H=(v,a,b,...gaps)=>run(false,v,a,b,gaps);
    const V=(u,a,b,...gaps)=>run(true,u,a,b,gaps);
    H(0,0,12); H(length,0,12); V(0,0,length); V(12,0,length);
    for (const v of [0,31.3]) {
      V(6.15,v,v+2.9, v+.9);
      H(v ? v : 2.9,6.15,12);
    }
    V(4.4,30,34.2); V(6.15,30,31.3,30.1); H(30,4.4,6.15);
    if (floor===2) {
      V(6.15,2.9,13.1,4.7,11.6);
      V(7.7,2.9,11.6,3.2,10.1); H(11.6,7.7,12);
      H(6.9,0,6.15); H(13.1,0,9.35);
      for (const v of [0,7]) {
        V(4.4,v,v+4.6,v+1.65); H(v+4.6,4.4,6.15); H(v+1.5,4.4,6.15);
      }
      V(9.35,13.1,25.95,14.1,21,24.1);
      H(23.45,0,9.35); H(25.95,6.15,9.35);
      V(6.15,25.95,30,28.75); H(28.75,0,6.15);
    } else {
      V(2.7,0,2.9,1.7); H(2.9,0,2.7);
      H(5.1,6.15,9.6); V(6.15,4,5.1);
      V(9.6,5.1,26,24.8); H(11.3,0,9.6);
      H(26.6,0,6.15); H(26,6.15,9.6); V(6.15,26.6,30,27);
    }
    return {floor,y,rise,cameras,walls,X,Z,width,length, bounds:[], color:floor===2?'#39d4ca':'#b7a2ff'};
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
  box(6,length/2,width+.24,length+.24,.2,-.2,0x445365);
  for (let i=0;i<12;i++) for(let j=0;j<34;j++)
    box(i+.5,j+.5,.986,.986,.012,0,(i+j)%2?0x52667a:0x54697e);
  for (const [a,b,c,d] of walls) {
    const u=(a+c)/2,v=(b+d)/2,w=c-a+.14,l=d-b+.14;
    const outer = (a===c && (a===0||a===12)) || (b===d && (b===0||b===length));
    box(u,v,w,l,rise-.26,0,outer?0x8394a9:0xafbecb,true);
    box(u,v,w+.02,l+.02,.055,rise-.26,outer?color:0xe2edf6);
    box(u,v,w+.02,l+.02,.12,.15,0x33475d);
  }
  for(const v of [11.4,22.8,32.8]) for(const u of [0,6,12])
    box(u,v,.4,.4,rise-.2,0,0x708497,true);
  for (const v of [1.45,32.75]) {
    box(6.8,v,1.15,2.65,.04,0,0x94a3b8);
    for(let i=0;i<12;i++) for(const side of [-1,1])
      box(7.55+i*.31,v+side*.65,.31,1.15,.11,.065*(side>0?i:11-i),0xc3d0db);
    box(9.3,v,.085,3.9,.08,1.15,color);
    for(let i=0;i<5;i++)box(7.5+i*.9,v,.06,.06,1.15,0,0x334155);
  }
  const cubes=new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshLambertMaterial(),boxes.length);
  boxes.forEach(({center,size,paint},i)=>{
    cubes.setMatrixAt(i,new THREE.Matrix4().makeScale(size.x,size.y,size.z).setPosition(center));
    cubes.setColorAt(i,new THREE.Color(paint));
  });
  group.add(cubes);
  const name=banner(floor+' ПОВЕРХ  ·  СКЛАД №1','#192c41',color,6,1.12);
  name.rotation.x=-Math.PI/2;
  name.position.set(X(18),y+.03,Z(2.9));
  group.add(name);
  return group;
}
