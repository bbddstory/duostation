const {run} = require('./fixture.cjs');
run(async ({page,assert}) => {
  const conflict = {id:'choice',path:'Source',alternative:'Source (2)',canReplace:true,folder:true};
  let answer, processed = 0;
  await page.route('**/api/transfer/**', r => {
    const req = r.request(), path = new URL(req.url()).pathname.split('/').pop();
    if (path === 'history') return r.fulfill({json:{history:[
      {operation:'copy',items:1,paths:['Source'],sourceRoot:'A',targetRoot:'B',targetPath:'',ended:100,
       results:[{path:'Source',ok:true,resolution:'rename',destination:'Source (2)'}]},
      {operation:'move',items:1,paths:['Dest'],sourceRoot:'A',targetRoot:'B',ended:99,cancelled:true},
      {operation:'copy',items:1,paths:['Example'],sourceRoot:'A',targetRoot:'B',ended:98,error:'Not enough space'}
    ]}});
    if (path === 'start') return r.fulfill({json:{job:'test'}});
    if (path === 'resolve') {
      answer = req.postDataJSON();
      return r.fulfill({json:{ok:true}});
    }
    if (!answer) return r.fulfill({json:{operation:'copy',conflict,canCancel:true}});
    processed += 1024;
    return r.fulfill({json:{operation:'copy',processed,total:4096,phase:'copying',current:'Source',
      item:1,items:1,finished:processed===4096,results:[{path:'Source',ok:true}]}});
  });
  await page.goto('http://localhost/');
  const row = name => page.locator('tr.entry').filter({hasText:name});
  await row('Source').click();
  await page.keyboard.press('Control+c');
  await row('Target').click();
  await page.keyboard.press('Control+v');
  const panel = page.locator('.transfer-conflict');
  await panel.waitFor();
  assert.match(await panel.innerText(),/Source \(2\)/);
  await page.reload();
  await panel.locator('input').check();
  await panel.getByText('Rename',{exact:true}).click();
  await page.locator('.transfer-rate').waitFor();
  assert.match(await page.locator('.transfer-rate').innerText(),/B\/s.*left/);
  assert.deepEqual(answer,{id:'choice',job:'test',action:'rename',applyAll:true});
  await page.locator('#transfer-progress').waitFor({state:'hidden'});
  await row('Source').click();
  await page.keyboard.press('Shift+h');
  const history = page.locator('#transfer-history');
  await history.getByText('Completed').waitFor();
  assert.equal(await history.locator('details').count(),3);
  await history.getByText('Failed').click();
  await history.getByText('Not enough space').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.history-toggle').first().click();
  await history.getByText('Cancelled').waitFor();
});
