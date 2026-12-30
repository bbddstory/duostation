const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const classes = {};
class Panel {
  constructor(config) { this.config = config; }
  setSize() {}
}
const Ext = {
  Panel,
  define(name, definition) { classes[name] = definition; },
  apply(defaults, overrides) { return Object.assign(defaults, overrides); }
};
const stylesheets = [];
const document = {
  getElementById() { return null; },
  createElement() { return {}; },
  head: {appendChild(sheet) { stylesheets.push(sheet); }}
};
vm.runInNewContext(fs.readFileSync('spk/dsm-ui/app.js', 'utf8'), {Ext, document});
let options;
classes['SYNO.SDS.DuoStation.MainWindow'].constructor.call({
  callParent(args) { options = args[0]; }
}, {});
assert.equal(typeof options.items[0].setSize, 'function');
assert.match(options.items[0].config.html, /src="\/duostation\/\?embedded=1"/);
assert.equal(options.iconCls, 'duostation-window-icon');
assert.match(options.cls, /\bduostation-window\b/);
const css = fs.readFileSync('spk/dsm-ui/titlebar.css', 'utf8');
assert.match(css, /\.duostation-window \.x-window-header\s*\{/);
assert.match(css, /background-image:[^;]+!important/);
assert.equal(stylesheets[0].href, '/webman/3rdparty/DuoStation/titlebar.css');
assert.ok(css.includes('/webman/3rdparty/DuoStation/images/app_24.png'));
