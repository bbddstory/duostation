from pathlib import Path
import re
import unittest


def luminance(value):
    srgb = [int(value[i:i+2], 16)/255 for i in (1,3,5)]
    linear = [c/12.92 if c <= .04045 else ((c+.055)/1.055)**2.4 for c in srgb]
    return sum(w*c for w,c in zip((.2126,.7152,.0722), linear))


class ThemeTests(unittest.TestCase):
    def test_theme_contrast(self):
        css = (Path(__file__).resolve().parents[1]/'app/web/style.css').read_text()
        themes = re.findall(r'\[data-theme="([\w-]+)"\] \{([^}]+)', css)
        self.assertEqual(len(themes), 16)
        for name, body in themes:
            colors = dict(re.findall(r'--([\w-]+): (#[\da-fA-F]{6})', body))
            colors['white'] = '#ffffff'
            for key in ('hover-icon','pane-indicator'):
                colors.setdefault(key,colors['accent'])
            def check(fg, backgrounds, minimum=4.5):
                for bg in backgrounds.split():
                    with self.subTest(theme=name,fg=fg,bg=bg):
                        a,b = sorted(luminance(colors[k]) for k in (fg,bg))
                        self.assertGreaterEqual((b+.05)/(a+.05), minimum)
            check('text','surface row-alternate hover menu header path raised toolbar')
            check('muted','surface path toolbar')
            check('icon','sidebar toolbar menu hover')
            check('folder','surface row-alternate hover')
            check('white','selected')
            check('on-accent','accent')
            check('error','surface')
            check('accent','surface menu toolbar',3)
            check('hover-icon','hover',3)
            # The inset surface separates the accent outline from the selection.
            check('accent','sidebar',3)
            check('pane-indicator','white toolbar',3)
            check('caret','sidebar surface row-alternate hover',3)
            check('sync','menu hover',3)
            check('control','toolbar header path surface',3)
            check('scroll','surface sidebar',3)
