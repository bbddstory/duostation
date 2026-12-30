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
 const d=r.request().postDataJSON(); plans.push(d);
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
const key=k=>page.keyboard.press(k);
await row('Source').click();await press('Right');await row('Inner').waitFor();
await key('Control+a');assert.equal(await left.locator('tr.selected').count(),4);
await key('Control+c');
await right.locator('[data-path="Target"]').click();
await right.locator('[data-path="Target/Nested"]').click();
await right.locator('.file-scroll').click();
await key('Control+v');
await right.getByText('Source',{exact:true}).first().waitFor();
assert.deepEqual(plans[0].paths,['Source','Dest']);assert.equal(plans[0].targetPath,'Target/Nested');assert.equal(plans[0].operation,'copy');
await left.locator('.tree-row[data-path="Dest"]').click();
await key('Meta+x');
await right.locator('.tree-row[data-path="Target"]').click();
await key('Meta+v');
await right.locator('tr').filter({hasText:'Dest'}).waitFor();
assert.deepEqual(plans[1].paths,['Dest']);assert.equal(plans[1].operation,'move');assert.equal(plans[1].targetPath,'Target');
await right.locator('tr').filter({hasText:'Dest'}).click();await key('F2');
await page.locator('.rename-input:focus').waitFor();await key('Control+a');
assert.equal(await right.locator('tr.selected').count(),1);
await key('Escape');
await key('Meta+Shift+n');
assert.equal(await page.locator('.new-folder-row').isVisible(),false);
await key('Control+Shift+n');
await page.locator('.new-folder-row .rename-input:focus').waitFor();
await key('Escape');
assert.deepEqual(errors,[]);console.log('PASS shortcuts');
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
