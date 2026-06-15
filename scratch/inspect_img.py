import os
from PIL import Image

def main():
    img_path = r"c:\Users\Hubert\Documents\Hubi\College\Games\Cricket Simulator\image.png"
    if not os.path.exists(img_path):
        print(f"Error: {img_path} not found")
        return
        
    img = Image.open(img_path)
    print("Dimensions:", img.size)
    print("Mode:", img.mode)

if __name__ == "__main__":
    main()
