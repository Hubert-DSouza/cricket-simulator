from PIL import Image
import os

path = r"c:\Users\Hubert\Documents\Hubi\College\Games\Cricket Simulator\client\public\calibration.png"
if os.path.exists(path):
    img = Image.open(path)
    print(f"SIZE: {img.size}")
else:
    print("FILE NOT FOUND")
