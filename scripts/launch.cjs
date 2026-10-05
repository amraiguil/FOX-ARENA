'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
process.chdir(root);

function runNode(relative,args) {
  const result=spawnSync(process.execPath,[path.join(root,relative),...args],{cwd:root,stdio:'inherit',windowsHide:true});
  if(result.error)throw result.error;
  if(result.status!==0)throw new Error(`Build command exited with code ${result.status}.`);
}
function installDependencies() {
  const nodeBin=path.dirname(process.execPath);
  // Also recognize npm distributed beside Node when its directory is absent from PATH.
  const npmCandidates=[path.join(nodeBin,'node_modules','npm','bin','npm-cli.js'),path.join(nodeBin,'..','lib','node_modules','npm','bin','npm-cli.js')];
  for(const candidate of npmCandidates)if(fs.existsSync(candidate)) {
    const result=spawnSync(process.execPath,[candidate,'install'],{cwd:root,stdio:'inherit',windowsHide:true});
    if(result.status!==0)throw new Error('npm install did not finish successfully.');return;
  }
  for(const manager of ['npm','pnpm']) {
    const probe=process.platform==='win32'?spawnSync('where.exe',[manager],{stdio:'ignore',windowsHide:true}):spawnSync(manager,['--version'],{stdio:'ignore'});
    if(probe.status!==0)continue;
    const result=process.platform==='win32'
      ?spawnSync('cmd.exe',['/d','/s','/c',`${manager} install`],{cwd:root,stdio:'inherit',windowsHide:true})
      :spawnSync(manager,['install'],{cwd:root,stdio:'inherit'});
    if(result.status!==0)throw new Error(`${manager} install did not finish successfully.`);return;
  }
  throw new Error('Build dependencies are missing. Install Node.js with npm, then run npm install and npm run build in this folder.');
}

async function main() {
  if(!fs.existsSync(path.join(root,'dist','index.html'))) {
    console.log('No production build is present. Preparing the game from source...');
    if(!fs.existsSync(path.join(root,'node_modules','typescript','bin','tsc')) || !fs.existsSync(path.join(root,'node_modules','vite','bin','vite.js')))installDependencies();
    runNode('node_modules/typescript/bin/tsc',['--noEmit']);
    runNode('node_modules/vite/bin/vite.js',['build','--configLoader','native']);
  }
  await require('./serve.cjs').start({open:true});
}
main().catch(error=>{console.error(`\nCould not start THE FOX ARENA: ${error.message}`);process.exitCode=1;});
