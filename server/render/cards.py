# Hook text and text stickers as transparent 1080x1920 PNG cards (live draws them with a rounded box per line, which
# subtitles can't do). Reads one JSON job on stdin: {"cards": [{out, text, font, em, color, box, outline, x, y, width,
# radius, pad_x, box_h, line_step, faux}]} and writes each card. Geometry and the synthetic bold were measured on
# live's renders (render.mjs cardFor). Drawn at 2x and scaled down so fractional sizes land like live's.
import json, sys
from PIL import Image, ImageDraw, ImageFont

W, H = 1080, 1920
SS = 2


def rgba(hex_color, opacity=1.0):
    h = hex_color.lstrip('#')
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), int(round(255 * opacity)))


def wrap(draw, font, text, max_w):
    # end-of-line wrapping: as many words as fit on each line, the rest on the next (live's hook: "...in 60 / seconds")
    lines, cur = [], ''
    for word in text.split():
        trial = (cur + ' ' + word).strip()
        if cur and draw.textlength(trial, font=font) > max_w:
            lines.append(cur)
            cur = word
        else:
            cur = trial
    if cur:
        lines.append(cur)
    return lines


def card(c):
    img = Image.new('RGBA', (W * SS, H * SS), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    font = ImageFont.truetype(c['font'], max(8, int(round(c['em'] * SS))))
    text = c['text'].upper() if c.get('uppercase') else c['text']
    pad_x = c['pad_x'] * SS
    faux = c.get('faux', 0) * SS / 2  # a side
    max_w = W * SS * c.get('width', 0.89) - 2 * pad_x
    lines = wrap(d, font, text, max_w)
    box_h, step = c['box_h'] * SS, c['line_step'] * SS
    block_h = box_h + step * (len(lines) - 1)
    cx, cy = W * SS * c['x'], H * SS * c['y']
    top = cy - block_h / 2
    box = c.get('box')
    outline = c.get('outline')
    mids = [top + box_h / 2 + i * step for i in range(len(lines))]
    # boxes first (all lines), then the words on top, so a box never covers a word
    if box:
        for ln, ym in zip(lines, mids):
            tw = d.textlength(ln, font=font)
            d.rounded_rectangle([cx - tw / 2 - pad_x, ym - box_h / 2, cx + tw / 2 + pad_x, ym + box_h / 2], radius=c['radius'] * SS, fill=rgba(box['color'], box.get('opacity', 1)))
    fill = rgba(c['color'])
    if outline and outline.get('width', 0) > 0:
        for ln, ym in zip(lines, mids):
            d.text((cx, ym), ln, font=font, fill=rgba(outline['color']), anchor='mm', stroke_width=int(round(outline['width'] * SS)), stroke_fill=rgba(outline['color']))
    for ln, ym in zip(lines, mids):
        d.text((cx, ym), ln, font=font, fill=fill, anchor='mm', stroke_width=int(round(faux)), stroke_fill=fill)
    img.resize((W, H), Image.LANCZOS).save(c['out'])
    return {'out': c['out'], 'lines': len(lines)}


def measure(m):
    font = ImageFont.truetype(m['font'], max(8, int(round(m['em'] * SS))))
    d = ImageDraw.Draw(Image.new('L', (8, 8)))
    return [d.textlength(t, font=font) / SS for t in m['texts']]


job = json.load(sys.stdin)
if 'measure' in job:
    print(json.dumps([measure(m) for m in job['measure']]))
else:
    print(json.dumps([card(c) for c in job['cards']]))
