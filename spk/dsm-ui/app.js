/* global Ext */
Ext.define('SYNO.SDS.DuoStation.Instance', {
  extend: 'SYNO.SDS.AppInstance',
  appWindowName: 'SYNO.SDS.DuoStation.MainWindow'
});

Ext.define('SYNO.SDS.DuoStation.MainWindow', {
  extend: 'SYNO.SDS.AppWindow',
  constructor: function (config) {
    var options = Ext.apply({
      title: 'DuoStation',
      iconCls: 'duostation-window-icon',
      width: 1200,
      height: 720,
      resizable: true,
      maximizable: true,
      minimizable: true,
      layout: 'fit',
      items: [new Ext.Panel({
        border: false,
        html: '<iframe src="/duostation/?embedded=1" title="DuoStation" ' +
          'style="width:100%;height:100%;border:0"></iframe>'
      })]
    }, config);
    options.iconCls = 'duostation-window-icon';
    options.cls = ((options.cls || '') + ' duostation-window').trim();
    if (!document.getElementById('duostation-window-styles')) {
      var stylesheet = document.createElement('link');
      stylesheet.id = 'duostation-window-styles';
      stylesheet.rel = 'stylesheet';
      stylesheet.href = '/webman/3rdparty/DuoStation/titlebar.css';
      document.head.appendChild(stylesheet);
    }
    this.callParent([options]);
  }
});
