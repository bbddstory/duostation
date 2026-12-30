const {run} = require('./fixture.cjs');
run(async ({page,assert,folders}) => {
  folders['A/'].push({name:'.hidden',type:'directory',accessible:true});
  await page.goto('http://localhost/');
  const left = page.locator('.pane').first();
  await left.locator('.entry').first().click();
  assert.equal(await page.locator('.toolbar .dotfiles-toggle').count(),0);
  assert.equal(await page.locator('.pane-status .theme-button + .dotfiles-toggle + .maintenance-button').count(),2);
  await page.keyboard.down('Shift');
  assert.deepEqual(await left.locator('.status-actions button').evaluateAll(buttons =>
    buttons.map(button=>getComputedStyle(button,'::after').content)),['"T"','"."','","']);
  await page.keyboard.up('Shift');
  await left.locator('.theme-button').click();
  await page.locator('#themes-dialog input:checked:focus').waitFor();
  await page.keyboard.press('Shift+t');
  await left.locator('.dotfiles-toggle').click();
  await left.locator('.entry',{hasText:'.hidden'}).waitFor();
  assert.equal(await page.locator('.dotfiles-toggle[aria-pressed=true]').count(),1);
  for (const button of await left.locator('.pane-status button:visible:enabled').all()) {
    await button.focus();
    assert.equal(await button.evaluate(el=>getComputedStyle(el).outlineStyle),'none');
  }
});
