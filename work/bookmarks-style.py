from pathlib import Path
p=Path('app/web/style.css')
s=p.read_text().split('#bookmarks {')[0].replace(':is(.bookmark-button,.compare-button)', '.compare-button').replace('gap: 5px; margin: 0; }','gap: 4px; margin: 0; }')
s=s.replace('overflow: auto; border-right: 1px solid var(--line); padding: 6px 8px;', 'display: flex; flex-direction: column; min-width: 0; overflow: hidden;').replace('.sidebar[hidden]', '.sidebar:has(.bookmarks[hidden] + .folder-tree[hidden])')
s+="""
.folder-tree { flex: 1; min-height: 0; overflow: auto; padding: 6px 8px; }
.toolbar .bookmark-button.bookmarked svg { fill: currentColor; }
.toolbar .bookmark-button[aria-expanded=true] { background: var(--selected); color: #fff; }
.bookmarks:not([hidden]) { display: flex; flex-direction: column; min-height: 0; max-height: 40%; padding: 6px 8px; border-bottom: 1px solid var(--line); }
.bookmarks:has(+ .folder-tree[hidden]) { max-height: 100%; border: none; }
.bookmark-heading { display: flex; align-items: center; justify-content: space-between; padding-left: 8px; color: var(--text); font-size: 13px; }
.bookmarks ul { overflow: auto; margin: 0; padding: 0; }
.bookmarks ul:empty::before { content: 'No bookmarks yet'; display: block; padding: 6px 8px; font-size: 13px; color: var(--muted); }
.bookmarks li { display: flex; align-items: center; }
.bookmarks button { color: var(--text); border: none; background: transparent; font: inherit; cursor: pointer; }
.bookmarks button:disabled, .bookmark-action button:disabled { opacity: .55; cursor: default; }
.bookmarks li button:first-child { flex: 1; text-align: left; padding: 8px; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 14px; }
.bookmarks li button[aria-current] { background: var(--selected); color: #fff; }
.bookmarks li button:last-child, .bookmarks .bookmark-add { display: grid; place-items: center; width: 28px; height: 28px; font-size: 18px; border-radius: 4px; }
.bookmarks button:enabled:hover { color: var(--text); background: var(--hover); }
.bookmarks button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.bookmark-add svg { width: 16px; height: 16px; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; }
"""
p.write_text(s)
for name in ['shortcuts-height','shortcuts-dialog','shift-hints','sidebar-shift','management']:
 p=Path('tests/browser/'+name+'.cjs')
 s=p.read_text().replace('count(),41','count(),42').replace('hints.count(),9','hints.count(),10').replace('Shift+b','Shift+z').replace('Shift+B','Shift+Z')
 s=s.replace("page.locator('.bookmark-add')","left.locator('.bookmark-add')").replace("page.getByRole('button',{name:'A/Source'","right.getByRole('button',{name:'A/Source'").replace("  await right.locator('.bookmark-button').click();\n  await page.getByRole('button',{name:'Remove", "  await right.getByRole('button',{name:'Remove").replace("page.getByRole('button',{name:'A (unavailable)'","left.getByRole('button',{name:'A (unavailable)'")
 p.write_text(s)
p=Path('README.md')
s=p.read_text().replace('Use the bookmark icon beside **Compare** to save the current folder, jump to a bookmark in either pane or remove one.', 'Use **Shift+X** or the bookmark icon beside the tree icon to toggle bookmarks in both sidebars. Right-click a folder and choose **Add to bookmark**, or click **+** to save the current folder. A solid toolbar icon marks a saved location. Click a bookmark to open it in that pane, or **×** to remove it. **Shift+Z** toggles the active folder tree independently.')
p.write_text(s)
