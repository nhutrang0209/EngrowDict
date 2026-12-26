"""Icons and the zip for the Chrome Web Store.

    python extension/pack.py

The icons are drawn from docs/icon-512.png (the site's own), with the corners
rounded the way Chrome shows extension icons. The zip holds only what the
extension runs on, and lands in extension/dist/, which git leaves alone.
"""
import json, os, zipfile
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, '..', 'docs', 'icon-512.png')
ICONS = os.path.join(HERE, 'icons')
DIST = os.path.join(HERE, 'dist')
FILES = ['manifest.json', 'background.js', 'dict.js', 'ui.js', 'content.js',
         'popup.html', 'popup.css', 'popup.js']

os.makedirs(ICONS, exist_ok=True)
os.makedirs(DIST, exist_ok=True)

big = Image.open(SRC).convert('RGBA')
for size in (16, 32, 48, 128):
    # The Store wants 128 with 16 px of air around a 96 px picture.
    inner = 96 if size == 128 else size
    s = 4  # draw large, then shrink, for smooth corners
    mask = Image.new('L', (inner * s, inner * s), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, inner * s - 1, inner * s - 1],
                                           radius=int(inner * s * 0.2), fill=255)
    pic = big.resize((inner * s, inner * s), Image.LANCZOS)
    pic.putalpha(mask)
    pic = pic.resize((inner, inner), Image.LANCZOS)
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    out.paste(pic, ((size - inner) // 2, (size - inner) // 2), pic)
    out.save(os.path.join(ICONS, 'icon-%d.png' % size))

version = json.load(open(os.path.join(HERE, 'manifest.json'), encoding='utf-8'))['version']
name = os.path.join(DIST, 'engrowdict-extension-%s.zip' % version)
with zipfile.ZipFile(name, 'w', zipfile.ZIP_DEFLATED) as z:
    for f in FILES:
        z.write(os.path.join(HERE, f), f)
    for f in sorted(os.listdir(ICONS)):
        z.write(os.path.join(ICONS, f), 'icons/' + f)
print('%s  %d KB' % (os.path.relpath(name), os.path.getsize(name) // 1024))
