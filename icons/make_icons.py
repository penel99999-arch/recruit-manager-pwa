import os, math
from PIL import Image, ImageDraw

OUT = os.path.dirname(os.path.abspath(__file__))
BRAND1 = (150, 23, 58)   # #96173A
BRAND2 = (110, 16, 41)   # #6E1029
CREAM = (251, 239, 214)  # #FBEFD6
GOLD = (201, 162, 39)    # #C9A227

def lerp(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))

def rounded_mask(size, radius):
    m = Image.new('L', (size, size), 0)
    d = ImageDraw.Draw(m)
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=255)
    return m

def make_icon(size, pad_ratio=0.0, rounded=True):
    S = size * 4  # supersample
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # diagonal gradient background
    for y in range(S):
        for_x = y / max(1, S - 1)
        d.line([(0, y), (S, y)], fill=lerp(BRAND1, BRAND2, for_x) + (255,))
    if rounded:
        mask = rounded_mask(S, int(S * 0.225))
        img.putalpha(mask)

    # content area (safe zone for maskable)
    pad = int(S * pad_ratio)
    W = S - pad * 2
    cx = pad + W / 2

    # person: head + shoulders
    head_r = W * 0.105
    head_y = pad + W * 0.325
    hx = cx - W * 0.225
    d.ellipse([hx - head_r, head_y - head_r, hx + head_r, head_y + head_r], fill=CREAM + (255,))
    # shoulders (rounded bust)
    sw = W * 0.255
    sh_top = head_y + head_r * 1.35
    d.rounded_rectangle([hx - sw / 2, sh_top, hx + sw / 2, sh_top + W * 0.285],
                        radius=int(sw * 0.46), fill=CREAM + (255,))

    # list lines on the right
    lx = cx + W * 0.035
    lw = W * 0.245
    ly = pad + W * 0.315
    lh = W * 0.072
    gap = W * 0.105
    d.rounded_rectangle([lx, ly, lx + lw, ly + lh], radius=int(lh / 2), fill=GOLD + (255,))
    for i in range(1, 4):
        y0 = ly + gap * i
        d.rounded_rectangle([lx, y0, lx + lw * (1.0 if i < 2 else 0.78), y0 + lh],
                            radius=int(lh / 2), fill=CREAM + (210,))

    img = img.resize((size, size), Image.LANCZOS)
    return img

os.makedirs(OUT, exist_ok=True)
make_icon(192).save(os.path.join(OUT, 'icon-192.png'))
make_icon(512).save(os.path.join(OUT, 'icon-512.png'))
make_icon(512, pad_ratio=0.10).save(os.path.join(OUT, 'icon-maskable-512.png'))
make_icon(180).save(os.path.join(OUT, 'apple-touch-icon.png'))

svg = '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#96173A"/><stop offset="1" stop-color="#6E1029"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="115" fill="url(#g)"/>
  <circle cx="188" cy="180" r="42" fill="#FBEFD6"/>
  <rect x="111" y="238" width="154" height="124" rx="52" fill="#FBEFD6"/>
  <rect x="278" y="170" width="126" height="34" rx="17" fill="#C9A227"/>
  <rect x="278" y="228" width="126" height="34" rx="17" fill="#FBEFD6" opacity=".85"/>
  <rect x="278" y="286" width="100" height="34" rx="17" fill="#FBEFD6" opacity=".85"/>
  <rect x="278" y="344" width="86" height="34" rx="17" fill="#FBEFD6" opacity=".85"/>
</svg>
'''
with open(os.path.join(OUT, 'favicon.svg'), 'w', encoding='utf-8') as f:
    f.write(svg)

print('icons written', sorted(os.listdir(OUT)))
