const fs = require('fs');
const path = require('path');

const bundleDir = path.join(__dirname, '..', 'client', 'dist', 'assets');
const files = fs.readdirSync(bundleDir);
const bundleFile = files.find(f => f.startsWith('cricket-') && f.endsWith('.js'));
const bundlePath = path.join(bundleDir, bundleFile);
const content = fs.readFileSync(bundlePath, 'utf8');
const lines = content.split('\n');

const line = lines[3731 - 1]; // 0-indexed
if (line) {
  const col = 76217;
  const start = Math.max(0, col - 200);
  const end = Math.min(line.length, col + 200);
  console.log(line.substring(start, end));
} else {
  console.log("Line 3731 not found");
}
