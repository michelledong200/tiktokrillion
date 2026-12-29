"""Draws the app icons from the default rider. Run: python3 scripts/build-icons.py (needs Pillow and node)."""
import json, subprocess, re, os
from PIL import Image
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'); out = os.path.join(root, 'public', 'icons')
src = open(os.path.join(root, 'public', 'scene.js')).read()
# scene.js is a browser script, so lift out just the rider tables and cells()
js = 'const window={};' + src[:src.index('function riderSvg')].split('{', 1)[1] + ';console.log(JSON.stringify(cells(0,true)))'
cells = [(x, y, c) for x, y, c in json.loads(subprocess.check_output(['node', '-e', js]))]
rgb = lambda c: tuple(int(c[i:i + 2], 16) for i in (1, 3, 5)) + (255,)


def small(k):
    """Tab icon: trimmed to exactly 16x16 cells (one leg row and the board tips go), so every size is whole pixels."""
    im = Image.new('RGBA', (16, 16), (0, 0, 0, 0))
    for x, y, c in cells:
        if y == 12 or not -2 <= x <= 13: continue
        im.putpixel((x + 2, y - (y > 12)), rgb(c))
    return im.resize((16 * k, 16 * k), Image.NEAREST)


def tile(size, k):
    """Home screen icon: the whole rider over the night city, no transparency (phones round the corners themselves)."""
    n = 32; im = Image.new('RGBA', (n, n), rgb('#383155'))
    def box(x, y, w, h, c):
        for a in range(max(0, x), min(n, x + w)):
            for b in range(max(0, y), min(n, y + h)): im.putpixel((a, b), rgb(c))
    box(0, 22, n, 10, '#4f3967'); box(0, 27, n, 5, '#6b4a78')
    for x, y, w, lit in ((0, 15, 9, 0), (9, 24, 6, 1), (15, 22, 7, 2), (22, 11, 10, 3)):
        box(x, y, w, n, '#15172e'); box(x, y, w, 1, '#5b4b85')
        for j, b in enumerate(range(y + 2, n, 3)):
            for i, a in enumerate(range(x + 1, x + w - 1, 3)): box(a, b, 1, 2, '#2a2d50' if w < 9 else ('#ff9ac6', '#5a86b8', '#2a2d50')[(i * 2 + j + lit) % 3])
    for x, y in ((6, 8), (25, 6), (12, 5), (19, 7)): im.putpixel((x, y), rgb('#eee6f7'))
    for x, y, c in cells: im.putpixel((x + 10, y + 8), rgb(c))
    big = im.resize((n * k, n * k), Image.NEAREST); o = (n * k - size) // 2
    return big.crop((o, o, o + size, o + size)).convert('RGB')


ico = [small(k) for k in (1, 2, 3)]
ico[2].save(os.path.join(out, '..', 'favicon.ico'), sizes=[(16, 16), (32, 32), (48, 48)], append_images=ico[:2])
small(6).save(os.path.join(out, 'tab-96.png'))
for name, size, k in (('apple-touch-icon', 180, 8), ('icon-192', 192, 8), ('icon-512', 512, 22), ('maskable-512', 512, 18)): tile(size, k).save(os.path.join(out, name + '.png'), optimize=True)
