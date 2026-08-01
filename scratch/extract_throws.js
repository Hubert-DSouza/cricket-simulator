const fs = require('fs');
const path = require('path');

const bundleDir = path.join(__dirname, '..', 'client', 'dist', 'assets');
if (!fs.existsSync(bundleDir)) {
  console.error("Bundle dir not found!");
  process.exit(1);
}

const files = fs.readdirSync(bundleDir);
const bundleFile = files.find(f => f.startsWith('cricket-') && f.endsWith('.js'));
if (!bundleFile) {
  console.error("Bundle file not found!");
  process.exit(1);
}

const bundlePath = path.join(bundleDir, bundleFile);
console.log("Analyzing bundle:", bundlePath);
const content = fs.readFileSync(bundlePath, 'utf8');

// Find all matches of throw
const regex = /throw\b[^;}]*/g;
let match;
const results = [];

while ((match = regex.exec(content)) !== null) {
  const index = match.index;
  const start = Math.max(0, index - 100);
  const end = Math.min(content.length, index + match[0].length + 100);
  results.push({
    index,
    snippet: content.substring(start, end)
  });
}

// Filter for throws that are likely throwing objects, e.g., throw e, throw t, throw error
console.log(JSON.stringify(results.slice(0, 150), null, 2));
