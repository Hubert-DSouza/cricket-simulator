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
  // Print 6000 characters from column 76000 to see the hooks setup of u_
  console.log(line.substring(76000, 82000));
} else {
  console.log("Line 3731 not found");
}
