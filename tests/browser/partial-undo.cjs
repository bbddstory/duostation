const {run} = require('./fixture.cjs');
run(async ({page,assert,errors,folders}) => {
  folders['A/'].push({name:'second',type:'file',accessible:true,size:12});
  const jobs = [];
  await page.route('**/api/transfer/**', r => {
    if (r.request().url().endsWith('/start')) {
      jobs.push(r.request().postDataJSON());
      return r.fulfill({json:{job:String(jobs.length)}});
    }
    const results = jobs.at(-1).paths.map(path => ({path,ok:jobs.length!==3,
      error:'simulated failure',undoIdentity:['1','2','3','4','5','6']}));
    return r.fulfill({json:{finished:true,results}});
  });
  await page.goto('http://localhost/');
  const left = page.locator('.pane').first();
  const row = name => left.locator('tr.entry').filter({hasText:name});
  await row('Source').click();
  await row('second').click({modifiers:['Control']});
  await page.keyboard.press('Control+x');
  await left.locator('[data-path="Dest"]').click();
  await row('Child').waitFor();
  async function action(key) {
    const done = page.waitForResponse('**/api/transfer/status*');
    await page.keyboard.press('Control+'+key);
    await done;
    await page.locator('#transfer-progress').waitFor({state:'hidden'});
  }
  await action('v');
  await row('Child').click();
  const alert = page.waitForEvent('dialog');
  await page.keyboard.press('Control+z');
  await alert;
  assert.match(errors.shift(),/simulated failure/);
  await row('Child').click();
  await action('z');
  assert.equal(jobs.length,4);
  assert.notDeepEqual(jobs[1].paths,jobs[2].paths);
  assert.deepEqual(jobs[2].paths,jobs[3].paths);
});
