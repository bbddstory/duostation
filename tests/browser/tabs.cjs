const {run}=require('./fixture.cjs');
run(async ({page,assert,plans,errors,folders})=>{
await page.goto('http://localhost/');
const row=name=>page.locator('tr.entry').filter({hasText:name});
const left=page.locator('.pane').first(), press=k=>page.keyboard.press('Arrow'+k);
const focused=async (selector,text)=>{await left.locator(selector+'.selected:focus').filter({hasText:text}).waitFor()};
const scroll=left.locator('.file-scroll');
await left.locator('.tree-row.selected').focus();
await page.keyboard.press('Tab');await focused('tr','Source');
await page.keyboard.press('Shift+Tab');assert.equal(await left.locator('.tree-row.selected').evaluate(el=>el===document.activeElement),true);
await page.keyboard.press('Tab');await focused('tr','Source');
await page.keyboard.press('Tab');assert.equal(await left.locator('.tree-row.selected').evaluate(el=>el===document.activeElement),true);
await page.keyboard.press('Shift+Tab');await focused('tr','Source');
await page.keyboard.press('Enter');await page.locator('.rename-input:focus').waitFor();
await page.keyboard.press('Tab');assert.equal(await page.locator('.rename-input:focus').count(),0);
assert.deepEqual(errors,[]);console.log('Pane focus switching passed');
});
