const {run} = require('./fixture.cjs');
const fs = require('node:fs/promises');

run(async ({page,assert}) => {
  const left = page.locator('.pane').first();
  const open = () => left.locator('.maintenance-button').click();
  const close = () => page.keyboard.press('Escape');
  const download = async selector => {
    const pending = page.waitForEvent('download');
    await page.locator(selector).click();
    const file = await pending;
    return JSON.parse(await fs.readFile(await file.path(),'utf8'));
  };
  const upload = data => page.locator('#preferences-file').setInputFiles({
    name:'settings.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))
  });
  await page.goto('http://localhost/');
  await left.locator('.tree-row[data-path="Source"]').click();
  await left.locator('.entry').first().click();
  await page.keyboard.press('Shift+d');
  await left.locator('.view-list').click();
  await page.evaluate(()=>{
    localStorage.setItem('duostation.sidebar.0','270');
    localStorage.setItem('unrelated','secret-cookie');
    localStorage.setItem('duostation-active-transfer','secret-job');
  });
  await open();
  assert.equal(await page.locator('#log-toggle').isChecked(),false);
  assert.equal(await page.locator('#download-log').isDisabled(),true);
  const backup = await download('#export-settings');
  assert.equal(backup.settings.left.path,'Source');
  assert.equal(backup.settings.left.list,true);
  assert.equal(backup.settings.bookmarks[0].path,'Source');
  assert.equal(backup.settings.leftWidth,270);
  assert.ok(!JSON.stringify(backup).includes('secret'));
  await upload({...backup,settings:{...backup.settings, 'duostation-active-transfer':'x'}});
  await page.locator('#preferences-message',{hasText:'valid'}).waitFor();
  assert.equal(await page.locator('#apply-settings').isVisible(),false);
  await upload({...backup,settings:{...backup.settings,left:{...backup.settings.left,path:'../invalid'}}});
  await page.locator('#preferences-message',{hasText:'valid'}).waitFor();
  await upload(backup);
  await page.locator('#apply-settings').click();
  await page.locator('#preferences-message',{hasText:'transfer'}).waitFor();
  assert.equal(await page.evaluate(()=>localStorage.getItem('duostation-active-transfer')),'secret-job');
  await page.evaluate(()=>localStorage.removeItem('duostation-active-transfer'));
  await page.locator('#cancel-import').click();
  await page.locator('#log-toggle').check();
  await close();
  await left.locator('.refresh').click();
  await left.locator('.entry').first().waitFor();
  await open();
  await page.locator('#log-toggle').uncheck();
  const log = await download('#download-log');
  assert.ok(log.events.some(entry=>entry.operation==='list' && entry.status===200));
  assert.ok(!/secret|Source|path=|root=/.test(JSON.stringify(log)));
  await page.locator('#clear-log').click();
  assert.equal(await page.locator('#download-log').isDisabled(),true);
  await page.locator('#release-notes summary').click();
  assert.equal(await page.locator('#release-notes h4').first().innerText(),backup.version);
  await page.mouse.click(5,5);
  assert.equal(await page.locator('#maintenance').isVisible(),false);
  await open();
  await page.evaluate(()=>{
    localStorage.removeItem('duostation.bookmarks.v1');
    localStorage.removeItem('duostation.pane.v1.0');
    localStorage.removeItem('duostation.sidebar.0');
  });
  await upload(backup);
  await page.locator('#apply-settings').waitFor();
  assert.equal(await page.evaluate(()=>localStorage.getItem('duostation.bookmarks.v1')),null);
  await Promise.all([page.waitForEvent('load'),page.locator('#apply-settings').click()]);
  await left.locator('.list-view .entry').first().waitFor();
  await left.locator('.bookmark-button.bookmarked').waitFor();
  assert.equal(await left.locator('.sidebar').evaluate(el=>el.offsetWidth),270);
  assert.equal(await page.evaluate(()=>localStorage.getItem('unrelated')),'secret-cookie');
});
