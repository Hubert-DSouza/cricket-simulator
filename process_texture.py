from PIL import Image

# Load the controller screen texture
img_path = r"c:\Users\Hubert\Documents\Hubi\College\Games\Cricket Simulator\client\public\controller_screen.png"
img = Image.open(img_path)

# The user requests: "flip the graphic vertically"
# Let's perform a vertical flip (TOP_BOTTOM)
flipped_img = img.transpose(Image.FLIP_TOP_BOTTOM)

# Let's save it back
flipped_img.save(img_path)
print("Flipped controller_screen.png vertically successfully!")
