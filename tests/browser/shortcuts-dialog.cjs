const {run}=require('./fixture.cjs');
run(async ({page,assert,plans,errors,folders})=>{
await page.goto('http://localhost/');
const row=name=>page.locator('tr.entry').filter({hasText:name});
const left=page.locator('.pane').first(), press=k=>page.keyboard.press('Arrow'+k);
const focused=async (selector,text)=>{await left.locator(selector+'.selected:focus').filter({hasText:text}).waitFor()};
await row('Source').click();
for (const [key,id] of [['Shift+t','#themes-dialog'],['Shift+Comma','#maintenance'],['Shift+Slash','#shortcuts-dialog']]) {
  await page.keyboard.press(key);
  await page.locator(id).waitFor();
  if (id === '#themes-dialog') await page.keyboard.press('ArrowRight');
  await page.keyboard.press(key);
  assert.equal(await page.locator(id).isVisible(),false);
  await focused('tr','Source');
}
await page.keyboard.press('Shift+/');
const dialog=page.locator('#shortcuts-dialog');
await dialog.waitFor({state:'visible'});
assert.equal(await dialog.locator('h2').innerText(),'Keyboard shortcuts');
assert.equal(await dialog.locator('dt').count(),45);
await page.keyboard.press('Escape');assert.equal(await dialog.isVisible(),false);
await focused('tr','Source');
await page.keyboard.press('Shift+/');await dialog.waitFor({state:'visible'});await dialog.locator('.shortcuts-close').click();
await page.keyboard.press('Enter');await page.locator('.rename-input:focus').waitFor();
await page.keyboard.press('Shift+/');assert.equal(await dialog.isVisible(),false);
assert.deepEqual(errors,[]);console.log('Shortcuts dialog passed');
});
