const {run} = require('./fixture.cjs');

run(async ({page,assert,folders}) => {
  const violations = [], launches = [];
  page.on('console', message => {
    if (/frame-src|content security policy/i.test(message.text())) violations.push(message.text());
  });
  const session = await page.context().newCDPSession(page);
  await session.send('Page.enable');
  session.on('Page.windowOpen', event => launches.push(event));

  await page.route('**/desktop', r => r.fulfill({
    contentType:'text/html',
    headers:{'Content-Security-Policy':"frame-src 'self' data: blob: https://*.synology.com https://*.synology.cn"},
    body:'<iframe style="width:1400px;height:700px" src="/?embedded=1"></iframe>'
  }));
  await page.route('**/api/roots', r => r.fulfill({json:{roots:[
    {name:'A',path:'/A',mediaShare:'Dune',mediaBase:'Movies'},
    {name:'B',path:'/B',mediaShare:'usbshare2',mediaBase:''}
  ]}}));
  const file = name => ({name,type:'file',accessible:true,size:12});
  folders['A/'] = [file('sample video.mkv'),file('document.txt')];
  folders['B/'] = [file('片 + #1.MP4')];

  // Capture the real link, then use an unregistered scheme so tests never launch a Mac app.
  await page.addInitScript(() => {
    window.requests = [];
    document.addEventListener('click', event => {
      const link = event.target.closest('a');
      if (link?.protocol !== 'duostation-open:') return;
      window.requests.push([link.href,link.target,link.rel]);
      link.protocol = 'duostation-test:';
    }, true);
  });
  await page.goto('http://localhost/desktop');
  const frame = page.frameLocator('iframe');
  const row = name => frame.locator('tr.entry').filter({hasText:name});
  await row('sample video.mkv').dblclick();
  await row('sample video.mkv').click();
  await page.keyboard.press('Meta+ArrowDown');
  await row('document.txt').dblclick();
  await row('片 + #1.MP4').dblclick();
  const requests = await row('sample video.mkv').evaluate(() => window.requests);
  const video = 'duostation-open://open?share=Dune&path=Movies%2Fsample%20video.mkv';
  const usb = 'duostation-open://open?share=usbshare2&path=' + encodeURIComponent('片 + #1.MP4');
  assert.deepEqual(requests,[video,video,usb].map(url => [url,'_blank','noopener noreferrer']));
  assert.deepEqual(launches.map(e => e.url), requests.map(([url]) => url.replace('duostation-open:', 'duostation-test:')));
  assert.ok(launches.every(e => e.userGesture));
  assert.equal(page.url(),'http://localhost/desktop');
  assert.deepEqual(violations,[]);
  console.log('Embedded media launch passed');
});
