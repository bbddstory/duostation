const {chromium}=require('playwright'), assert=require('node:assert/strict');
(async()=>{
const browser=await chromium.launch({executablePath:process.env.CHROME});
try {
const page=await browser.newPage({viewport:{width:1280,height:520},deviceScaleFactor:2});
page.setDefaultTimeout(3500);
const errors=[], plans=[];
page.on('pageerror',e=>errors.push(e.message));
page.on('dialog',async d=>{errors.push(d.message());await d.dismiss()});
const dir=name=>({name,type:'directory',accessible:true}), file=name=>({name,type:'file',accessible:true,size:12});
const folders={'A/':[dir('Source'),dir('Dest')],'A/Source':[dir('Inner'),file('other')],'A/Source/Inner':[file('one'),file('two')],'A/Dest':[dir('Child')],'A/Dest/Child':[],'B/':[dir('Target')],'B/Target':[dir('Nested')],'B/Target/Nested':[]};
folders['A/']=['Audio','Documents','Photos','Video'].map(dir);
folders['B/']=['Audio','Images','Video'].map(dir);
await page.route('**/*',async r=>{
const u=new URL(r.request().url()), path=u.pathname, q=u.searchParams;
if(!path.startsWith('/api/'))return r.fulfill({path:'app/web/'+(path==='/'?'index.html':path.slice(1))});
let json={};
if(path==='/api/roots')json={roots:['A','B'].map(name=>({name,path:name==='A'?'/volume1/Dune':'/volumeUSB2/usbshare',filesystem:name}))};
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
await page.goto('http://localhost/?embedded=1');
const row=name=>page.locator('tr.entry').filter({hasText:name});
const left=page.locator('.pane').first(), press=k=>page.keyboard.press('Arrow'+k);
const focused=async (selector,text)=>{await left.locator(selector+'.selected:focus').filter({hasText:text}).waitFor()};
const check=async i=>assert.deepEqual(await page.locator('.toolbar').evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node).boxShadow.includes('rgb(255, 91, 4)'))),[i===0,i===1]);
await row('Images').waitFor();await check(0);
await row('Images').click();await check(1);
await page.locator('.pane').last().locator('button').first().focus();await page.keyboard.press('Shift+Tab');await check(0);
await left.locator('.file-scroll').click({position:{x:50,y:310}});
await row('Documents').click();
assert.equal(await row('Documents').locator('td.folder').evaluate(e=>getComputedStyle(e).color),'rgb(255, 255, 255)');
assert.equal(await row('Documents').locator('.caret').evaluate(e=>getComputedStyle(e).color),'rgb(255, 255, 255)');
await page.screenshot({path:'work/updated-focus.png',clip:{x:0,y:0,width:1280,height:146}});
assert.deepEqual(errors,[]);
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
