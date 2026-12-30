const {run} = require('./fixture.cjs');
run(async ({page,assert}) => {
  let online = false;
  await page.route('**/api/roots', r => r.fulfill({json:{
    roots:(online ? ['A','B'] : ['A']).map(name => ({name,path:'/'+name}))
  }}));
  await page.goto('http://localhost/');
  const pane = page.locator('.pane').last();
  await pane.locator('tr.entry').first().waitFor();
  assert.equal(await pane.locator('select option').count(),1);
  online = true;
  await pane.locator('.refresh').click();
  await pane.locator('select option[value=B]').waitFor({state:'attached'});
  await pane.locator('select').selectOption('B');
  await pane.locator('tr.entry').filter({hasText:'Target'}).waitFor();
  assert.equal(await page.locator('.pane select option[value=B]').count(),2);
});
