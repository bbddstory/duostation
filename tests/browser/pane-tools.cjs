const {run} = require('./fixture.cjs');

run(async ({page,assert,folders}) => {
  const file = name => ({name,type:'file',accessible:true,size:17});
  folders['A/'].push(file('note.txt'),file('photo.png'),file('document.pdf'));
  await page.route('**/api/list*', r => {
    const q = new URL(r.request().url()).searchParams;
    return r.fulfill({json:{entries:folders[q.get('root')+'/'+q.get('path')],free:2**40}});
  });
  await page.route('**/api/size', r => r.fulfill({json:{size:100}}));
  await page.route('**/api/preview', r => {
    const name = r.request().postDataJSON().path;
    const [type,body] = {
      'note.txt':['text/plain','<script>neverRun()</script>'],
      'photo.png':['image/png',Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')],
      'document.pdf':['application/pdf','%PDF-1.5\n%%EOF']
    }[name];
    return r.fulfill({body,headers:{'X-Preview-Type':type}});
  });
  await page.goto('http://localhost/');
  const left = page.locator('.pane').first();
  const right = page.locator('.pane').last();
  const width = pane => pane.locator('.sidebar').evaluate(el=>el.offsetWidth);
  const grip = left.locator('.tree-divider');
  const box = await grip.boundingBox();
  await page.mouse.move(box.x+3,box.y+50);
  await page.mouse.down();
  await page.mouse.move(box.x+63,box.y+50);
  await page.mouse.up();
  assert.equal(await width(left),300);
  assert.equal(await width(right),240);
  await page.reload();
  assert.equal(await width(left),300);
  await grip.focus();
  await page.keyboard.press('ArrowLeft');
  assert.equal(await width(left),290);
  await grip.dblclick();
  assert.equal(await width(left),240);
  await left.locator('.sidebar-toggle').click();
  assert.equal(await grip.isVisible(),false);
  const row = name => left.locator('tr.entry').filter({hasText:name});
  await left.getByText('1.00 TB free').waitFor();
  await left.locator('.folder-total').click();
  await left.getByText('Folder · 100 B').waitFor();
  await row('Source').locator('.caret').click();
  await row('Source').click();
  await row('other').click({modifiers:['Control']});
  await left.getByText('100 B selected').waitFor();
  await row('note.txt').click();
  await left.getByText('17 B selected').waitFor();
  const dialog = page.locator('#quick-look');
  await page.keyboard.press('Space');
  await dialog.locator('pre').waitFor();
  assert.equal(await dialog.locator('pre').textContent(),'<script>neverRun()</script>');
  await page.keyboard.press('Space');
  assert.equal(await dialog.isVisible(),false);
  await left.locator('.view-list').click();
  await row('photo.png').click();
  await page.keyboard.press('Space');
  await dialog.locator('img').waitFor();
  assert.equal(await dialog.locator('img').evaluate(img=>img.naturalWidth),1);
  await page.keyboard.press('Escape');
  await row('document.pdf').click();
  await page.keyboard.press('Space');
  await dialog.locator('iframe').waitFor();
  assert.match(await dialog.locator('iframe').getAttribute('src'),/^blob:/);
  await dialog.locator('button').click();
  assert.equal(await dialog.isVisible(),false);
});
