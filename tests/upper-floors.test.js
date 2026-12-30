const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const THREE = require('../web/vendor/three.min.js');
const src = fs.readFileSync(path.join(__dirname,'../web/js/upper-floors.js'),'utf8');
const {upperWing,buildWing,stairHeight,hitsVisibleSlab} =
  new Function(src+';return {upperWing,buildWing,stairHeight,hitsVisibleSlab}')();

test('Right wing above docks, separate camera numbers for each plan', () => {
  const plans=upperWing(0,3,9.5);
  assert.deepEqual(plans.map(p=>p.cameras.length),[15,14]);
  assert.deepEqual(plans.flatMap(p=>p.cameras.map(c=>c.id)).sort(),
    Array.from({length:29},(_,i)=>'VK'+(112+i)));
  for(const plan of plans) {
    const group=buildWing(THREE,plan,()=>new THREE.Group());
    assert.ok(group.children[0].isInstancedMesh);
    for(const c of plan.cameras) {
      assert.ok(c.x<0 && c.x>-34.2 && c.z>3 && c.z<15);
      assert.ok(c.y>plan.y && c.y<plan.y+plan.rise);
      assert.ok(Math.abs(Math.hypot(c.dx,c.dz)-1)<1e-6);
      assert.ok(!plan.bounds.some(b=>b.containsPoint(new THREE.Vector3(c.x,c.y,c.z))),c.id);
    }
  }
});

test('Both stairwells link all three levels in both directions', () => {
  const plans=upperWing(0,3,9.5);
  for(const p of plans) {
    p.toggle={checked:true};
    buildWing(THREE,p,()=>new THREE.Group());
  }
  const {X,Z,stairs}=plans[0];
  for(const v of stairs) {
    const route=[];
    for (let flight=0;flight<6;flight++) {
      const sign=flight%2 ? 1 : -1;
      for(let j=0;j<=24;j++) {
        const u=sign<0 ? 6.8+j*.18 : 11.12-j*.18;
        route.push([X(v+sign*.68),Z(u)]);
      }
      if (flight<5) route.push([X(v),Z(sign<0 ? 11.12 : 6.8)]);
    }
    for(const descending of [false,true]) {
      let y=descending ? 13.1 : 0;
      for(const [x,z] of descending ? route.reverse() : route) {
        y=stairHeight(plans,x,z,y);
        assert.notEqual(y,null);
        assert.equal(hitsVisibleSlab(plans,{x,y:y+1.73,z},1.7),false);
        const body=new THREE.Box3(new THREE.Vector3(x-.35,y+.03,z-.35),
          new THREE.Vector3(x+.35,y+1.85,z+.35));
        assert.ok(!plans.some(p=>p.bounds.some(b=>body.intersectsBox(b))),[x,y,z].join());
      }
      assert.ok(Math.abs(y-(descending ? 0 : 13.1))<.001);
    }
  }
});

test('Both landing doors lead sideways to the hall on each floor',()=>{
  for (const p of upperWing(0,3,9.5,[1,2,3])) {
    const mesh=buildWing(THREE,p,()=>new THREE.Group()).children[0];
    const initial=mesh.instanceMatrix.array.slice();
    for(const edge of [2.9,31.3]) {
      const door=p.doors.find(d=>!d.vertical && d.line===edge && d.center>6.15);
      assert.ok(door && door.width>1.2);
      const z=p.Z(door.center);
      for(let i=-8;i<=8;i++) {
        const x=p.X(edge+i*.1);
        const body=new THREE.Box3(new THREE.Vector3(x-.35,p.y+.03,z-.35),
          new THREE.Vector3(x+.35,p.y+1.88,z+.35));
        assert.ok(!p.bounds.some(b=>body.intersectsBox(b)),[p.floor,edge,i].join());
      }
      p.updateDoors({x:p.X(edge),y:p.y+1.73,z});
      assert.ok(mesh.instanceMatrix.array.some((n,i)=>initial[i]!==n));
      p.updateDoors({x:100,y:0,z});
      assert.deepEqual(mesh.instanceMatrix.array,initial);
    }
  }
});

test('Visible slabs stop both ascent and descent, independently of the other floor',()=>{
  const plans=upperWing(0,3,9.5);
  for(const p of plans) {
    p.toggle={checked:false};
    buildWing(THREE,p,()=>new THREE.Group());
    assert.ok(Math.abs(p.lift.u+p.lift.w/2+.13-p.width)<1e-8);
    assert.ok(Math.abs(p.lift.v+p.lift.d/2+.13-31.3)<1e-8);
  }
  for(const p of plans) {
    for(const offset of [-.32,1.65]) {
      const pos={x:p.X(17),y:p.y+offset,z:p.Z(5)};
      p.toggle.checked=true;
      assert.equal(hitsVisibleSlab(plans,pos,1.7),true);
      p.toggle.checked=false;
      assert.equal(hitsVisibleSlab(plans,pos,1.7),false);
    }
  }
});

