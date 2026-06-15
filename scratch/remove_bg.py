import os
from PIL import Image

def main():
    img_path = r"c:\Users\Hubert\Documents\Hubi\College\Games\Cricket Simulator\image.png"
    dest_path = r"c:\Users\Hubert\Documents\Hubi\College\Games\Cricket Simulator\client\public\favicon.png"
    
    if not os.path.exists(img_path):
        print(f"Error: {img_path} not found")
        return
        
    img = Image.open(img_path).convert("RGBA")
    width, height = img.size
    
    # Let's find the center of the image
    cx, cy = width // 2, height // 2
    
    # We want to keep only the circular ball.
    # Let's find the radius of the ball by scanning from center outwards to find the black border.
    # The black border will have low RGB values.
    # Let's scan to the left:
    border_left = 0
    for x in range(cx, 0, -1):
        r, g, b, a = img.getpixel((x, cy))
        # if we hit the dark border (r,g,b < 60)
        if r < 60 and g < 60 and b < 60:
            border_left = x
            break
            
    # Let's scan to the right:
    border_right = width
    for x in range(cx, width):
        r, g, b, a = img.getpixel((x, cy))
        if r < 60 and g < 60 and b < 60:
            border_right = x
            break
            
    radius = (border_right - border_left) // 2
    # Add a tiny margin of 3 pixels to not cut the border
    radius += 3
    print(f"Detected ball radius: {radius} px, center: ({cx}, {cy})")
    
    new_data = []
    for y in range(height):
        for x in range(width):
            r, g, b, a = img.getpixel((x, y))
            
            # Distance from center
            dist = ((x - cx)**2 + (y - cy)**2)**0.5
            
            # If outside the circle or if the pixel is white-ish, make it transparent
            if dist > radius:
                new_data.append((0, 0, 0, 0))
            elif r > 240 and g > 240 and b > 240:
                # If it's outside the ball's red core and black borders and is white-ish
                new_data.append((0, 0, 0, 0))
            else:
                new_data.append((r, g, b, a))
                
    img.putdata(new_data)
    
    # Crop the image to the circle bounds to make it a tight square favicon
    crop_box = (cx - radius, cy - radius, cx + radius, cy + radius)
    cropped_img = img.crop(crop_box)
    
    # Resize to standard favicon size (e.g. 512x512, 128x128, etc. - let's do 128x128 or keep it high quality like 512x512)
    # The original image might be larger. Let's resize to 256x256
    final_img = cropped_img.resize((256, 256), Image.Resampling.LANCZOS)
    
    final_img.save(dest_path, "PNG")
    print(f"Successfully processed image and saved to {dest_path}")

if __name__ == "__main__":
    main()
