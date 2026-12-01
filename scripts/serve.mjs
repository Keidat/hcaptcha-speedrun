import http from 'node:http';
import {readFile} from 'node:fs/promises';
const root=new URL('../public/',import.meta.url);
const allowed=new Map([['/','index.html'],['/index.html','index.html'],['/styles.css','styles.css'],['/config.js','config.js'],['/app.js','app.js']]);
http.createServer(async(req,res)=>{const file=allowed.get(new URL(req.url,'http://localhost').pathname);if(!file){res.writeHead(404).end();return;}try{const data=await readFile(new URL(file,root));res.writeHead(200,{'Content-Type':file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8','Cache-Control':'no-store'}).end(data);}catch{res.writeHead(500).end();}}).listen(8080,'127.0.0.1',()=>console.log('Local preview: http://127.0.0.1:8080 — hCaptcha: http://captcha.local.test:8080'));
