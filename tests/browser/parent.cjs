const {run}=require('./fixture.cjs');
run(async ({page,assert,plans,errors,folders})=>{
await page.goto('http://localhost/');
const row=name=>page.locator('tr.entry').filter({hasText:name});
const left=page.locator('.pane').first(), press=k=>page.keyboard.press('Arrow'+k);
const focused=async (selector,text)=>{await left.locator(selector+'.selected:focus').filter({hasText:text}).waitFor()};
for(const mode of ['detailed','list']){
 await left.locator('.view-'+mode).click();
 await row('Source').click(); await page.keyboard.press('Meta+ArrowDown');
 await row('Inner').waitFor();await left.locator('.tree-row.selected[data-path="Source"]').waitFor();
 await focused('tr','Inner');await page.keyboard.press('Meta+ArrowDown');
 await row('one').waitFor();await left.locator('.tree-row.selected[data-path="Source/Inner"]').waitFor();
 await row('one').click();await page.keyboard.press('Meta+ArrowDown');await focused('tr','one');
 await page.keyboard.press('Meta+ArrowUp');await row('Inner').waitFor();await page.keyboard.press('Meta+ArrowUp');await row('Source').waitFor();
 await focused('tr','Source');
 await page.keyboard.press('Meta+ArrowUp');await row('Source').waitFor();
 await row('Dest').click();await page.keyboard.press('Meta+ArrowDown');await row('Child').waitFor();
 await row('Child').click();await page.keyboard.press('Meta+ArrowDown');await left.locator('.count').getByText('0 items').waitFor();
 await page.keyboard.press('Meta+ArrowUp');await row('Child').waitFor();
 await page.keyboard.press('Meta+ArrowUp');await row('Dest').waitFor();
}
assert.deepEqual(errors,[]);console.log('Command+Up/Down passed in both views');
});
