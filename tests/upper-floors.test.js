const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const THREE = require('../web/vendor/three.min.js');
const src = fs.readFileSync(path.join(__dirname,'../web/js/upper-floors.js'),'utf8');
const {upperWing,buildWing} = new Function(src+';return {upperWing,buildWing}')();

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
