const {chromium}=require('playwright'), assert=require('node:assert/strict');
(async()=>{
const browser=await chromium.launch({executablePath:process.env.CHROME});
try {
const page=await browser.newPage({viewport:{width:1500,height:850}});
page.setDefaultTimeout(3500);
let cancelled=false;const errors=[], plans=[];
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
 json={job:'test'};
}
if(path==='/api/transfer/cancel'){assert.equal(r.request().postDataJSON().job,'test');cancelled=true;json={ok:true}}
if(path==='/api/transfer/status') json={finished:cancelled,canCancel:!cancelled,cancelled,items:1,current:'one',phase:'copying',results:[]};
await r.fulfill({json});
});
await page.goto('http://localhost/');
const row=name=>page.locator('tr.entry').filter({hasText:name});
for(const name of ['Source','Inner','Dest','Child','Target','Nested']) await page.getByRole('button',{name:'Expand '+name,exact:true}).click();
await row('one').dragTo(row('Nested'));
await page.getByRole('button',{name:'Cancel copy'}).click();
await page.getByText('Copy cancelled',{exact:true}).waitFor();
await page.getByRole('button',{name:'Close',exact:true}).click();
assert.equal(cancelled,true);
assert.deepEqual(errors,[]);
console.log('PASS browser cancel and close');
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
