const {run} = require('./fixture.cjs');
run(async ({page, assert, plans}) => {
  await page.goto('http://localhost/');
  const left = page.locator('.pane').first(), right = page.locator('.pane').last();
  const button = left.locator('.sidebar-toggle + .bookmark-button');
  const menu = page.locator('.bookmark-action button');
  const source = left.locator('.entry').filter({hasText:'Source'});
  await source.click({button:'right'});
  assert.equal(await page.locator('.bookmark-action:visible + .destructive-action:visible').count(),1);
  await menu.click();
  assert.equal(await page.locator('.bookmarks:visible').count(),0);
  await page.keyboard.press('Shift+x');
  assert.equal(await page.locator('.bookmarks:visible').count(),2);
  assert.equal(await button.getAttribute('data-shortcut-hint'),'X');
  await left.getByRole('button',{name:'A/Source',exact:true}).click();
  await left.locator('.bookmark-button.bookmarked').waitFor();
  assert.equal(await right.locator('.bookmark-button.bookmarked').count(),0);
  await left.locator('.entry',{hasText:'other'}).click({button:'right'});
  assert.equal(await menu.isVisible(),false);
  await page.keyboard.press('Escape');
  await left.locator('.tree-row[data-path="Dest"]').click({button:'right'});
  assert.equal(await page.locator('.bookmark-action:visible + .destructive-action:visible').count(),1);
  await menu.click();
  assert.equal(await page.locator('.bookmarks li').count(),4);
  await right.locator('.bookmark-button').click();
  assert.equal(await page.locator('.bookmarks:visible').count(),0);
  await left.locator('.sidebar-toggle').click();
  await button.click();
  assert.equal(await page.locator('.bookmarks:visible').count(),2);
  assert.equal(await left.locator('.folder-tree').isVisible(),true);
  await page.keyboard.press('Shift+z');
  for (const selector of ['.sidebar','.tree-divider','.bookmarks','.folder-tree']) {
    assert.equal(await left.locator(selector).isVisible(),false);
    assert.equal(await right.locator(selector).isVisible(),true);
  }
  await left.locator('.sidebar-toggle').click();
  assert.equal(await page.locator('.bookmarks:visible').count(),2);
  await right.getByRole('button',{name:'Remove bookmark for A/Source'}).click();
  assert.equal(await button.evaluate(el => getComputedStyle(el.querySelector('svg')).fill),'none');
  await button.click();
  await left.locator('.entry',{hasText:'Inner'}).click();
  await page.keyboard.press('Shift+d');
  assert.equal(await left.locator('.bookmark-button.bookmarked').count(),1);
  await page.keyboard.press('Shift+d');
  assert.equal(await left.locator('.bookmark-button.bookmarked').count(),0);
  assert.equal(await page.locator('.bookmarks li button[title="A/Source"]').count(),0);
  await page.keyboard.press('Shift+d');
  assert.equal(await page.locator('.bookmarks:visible').count(),0);
  assert.equal(await left.locator('.bookmark-button.bookmarked').count(),1);
  await page.keyboard.press('Shift+x');
  for (const pane of [left,right]) {
    assert.equal(await pane.getByRole('button',{name:'A/Source',exact:true}).count(),1);
  }
  await right.locator('.folder-search input').focus();
  await page.keyboard.press('Shift+d');
  assert.equal(await right.locator('.bookmark-button.bookmarked').count(),0);
  assert.deepEqual(plans,[]);
});
