// node --test tests/works.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const sandbox = vm.createContext({self:{}});
sandbox.importScripts = name => vm.runInContext(fs.readFileSync(__dirname + '/../web/js/' + name,'utf8'),sandbox);
sandbox.importScripts('works-worker.js');

function cell(code, z, extra={}) {
  return {code, z, aisle:code[0], x:code[0]==='A'?0:5, zone:'AF', level:1, ...extra};
}
function scan(cell_id, second, extra={}) {
  return {task:'001', worker:'W', type_worker:'loader', cell_id, good:cell_id, qty:1,
    date_event:'2026-12-25T09:10:' + String(second).padStart(2,'0'), ...extra};
}
const a='A1-1-1', b='A1-2-1', c='A1-3-1', d='B1-1-1';
const scales={x:0,z:0};
const layout = () => [cell(a,0),cell(b,50),cell(c,2,{empty:true}),cell(d,10)];

test('chronological transitions, isolated workers and tasks, actual cross aisle', () => {
  const {summary,details}=sandbox.analyzeWorks([
    scan(d,3),scan(a,1),scan(b,2),scan(a,4,{worker:'other'}),scan(a,5,{task:'002'})
  ],layout(),0,scales);
  assert.equal(summary.before,130);
  assert.equal(summary.tasks,2);
  assert.equal(summary.routes,3);
  assert.equal(summary.legs,8);
  assert.equal(details[0].sequence.join(','),['Ваги',a,b,d,'Ваги'].join(','));
});
test('frequency-weighted relocation and excluded destinations', () => {
  const rows=[scan(a,1),scan(b,2),scan(a,3)];
  const {summary,moves}=sandbox.analyzeWorks(rows,layout(),0,scales);
  assert.equal(summary.before,100);
  assert.equal(summary.after,4);
  assert.equal(moves[0].saved,96);
  assert.equal(moves[0].reason.count,2);
  assert.equal(moves[0].b.code,c);
  for (const restriction of [{excluded:true},{level:2},{zone:'GM'},{empty:false}]) {
    const cells=layout();
    Object.assign(cells[2],restriction);
    assert.equal(sandbox.analyzeWorks(rows,cells,0,scales).moves.length,0);
  }
});
test('unknown and ambiguous locations never connect two unrelated legs', () => {
  const {summary}=sandbox.analyzeWorks([scan(a,1),scan('?',2),scan(b,3),scan(a,4),
    scan(b,4),scan(d,5),scan(d,6,{worker:''})],layout(),0,scales);
  assert.equal(summary.unknown,1);
  assert.equal(summary.ties,1);
  assert.equal(summary.skipped,1);
  assert.equal(summary.legs,2);
  assert.equal(summary.before,15);
});
test('exchange accounts for the displaced product and reports longer routes', () => {
  const rows=[scan(b,1),scan(a,2),scan(b,3),scan(c,4,{task:'new'}),scan(a,5,{task:'new'})];
  const cells=layout();
  cells[0].excluded=true;
  const {summary,moves}=sandbox.analyzeWorks(rows,cells,0,scales);
  assert.equal(summary.worse,1);
  assert.equal(summary.improved,1);
  assert.equal(moves[0].worse,1);
  assert.equal(moves[0].improved,1);
  assert.equal(moves[0].saved,96);
  assert.equal(summary.before-summary.after,96);
});
test('single-location tasks include both scale legs and net savings for both goods', () => {
  const rows=[scan(b,1),scan(b,2,{task:'002'}),scan(c,3,{task:'003'})];
  const {moves,summary}=sandbox.analyzeWorks(rows,layout(),0,scales);
  assert.equal(summary.before,204);
  assert.equal(summary.after,108);
  assert.equal(moves[0].a.scaleLegs,4);
  assert.equal(moves[0].a.saved,192);
  assert.equal(moves[0].b.saved,-96);
});
test('direct access to G–M, tunnel to A–F, no duplicate scale scans', () => {
  const cells=[cell('G1-1-1',8,{zone:'GM'}),cell(a,8)];
  const rows=[scan('ВЕСЫ',1),scan('G1-1-1',2),scan('ВАГИ',3),scan(a,4,{task:'002'})];
  const {summary}=sandbox.analyzeWorks(rows,cells,0,{x:5,z:10});
  assert.equal(summary.legs,4);
  assert.equal(summary.before,2*2+2*(10+5+8));
});
