import os
from PIL import Image

def main():
    img_path = r"c:\Users\Hubert\Documents\Hubi\College\Games\Cricket Simulator\image.png"
    img = Image.open(img_path).convert("RGBA")
    w, h = img.size
    cx = w // 2
    print(f"Scanning column {cx} from top to bottom:")
    for y in range(h):
        r, g, b, a = img.getpixel((cx, y))
        # Print if it's not white (e.g. r, g, b < 240)
        if r < 240 or g < 240 or b < 240:
            print(f"y={y}: rgba=({r}, {g}, {b}, {a})")

if __name__ == "__main__":
    main()
