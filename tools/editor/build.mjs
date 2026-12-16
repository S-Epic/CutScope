import {build} from 'esbuild';
import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const result=await build({entryPoints:['editor.js'],bundle:true,format:'esm',minify:true,target:'es2020',
  metafile:true,outfile:'../../app/vendor/editor.js',banner:{js:'// Bundled via tools/editor/build.mjs. See third_party/editor-LICENSES.txt.'}});
const dirs=new Set(Object.keys(result.metafile.inputs).filter(k=>k.startsWith('node_modules/'))
  .map(k=>k.split('/').slice(0,k.startsWith('node_modules/@')?3:2).join('/')));
const texts=[...dirs].sort().map(dir=>{
  const {name,version}=JSON.parse(readFileSync(dir+'/package.json','utf8'));
  const license=readFileSync(dir+'/LICENSE','utf8').trim().replace(/[ \t]+$/gm,'');
  return name+' '+version+'\n\n'+license;
});
writeFileSync('../../third_party/editor-LICENSES.txt',texts.join('\n\n---\n\n')+'\n');
console.log('Bundled',texts.length,'runtime packages with licenses.');
