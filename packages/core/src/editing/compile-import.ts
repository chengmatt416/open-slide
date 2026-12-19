import * as t from '@babel/types';
import { transform } from 'sucrase';
import { tryParse } from './babel-walk.ts';
import { injectLocTags } from './loc-tags.ts';
import { moduleOffset } from './module-edits.ts';

// Notes travel separately from executable modules. A share link must
// not include a second copy in the compiled entry.
function withoutNotes(code:string){
 const ast=tryParse(code);
 for(const stmt of ast?.program.body ?? []){
   if(!t.isExportNamedDeclaration(stmt) || !t.isVariableDeclaration(stmt.declaration))continue;
   for(const decl of stmt.declaration.declarations){
     if(t.isIdentifier(decl.id,{name:'notes'}) && decl.init && decl.init.start!=null && decl.init.end!=null){
       return code.slice(0,decl.init.start)+'[]'+code.slice(decl.init.end);
     }
   }
 }
 return code;
}

export function compileImport(file:string,entry:string,source:string){
  if(!/\.[jt]sx?$/i.test(file))throw new Error('Invalid source file');
  const code=injectLocTags(source,moduleOffset(file,entry)) ?? source;
  return transform(file===entry?withoutNotes(code):code,{
    transforms:file.endsWith('.ts')?['typescript','imports']:['typescript','jsx','imports'],
    jsxRuntime:'automatic',production:true,filePath:file,
  }).code;
}
