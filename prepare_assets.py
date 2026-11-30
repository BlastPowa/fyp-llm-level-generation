from pathlib import Path
from PIL import Image, ImageDraw
from urllib.request import urlopen

base = Path(__file__).parent
assets = base / 'assets'
assets.mkdir(exist_ok=True)

# Simple original placeholders, not borrowed Level Devil art.
player = Image.new('RGBA', (32, 48), (0, 0, 0, 0))
d = ImageDraw.Draw(player)
d.rectangle((10, 2, 21, 13), fill='#eeeeee', outline='#222222', width=2)
d.rectangle((8, 15, 23, 32), fill='#777777', outline='#222222', width=2)
d.rectangle((4, 17, 7, 30), fill='#222222')
d.rectangle((24, 17, 27, 30), fill='#222222')
d.rectangle((8, 33, 13, 46), fill='#222222')
d.rectangle((18, 33, 23, 46), fill='#222222')
d.point((18, 7), fill='#222222')
player.save(assets / 'player.png')

brick = Image.new('RGBA', (32, 32), '#dddddd')
d = ImageDraw.Draw(brick)
d.rectangle((0, 0, 31, 31), outline='#555555')
d.line((0, 15, 31, 15), fill='#777777')
d.line((15, 0, 15, 15), fill='#777777')
d.line((7, 16, 7, 31), fill='#777777')
d.line((23, 16, 23, 31), fill='#777777')
brick.save(assets / 'brick.png')

door = Image.new('RGBA', (64, 96), (0, 0, 0, 0))
d = ImageDraw.Draw(door)
d.rectangle((2, 2, 61, 95), fill='#eeeeee', outline='#222222', width=3)
d.rectangle((10, 10, 53, 89), outline='#777777', width=2)
d.ellipse((44, 48, 49, 53), fill='#222222')
door.save(assets / 'door.png')

vendor = base / 'vendor'
vendor.mkdir(exist_ok=True)
url = 'https://cdn.jsdelivr.net/npm/phaser@3.90.0/dist/phaser.min.js'
if not (vendor / 'phaser.min.js').exists():
    with urlopen(url, timeout=60) as response:
        (vendor / 'phaser.min.js').write_bytes(response.read())
for name in ['player', 'brick', 'door']:
    image = Image.open(assets / f'{name}.png')
    assert image.mode == 'RGBA'
    print(name, image.size)
print('Phaser 3.90.0 downloaded for local use.')
