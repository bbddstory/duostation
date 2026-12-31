const {chromium}=require('playwright'), assert=require('node:assert/strict');
(async()=>{
const browser=await chromium.launch({executablePath:process.env.CHROME});
try {
const page=await browser.newPage({viewport:{width:1500,height:850}});
page.setDefaultTimeout(3500);
const errors=[], plans=[];
page.on('pageerror',e=>errors.push(e.message));
page.on('dialog',async d=>{errors.push(d.message());await d.dismiss()});
const dir=name=>({name,type:'directory',accessible:true}), file=name=>({name,type:'file',accessible:true,size:12});
const folders={'A/':[dir('Source'),dir('Dest')],'A/Source':[dir('Inner'),file('other')],'A/Source/Inner':[file('one'),file('two')],'A/Dest':[dir('Child')],'A/Dest/Child':[],'B/':[dir('Target')],'B/Target':[dir('Nested')],'B/Target/Nested':[]};
await page.route('**/*',async r=>{
const u=new URL(r.request().url()), path=u.pathname, q=u.searchParams;
if(!path.startsWith('/api/'))return r.fulfill({path:'app/web/'+(path==='/'?'index.html':path.slice(1))});
let json={};
if(path==='/api/roots')json={roots:['A','B'].map(name=>({name,path:'/'+name,filesystem:name}))};
if(path==='/api/list') json={entries:folders[q.get('root')+'/'+q.get('path')]||[]};
return r.fulfill({json});
});
await page.goto('http://localhost:8080/');
await page.waitForSelector('.entry');
await page.evaluate(()=>localStorage.setItem('duostation.theme','mirage'));
await page.reload();
await page.waitForSelector('.entry');
assert.equal(await page.locator('html').getAttribute('data-theme'),'forest');
assert.equal(await page.locator('.theme-grid input').count(),16);
await page.keyboard.press('Shift+t');
await page.waitForSelector('#themes-dialog[open]');
for(const [width,steps] of [[1200,['Right:crimson','Right:midnight','Down:terminal-muted','Left:phosphor','Up:crimson']],[600,['Down:dracula','Up:crimson']],[400,['Down:midnight','Up:crimson','Down:midnight']]]){
 await page.setViewportSize({width,height:520});
 for(const pair of steps){
  const [key,id]=pair.split(':');
  await page.keyboard.press('Arrow'+key);
  assert.equal(await page.locator('.theme-grid input:checked:focus').inputValue(),id);
  assert.equal(await page.locator('html').getAttribute('data-theme'),id);
 }
}
await page.keyboard.press('Enter');
assert(!await page.locator('#themes-dialog').isVisible());
await page.reload();
await page.waitForSelector('.entry');
assert.equal(await page.locator('html').getAttribute('data-theme'),'midnight');
assert.deepEqual(errors,[]);
console.log('passed');
} finally {await browser.close()}
})();
