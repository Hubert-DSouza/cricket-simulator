import re

with open('client/src/components/GameScreen.jsx', 'r', encoding='utf-8') as f:
    lines = f.readlines()

emoji_pattern = re.compile(
    r'[\U0001F000-\U0001FFFF'
    r'\U00002600-\U000027BF'
    r'\U0000FE00-\U0000FE0F'  # variation selectors
    r']'
)

results = []
for i, line in enumerate(lines, 1):
    matches = emoji_pattern.findall(line)
    if matches:
        # encode to ascii for safe output
        safe_line = line.strip()[:120].encode('ascii', errors='replace').decode('ascii')
        results.append(f'Line {i}: {safe_line} | emojis: {matches}')

with open('scratch/emoji_results.txt', 'w', encoding='utf-8') as out:
    out.write('\n'.join(results))

print(f'Found {len(results)} lines with emojis. Results written to scratch/emoji_results.txt')
