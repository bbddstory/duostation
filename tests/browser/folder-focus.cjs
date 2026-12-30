const {run}=require('./fixture.cjs');
run(async ({page,assert,plans,errors,folders})=>{
await page.goto('http://localhost/');
const row=name=>page.locator('tr.entry').filter({hasText:name});
const left=page.locator('.pane').first(), press=k=>page.keyboard.press('Arrow'+k);
const focused=async (selector,text)=>{await left.locator(selector+'.selected:focus').filter({hasText:text}).waitFor()};
for(const mode of ['detailed','list']) for(const mod of ['Control','Meta']){
 await left.locator('.view-'+mode).click();await row('Source').click();
 await page.keyboard.press(mod+'+ArrowDown');await focused('tr','Inner');
 await page.keyboard.press(mod+'+ArrowDown');await focused('tr','one');
 await page.keyboard.press(mod+'+ArrowUp');await focused('tr','Inner');
 await page.keyboard.press(mod+'+ArrowUp');await focused('tr','Source');
}
await row('Dest').click();await page.keyboard.press('Control+ArrowDown');await focused('tr','Child');
await page.keyboard.press('Control+ArrowDown');await left.locator('.file-scroll:focus').waitFor();
await page.keyboard.press('Control+ArrowUp');await focused('tr','Child');
assert.deepEqual(errors,[]);console.log('Folder shortcuts focus first item');
});
