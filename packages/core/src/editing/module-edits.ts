import { createHash } from 'node:crypto';
import { applyEditBatch, type BatchEdit, type BatchEditResult } from './batch-edit.ts';

// The inspector addresses elements by two numbers. Reserve a stable range
// of lines for each helper without moving locations when other files change.
const BLOCK=1000000;
export function moduleOffset(file:string,entry='index.tsx'){
  return file===entry ? 0 : (1+createHash('sha256').update(file).digest().readUInt32BE())*BLOCK;
}
export function editOffset(line=1){
  return Math.floor(line/BLOCK)*BLOCK;
}

export function editModules(sources:Record<string,string>,entry:string,edits:BatchEdit[]){
  const results:BatchEditResult[]=edits.map(()=>({ok:false,error:'Unknown source file'}));
  const updates:Record<string,string>={};
  const before:Record<string,string>={};
  const groups=new Map<number,number[]>();
  for(const [index,edit] of edits.entries()){
    const offset=editOffset(edit?.line);
    const group=groups.get(offset) ?? [];
    group.push(index);
    groups.set(offset,group);
  }
  const seen=new Set<number>();
  for(const [file,source] of Object.entries(sources)){
    const offset=moduleOffset(file,entry);
    const indices=groups.get(offset);
    if(!indices)continue;
    if(seen.has(offset))throw new Error('Ambiguous source file');
    seen.add(offset);
    const local=indices.map(index=>{
      const edit=edits[index] ?? {};
      return {...edit,line:edit.line===undefined?undefined:edit.line-offset,
       dependsOn:edit.dependsOn===undefined ? undefined:indices.indexOf(edit.dependsOn)};
    });
    const result=applyEditBatch(source,local);
    for(const [i,item] of result.results.entries()){
      if(item.created)item.created.line+=offset;
      results[indices[i]]=item;
    }
    if(result.source===source)continue;
    updates[file]=result.source;
    if(result.structureBase!==undefined)before[file]=result.structureBase;
  }
  return {results,updates,before};
}
