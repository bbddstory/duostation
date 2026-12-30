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
if(path==='/api/drop-plan'){
 const d=r.request().postDataJSON(); plans.push(d);json={plans:[{...d,operation:d.sourceRoot===d.targetRoot?'move':'copy'}]};
}
if(path==='/api/transfer/start'){
 const d=r.request().postDataJSON();
 for(const p of d.paths){
 const src=folders[d.sourceRoot+'/'+p.split('/').slice(0,-1).join('/')], item=src.find(i=>i.name===p.split('/').pop());
 folders[d.targetRoot+'/'+d.targetPath].push(item);
 if(d.operation==='move')src.splice(src.indexOf(item),1);
 }
 json={job:'test'};
}
if(path==='/api/transfer/status') json={finished:true,results:[{ok:true}]};
await r.fulfill({json});
});
await page.goto('http://localhost/');
const row=name=>page.locator('tr.entry').filter({hasText:name});
const left=page.locator('.pane').first(), press=k=>page.keyboard.press('Arrow'+k);
const focused=async (selector,text)=>{await left.locator(selector+'.selected:focus').filter({hasText:text}).waitFor()};
const scroll=left.locator('.file-scroll');
await left.locator('.tree-row.selected').focus();
await page.keyboard.press('Tab');await focused('tr','Source');
assert.equal(await left.locator('tr.selected:focus').evaluate(el=>getComputedStyle(el).outlineColor),'rgb(255, 91, 4)');
await page.keyboard.press('Shift+Tab');assert.equal(await left.locator('.tree-row.selected').evaluate(el=>el===document.activeElement),true);
await page.keyboard.press('Tab');await focused('tr','Source');
await page.keyboard.press('Tab');assert.equal(await left.locator('.tree-row.selected').evaluate(el=>el===document.activeElement),true);
await page.keyboard.press('Shift+Tab');await focused('tr','Source');
assert.equal(await left.locator('tr.selected:focus').evaluate(el=>getComputedStyle(el).outlineColor),'rgb(255, 91, 4)');
await page.keyboard.press('Enter');await page.locator('.rename-input:focus').waitFor();
assert.equal(await left.locator('tr.selected').evaluate(el=>getComputedStyle(el).outlineStyle),'none');
await page.keyboard.press('Tab');assert.equal(await page.locator('.rename-input:focus').count(),0);
assert.deepEqual(errors,[]);console.log('Pane focus switching passed');
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
