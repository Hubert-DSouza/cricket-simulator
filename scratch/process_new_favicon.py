import os
from PIL import Image, ImageDraw

def main():
    src_img_path = r"C:\Users\Hubert\.gemini\antigravity-ide\brain\156e9ce6-ad15-4e19-9f44-2add8abb6b98\media__1781637895067.png"
    dst_img_path = r"c:\Users\Hubert\Documents\Hubi\College\Games\Cricket Simulator\client\public\favicon.png"

    if not os.path.exists(src_img_path):
        print(f"Error: Source image not found at {src_img_path}")
        return

    print(f"Opening image: {src_img_path}")
    img = Image.open(src_img_path).convert("RGBA")
    w, h = img.size
    print(f"Image size: {w}x{h}")

    # Find bounding box of the ball.
    # The ball is red with a black border. The background is white/off-white.
    # Non-white pixels will have at least one channel (R, G, or B) < 240.
    ball_pixels = []
    for y in range(h):
        for x in range(w):
            r, g, b, a = img.getpixel((x, y))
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
    
    # Calculate radius
    radius = max((max_x - min_x) // 2, (max_y - min_y) // 2)
    # Give it a 1-pixel buffer to ensure the border is fully captured and not clipped
    radius += 1

    print(f"Computed center: ({cx}, {cy}), radius: {radius}")

    # Create a new transparent image for the cropped circle
    diameter = radius * 2
    output_img = Image.new("RGBA", (diameter, diameter), (0, 0, 0, 0))

    # Copy pixels from source image to output image using distance from center
    # This also applies anti-aliasing/feathering at the edge.
    for y in range(diameter):
        src_y = cy - radius + y
        if src_y < 0 or src_y >= h:
            continue
        for x in range(diameter):
            src_x = cx - radius + x
            if src_x < 0 or src_x >= w:
                continue

            r, g, b, a = img.getpixel((src_x, src_y))
            # Distance from center of the ball in output coordinates
            dist = ((x - radius)**2 + (y - radius)**2)**0.5

            if dist > radius:
                # Fully transparent outside the circle
                continue
            elif dist > radius - 1.5:
                # Feathering at the edge for smooth anti-aliased border
                fade = (radius - dist) / 1.5
                alpha = int(255 * max(0.0, min(1.0, fade)))
                output_img.putpixel((x, y), (r, g, b, alpha))
            else:
                output_img.putpixel((x, y), (r, g, b, 255))

    # Resize to a high quality favicon sizes (512x512 and 128x128 for compatibility if needed, but 512x512 is standard)
    final_favicon = output_img.resize((512, 512), Image.Resampling.LANCZOS)
    
    # Ensure directory exists
    os.makedirs(os.path.dirname(dst_img_path), exist_ok=True)
    final_favicon.save(dst_img_path, "PNG")
    print(f"Successfully processed image and saved transparent favicon to {dst_img_path}")

if __name__ == "__main__":
    main()
