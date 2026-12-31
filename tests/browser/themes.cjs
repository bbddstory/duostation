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
for(const id of ['dsm','koi','citron','crimson','sand','midnight','linen','bauhaus','forest','alone','flcl','travertine','terminal-muted','dracula','gruvbox','phosphor']){
 await page.locator('input[value="'+id+'"]').check();
 assert.equal(await page.locator('html').getAttribute('data-theme'),id);
 await page.keyboard.press('Escape');
 await page.reload();
 await page.waitForSelector('.entry');
 assert.equal(await page.locator('html').getAttribute('data-theme'),id);
 await page.keyboard.press('Shift+t');
}
await page.getByLabel('Close themes').click();
await page.keyboard.press('Shift+Slash');
await page.waitForSelector('#shortcuts-dialog[open]');
assert.deepEqual(errors,[]);
console.log('pass');
} finally {await browser.close()}
})();
