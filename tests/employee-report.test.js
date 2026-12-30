const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const env = vm.createContext({});
vm.runInContext(fs.readFileSync(__dirname + '/../web/js/person-actions.js','utf8'), env);

function element(tag) {
  return {tag, children:[], append(el){this.children.push(el)}, replaceChildren(){this.children=[]}};
}
function page(data, employee = true) {
  const doc = {createElement:element, documentElement:{}, head:element('head'), body:element('body')};
  env.renderReportPage(doc,'Звіт','Працівник',data,employee);
  return doc.body;
}
function find(node,tag) {
  return [ ...(node.tag === tag ? [node] : []), ...node.children.flatMap(el => find(el,tag)) ];
}

test('only Data is displayed, including serialized payloads', () => {
  const rows = [{НачалоСмены:'09:00'}];
  assert.equal(env.employeeReportData({Status:true,Data:rows,Errors:[]}),rows);
  assert.equal(env.employeeReportData({data:JSON.stringify(rows)})[0].НачалоСмены,'09:00');
  assert.equal(env.employeeReportData({status:true}).length,0);
  assert.equal(env.employeeReportLabel('НачалоСмены'),'Начало смены');
  assert.equal(env.employeeReportLabel('КаналСбыта'),'Канал сбыта');
  assert.equal(env.employeeReportLabel('номер_задачі'),'Номер задачі');
});

test('nested tables follow their own summary row and preserve zero values', () => {
  const body = page([{КаналСбыта:'A',Итого:0},
    {КаналСбыта:'B',Итого:4,СписокЗадач:[{НомерЗаказа:'001',Товары:[{Количество:4}]}]}]);
  const table = find(body,'table')[0];
  assert.deepEqual(find(table.children[0],'th').map(el=>el.textContent),['Канал сбыта','Итого']);
  const rows = table.children[1].children;
  assert.equal(rows[0].children[1].textContent,'0');
  assert.equal(rows[1].children[0].textContent,'B');
  assert.equal(rows[2].children[0].colSpan,2);
  assert.deepEqual(find(rows[2],'summary').map(el=>el.textContent),['Список задач (1)','Товары (1)']);
  assert.equal(find(rows[2],'td').at(-1).textContent,'4');
});

test('object totals and delivery report have separate layouts', () => {
  assert.equal(find(page({Итого:4,Документы:[1,2]}),'summary')[0].textContent,'Документы (2)');
  const delivery = page([{ПланПоЗаказу:4,Товары:[1,2]}],false);
  assert.equal(find(delivery,'th')[0].textContent,'ПланПоЗаказу');
  assert.equal(find(delivery,'details').length,0);
});
