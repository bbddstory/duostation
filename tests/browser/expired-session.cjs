const {run} = require('./fixture.cjs');
run(async ({page,assert}) => {
  await page.addInitScript(() => localStorage.setItem('duostation-active-transfer','pending'));
  await page.route('**/webapi/entry.cgi?*', r => r.fulfill({json:{success:false}}));
  await page.route('**/duostation/**', r => {
    const path = new URL(r.request().url()).pathname.slice('/duostation/'.length);
    return r.fulfill({path:'app/web/'+(path || 'index.html')});
  });
  await page.goto('https://localhost/duostation/?embedded=1');
  await page.locator('.transfer-close').waitFor();
  assert.match(await page.locator('.transfer-detail').innerText(),/Sign in to DSM again/);
  await page.locator('.transfer-close').click();
  assert.equal(await page.evaluate(() => localStorage.getItem('duostation-active-transfer')),'pending');
});
