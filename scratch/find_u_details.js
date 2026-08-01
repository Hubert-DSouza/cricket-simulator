const fs = require('fs');
const path = require('path');

const bundleDir = path.join(__dirname, '..', 'client', 'dist', 'assets');
const files = fs.readdirSync(bundleDir);
const bundleFile = files.find(f => f.startsWith('cricket-') && f.endsWith('.js'));
const bundlePath = path.join(bundleDir, bundleFile);
const content = fs.readFileSync(bundlePath, 'utf8');
const lines = content.split('\n');

console.log("Analyzing line 3731:");
const line = lines[3731 - 1]; // 0-indexed
if (line) {
  console.log("Line 3731 length:", line.length);
  // print snippet around column 76217
  const start = Math.max(0, 76217 - 300);
  const end = Math.min(line.length, 76217 + 300);
  console.log(line.substring(start, end));
} else {
  console.log("Line 3731 does not exist in local build!");
}
