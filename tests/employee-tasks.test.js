const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function load(env = {}) {
  const context = vm.createContext(env);
  for (const script of ['report-data','person-actions']) {
    vm.runInContext(fs.readFileSync(__dirname + '/../web/js/' + script + '.js','utf8'),context);
  }
  return context;
}

test('network groups, year rollover, missing dates, multiple tasks per delivery', () => {
  const {groupAvailableTasks} = load();
  const rows = ['1 / 02.01','no date','2 / 30.12','1 / 02.01'].map((number_delivery,i) =>
    ({мережа:'А', number_delivery, doc_number:i+1}));
  rows.push({мережа:'Б', doc_number:'001'}, {мережа:'В', doc_number:''});
  const groups = groupAvailableTasks({status:true,data:rows}, new Date(2026,11,29));
  assert.equal(groups.length,2);
  assert.equal(groups[0].name,'А');
  assert.equal(groups[0].deliveries[0].number,'2 / 30.12');
  assert.equal(groups[0].deliveries[1].tasks.length,2);
  assert.equal(groups[0].deliveries[2].number,'no date');
  assert.throws(() => groupAvailableTasks({status:false,data:[]}));
});

test('picker sends exact requests once and keeps leading zeroes', async () => {
  const nodes = {}, requests = [];
  const guid = '8202c5e7-3807-4db1-8ed1-74da2e040489';
  function node() {
    return {children:[], append(child){this.children.push(child)}, replaceChildren(){this.children=[]},
      querySelector(name){return nodes[name] ??= node()}, showModal(){this.open=true}, close(){this.open=false}};
  }
  const document = {createElement:node, getElementById:id=>nodes[id] ??= node()};
  const fetch = async (url, options) => {
    assert.equal(url,'/test/api/employee');
    assert.equal(options.method,'POST');
    requests.push(JSON.parse(options.body));
    const data = requests.length === 1 ? [{doc_number:'001', doc_guid:guid, point_delivery:'Центр'},
      {doc_number:'002'}] : {status:true};
    return {ok:true,json:async()=>data};
  };
  const {createTaskPicker} = load({document,fetch,location:{pathname:'/test'}});
  await createTaskPicker(()=>{})('Іван','loader');
  const button = nodes.taskTree.children[0].children[1].children[1];
  assert.match(button.textContent,/001/);
  assert.ok(!button.textContent.includes(guid));
  assert.equal(nodes.taskTree.children[0].children[1].children[2].disabled,true);
  await Promise.all([button.onclick(),button.onclick()]);
  assert.deepEqual(requests,[{type_request:'get_unuse_tasks',type_worker:'loader'},
    {type_request:'set_task_for_user',doc_guid:guid,user:'Іван'}]);
  assert.equal(nodes.taskPicker.open,false);
});
