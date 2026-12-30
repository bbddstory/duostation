const {run} = require('./fixture.cjs');
run(async ({page,assert}) => {
  await page.goto('http://localhost/');
  const left = page.locator('.pane').first();
  const menu = page.locator('#context-menu');
  await left.locator('tr.entry',{hasText:'Source'}).click({button:'right'});
  const mac = await page.evaluate(() => navigator.platform.startsWith('Mac'));
  assert.deepEqual(await menu.locator('kbd:visible').allTextContents(),
    ['Ctrl+⌘+N','Enter / F2',mac?'⌘C':'Ctrl+C',mac?'⌘X':'Ctrl+X',mac?'⇧D':'Shift+D','Delete']);
  await page.keyboard.press('Shift+d');
  assert.equal(await menu.isVisible(),false);
  await left.locator('.bookmark-button').click();
  await left.getByRole('button',{name:'A/Source',exact:true}).waitFor();
  await left.locator('tr.entry',{hasText:'Source'}).click({button:'right'});
  await menu.getByRole('button',{name:'Remove from bookmarks'}).waitFor();
  await page.keyboard.press('Shift+d');
  assert.equal(await page.locator('.bookmarks li').count(),0);
  await left.locator('.file-scroll').click({button:'right',position:{x:50,y:220}});
  assert.deepEqual(await menu.locator('kbd:visible').allTextContents(),
    ['Ctrl+Shift+N',mac?'⌘V':'Ctrl+V']);
  await page.keyboard.press('Meta+Shift+n');
  assert.equal(await page.locator('.new-folder-row').isVisible(),false);
  await page.keyboard.press('Control+Shift+n');
  await page.locator('.new-folder-row .rename-input:focus').waitFor();
  await page.keyboard.press('Escape');
  await left.locator('.file-scroll').click({button:'right',position:{x:50,y:220}});
  await menu.locator('.new-folder-action button').click();
  await page.locator('.new-folder-row .rename-input:focus').waitFor();
  await page.keyboard.press('Escape');
  await left.locator('.tree-row[data-path="Dest"]').click({button:'right'});
  await page.keyboard.press('F2');
  await left.locator('.tree-row .rename-input:focus').waitFor();
  await page.keyboard.press('Escape');
});
