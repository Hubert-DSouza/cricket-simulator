import os
from PIL import Image

def main():
    folder = r"C:\Users\Hubert\AppData\Local\Temp" # wait, the path is absolute
    folder = r"C:\Users\Hubert\.gemini\antigravity-ide\brain\6645fc8f-1235-4e62-aa34-578c610d3e48"
    for f in os.listdir(folder):
        if f.endswith(".png"):
            p = os.path.join(folder, f)
            img = Image.open(p)
            print(f"{f}: size={img.size}, mode={img.mode}, bytes={os.path.getsize(p)}")

if __name__ == "__main__":
    main()
