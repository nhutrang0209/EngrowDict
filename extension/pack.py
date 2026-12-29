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

"""The Store wants its pictures as 24-bit PNG, no alpha: the screenshots are
flattened, and the small promo tile (440x280) is drawn here."""
STORE = os.path.join(HERE, 'store')
from PIL import ImageFont
for f in os.listdir(STORE):
    p = os.path.join(STORE, f)
    if f.startswith('screenshot') and f.endswith('.png'):
        im = Image.open(p)
        if im.mode != 'RGB':
            im.convert('RGB').save(p)

def font(names, size):
    for n in names:
        try:
            return ImageFont.truetype(os.path.join(os.environ.get('WINDIR', 'C:/Windows'), 'Fonts', n), size)
        except OSError:
            continue
    return ImageFont.load_default()

GREEN, PAPER, SOFT = (13, 107, 79), (242, 251, 246), (190, 225, 207)
tile = Image.new('RGB', (440, 280), GREEN)
d = ImageDraw.Draw(tile)
mark = big.resize((84, 84), Image.LANCZOS)
m = Image.new('L', (84, 84), 0)
ImageDraw.Draw(m).rounded_rectangle([0, 0, 83, 83], radius=18, fill=255)
tile.paste(Image.new('RGB', (92, 92), PAPER), (36, 40), Image.new('L', (92, 92), 0))
ring = Image.new('L', (92, 92), 0)
ImageDraw.Draw(ring).rounded_rectangle([0, 0, 91, 91], radius=21, fill=255)
tile.paste(Image.new('RGB', (92, 92), PAPER), (36, 40), ring)
tile.paste(mark.convert('RGB'), (40, 44), m)
d.text((146, 52), 'EngrowDict', font=font(['georgiab.ttf', 'timesbd.ttf'], 40), fill=PAPER)
d.text((148, 104), 'English ↔ Vietnamese', font=font(['segoeuisb.ttf', 'segoeui.ttf', 'arial.ttf'], 20), fill=SOFT)
d.text((36, 168), 'Select a word: IPA and the Vietnamese meaning.', font=font(['segoeui.ttf', 'arial.ttf'], 17), fill=PAPER)
d.text((36, 196), 'Not in the notebook? Google Translate.', font=font(['segoeui.ttf', 'arial.ttf'], 17), fill=PAPER)
tile.save(os.path.join(STORE, 'promo-small-440x280.png'))

version = json.load(open(os.path.join(HERE, 'manifest.json'), encoding='utf-8'))['version']
name = os.path.join(DIST, 'engrowdict-extension-%s.zip' % version)
with zipfile.ZipFile(name, 'w', zipfile.ZIP_DEFLATED) as z:
    for f in FILES:
        z.write(os.path.join(HERE, f), f)
    for f in sorted(os.listdir(ICONS)):
        z.write(os.path.join(ICONS, f), 'icons/' + f)
print('%s  %d KB' % (os.path.relpath(name), os.path.getsize(name) // 1024))
