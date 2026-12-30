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
folders['A/']=[dir('Folder'),...Array.from({length:60},(_,i)=>file('Item '+String(i).padStart(2,'0')))];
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
const rows=left.locator('tr.entry');
for(const mode of ['detailed','list']){
 await left.locator('.view-'+mode).click();await rows.first().click();
 await page.keyboard.press('Alt+ArrowDown');assert.equal(await rows.last().evaluate(e=>e===document.activeElement),true);
 const pos=await left.locator('.file-scroll').evaluate(e=>e.classList.contains('list-view')?[e.scrollLeft,e.scrollWidth-e.clientWidth]:[e.scrollTop,e.scrollHeight-e.clientHeight]);
 assert.ok(Math.abs(pos[0]-pos[1])<=1,JSON.stringify(pos));
 await page.keyboard.press('Alt+ArrowUp');assert.equal(await rows.first().evaluate(e=>e===document.activeElement),true);
 const start=await left.locator('.file-scroll').evaluate(e=>e.classList.contains('list-view')?e.scrollLeft:e.scrollTop);assert.equal(start,0);
}
const count=await left.locator('tbody').evaluate(e=>Number(e.style.getPropertyValue('--list-rows')));
await rows.first().focus();await page.keyboard.press('ArrowRight');
assert.equal(await rows.nth(count).evaluate(e=>e===document.activeElement),true);
await page.keyboard.press('ArrowLeft');assert.equal(await rows.first().evaluate(e=>e===document.activeElement),true);
await rows.nth(count-1).focus();await page.keyboard.press('ArrowRight');assert.equal(await rows.nth(count*2-1).evaluate(e=>e===document.activeElement),true);
await rows.last().focus();await page.keyboard.press('ArrowRight');assert.equal(await rows.last().evaluate(e=>e===document.activeElement),true);
await page.keyboard.press('ArrowLeft');assert.equal(await rows.nth(60-count).evaluate(e=>e===document.activeElement),true);
assert.deepEqual(errors,[]);console.log('First/last and column navigation passed');
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
