with open(r'c:\Users\Hubert\Documents\Hubi\College\Games\Cricket Simulator\client\src\game\CricketGame.js', 'r', encoding='utf-8') as f:
    lines = f.readlines()

for i, line in enumerate(lines):
    if 'scene.background' in line.lower() or 'background' in line.lower() and 'scene' in line.lower():
        print(f"Line {i+1}: {line.strip()}")
