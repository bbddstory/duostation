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
if(path==='/api/delete'){
 const d=r.request().postDataJSON(); plans.push(d);
 folders['A/']=[];json={results:d.paths.map(path=>({path,ok:true}))};
}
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
const menuDelete=page.locator('.destructive-action button'), dialog=page.locator('#delete-dialog');
const open=async target=>{await target.click({button:'right'});await menuDelete.click();await dialog.locator('.cancel:focus').waitFor()};
const del=()=>page.keyboard.press('Delete');
await row('Source').waitFor();
await del();assert.equal(await dialog.isVisible(),false);
await left.locator('[data-path="Source"]').click();
await row('other').waitFor();
await del();await dialog.locator('.cancel:focus').waitFor();
assert.deepEqual(await dialog.locator('li').allTextContents(),['A/Source']);
await page.keyboard.press('Escape');
await row('other').click();await page.keyboard.press('Enter');await del();
assert.equal(await dialog.isVisible(),false);
await page.keyboard.press('Escape');await del();await dialog.locator('.cancel:focus').waitFor();
assert.deepEqual(await dialog.locator('li').allTextContents(),['A/Source/other']);
await page.keyboard.press('Escape');await left.locator('.up').click();await row('Source').waitFor();
await open(left.locator('[data-path="Source"]'));
await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
await open(row('Source'));await page.keyboard.press('Enter');await dialog.waitFor({state:'hidden'});
assert.equal(plans.length,0);
await row('Source').click();await keypress();
async function keypress(){await page.keyboard.press('Control+a')}
await del();await dialog.locator('.cancel:focus').waitFor();
assert.deepEqual(await dialog.locator('li').allTextContents(),['A/Source','A/Dest']);
assert.equal(plans.length,0);
await dialog.locator('[type=submit]').click();await dialog.waitFor({state:'hidden'});
assert.deepEqual(plans,[{root:'A',paths:['Source','Dest'],confirmPermanent:true}]);
await row('Source').waitFor({state:'hidden'});
assert.deepEqual(errors,[]);console.log('Delete checks passed');
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
