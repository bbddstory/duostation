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
for(const name of ['Source','Inner','Dest','Child','Target','Nested']) await page.getByRole('button',{name:'Expand '+name,exact:true}).click();
await row('one').dragTo(row('Child'));
await page.locator('tbody').first().getByText('one',{exact:true}).waitFor();
await page.waitForFunction(()=>document.querySelector('tbody').innerText.indexOf('one')>document.querySelector('tbody').innerText.indexOf('Child'));
assert.deepEqual(plans[0].paths,['Source/Inner/one']);assert.equal(plans[0].targetPath,'Dest/Child');
await row('two').click();await row('other').click({modifiers:['Meta']});
await row('two').dragTo(row('Nested'));
await page.locator('tbody').last().getByText('two',{exact:true}).waitFor();
assert.deepEqual(plans[1].paths,['Source/Inner/two','Source/other']);assert.equal(plans[1].targetPath,'Target/Nested');
await row('Source').dragTo(row('Inner'));
assert.equal(plans.length,2);
await page.getByRole('button',{name:'Collapse Child',exact:true}).click();
await row('Inner').dragTo(row('Child'));
await page.getByRole('button',{name:'Expand Child',exact:true}).waitFor();
await page.waitForFunction(()=>!document.querySelector('tbody').innerText.includes('Inner'));
await page.getByRole('button',{name:'Expand Child',exact:true}).click();
await row('Inner').waitFor();
assert.deepEqual(plans[2].paths,['Source/Inner']);
assert.equal(plans[2].targetPath,'Dest/Child');
console.log('PASS nested folder to collapsed folder');
assert.deepEqual(errors,[]);console.log('PASS nested move, cross-pane multiselect copy, preserved expansions, blocked descendant drop');
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
