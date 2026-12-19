import type { BatchEdit } from '../packages/core/src/editing/batch-edit';
import { compileImport } from '../packages/core/src/editing/compile-import';
import { editModules } from '../packages/core/src/editing/module-edits';
import { addPageInSource, duplicatePageInSource } from '../packages/core/src/editing/page-ops';
import { recoverImport } from '../packages/core/src/editing/recover-import';
import { applyRevertAsset } from '../packages/core/src/editing/revert-asset';
import {
  PAGE_ALIGNED_EXPORTS, pageLayoutOfSource, removePageAlignedElementInSource,
  removePageFromDefaultExportInSource, reorderDefaultExportPagesInSource, reorderPageAlignedArrayInSource,
} from '../packages/core/src/editing/slide-ops';
import type { SlideDeck } from './types.js';

export function visibleDeck({ sources: _sources, ...deck }: SlideDeck) {
  return deck;
}

export function updateSources(deck: SlideDeck, changes: Record<string, string>) {
  const bundle = deck.bundle;
  if (!bundle) throw new Error('Missing presentation bundle');
  const entry = bundle.entry.replace(/^\.\//,'');
  deck.sources ??= {};
  for (const [file, source] of Object.entries(changes)) {
    if (!/\.[jt]sx?$/i.test(file)) continue;
    if (typeof source!=='string' || !Object.hasOwn(bundle.modules,'./'+file)) throw new Error('Invalid source file');
    const code=compileImport(file, entry, source);
    bundle.modules['./'+file]=code;
    deck.sources[file]=source;
  }
  if (!Object.hasOwn(deck.sources,entry)) throw new Error('Missing presentation entry');
}

export function recoverSources(deck:SlideDeck){
  if(deck.renderMode!=='compiled' || !deck.bundle || deck.sources)return;
  const sources:Record<string,string>={};
  let changed=false;
  for(const [file,code] of Object.entries(deck.bundle.modules)){
    if(!/\.[jt]sx?$/i.test(file))continue;
    const source=recoverImport(code);
    if(code!==source)changed=true;
    sources[file.replace(/^\.\//,'')]=source;
  }
  if(!changed)return;
  const copy={...deck,bundle:{...deck.bundle,modules:{...deck.bundle.modules}}};
  try{
    updateSources(copy,sources);
    deck.bundle=copy.bundle;
    deck.sources=copy.sources;
  }catch{
    // Unsupported legacy modules can still be presented as originally uploaded.
  }
}

export function entrySource(deck: SlideDeck) {
  const entry=deck.bundle?.entry.replace(/^\.\//,'') ?? '';
  const source=deck.sources?.[entry];
  if (source===undefined) throw new Error('This presentation was imported without source files. Import the original ZIP again to edit it.');
  return {entry,source};
}

export type PageChange = {op:'reorder';order:number[]} | {op:'add'|'duplicate'|'delete';index:number};

export function changeCompiledPages(deck: SlideDeck, action: PageChange) {
  const {entry,source}=entrySource(deck);
  const count=deck.pageCount ?? 0;
  const notes=Array.from({length:count},(_,i)=>deck.notes?.[i]);
  let updated: string|null;
  if(action.op==='reorder'){
    const {order}=action;
    if(!Array.isArray(order) || order.length!==count)throw new Error('Invalid page order');
    updated=reorderDefaultExportPagesInSource(source,order);
    for(const field of PAGE_ALIGNED_EXPORTS)if(updated)updated=reorderPageAlignedArrayInSource(updated,field,order);
    deck.notes=order.map(i=>notes[i]);
  }else{
    const {index,op}=action;
    if(!Number.isInteger(index) || index<0 || index>=count || (op==='delete' && count===1))throw new Error('Invalid page index');
    if(op==='delete'){
      updated=removePageFromDefaultExportInSource(source,index);
      for(const field of PAGE_ALIGNED_EXPORTS)if(updated)updated=removePageAlignedElementInSource(updated,field,index);
      notes.splice(index,1);
    }else{
      updated=op==='add'?addPageInSource(source,index):duplicatePageInSource(source,index);
      notes.splice(index+1,0,op==='duplicate'?notes[index]:undefined);
    }
    deck.notes=notes;
    deck.pageCount=notes.length;
  }
  if(!updated)throw new Error('Could not update the page list in this presentation');
  updateSources(deck,{[entry]:updated});
  return pageLayoutOfSource(updated);
}

export function planCompiledEdits(deck: SlideDeck, edits:BatchEdit[], revert?:string){
  const {entry,source}=entrySource(deck);
  if(revert!==undefined){
    const result=applyRevertAsset(source,revert);
    if(!result.ok)throw new Error(result.error);
    return {results:[{ok:true}],updates:result.source===source?{}:{[entry]:result.source},before:{}};
  }
  if(!Array.isArray(edits))throw new Error('Invalid edits');
  return editModules(deck.sources ?? {},entry,edits);
}
