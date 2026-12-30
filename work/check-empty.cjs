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
await page.goto(process.env.TEST_URL);
const left=page.locator('.pane').first();
const row=name=>left.locator('tr.entry').filter({hasText:name});
const tree=name=>left.locator('.tree-row[data-path="'+name+'"]');
await row('Empty').waitFor(); await tree('Empty').waitFor();
for(const name of ['Empty','Hidden','Files','Nested']){
 assert.equal(await row(name).locator('button').count(),1);
 assert.equal(await tree(name).locator('.caret').textContent(),'▸');
}
await left.locator('.dotfiles-toggle').click();
await row('Hidden').locator('button').waitFor();
await tree('Hidden').waitFor();assert.equal(await tree('Hidden').locator('.caret').textContent(),'▸');
await row('Empty').dblclick();await left.locator('.count').getByText('0 items').waitFor();
assert.deepEqual(errors,[]);console.log('Passed live local folder checks');
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
