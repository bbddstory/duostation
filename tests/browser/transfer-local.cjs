// Exercise the bundled UI against the actual preview server and temporary files.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROME});
  const server = spawn('python3', ['-u','-c',`
import sys, tempfile
from pathlib import Path
sys.path.insert(0,'app')
from server import Handler, ThreadingHTTPServer, Root, FileManager
with tempfile.TemporaryDirectory() as temp:
    roots = []
    for name in ('Left','Right'):
        folder = Path(temp).resolve()/name
        folder.mkdir()
        (folder/'sample.txt').write_text(name)
        roots.append(Root(name,folder))
    Handler.files = FileManager(roots)
    with ThreadingHTTPServer(('127.0.0.1',0),Handler) as http:
        import threading
        threading.Thread(target=http.serve_forever,daemon=True).start()
        print(http.server_port)
        sys.stdin.readline()
        http.shutdown()
`],{stdio:['pipe','pipe','inherit']});
  try {
    const [port] = await once(server.stdout,'data');
    const page = await browser.newPage({viewport:{width:1660,height:820}});
    page.setDefaultTimeout(6500);
    await page.goto('http://127.0.0.1:'+String(port).trim());
    const left = page.locator('.pane').first();
    const right = page.locator('.pane').last();
    await left.getByText('Folder · 4 B').waitFor();
    assert.match(await left.locator('.disk-free').innerText(), /[0-9].*free$/);
    await left.locator('tr.entry').first().click();
    await page.keyboard.press('Enter');
    const edit = left.locator('.rename-input');
    await edit.fill('changed.txt');
    await edit.press('Enter');
    await left.locator('tr.entry:focus',{hasText:'changed.txt'}).waitFor();
    await page.keyboard.press('Control+z');
    await left.locator('tr.entry:focus',{hasText:'sample.txt'}).waitFor();
    await page.keyboard.press('Space');
    await page.locator('#quick-look pre').waitFor();
    assert.equal(await page.locator('#quick-look pre').textContent(),'Left');
    await page.keyboard.press('Escape');
    for (const action of ['rename','replace']) {
      await left.locator('tr.entry').first().click();
      await page.keyboard.press('Control+c');
      await right.locator('tr.entry').first().click();
      await page.keyboard.press('Control+v');
      await page.locator('[data-choice='+action+']').click();
      await page.locator('#transfer-progress').waitFor({state:'hidden'});
      await right.locator('tr.entry').filter({hasText:'sample (2).txt'}).waitFor();
    }
    const data = await page.evaluate(async () => (await fetch('/api/list?root=Right')).json());
    assert.deepEqual(data.entries.map(e=>e.size),[4,4]);
    await right.locator('.history-toggle').click();
    await page.locator('.history-list details').nth(1).waitFor();
    assert.equal(await page.locator('.history-list .Completed').count(),2);
    await page.keyboard.press('Escape');
    await left.locator('tr.entry').first().click();
    await page.keyboard.press('Control+Meta+n');
    const draft = left.locator('.new-folder-row .rename-input:focus');
    await draft.fill('New project');
    await draft.press('Enter');
    await left.locator('tr.entry:focus',{hasText:'New project'}).waitFor();
    const listing = await page.evaluate(async () => (await fetch('/api/list?root=Left')).json());
    assert.deepEqual(listing.entries.map(item=>item.name),['New project']);
    const wrapped = await page.evaluate(async () => (await fetch('/api/list?root=Left&path=New%20project')).json());
    assert.deepEqual(wrapped.entries.map(item=>item.name),['sample.txt']);
    await page.keyboard.press('Control+z');
    await left.locator('tr.entry',{hasText:'sample.txt'}).waitFor();
    await left.locator('tr.entry',{hasText:'New project'}).click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+Meta+n');
    await draft.fill('Collection');
    await draft.press('Enter');
    await left.locator('tr.entry:focus',{hasText:'Collection'}).waitFor();
    const mixed = await page.evaluate(async () => (await fetch('/api/list?root=Left&path=Collection')).json());
    assert.deepEqual(mixed.entries.map(item=>item.name),['New project','sample.txt']);

    // Keep the tree at the root and wrap siblings inside an expanded folder.
    await left.locator('.folder-disclosure').first().click();
    const folder = left.locator('tr.entry',{hasText:'New project'});
    await folder.click();
    await left.locator('tr.entry',{hasText:'sample.txt'}).click({modifiers:['Meta']});
    await folder.click({button:'right'});
    await page.locator('.wrap-action button').click();
    await draft.waitFor();
    assert.equal(await folder.evaluate(row=>row.previousElementSibling.classList.contains('new-folder-row')),true);
    assert.equal(await draft.evaluate(el=>el.closest('td').style.paddingLeft),await folder.locator('td').first().evaluate(el=>el.style.paddingLeft));
    await draft.fill('Inside');
    await draft.press('Enter');
    await left.locator('tr.entry:focus',{hasText:'Inside'}).waitFor();
    const names = path=>page.evaluate(async path=>(await (await fetch('/api/list?root=Left&path='+encodeURIComponent(path))).json()).entries.map(item=>item.name),path);
    assert.deepEqual(await names(''),['Collection']);
    assert.deepEqual(await names('Collection'),['Inside']);
    assert.deepEqual(await names('Collection/Inside'),['New project','sample.txt']);
  } finally {
    server.stdin.end();
    await browser.close();
  }
})();
