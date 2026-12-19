import * as t from '@babel/types';
import { parseSource, walkAll } from './babel-walk.ts';
import { applySplices, type Splice } from './edit-ops.ts';

// Older archives kept only Sucrase's automatic-runtime output. Rebuild
// literal host elements without evaluating the module or changing components.
export function recoverImport(code:string){
  const ast=parseSource(code);
  if(!ast || !code.includes('react/jsx-runtime'))return code;
  const splices:Splice[]=[];
  walkAll(ast,node=>{
    if(t.isAssignmentExpression(node) && t.isMemberExpression(node.left) &&
      t.isIdentifier(node.left.object,{name:'exports'}) && t.isIdentifier(node.left.property,{name:'default'}) &&
      t.isArrayExpression(node.right)){
      splices.push({from:node.start ?? 0,to:node.right.start ?? 0,text:'export default '});
      return;
    }
    if(!t.isCallExpression(node) || node.start==null || node.end==null || node.arguments.length!==3)return;
    const callee=code.slice(node.callee.start ?? 0,node.callee.end ?? 0);
    if(!/^_jsxruntime\d*\.jsxs?\.call$/.test(callee))return;
    const [,tag,props]=node.arguments;
    if(!t.isStringLiteral(tag) || !/^[a-z][\w-]*$/.test(tag.value) || !t.isObjectExpression(props))return;
    const edits:Splice[]=[];
    let from=node.start;
    let prefix='<'+tag.value;
    let children=false;
    for(const prop of props.properties){
      if(children || !t.isObjectProperty(prop) || prop.computed || prop.value.start==null || prop.value.end==null)return;
      const name=t.isIdentifier(prop.key)?prop.key.name:t.isStringLiteral(prop.key)?prop.key.value:'';
      if(!/^[\w-]+$/.test(name))return;
      children=name==='children';
      edits.push({from,to:prop.value.start,text:prefix+(children?'>{':' '+name+'={')});
      from=prop.value.end;
      prefix='}';
    }
    edits.push({from,to:node.end,text:prefix+(children?'</'+tag.value+'>':' />')});
    splices.push(...edits);
  });
  const result=applySplices(code,splices);
  return result.ok ? result.source:code;
}
