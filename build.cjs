const fs = require('node:fs');
const { createHash } = require('node:crypto');
const vm = require('node:vm');
const js = fs.readFileSync('src/index.js');
new vm.Script('vendetta=>{return '+js+'}');
fs.mkdirSync('dist/Last.fm',{recursive:true});
fs.writeFileSync('dist/Last.fm/index.js',js);
fs.writeFileSync('dist/Last.fm/manifest.json',JSON.stringify({
  name:'Last.fm for Revenge',description:'Show the current Last.fm song in Discord. Personal build 0.1.4.',
  authors:[{name:'amsryq (upstream), personal Revenge port',id:'492949202121261067'}],
  main:'index.js',hash:createHash('sha256').update(js).digest('hex'),vendetta:{icon:'ic_stage_music'}
},null,2)+'\n');
