import os
from PIL import Image, ImageDraw

# Input image path
src_img_path = r"C:\Users\Hubert\.gemini\antigravity-ide\brain\6645fc8f-1235-4e62-aa34-578c610d3e48\media__1781542327333.png"
dst_img_path = r"c:\Users\Hubert\Documents\Hubi\College\Games\Cricket Simulator\client\public\favicon.png"

# Load the source image
img = Image.open(src_img_path).convert("RGBA")
width, height = img.size

# Find bounding box of the ball (non-white pixels)
bbox_left = width
bbox_right = 0
bbox_top = height
bbox_bottom = 0

for y in range(height):
    for x in range(width):
        r, g, b, a = img.getpixel((x, y))
        # Consider a pixel non-white if any of R, G, B color values is less than 240
        if r < 240 or g < 240 or b < 240:
            if x < bbox_left: bbox_left = x
            if x > bbox_right: bbox_right = x
            if y < bbox_top: bbox_top = y
            if y > bbox_bottom: bbox_bottom = y

# Calculate size, center, and radius of the detected ball circle
w = bbox_right - bbox_left + 1
h = bbox_bottom - bbox_top + 1
print(f"Detected ball bounding box: left={bbox_left}, right={bbox_right}, top={bbox_top}, bottom={bbox_bottom} (Size: {w}x{h})")

# Crop the ball area
cropped_img = img.crop((bbox_left, bbox_top, bbox_right + 1, bbox_bottom + 1))

# Create a circular mask for the cropped image
mask = Image.new("L", (w, h), 0)
draw = ImageDraw.Draw(mask)
# Draw a filled circle covering the entire bounding box
draw.ellipse((0, 0, w, h), fill=255)

# Create a final transparent image and paste the cropped image using the circular mask
output_img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
output_img.paste(cropped_img, (0, 0), mask=mask)

# Resize to 256x256 for a high quality favicon
final_favicon = output_img.resize((256, 256), Image.Resampling.LANCZOS)

# Save to destination
final_favicon.save(dst_img_path, "PNG")
print(f"Favicon saved successfully to {dst_img_path}!")
