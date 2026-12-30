const {run} = require('./fixture.cjs');
run(async ({page, assert}) => {
  let finished = false, starts = 0;
  await page.route('**/api/transfer/**', r => {
    if (r.request().url().endsWith('/start')) {
      starts++;
      return r.fulfill({json:{job:'one'}});
    }
    return r.fulfill({json:{finished, operation:'move', canCancel:true,
      phase:'copying', items:1, results:[{path:'Source', ok:true}]}});
  });
  await page.goto('http://localhost/');
  const row = name => page.locator('tr.entry').filter({hasText:name});
  const press = key => page.keyboard.press(key);
  await row('Source').click();
  await press('Control+x');
  await row('Target').click();
  await press('Control+v');
  await page.locator('.transfer-cancel').waitFor();
  await page.mouse.click(3,3);
  await page.locator('#resume-progress').waitFor();
  await press('Shift+BracketLeft');
  await row('Dest').click();
  await press('Control+x');
  await page.locator('tr.cut-item').filter({hasText:'Dest'}).waitFor();
  finished = true;
  await page.locator('#resume-progress').waitFor({state:'hidden'});
  await page.locator('tr.cut-item').filter({hasText:'Dest'}).waitFor();
  finished = false;
  await page.evaluate(() => localStorage.setItem('duostation-active-transfer','one'));
  await page.reload();
  await page.getByRole('heading',{name:'Move in progress'}).waitFor();
  finished = true;
  await page.locator('#transfer-progress').waitFor({state:'hidden'});
  assert.equal(starts,1);
  assert.equal(await page.evaluate(() => localStorage.getItem('duostation-active-transfer')),null);
});
