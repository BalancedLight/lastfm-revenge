// Local-only by default; use adb reverse so an Android phone can reach it on USB.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const host=process.env.PLUGIN_HOST || '127.0.0.1';
const port=8787;
const files={'/Last.fm/manifest.json':'application/json','/Last.fm/index.js':'application/javascript'};
http.createServer((req,res)=>{
  if (req.method!=='GET' || !Object.hasOwn(files,req.url)) {res.writeHead(404).end();return;}
  fs.readFile(path.join(__dirname,'dist',req.url),(error,body)=>{
    if (error) {res.writeHead(404).end();return;}
    res.writeHead(200,{'Content-Type':files[req.url],'Cache-Control':'no-store'}).end(body);
  });
}).listen(port,host,()=>console.log('Install URL: http://'+host+':'+port+'/Last.fm/'));
