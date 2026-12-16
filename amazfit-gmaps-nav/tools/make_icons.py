"""Draws the watch app's PNG assets (maneuver arrows, position arrow, buttons)."""
import math, os, sys
from PIL import Image, ImageDraw

OUT = sys.argv[1] if len(sys.argv) > 1 else 'assets/common'
os.makedirs(OUT, exist_ok=True)
SS = 4  # supersampling

def canvas(w, h):
    im = Image.new('RGBA', (w * SS, h * SS), (0, 0, 0, 0))
    return im, ImageDraw.Draw(im)

def save(im, name, w, h):
    im.resize((w, h), Image.LANCZOS).save(os.path.join(OUT, name))

def thick_path(d, pts, width, fill):
    pts = [(x * SS, y * SS) for x, y in pts]
    d.line(pts, fill=fill, width=int(width * SS), joint='curve')
    r = width * SS / 2
    for x, y in (pts[0],):
        d.ellipse([x - r, y - r, x + r, y + r], fill=fill)

def head(d, tip, ang_deg, size, fill):
    a = math.radians(ang_deg)  # direction the arrow points, 0 = up, clockwise
    fx, fy = math.sin(a), -math.cos(a)
    px, py = -fy, fx
    tx, ty = tip
    bx, by = tx - fx * size, ty - fy * size
    poly = [(tx, ty), (bx + px * size * 0.75, by + py * size * 0.75), (bx - px * size * 0.75, by - py * size * 0.75)]
    d.polygon([(x * SS, y * SS) for x, y in poly], fill=fill)
    return (bx + fx * 2, by + fy * 2)

W = 72
WHITE = (255, 255, 255, 255)
LW = 9

def turn_icon(name, ang, sharp=False):
    im, d = canvas(W, W)
    base = (36, 66)
    elbow = (36, 40) if not sharp else (40 if ang > 0 else 32, 14)
    base = base if not sharp else (elbow[0], 66)
    a = math.radians(ang)
    L = 26 if not sharp else 46
    tip = (elbow[0] + math.sin(a) * L, elbow[1] - math.cos(a) * L)
    neck = head(d, tip, ang, 18, WHITE)
    thick_path(d, [base, elbow, neck], LW, WHITE)
    save(im, name, W, W)

turn_icon('man_S.png', 0)
turn_icon('man_L.png', -90)
turn_icon('man_R.png', 90)
turn_icon('man_SL.png', -45)
turn_icon('man_SR.png', 45)
turn_icon('man_HL.png', -140, True)
turn_icon('man_HR.png', 140, True)

# u-turn (Vietnam drives on the right, so the u-turn goes left)
im, d = canvas(W, W)
pts = [(46, 66), (46, 30)]
for i in range(0, 181, 10):
    a = math.radians(i)
    pts.append((34 + 12 * math.cos(a), 30 - 12 * math.sin(a)))
pts.append((22, 44))
neck = head(d, (22, 58), 180, 17, WHITE)
thick_path(d, pts[:-1] + [neck], LW, WHITE)
save(im, 'man_U.png', W, W)

# roundabout
im, d = canvas(W, W)
c, r = (36, 32), 14
d.ellipse([(c[0] - r) * SS, (c[1] - r) * SS, (c[0] + r) * SS, (c[1] + r) * SS], outline=WHITE, width=7 * SS)
thick_path(d, [(36, 68), (36, 46)], LW, WHITE)
neck = head(d, (64, 14), 45, 16, WHITE)
thick_path(d, [(c[0] + 10, c[1] - 10), neck], LW, WHITE)
save(im, 'man_RB.png', W, W)

# arrive: checkered flag
im, d = canvas(W, W)
thick_path(d, [(20, 66), (20, 8)], 6, WHITE)
for row in range(3):
    for col in range(4):
        x0, y0 = 23 + col * 10, 8 + row * 9
        if (row + col) % 2 == 0:
            d.rectangle([x0 * SS, y0 * SS, (x0 + 10) * SS, (y0 + 9) * SS], fill=WHITE)
d.rectangle([23 * SS, 8 * SS, 63 * SS, 35 * SS], outline=WHITE, width=2 * SS)
save(im, 'man_A.png', W, W)

# position arrow (blue chevron with white edge and a soft halo)
P = 64
im, d = canvas(P, P)
d.ellipse([2 * SS, 2 * SS, 62 * SS, 62 * SS], fill=(66, 133, 244, 60))
outer = [(32, 8), (52, 54), (32, 44), (12, 54)]
d.polygon([(x * SS, y * SS) for x, y in outer], fill=WHITE)
inner = [(32, 15), (47, 49), (32, 40), (17, 49)]
d.polygon([(x * SS, y * SS) for x, y in inner], fill=(26, 115, 232, 255))
save(im, 'pos_arrow.png', P, P)

# position dot when there is no heading
im, d = canvas(36, 36)
d.ellipse([1 * SS, 1 * SS, 35 * SS, 35 * SS], fill=WHITE)
d.ellipse([6 * SS, 6 * SS, 30 * SS, 30 * SS], fill=(26, 115, 232, 255))
save(im, 'pos_dot.png', 36, 36)

# destination pin
im, d = canvas(40, 54)
d.ellipse([2 * SS, 2 * SS, 38 * SS, 38 * SS], fill=(234, 67, 53, 255))
d.polygon([(6 * SS, 28 * SS), (34 * SS, 28 * SS), (20 * SS, 53 * SS)], fill=(234, 67, 53, 255))
d.ellipse([13 * SS, 13 * SS, 27 * SS, 27 * SS], fill=(165, 14, 14, 255))
save(im, 'dest_pin.png', 40, 54)

# round buttons
B = 56
def button(name, draw):
    im, d = canvas(B, B)
    d.ellipse([0, 0, B * SS - 1, B * SS - 1], fill=(48, 49, 52, 235))
    draw(d)
    save(im, name, B, B)

def list_icon(d):
    for i, y in enumerate((19, 28, 37)):
        d.ellipse([16 * SS, (y - 2.5) * SS, 21 * SS, (y + 2.5) * SS], fill=WHITE)
        d.rectangle([24 * SS, (y - 2) * SS, 40 * SS, (y + 2) * SS], fill=WHITE)
button('btn_list.png', list_icon)

def sync_icon(d):
    c, r = 28, 12
    d.arc([(c - r) * SS, (c - r) * SS, (c + r) * SS, (c + r) * SS], 200, 340 + 360, fill=WHITE, width=4 * SS)
    head(d, (c + r * math.cos(math.radians(340)) + 3, c + r * math.sin(math.radians(340)) + 5), 150, 9, WHITE)
button('btn_sync.png', sync_icon)

def zoom_icon(d):
    d.ellipse([13 * SS, 13 * SS, 35 * SS, 35 * SS], outline=WHITE, width=4 * SS)
    d.line([(32 * SS, 32 * SS), (43 * SS, 43 * SS)], fill=WHITE, width=5 * SS)
button('btn_zoom.png', zoom_icon)

# app icon
I = 124
im, d = canvas(I, I)
d.ellipse([0, 0, I * SS - 1, I * SS - 1], fill=(26, 115, 232, 255))
arrow = [(62, 24), (92, 96), (62, 80), (32, 96)]
d.polygon([(x * SS, y * SS) for x, y in arrow], fill=WHITE)
save(im, 'icon.png', I, I)
print('ok')
