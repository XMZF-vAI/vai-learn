#!/usr/bin/env python3
"""生成评审演示用的种子题目图片（模拟课本照片）。

产出 seed/seed-pythagoras.png 与 seed/seed-quadratic.png，
由 scripts/seed-demo.mjs 写入演示环境的 D1。

排版要点：逐字按字形覆盖挑字体（helv / china-s），
避免中西文混排字距错乱，以及缺字形导致的整段空白。

依赖：pip install pymupdf
"""
import os
import sys

import pymupdf

CJK = pymupdf.Font("china-s")
LAT = pymupdf.Font("helv")

# 两个字体都没有的符号，退化成 ASCII
FALLBACK = {
    "−": "-",   # 减号
    "—": "-",   # 破折号
    "∽": "~",
}

PAGE_W, PAGE_H = 760, 520
PAPER = (0.995, 0.995, 0.985)
DESK = (0.95, 0.94, 0.91)
INK = (0.10, 0.10, 0.12)
GRAY = (0.42, 0.42, 0.46)
ORANGE = (0.78, 0.32, 0.12)


def _font_for(ch):
    """返回 (fontname, char) —— 按字形覆盖选字体，缺字形走 ASCII 退化。"""
    if ch in FALLBACK:
        ch = FALLBACK[ch]
    if ord(ch) < 128:
        return "helv", ch
    if LAT.has_glyph(ord(ch)):
        return "helv", ch
    if CJK.has_glyph(ord(ch)):
        return "china-s", ch
    return "helv", "?"


def _len(text, font, size):
    try:
        return pymupdf.get_text_length(text, fontname=font, fontsize=size)
    except Exception:
        return pymupdf.Font(font).text_length(text, fontsize=size)


def text(page, x, y, s, size, color=INK):
    """连续排版一行混排文本，返回结束 x 坐标。"""
    runs = []
    for ch in s:
        font, c = _font_for(ch)
        if runs and runs[-1][0] == font:
            runs[-1][1] += c
        else:
            runs.append([font, c])
    for font, t in runs:
        page.insert_text((x, y), t, fontname=font, fontsize=size, color=color)
        x += _len(t, font, size)
    return x


def new_page():
    doc = pymupdf.open()
    pg = doc.new_page(width=PAGE_W, height=PAGE_H)
    pg.draw_rect(pymupdf.Rect(0, 0, PAGE_W, PAGE_H), color=DESK, fill=DESK)
    pg.draw_rect(pymupdf.Rect(14, 10, PAGE_W - 14, PAGE_H - 10),
                 color=(0.87, 0.86, 0.84), fill=PAPER, width=1)
    return doc, pg


def seed_pythagoras(path):
    doc, pg = new_page()
    text(pg, 52, 80, "九年级 · 数学 · 勾股定理", 13, GRAY)
    text(pg, 52, 128, "例 3  如图，在直角三角形 ABC 中，", 18)
    text(pg, 52, 164, "∠C = 90°，AC = 3，BC = 4，求 AB 的长。", 18)

    pg.draw_polyline([(130, 392), (130, 238), (392, 392)], color=INK, width=2.2)
    pg.draw_line((130, 362), (160, 362), color=INK, width=1.5)
    pg.draw_line((160, 362), (160, 392), color=INK, width=1.5)
    text(pg, 116, 232, "A", 15)
    text(pg, 398, 398, "B", 15)
    text(pg, 106, 412, "C", 15)
    text(pg, 112, 330, "3", 15, (0.15, 0.15, 0.2))
    text(pg, 258, 384, "4", 15, (0.15, 0.15, 0.2))
    text(pg, 178, 300, "AB = ?", 16, ORANGE)

    text(pg, 52, 476, "要求：写出完整解答过程，并说明每一步的依据。", 13, GRAY)
    pg.get_pixmap(dpi=170).save(path)
    doc.close()


def seed_quadratic(path):
    doc, pg = new_page()
    text(pg, 52, 80, "九年级 · 数学 · 二次函数的图象与性质", 13, GRAY)
    text(pg, 52, 128, "例 7  已知二次函数 y = x² - 4x + 3，", 18)
    text(pg, 52, 164, "求它的最小值，以及取得最小值时 x 的值。", 18)
    text(pg, 52, 200, "并画出它在平面直角坐标系中的大致图象。", 18)

    ox, oy = 390, 392
    pg.draw_line((ox - 130, oy), (ox + 180, oy), color=(0.22, 0.22, 0.26), width=1.7)
    pg.draw_line((ox, oy + 56), (ox, oy - 150), color=(0.22, 0.22, 0.26), width=1.7)
    text(pg, ox + 186, oy + 16, "x", 15, (0.22, 0.22, 0.26))
    text(pg, ox - 6, oy - 158, "y", 15, (0.22, 0.22, 0.26))
    for i in range(-3, 4):
        pg.draw_line((ox + i * 40, oy - 5), (ox + i * 40, oy + 5),
                     color=(0.22, 0.22, 0.26), width=1.2)
        text(pg, ox + i * 40 - 4, oy + 20, str(i), 11, GRAY)

    pts = []
    for k in range(41):
        x = k - 20
        pts.append((ox + x * 16, oy - (x * x / 40 - 2) * 15))
    pg.draw_polyline(pts, color=ORANGE, width=2.5)
    text(pg, ox + 14, oy - 96, "y = x² - 4x + 3", 14, ORANGE)

    text(pg, 52, 476, "要求：说明开口方向、对称轴位置与顶点坐标。", 13, GRAY)
    pg.get_pixmap(dpi=170).save(path)
    doc.close()


def main():
    root = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "seed")
    os.makedirs(root, exist_ok=True)
    seed_pythagoras(os.path.join(root, "seed-pythagoras.png"))
    seed_quadratic(os.path.join(root, "seed-quadratic.png"))
    print("已生成：", root)
    return 0


if __name__ == "__main__":
    sys.exit(main())
