#!/usr/bin/env node
'use strict';
/**
 * Both web editions share one navigator and one sound engine, and stay drop-in
 * pages:
 *   node tools/embed-navigator.js           # web/navigator.*, web/sound.js, pictures -> HTML
 *   node tools/embed-navigator.js --check   # fails when a page is out of date
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file));
const dir = 'assets/destinations';
const pictures = Object.fromEntries(fs.readdirSync(path.join(root, dir))
  .filter(file => file.endsWith('.webp')).sort()
  .map(file => [path.basename(file, '.webp'), 'data:image/webp;base64,' + read(`${dir}/${file}`).toString('base64')]));
const clips = Object.fromEntries(fs.readdirSync(path.join(root, 'assets/sound'))
  .filter(file => file.endsWith('.ulaw')).sort()
  .map(file => [path.basename(file, '.ulaw'), read('assets/sound/' + file).toString('base64')]));
const blocks = {
  style: '<style>\n' + read('web/navigator.css') + '</style>',
  script: '<script>\n' + read('web/navigator.js') + read('web/sound.js') +
    'const SOUND_CLIPS = ' + JSON.stringify(clips, null, 1) + ';\n' +
    'const DESTINATION_PICTURES = ' + JSON.stringify(pictures, null, 1) + ';\n</script>',
};

function embed(html, file){
  for(const [name, body] of Object.entries(blocks)){
    const open = `<!-- navigator ${name} -->`, close = `<!-- /navigator ${name} -->`;
    const a = html.indexOf(open), b = html.indexOf(close);
    if(a < 0 || b < a) throw new Error(`${file}: missing ${open} … ${close}`);
    html = html.slice(0, a + open.length) + '\n' + body + '\n' + html.slice(b);
  }
  return html;
}

const check = process.argv.includes('--check');
let stale = 0;
for(const file of ['index.html', 'web/index.html']){
  const before = read(file).toString();
  const after = embed(before, file);
  if(after === before) continue;
  if(check){ console.error('FAIL  ' + file + ': run node tools/embed-navigator.js'); stale++; }
  else { fs.writeFileSync(path.join(root, file), after); console.log('wrote ' + file); }
}
if(check && !stale) console.log('ok    navigator and sounds embedded in both editions');
process.exitCode = stale ? 1 : 0;
