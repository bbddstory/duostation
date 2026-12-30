from pathlib import Path
p=Path('app/web/app.js')
s="""import {remember, lastLocation, showBookmarks, installTyping} from './management.js';
import {installComparison, comparisonReady, paintComparison, stopComparison} from './comparison.js';
"""+p.read_text()
s=s.replace("row.setAttribute('aria-expanded', 'false');\n  }","row.setAttribute('aria-expanded', 'false');\n    remember(pane);\n  }").replace("        data.entries.filter(entry => entry.type", "        if (!pane.sidebar.contains(row)) return;\n        data.entries.filter(entry => entry.type").replace("    children.hidden = false; caret", "    if (!pane.sidebar.contains(row) || !children.hidden) return;\n    children.hidden = false; caret").replace("row.setAttribute('aria-expanded', 'true');\n  }};", "row.setAttribute('aria-expanded', 'true');\n    remember(pane);\n  }};")
s=s.replace("pane.branches.get(JSON.stringify([root.name, ''])).expand()", "if (!pane.startup || pane.startup.tree.includes('')) pane.branches.get(JSON.stringify([root.name, ''])).expand()")
s=s.replace('  installPaneTools(pane, index);',"""  installPaneTools(pane, index);
  pane.startup = lastLocation(pane, index);
  if (pane.startup) {
    pane.root = pane.startup.name;
    pane.path = pane.startup.path;
  }
  installComparison(pane, panes, listEntries);
  installTyping(pane, scroll, index => {
    const row = pane.body.rows[index];
    selectRow(pane, row, index, {});
    focusEntry(row);
  });
  node.querySelector('.bookmark-button').onclick = () => showBookmarks(pane, (root, path) => {
    pane.root = root;
    pane.path = path;
    pane.select.value = encodeURIComponent(root);
    renderTree(pane, pane.roots);
    loadWithFirstFocus(pane);
  });""")
s=s.replace("  new ResizeObserver(updateListRows)", """  if (pane.startup?.list) {
    scroll.classList.add('list-view');
    detailed.setAttribute('aria-pressed', 'false');
    list.setAttribute('aria-pressed', 'true');
  }
  new ResizeObserver(updateListRows)""")
s=s.replace("  if (focused && entries.includes(focused))", """  paintComparison(pane);
  remember(pane);
  if (focused && entries.includes(focused))""")
s=s.replace("  pane.resetStatus();", """  stopComparison();
  pane.ready = false;
  comparisonReady(panes);
  const startup = pane.startup;
  pane.startup = null;
  pane.restoring = Boolean(startup);
  if (startup) expanded = startup.files;
  pane.resetStatus();""")
s=s.replace("    pane.topEntries = entries;\n    renderFileEntries(pane);", """    pane.topEntries = entries;
    pane.ready = true;
    comparisonReady(panes);
    renderFileEntries(pane);""")
s=s.replace("    revealTreePath(pane, requestedRoot, requestedPath);", """    await revealTreePath(pane, requestedRoot, requestedPath);
    if (startup && generation === pane.loadGeneration) {
      for (const path of startup.tree) {
        if (!path) continue;
        const branch = pane.branches.get(JSON.stringify([requestedRoot, path]));
        try { await branch?.expand(); } catch { /* A saved branch may no longer exist. */ }
        if (generation !== pane.loadGeneration) return;
      }
      pane.restoring = false;
      remember(pane);
    }""")
s=s.replace('    pane.body.replaceChildren(); pane.message.textContent = error.message;',"""    pane.restoring = false;
    if (startup && requestedPath) {
      pane.path = '';
      renderTree(pane, pane.roots);
      return load(pane);
    }
    pane.body.replaceChildren(); pane.message.textContent = error.message;""")
p.write_text(s)
p=Path('tests/test_package.py')
p.write_text(p.read_text().replace("'pane-tools.js',","'pane-tools.js','management.js','comparison.js',"))
