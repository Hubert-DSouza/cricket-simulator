const fs = require('fs');
const path = require('path');

const bundleDir = path.join(__dirname, '..', 'client', 'dist', 'assets');
const files = fs.readdirSync(bundleDir);
const bundleFile = files.find(f => f.startsWith('cricket-') && f.endsWith('.js'));
const bundlePath = path.join(bundleDir, bundleFile);
const content = fs.readFileSync(bundlePath, 'utf8');
const lines = content.split('\n');

const line = lines[3988 - 1];
// Print snippet starting from col 87100 to 87600
console.log(line.substring(87100, 87600));
