import os
from PIL import Image

def main():
    img_path = r"c:\Users\Hubert\Documents\Hubi\College\Games\Cricket Simulator\image.png"
    img = Image.open(img_path).convert("RGBA")
    w, h = img.size
    
    red_pixels = []
    for y in range(h):
        for x in range(w):
            r, g, b, a = img.getpixel((x, y))
            # Red ball should have r > 100 and r > g * 1.5 and r > b * 1.5
            if r > 100 and r > g * 1.5 and r > b * 1.5 and a > 0:
                red_pixels.append((x, y))
                
    if not red_pixels:
        print("No red pixels found!")
        # Let's print some sample pixels from the center of the image to see what color it actually is
        print("Sample pixel at center (w/2, h/2):", img.getpixel((w//2, h//2)))
        return
        
    xs = [p[0] for p in red_pixels]
    ys = [p[1] for p in red_pixels]
    
    min_x, max_x = min(xs), max(xs)
    min_y, max_y = min(ys), max(ys)
    
    print(f"Red pixels found: {len(red_pixels)}")
    print(f"Bounding box: X: [{min_x}, {max_x}], Y: [{min_y}, {max_y}]")
    cx = (min_x + max_x) // 2
    cy = (min_y + max_y) // 2
    rw = (max_x - min_x) // 2
    rh = (max_y - min_y) // 2
    print(f"Computed Center: ({cx}, {cy}), Half-Width: {rw}, Half-Height: {rh}")

if __name__ == "__main__":
    main()
