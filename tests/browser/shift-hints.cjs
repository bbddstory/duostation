const {run}=require('./fixture.cjs');
run(async ({page,assert,plans,errors,folders})=>{
await page.goto('http://localhost/');
const row=name=>page.locator('tr.entry').filter({hasText:name});
const left=page.locator('.pane').first(), press=k=>page.keyboard.press('Arrow'+k);
const focused=async (selector,text)=>{await left.locator(selector+'.selected:focus').filter({hasText:text}).waitFor()};
await row('Source').click();
const hints=left.locator('.toolbar [data-shortcut-hint]');
assert.equal(await hints.count(),9);
await page.keyboard.down('Shift');
assert.equal(await left.locator(".view-detailed").evaluate(e=>getComputedStyle(e,'::after').content),'"1"');
assert.deepEqual(await page.locator('.location-field').evaluateAll(nodes=>nodes.map(el=>getComputedStyle(el,'::after').content)),['"["','"]"']);
await page.keyboard.up('Shift');
assert.equal(await left.locator(".view-detailed").evaluate(e=>getComputedStyle(e,'::after').content),'none');
await page.keyboard.press('Enter');await page.locator('.rename-input:focus').waitFor();
await page.keyboard.down('Shift');assert.equal(await left.locator(".view-detailed").evaluate(e=>getComputedStyle(e,'::after').content),'none');await page.keyboard.up('Shift');
assert.deepEqual(errors,[]);console.log('Shift hints passed');
});
