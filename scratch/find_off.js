const fs = require('fs');
const path = require('path');

const bundleDir = path.join(__dirname, '..', 'client', 'dist', 'assets');
const files = fs.readdirSync(bundleDir);
const bundleFile = files.find(f => f.startsWith('cricket-') && f.endsWith('.js'));
if (!bundleFile) {
  console.error("Bundle file not found!");
  process.exit(1);
}

const bundlePath = path.join(bundleDir, bundleFile);
console.log("Reading bundle:", bundlePath);
const content = fs.readFileSync(bundlePath, 'utf8');
const lines = content.split('\n');

console.log("Total lines:", lines.length);

// Let's find W_ in the bundle
// Since W_ is minified, it might be a function declaration or property
const targetLineIndex = 3988 - 1; // 0-indexed
if (lines[targetLineIndex]) {
  const line = lines[targetLineIndex];
  console.log("Line 3988 length:", line.length);
  
  // Print snippet around column 87188
  const col = 87180;
  const start = Math.max(0, col - 200);
  const end = Math.min(line.length, col + 200);
  console.log("Snippet at line 3988, col 87180:\n", line.substring(start, end));
} else {
  console.log("Line 3988 does not exist!");
  // If lines are fewer, maybe there is no line 3988. Let's find it.
  // Let's print lines near the end
  console.log("Last 5 lines lengths:", lines.slice(-5).map(l => l.length));
}
