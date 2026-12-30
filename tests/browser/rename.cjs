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
if(path==='/api/rename'){
 const d=r.request().postDataJSON(), parts=d.path.split('/'), old=parts.pop(), base=d.root+'/'+parts.join('/');
 const items=folders[base];
 items.find(i=>i.name===old).name=d.name;
 items.reverse();
 const key=d.root+'/'+d.path;
 for(const k of Object.keys(folders))if(k===key||k.startsWith(key+'/')){
 folders[d.root+'/'+[...parts,d.name].join('/')+k.slice(key.length)]=folders[k];delete folders[k];
 }
 if (d.undoExpected) assert.deepEqual(d.undoExpected,['1','2','3','4','5','6']);
 json={ok:true,undoIdentity:['1','2','3','4','5','6']};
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
const edit=async (key,name)=>{
 await page.keyboard.press('Enter');
 const input=page.locator('.rename-input:focus');await input.waitFor();
 if(name)await input.fill(name);
 await input.press(key);
};
await row('Source').click();await press('Right');await row('Inner').click();await press('Right');await row('one').click();
for(const k of ['Escape','Enter']){await edit(k);await focused('tr','one')}
await edit('Enter','renamed');await focused('tr','renamed');await press('Up');await focused('tr','two');
await left.locator('.tree-row[data-path="Source"]').click();
await left.locator('.tree-row[data-path="Source/Inner"]').click();
await row('renamed').waitFor();
for(const k of ['Escape','Enter']){await edit(k);await focused('.tree-row','Inner')}
await edit('Enter','Changed');await focused('.tree-row','Changed');await row('renamed').waitFor();
await page.keyboard.press('Meta+z');
await focused('.tree-row','Inner');
await row('renamed').waitFor();
await press('Up');await focused('.tree-row','Source');
await row('other').click();await page.keyboard.press('Enter');await row('Inner').click();await focused('tr','Inner');
assert.deepEqual(errors,[]);console.log('Rename focus checks passed');
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
