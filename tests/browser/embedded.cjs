const {run} = require('./fixture.cjs');
run(async ({page,assert}) => {
  const headers = [];
  await page.route('**/webapi/entry.cgi?*', r =>
    r.fulfill({json:{success:true,data:{synotoken:'test-only'}}}));
  await page.route('**/duostation/**', r => {
    const path = new URL(r.request().url()).pathname.slice('/duostation/'.length);
    if (!path.startsWith('api/')) return r.fulfill({path:'app/web/'+(path || 'index.html')});
    headers.push(r.request().headers()['x-syno-token']);
    return r.fulfill({json:path === 'api/roots' ? {roots:[{name:'A',path:'/A'}]} :
      {entries:[{name:'example',type:'file',accessible:true,size:30}]}});
  });
  await page.goto('https://localhost/duostation/?embedded=1');
  await page.locator('tr.entry').last().waitFor();
  assert.ok(headers.length >= 2 && headers.every(h => h === 'test-only'));
  assert.equal(await page.locator('#dsm-login').isVisible(),false);
});
