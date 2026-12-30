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
const right=page.locator('.pane').last();
await row('Source').click();await page.keyboard.press('/');
const search=left.getByRole('searchbox',{name:'Search current folder'});await search.waitFor({state:'visible'});
assert.equal(await search.evaluate(e=>e===document.activeElement),true);
await search.fill('dEs');assert.equal(await left.locator('tr.entry').count(),1);assert.ok((await left.locator('tr.entry').innerText()).includes('Dest'));
assert.equal(await right.locator('tr.entry').count(),1);
const clear=left.getByRole('button',{name:'Clear search'});
assert.equal(await clear.isVisible(),true);
const dimensions=await clear.evaluate(e=>[e.getBoundingClientRect().height,e.parentElement.getBoundingClientRect().height,getComputedStyle(e).cursor]);
assert.ok(dimensions[0]>=dimensions[1]-2);assert.equal(dimensions[2],'pointer');
await clear.click({position:{x:2,y:2}});assert.equal(await search.inputValue(),'');assert.equal(await clear.isVisible(),false);assert.equal(await left.locator('tr.entry').count(),2);
await search.fill('dEs');await search.press('Tab');await focused('tr','Dest');
await page.keyboard.press('/');await search.fill('absent');assert.equal(await left.locator('tr.entry').count(),0);
await search.press('Tab');assert.equal(await left.locator('.file-scroll:focus').count(),1);await search.focus();
await search.press('Escape');assert.equal(await left.locator('tr.entry').count(),2);
assert.equal(await left.locator('tr.entry').first().evaluate(e=>e===document.activeElement),true);
assert.equal(await left.locator('tr.entry.selected').count(),1);
await left.locator('.view-list').click();await page.keyboard.press('/');await search.fill('Source');assert.equal(await left.locator('tr.entry').count(),1);
await search.press('ArrowDown');await page.keyboard.press('Meta+ArrowDown');await row('Inner').waitFor();assert.equal(await search.inputValue(),'');
await page.keyboard.press('Shift+/');const dialog=page.locator('#shortcuts-dialog');await dialog.waitFor({state:'visible'});
const alignment=await dialog.locator('.shortcuts-close').evaluate(el=>{const a=el.getBoundingClientRect(),b=el.querySelector('svg').getBoundingClientRect();return Math.abs((a.top+a.bottom-b.top-b.bottom)/2)});
assert.ok(alignment<1);assert.equal(await dialog.getByText('Search current folder').count(),1);
await dialog.locator('.shortcuts-close').click();
const overflow=await page.locator('.toolbar').evaluateAll(a=>a.map(n=>[n.scrollWidth,n.clientWidth]));assert.ok(overflow.every(([x,y])=>x<=y));
assert.deepEqual(errors,[]);console.log('Search and close alignment passed');
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
