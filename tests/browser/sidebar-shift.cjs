const {run}=require('./fixture.cjs');
run(async ({page,assert,plans,errors,folders})=>{
await page.goto('http://localhost/');
const row=name=>page.locator('tr.entry').filter({hasText:name});
const left=page.locator('.pane').first(), press=k=>page.keyboard.press('Arrow'+k);
const focused=async (selector,text)=>{await left.locator(selector+'.selected:focus').filter({hasText:text}).waitFor()};
await left.locator('.tree-row.selected').focus();
await page.keyboard.press('Shift+z');assert.equal(await left.locator('.sidebar').isVisible(),false);await focused('tr','Source');
assert.equal(await left.locator('.sidebar-toggle').getAttribute('aria-expanded'),'false');
await page.keyboard.press('Shift+z');assert.equal(await left.locator('.sidebar').isVisible(),true);
assert.equal(await left.locator('.sidebar-toggle').getAttribute('aria-expanded'),'true');
await page.keyboard.press('Enter');await page.locator('.rename-input:focus').waitFor();
await page.keyboard.press('Shift+z');assert.equal(await left.locator('.sidebar').isVisible(),true);
assert.deepEqual(errors,[]);console.log('Shift+Z passed');
});
