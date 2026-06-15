import os
from PIL import Image

def main():
    img_path = r"C:\Users\Hubert\.gemini\antigravity-ide\brain\6645fc8f-1235-4e62-aa34-578c610d3e48\media__1781543783226.png"
    dest_path = r"c:\Users\Hubert\Documents\Hubi\College\Games\Cricket Simulator\client\public\favicon.png"
    
    if not os.path.exists(img_path):
        print(f"Error: {img_path} not found")
        # Try the other one just in case
        img_path = r"C:\Users\Hubert\.gemini\antigravity-ide\brain\6645fc8f-1235-4e62-aa34-578c610d3e48\media__1781543412336.png"
        if not os.path.exists(img_path):
            print("Both paths failed.")
            return

    print(f"Opening image: {img_path}")
    img = Image.open(img_path).convert("RGBA")
    w, h = img.size
    
    # Let's find all red/dark pixels that belong to the ball
    # The ball is red. Background is white.
    # Let's find pixels where R > 100, and G, B are less than R - 30.
    # Or simply: pixels that are NOT white. The background is white (R,G,B close to 255).
    # Let's find any pixel with R < 240 or G < 240 or B < 240.
    ball_pixels = []
    for y in range(h):
        for x in range(w):
            r, g, b, a = img.getpixel((x, y))
            # Background is very white. Let's find anything that is not background.
            if r < 240 or g < 240 or b < 240:
                ball_pixels.append((x, y))
                
    if not ball_pixels:
        print("No ball pixels detected!")
        return
        
    xs = [p[0] for p in ball_pixels]
    ys = [p[1] for p in ball_pixels]
    
    min_x, max_x = min(xs), max(xs)
    min_y, max_y = min(ys), max(ys)
    
    print(f"Ball bounds: X: [{min_x}, {max_x}], Y: [{min_y}, {max_y}]")
    cx = (min_x + max_x) // 2
    cy = (min_y + max_y) // 2
    # Radius is half the width/height of the bounding box
    radius = max((max_x - min_x) // 2, (max_y - min_y) // 2)
    
    # We want a clean circle. Let's add 1 pixel to make sure we don't cut the black border of the ball
    radius += 1
    
    print(f"Computed center: ({cx}, {cy}), radius: {radius}")
    
    new_data = []
    for y in range(h):
        for x in range(w):
            r, g, b, a = img.getpixel((x, y))
            
            # Distance from center of the ball
            dist = ((x - cx)**2 + (y - cy)**2)**0.5
            
            # If outside the circular ball, make it completely transparent
            if dist > radius:
                new_data.append((0, 0, 0, 0))
            else:
                # Anti-alias transition at the border:
                # If we are right at the edge (within 1.5 pixels of the radius), we can fade the alpha slightly
                if dist > radius - 1.5:
                    fade = (radius - dist) / 1.5
                    alpha = int(255 * max(0.0, min(1.0, fade)))
                    new_data.append((r, g, b, alpha))
                else:
                    new_data.append((r, g, b, 255))
                    
    img.putdata(new_data)
    
    # Crop to a tight square containing only the circle
    crop_box = (cx - radius, cy - radius, cx + radius, cy + radius)
    cropped_img = img.crop(crop_box)
    
    # Resize to a clean 512x512 PNG favicon
    final_img = cropped_img.resize((512, 512), Image.Resampling.LANCZOS)
    
    final_img.save(dest_path, "PNG")
    print(f"Successfully processed image and saved transparent favicon to {dest_path}")

if __name__ == "__main__":
    main()
