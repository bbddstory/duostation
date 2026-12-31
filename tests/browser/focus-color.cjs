const {run} = require('./fixture.cjs');
run(async ({page, assert}) => {
  await page.goto('http://localhost/');
  const left = page.locator('.pane').first();
  await left.locator('.tree-row.selected').waitFor();
  const themes = await page.locator('#themes-dialog input').evaluateAll(inputs => inputs.map(input => input.value));
  assert.equal(themes.length, 16);
  for (const theme of themes) {
    const accent = await page.evaluate(theme => {
      const root = document.documentElement;
      root.dataset.theme = theme;
      const probe = document.createElement('span');
      probe.style.color = 'var(--accent)';
      document.body.append(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    }, theme);
    for (const selector of ['.tree-row.selected', 'tr.entry']) {
      const row = left.locator(selector).first();
      await row.click();
      const colors = await row.evaluate(el => {
        const selected = getComputedStyle(el).outlineColor;
        el.classList.remove('selected');
        const plain = getComputedStyle(el).outlineColor;
        el.classList.add('selected');
        return [selected, plain];
      });
      assert.deepEqual(colors, [accent, accent], theme + ' ' + selector);
    }
  }
});
