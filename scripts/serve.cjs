'use strict';
// A production build needs only Node's standard library to run locally.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const MIME = {
  '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.mjs':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8', '.json':'application/json; charset=utf-8', '.map':'application/json; charset=utf-8',
  '.glb':'model/gltf-binary', '.gltf':'model/gltf+json', '.bin':'application/octet-stream', '.fbx':'application/octet-stream',
  '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.webp':'image/webp', '.svg':'image/svg+xml', '.ico':'image/x-icon',
  '.woff':'font/woff', '.woff2':'font/woff2', '.mp3':'audio/mpeg', '.ogg':'audio/ogg', '.wav':'audio/wav', '.wasm':'application/wasm',
};

function openBrowser(url) {
  const command = process.platform === 'win32' ? 'rundll32.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  const args = process.platform === 'win32' ? ['url.dll,FileProtocolHandler',url] : [url];
  try {
    const child = spawn(command,args,{detached:true,stdio:'ignore',windowsHide:true});
    child.on('error',()=>console.log(`Open this address in your browser: ${url}`));
    child.unref();
  } catch { console.log(`Open this address in your browser: ${url}`); }
}

async function start(options = {}) {
  const directory = path.resolve(options.directory || path.join(__dirname,'..','dist'));
  if (!fs.existsSync(path.join(directory,'index.html'))) throw new Error('Production build missing. Run npm install and npm run build, then start again.');
  const root = fs.realpathSync(directory);
  const initialPort = Number(options.port ?? process.env.PORT ?? 5173);
  if (!Number.isInteger(initialPort) || initialPort<1 || initialPort>65535) throw new Error('Port must be an integer from 1 to 65535.');
  const respond = (response,status,message) => {
    response.writeHead(status,{'Content-Type':'text/plain; charset=utf-8','X-Content-Type-Options':'nosniff'});
    response.end(message);
  };
  const server = http.createServer(async (request,response)=>{
    if (request.method !== 'GET' && request.method !== 'HEAD') { response.setHeader('Allow','GET, HEAD');respond(response,405,'Method not allowed.');return; }
    let pathname;
    try { pathname = decodeURIComponent((request.url || '/').split('?')[0]); }
    catch { respond(response,400,'Invalid request path.');return; }
    if (pathname.includes('\0') || pathname.includes('\\')) { respond(response,400,'Invalid request path.');return; }
    let filename = path.resolve(root,'.'+pathname);
    if (filename !== root && !filename.startsWith(root+path.sep)) { respond(response,403,'Forbidden.');return; }
    try {
      if (pathname.endsWith('/')) filename=path.join(filename,'index.html');
      let stat;
      try { stat=await fs.promises.stat(filename); }
      catch(error) {
        if(error.code==='ENOENT' && !path.extname(pathname)) { filename=path.join(root,'index.html');stat=await fs.promises.stat(filename); }
        else throw error;
      }
      if (!stat.isFile()) { respond(response,404,'File not found.');return; }
      const actual=await fs.promises.realpath(filename);
      if (!actual.startsWith(root+path.sep)) { respond(response,403,'Forbidden.');return; }
      const etag=`W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
      const headers={
        'Content-Type':MIME[path.extname(filename).toLowerCase()] || 'application/octet-stream',
        'Content-Length':stat.size,'X-Content-Type-Options':'nosniff',
        'Cache-Control':path.extname(filename)==='.html'?'no-cache':'public, max-age=3600',
        'ETag':etag,'Last-Modified':stat.mtime.toUTCString(),
      };
      if(request.headers['if-none-match']===etag){response.writeHead(304,{'ETag':etag});response.end();return;}
      response.writeHead(200,headers);
      if(request.method==='HEAD'){response.end();return;}
      const stream=fs.createReadStream(filename);
      stream.on('error',()=>response.destroy());stream.pipe(response);
      response.on('close',()=>stream.destroy());
    } catch(error) {
      if(!response.headersSent)respond(response,error.code==='ENOENT'?404:500,error.code==='ENOENT'?'File not found.':'Unable to read this game asset.');
      else response.destroy();
    }
  });
  server.requestTimeout=30000;
  let port=initialPort;
  await new Promise((resolve,reject)=>{
    const onError=(error)=>{
      if(error.code==='EADDRINUSE' && port<Math.min(65535,initialPort+20)) {
        console.log(`Port ${port} is in use; trying ${port+1}.`);port++;server.listen(port,'127.0.0.1');
      } else { server.removeListener('error',onError);reject(error); }
    };
    server.on('error',onError);
    server.once('listening',()=>{server.removeListener('error',onError);resolve();});
    server.listen(port,'127.0.0.1');
  });
  server.on('error',(error)=>console.error(`Game server error: ${error.message}`));
  const url=`http://127.0.0.1:${port}/`;
  console.log(`\nTHE FOX ARENA is ready: ${url}\nKeep this window open while playing. Press Ctrl+C to stop.\n`);
  if(options.open)openBrowser(url);
  return {server,url,port};
}

module.exports={start};
if(require.main===module) {
  const portArg=process.argv.indexOf('--port');
  start({open:process.argv.includes('--open'),...(portArg>=0?{port:Number(process.argv[portArg+1])}:{})})
    .catch(error=>{console.error(`Cannot start THE FOX ARENA: ${error.message}`);process.exitCode=1;});
}
