const {run}=require('./fixture.cjs');
run(async ({page,assert,plans,errors,folders})=>{
await page.goto('http://localhost/');
const row=name=>page.locator('tr.entry').filter({hasText:name});
const left=page.locator('.pane').first(), press=k=>page.keyboard.press('Arrow'+k);
const focused=async (selector,text)=>{await left.locator(selector+'.selected:focus').filter({hasText:text}).waitFor()};
await row('Source').click();
await page.keyboard.press('Shift+/');
const dialog=page.locator('#shortcuts-dialog');
await dialog.waitFor({state:'visible'});
assert.equal(await dialog.locator('h2').innerText(),'Keyboard shortcuts');
assert.equal(await dialog.locator('dt').count(),44);
for (const height of [850,779,720]) {
  await page.setViewportSize({width:1500,height});
  const dims=await dialog.evaluate(d=>[d.clientHeight,d.scrollHeight,getComputedStyle(d).overflowY]);
  console.log(height,dims);
  assert.equal(dims[0]<dims[1],height===720);
  if(height===720) assert.equal(dims[2],'auto');
}
await page.keyboard.press('Escape');assert.equal(await dialog.isVisible(),false);
await focused('tr','Source');
await page.keyboard.press('Shift+/');await dialog.waitFor({state:'visible'});await dialog.locator('.shortcuts-close').click();
await page.keyboard.press('Enter');await page.locator('.rename-input:focus').waitFor();
await page.keyboard.press('Shift+/');assert.equal(await dialog.isVisible(),false);
assert.deepEqual(errors,[]);console.log('Shortcuts dialog passed');
});
