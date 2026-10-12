'use strict';
// Read the production bake, so GPU material tests exercise its actual texels.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
function fromHtml(html){
  const noise = html.slice(html.indexOf('function n2('),html.indexOf('function galLB('));
  const material = html.slice(html.indexOf('/* Disk material:'),html.indexOf('/* End disk material. */'));
  const context = vm.createContext({});
  vm.runInContext(noise+'\n'+material+'\nthis.bake = bakeDiskMaterial;',context);
  return context.bake;
}
module.exports = {bake:fromHtml(fs.readFileSync(path.join(__dirname,'../index.html'),'utf8')),fromHtml};