test('No slab crosses the lift shaft', () => {
  for(const p of upperWing(0,3,9.5)) {
    const mesh=buildWing(THREE,p,()=>new THREE.Group()).children[0];
    mesh.updateMatrixWorld();
    const ray=new THREE.Raycaster(new THREE.Vector3(p.X(p.lift.v),p.y+2,p.Z(p.lift.u)),
      new THREE.Vector3(0,-1,0),0,3);
    assert.equal(ray.intersectObject(mesh,false).length,0);
  }
});

test('Handrails follow every flight and keep the turning landings clear', () => {
  for (const plan of upperWing(0,3,9.5)) {
    const group=buildWing(THREE,plan,()=>new THREE.Group());
    const rails=group.getObjectByName('Stair handrails');
    const matrix=new THREE.Matrix4();
    let sloping=0;
    for(let i=0;i<rails.count;i++) {
      rails.getMatrixAt(i,matrix);
      const axis=new THREE.Vector3().setFromMatrixColumn(matrix,1);
      if(Math.abs(axis.z)>1) {
        assert.ok(Math.abs(axis.y)>1.7);
        sloping++;
      }
      const u=matrix.elements[14]-plan.Z(0);
      assert.ok(u>=7.4 && u<=10.76);
    }
    assert.equal(sloping,plan.stairs.length*(plan.floor===2?4:2)*2);
  }
});

test('Partition returns connect at the storeroom corners', () => {
  const [second,third]=upperWing(0,3,9.5);
  for(const [plan,u,v] of [[second,4.4,6.9],[second,6.15,28.55],[third,6.15,26]]) {
    assert.ok(plan.walls.some(([a,b,c,d])=>a===u && c===u && b<=v && d>=v));
    assert.ok(plan.walls.some(([a,b,c,d])=>b===v && d===v && a<=u && c>=u));
  }
});

test('Room 8 has a solid wall to room 2 and operator doors are labelled independently',()=>{
  const [p]=upperWing(0,3,9.5);
  assert.ok(p.walls.some(([a,b,c,d])=>a===4.4 && b===0 && c===4.4 && d===4.6));
  assert.ok(p.walls.some(([a,b,c,d])=>a<=4.4 && b===4.6 && c===6.15 && d===4.6));
  const labelAt=(line,v)=>p.doors.find(d=>d.vertical && d.line===line &&
    Math.abs(d.center-v)<.5)?.label;
  assert.equal(labelAt(6.15,3.7),'WC');
  assert.equal(labelAt(7.7,3.7),'Оператор');
  assert.equal(labelAt(2.65,3.2),'Душові');
});

test('VK129 faces the rack from the opposite corner of room 2.1',()=>{
  const [,p]=upperWing(0,3,9.5);
  const cam=p.cameras.find(c=>c.id==='VK129');
  assert.ok(cam.x>p.X(.4) && cam.z>p.Z(2.3));
  const rack=new THREE.Vector3(p.X(1.78),p.y+1.05,p.Z(1.26));
  const aim=new THREE.Vector3(cam.dx,-Math.tan(cam.pitchDown),cam.dz);
  assert.ok(aim.angleTo(rack.sub(new THREE.Vector3(cam.x,cam.y,cam.z)))<.25);
});

test('Lift arrives in the clear corridor and is unavailable behind walls or on hidden floors',()=>{
  const {liftLanding,liftDestination}=new Function(src+';return {liftLanding,liftDestination}')();
  const plans=upperWing(0,3,9.5,[1,2,3]);
  const visible=plans.map(p=>p.toggle={checked:true});
  for (const p of plans) buildWing(THREE,p,()=>new THREE.Group());
  for(const p of plans) {
    const pos=liftDestination(p,1.7);
    const {x,y,z}=pos;
    assert.equal(liftLanding(plans,visible,pos),p);
    assert.equal(hitsVisibleSlab(plans,pos,1.7),false);
    const box=new THREE.Box3(new THREE.Vector3(x-.35,y-1.7,z-.35),
      new THREE.Vector3(x+.35,y+.15,z+.35));
    assert.ok(!plans.some(f=>f.bounds.some(w=>box.intersectsBox(w))));
    assert.equal(liftLanding(plans,visible,{x:p.X(32.75),y,z}),undefined);
    assert.equal(liftLanding(plans,visible,{x,y,z:p.Z(p.lift.u)}),undefined);
    p.toggle.checked=false;
    assert.equal(liftLanding(plans,visible,pos),undefined);
    p.toggle.checked=true;
  }
});
