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
const right=page.locator('.pane').last(), splitter=page.locator('.splitter');
await row('Source').click();
await page.keyboard.press('Shift+2');assert.equal(await left.locator('.view-list').getAttribute('aria-pressed'),'true');await focused('tr','Source');
await page.keyboard.press('Shift+1');assert.equal(await left.locator('.view-detailed').getAttribute('aria-pressed'),'true');await focused('tr','Source');
await page.keyboard.press('Shift+.');assert.equal(await left.locator('.dotfiles-toggle').getAttribute('aria-pressed'),'true');assert.equal(await right.locator('.dotfiles-toggle').getAttribute('aria-pressed'),'false');
await row('Source').waitFor();await row('Source').click();await page.keyboard.press('Shift+r');await row('Source').waitFor();
const box=await splitter.boundingBox();await page.mouse.move(box.x+box.width/2,box.y+20);await page.mouse.down();await page.mouse.move(box.x+150,box.y+20);await page.mouse.up();
const before=(await left.boundingBox()).width;
await row('Source').click();
const key=k=>page.keyboard.press('Shift+'+k);
await key('s');
assert.equal((await left.boundingBox()).width,1500);
assert(!await right.isVisible() && !await splitter.isVisible());
await key('BracketRight');
assert(await right.isVisible() && !await left.isVisible());
assert.equal(await right.locator('.single-pane-toggle').getAttribute('aria-pressed'),'true');
await right.locator('.single-pane-toggle').click();
assert.equal((await left.boundingBox()).width,before);
assert(await splitter.isVisible());
await left.locator('.single-pane-toggle').click();
assert(!await right.isVisible());
await key('e');
assert(await right.isVisible());
await row('Source').click();
const widths=await page.locator('.pane').evaluateAll(a=>a.map(n=>n.getBoundingClientRect().width));assert.ok(Math.abs(widths[0]-widths[1])<1);
await page.keyboard.press('Enter');await page.locator('.rename-input:focus').waitFor();
await page.keyboard.press('Shift+2');assert.equal(await left.locator('.view-detailed').getAttribute('aria-pressed'),'true');
assert.deepEqual(errors,[]);console.log('Shift shortcuts passed');
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
