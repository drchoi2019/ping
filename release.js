// Stamps a new version before a push. Usage: node release.js 1.2 [web]
// With "web" version.json stays as it is, so the Mac and Android apps are not offered the update yet.
// Writes version.js (shown in the menu), the ?v= marks in index.html and version.json, which the Mac and Android apps check.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const at = f => path.join(__dirname, f), version = process.argv[2];
if (!/^\d+(\.\d+)+$/.test(version || '')) { console.error('Usage: node release.js 1.2'); process.exit(1); }
const p = n => String(n).padStart(2, '0'), d = new Date();
const build = +`${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}`;
fs.writeFileSync(at('version.js'), `const VERSION = '${version}';\n`);
fs.writeFileSync(at('index.html'), fs.readFileSync(at('index.html'), 'utf8').replace(/(<script src="[\w.]+\.js)(\?v=\d+)?"/g, `$1?v=${build}"`));
if (process.argv[3] === 'web') { console.log(`PinG ${version} for the web only (${build})`); process.exit(); }
const files = {};
for (const f of ['index.html', 'version.js', 'samples.js', 'beat.js', 'audio.js', 'game.js', 'icon.png']) files[f] = crypto.createHash('sha256').update(fs.readFileSync(at(f))).digest('hex');
fs.writeFileSync(at('version.json'), JSON.stringify({ version, build, files }, null, 1) + '\n');
console.log(`PinG ${version} (${build})`);
