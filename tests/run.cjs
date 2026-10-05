'use strict';
// Run node:test suites without tsx's platform-specific temporary-user lookup.
const fs=require('node:fs');
const path=require('node:path');
let typescript;
try{typescript=require('typescript');}
catch{console.error('Test dependencies are missing. Run npm install first.');process.exit(1);}
require.extensions['.ts']=(module,filename)=>{
  const {outputText}=typescript.transpileModule(fs.readFileSync(filename,'utf8'),{
    fileName:filename,
    compilerOptions:{module:typescript.ModuleKind.CommonJS,target:typescript.ScriptTarget.ES2022,esModuleInterop:true,inlineSourceMap:true,inlineSources:true},
  });
  module._compile(outputText,filename);
};
const files=fs.readdirSync(__dirname).filter(filename=>/\.test\.(ts|cjs)$/.test(filename)).sort();
if(!files.length){console.error('No .test.ts files were found.');process.exit(1);}
for(const filename of files)require(path.join(__dirname,filename));
