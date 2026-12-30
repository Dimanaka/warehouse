const test = require('node:test');
const assert = require('node:assert/strict');
const optics = require('../web/js/camera-optics.js');

test('All placed cameras with usable frames see a point on their optical axis', () => {
  const placed = [];
  for (const n of Object.keys(optics.profiles)) {
    const cam = {id:'VK'+n.padStart(2,'0'), x:0, y:12.75, z:0};
    optics.apply(cam,10);
    if (!cam.sees) continue;
    placed.push(n);
    const d=1.25 / Math.tan(cam.pitchDown);
    assert.ok(cam.sees(cam.dx*d,cam.dz*d),cam.id);
    assert.ok(!cam.sees(cam.dx*(cam.range+1),cam.dz*(cam.range+1)));
  }
  assert.equal(placed.length,90);
  assert.equal(Object.keys(optics.profiles).length,97);
});

test('Tilt excludes blind spots and distant points inside horizontal FOV', () => {
  const cam = {id:'VK62', x:0,y:6.8,z:0};
  optics.apply(cam);
  assert.ok(cam.sees(0,-5));
  for (const [x,z] of [[0,-.1],[0,-20],[9,-5],[0,5]]) assert.ok(!cam.sees(x,z));
});
