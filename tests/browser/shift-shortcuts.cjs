const {run}=require('./fixture.cjs');
run(async ({page,assert,plans,errors,folders})=>{
await page.goto('http://localhost/');
const row=name=>page.locator('tr.entry').filter({hasText:name});
const left=page.locator('.pane').first(), press=k=>page.keyboard.press('Arrow'+k);
const focused=async (selector,text)=>{await left.locator(selector+'.selected:focus').filter({hasText:text}).waitFor()};
const right=page.locator('.pane').last(), splitter=page.locator('.splitter');
await row('Source').click();
await page.keyboard.press('Shift+2');assert.equal(await left.locator('.view-list').getAttribute('aria-pressed'),'true');await focused('tr','Source');
await page.keyboard.press('Shift+1');assert.equal(await left.locator('.view-detailed').getAttribute('aria-pressed'),'true');await focused('tr','Source');
await page.keyboard.press('Shift+.');assert.equal(await left.locator('.dotfiles-toggle').getAttribute('aria-pressed'),'true');assert.equal(await right.locator('.dotfiles-toggle').getAttribute('aria-pressed'),'false');
await row('Source').waitFor();await row('Source').click();await page.keyboard.press('Shift+r');await row('Source').waitFor();
const box=await splitter.boundingBox();await page.mouse.move(box.x+box.width/2,box.y+20);await page.mouse.down();await page.mouse.move(box.x+150,box.y+20);await page.mouse.up();
await row('Source').click();await page.keyboard.press('Shift+e');
const widths=await page.locator('.pane').evaluateAll(a=>a.map(n=>n.getBoundingClientRect().width));assert.ok(Math.abs(widths[0]-widths[1])<1);
await page.keyboard.press('Enter');await page.locator('.rename-input:focus').waitFor();
await page.keyboard.press('Shift+2');assert.equal(await left.locator('.view-detailed').getAttribute('aria-pressed'),'true');
assert.deepEqual(errors,[]);console.log('Shift shortcuts passed');
});
