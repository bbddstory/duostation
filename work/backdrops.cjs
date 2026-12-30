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
for(const id of await page.locator('dialog').evaluateAll(ds=>ds.map(d=>d.id))){
 const dialog=page.locator('#'+id);
 await dialog.evaluate(d=>d.showModal());
 const b=await dialog.boundingBox();
 await page.mouse.click(b.x+8,b.y+8);
 assert(await dialog.isVisible(),id);
 await page.mouse.click(3,3);
 assert(!await dialog.isVisible(),id);
}
await page.evaluate(()=>{transferRunning=true; progressDialog.showModal()});
await page.mouse.click(3,3);
await page.locator('#resume-progress').click();
assert(await page.locator('#transfer-progress').isVisible());
assert.deepEqual(errors,[]);
console.log('passed');
} finally {await browser.close()}
})();
