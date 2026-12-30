from pathlib import Path
p=Path('app/web/theme.css')
s=p.read_text()
a,s=s.split('  background: var(--canvas);',1)
keys='canvas header surface row-alternate sidebar path raised line line-soft text muted selected hover accent toolbar folder control icon caret error scroll menu sync on-accent'.split()
colors={
'forest':'061c14 092c20 103b2c 154735 083d2a 09291e 075841 28755a 245c47 f5e9dc c4d3bf 087b50 096748 ff5b04 0c4832 b6e6bd 438a68 e6ead8 a8dfb7 ffb29d 4b9874 094b34 a8e8b4 061c14',
'dsm':'e1e7ed ffffff ffffff f5f8fb f4f7fa ffffff e4effa cfd9e4 e1e8ef 354354 566778 006fc9 e3f2ff 0078e3 f8fafc 273e55 b9c7d5 475c70 537089 b52537 9aaec1 ffffff 00795c ffffff',
'mirage':'0b181e 16232a 16232a 1d3038 102027 101d24 075056 34525a 2b4049 e4eef0 b2c9ce 096b71 23444d ff5b04 075056 9fdfdc 46777b e4eef0 7bd1cf ffaa94 48727c 1f343c 79ded5 16232a',
'sand':'b7cdd0 ffffff f7fbfc e4eef0 d6e8ea ffffff c7e0e2 adc9cc cbdfe1 16232a 425f65 075056 c5e3e5 ff5b04 e4eef0 075056 90b3b7 075056 17676c a63121 67959a f7fbfc 00726a 16232a'}
out=''
for name,values in colors.items():
 assert len(values.split())==len(keys)
 out+=(':root, ' if name=='forest' else '')+'[data-theme="'+name+'"] {\n  color-scheme: '+('light' if name in ('dsm','sand') else 'dark')+';\n'
 out+=''.join('  --'+k+': #'+v+';\n' for k,v in zip(keys,values.split()))+'}\n'
s=':root {\n  background: var(--canvas);'+s
for k,v in zip(keys,colors['forest'].split()):
 s=s.replace('#'+v,'var(--'+k+')')
for k,v in dict(e3eadb='icon',d1deca='muted',d8e7d4='text',c1d8c1='muted',ff873f='accent',ff9a5c='accent',**{'479a70':'control','49866e':'control','78b49a':'control','0a6747':'hover'}).items():
 s=s.replace('#'+k,'var(--'+v+')')
s=s.replace('color: var(--canvas);','color: var(--on-accent);').replace('background: #ff7a32;', 'filter: brightness(1.08);').replace('background: var(--hover); color: #fff;', 'background: var(--hover); color: var(--text);').replace('.context-menu button:hover { background: var(--selected); }','.context-menu button:hover { background: var(--hover); }').replace('#03160dcc','#0003').replace('#shortcuts-dialog',':is(#shortcuts-dialog, #themes-dialog)')
p.write_text(out+s)
