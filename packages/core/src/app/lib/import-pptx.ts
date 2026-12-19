import { normalizePosixPath } from './compiled-slide';
import { DocumentImport, fitPage, textElement } from './import-document';
import { SLIDE_EMU_H, SLIDE_EMU_W } from './pptx/units';
import { unzipPresentation } from './zip-import';

type NodeLike = Element | Document | undefined;
type Transform = {left:number;top:number;sx:number;sy:number};
const find=(node:NodeLike,name:string)=>node?.getElementsByTagNameNS('*',name)[0];
const all=(node:NodeLike,name:string)=>Array.from(node?.getElementsByTagNameNS('*',name) ?? []);
const child=(node:NodeLike,name:string)=>Array.from(node?.children ?? []).find(el=>el.localName===name);
const attr=(node:Element|undefined,name:string)=>Array.from(node?.attributes ?? []).find(a=>a.localName===name)?.value;
const num=(node:Element|undefined,name:string,fallback=0)=>{
  const value=Number(attr(node,name));
  return Number.isFinite(value) ? value:fallback;
};
const textOf=(shape:Element)=>all(shape,'p').map(p=>Array.from(p.children).map(run=>run.localName==='br'?'\n':find(run,'t')?.textContent ?? '').join('')).join('\n');

function xmlReader(files:Record<string,Uint8Array>){
  const decoder=new TextDecoder();
  const cache=new Map<string,Document>();
  return (path?:string)=>{
    if(!path || !files[path])return;
    if(!cache.has(path)){
      const source=decoder.decode(files[path]);
      if(/<!DOCTYPE/i.test(source))throw new Error('Unsupported PowerPoint XML');
      const doc=new DOMParser().parseFromString(source,'application/xml');
      if(find(doc,'parsererror'))throw new Error('Invalid PowerPoint XML: '+path);
      cache.set(path,doc);
    }
    return cache.get(path);
  };
}

function relationships(read:ReturnType<typeof xmlReader>,path:string){
  const split=path.lastIndexOf('/')+1;
  const parent=path.slice(0,split);
  const rels=read(parent+'_rels/'+path.slice(split)+'.rels');
  const links=new Map<string,string>();
  for(const rel of all(rels,'Relationship')){
    const to=attr(rel,'Target');
    const id=attr(rel,'Id');
    if(!to || !id || attr(rel,'TargetMode')==='External')continue;
    const target=normalizePosixPath(to.startsWith('/')?to:parent+to);
    links.set(id,target);
    const type=attr(rel,'Type')?.split('/').pop();
    if(type)links.set(type,target);
  }
  return links;
}

function getColor(theme:NodeLike){
  const scheme=find(theme,'clrScheme');
  const palette=new Map<string,string>([['tx1','#111111'],['bg1','#ffffff']]);
  for(const node of Array.from(scheme?.children ?? [])){
    const rgb=attr(find(node,'srgbClr'),'val') ?? attr(find(node,'sysClr'),'lastClr');
    if(rgb){
      palette.set(node.localName,'#'+rgb);
      if(node.localName==='dk1')palette.set('tx1','#'+rgb);
      if(node.localName==='lt1')palette.set('bg1','#'+rgb);
    }
  }
  return (node:NodeLike)=>{
    const rgb=attr(find(node,'srgbClr'),'val');
    return rgb && /^[a-f0-9]{6}$/i.test(rgb)?'#'+rgb:palette.get(attr(find(node,'schemeClr'),'val') ?? '');
  };
}

function bounds(xfrm:Element|undefined, tr:Transform){
  const off=child(xfrm,'off');
  const ext=child(xfrm,'ext');
  const rotation=num(xfrm,'rot')/60000;
  return {left:tr.left+num(off,'x')*tr.sx,top:tr.top+num(off,'y')*tr.sy,width:num(ext,'cx')*tr.sx,height:num(ext,'cy')*tr.sy,
    transform:rotation?'rotate('+rotation+'deg)':undefined};
}

export async function importPptx(bytes:Uint8Array,name:string){
  const files=unzipPresentation(bytes);
  const read=xmlReader(files);
  const path='ppt/presentation.xml';
  const presentation=read(path);
  if(!presentation)throw new Error('Invalid PowerPoint file');
  const size=find(presentation,'sldSz');
  const width=num(size,'cx',SLIDE_EMU_W);
  const height=num(size,'cy',SLIDE_EMU_H);
  const {left,top,scale}=fitPage(width,height);
  const links=relationships(read,path);
  const deck=new DocumentImport();
  const ids=all(presentation,'sldId');
  if(ids.length>500)throw new Error('PowerPoint exceeds 500 slides');
  for(const id of ids){
    const rid=Array.from(id.attributes).find(a=>a.localName==='id' && a.namespaceURI)?.value;
    const path=links.get(rid ?? '');
    const slide=read(path);
    if(!path || !slide)throw new Error('Missing PowerPoint slide');
    const rels=relationships(read,path);
    const layoutPath=rels.get('slideLayout');
    const layout=read(layoutPath);
    const masterPath=layoutPath && relationships(read,layoutPath).get('slideMaster');
    const master=read(masterPath);
    const themePath=masterPath && relationships(read,masterPath).get('theme');
    const color=getColor(read(themePath || 'ppt/theme/theme1.xml'));
    const backgroundNode=find(slide,'bg') ?? find(layout,'bg') ?? find(master,'bg');
    const background=color(backgroundNode) ?? '#ffffff';
    const elements:string[]=[];
    const backgroundImage=rels.get(attr(find(backgroundNode,'blip'),'embed') ?? '');
    if(backgroundImage && files[backgroundImage])elements.push(deck.picture(backgroundImage,files[backgroundImage],{left,top,width:width*scale,height:height*scale}));
    const render=(tree:Element|undefined,tr:Transform)=>{
      for(const shape of Array.from(tree?.children ?? [])){
        if(!['sp','pic','cxnSp','grpSp','graphicFrame'].includes(shape.localName))continue;
        const ph=find(shape,'ph');
        const kind=attr(ph,'type');
        const template=ph && all(layout,'sp').find(s=>{
          const candidate=find(s,'ph');
          return candidate && (attr(ph,'idx') ? attr(ph,'idx')===attr(candidate,'idx') : kind===attr(candidate,'type'));
        });
        const xfrm=find(shape,'xfrm') ?? find(template,'xfrm');
        const box=bounds(xfrm,tr);
        if(shape.localName==='grpSp'){
          const inner=child(xfrm,'chExt');
          const origin=child(xfrm,'chOff');
          const sx=box.width/num(inner,'cx') || tr.sx;
          const sy=box.height/num(inner,'cy') || tr.sy;
          render(shape,{left:box.left-num(origin,'x')*sx,top:box.top-num(origin,'y')*sy,sx,sy});
          continue;
        }
        if(!xfrm){
          box.left=left+width*scale*0.05;
          box.top=top+height*scale*(kind==='title'?0.07:0.28);
          box.width=width*scale*0.9;
          box.height=height*scale*0.18;
        }
        if(shape.localName==='pic'){
          const path=rels.get(attr(find(shape,'blip'),'embed') ?? '');
          if(path && files[path] && /\.(png|jpe?g|gif|svg|bmp|webp)$/i.test(path))elements.push(deck.picture(path,files[path],box));
          continue;
        }
        const props=child(shape,'spPr');
        const text=textOf(shape);
        const title=kind==='title' || kind==='ctrTitle';
        const run=find(shape,'rPr') ?? find(shape,'defRPr') ?? find(template,'defRPr');
        const font=attr(find(run,'latin'),'typeface');
        const fontSize=num(run,'sz',title?3400:1800)*127*tr.sy;
        const align=attr(find(shape,'pPr'),'algn');
        const body=find(shape,'bodyPr');
        const fill=color(child(props,'solidFill'));
        const stroke=child(props,'ln');
        const line=color(child(stroke,'solidFill'));
        const geom=attr(find(props,'prstGeom'),'prst');
        if(!text && !fill && !line)continue;
        const padding=text?[num(body,'tIns',45720)*tr.sy,num(body,'rIns',91440)*tr.sx,num(body,'bIns',45720)*tr.sy,num(body,'lIns',91440)*tr.sx].map(v=>v+'px').join(' '):undefined;
        elements.push(textElement(text,{
          ...box,boxSizing:'border-box',display:'flex',flexDirection:'column',padding,
          justifyContent:attr(body,'anchor')==='ctr'?'center':attr(body,'anchor')==='b'?'flex-end':'flex-start',
          whiteSpace:attr(body,'wrap')==='none'?'pre':'pre-wrap',
          background:fill,borderRadius:geom==='ellipse'?'50%':geom==='roundRect'?'10%':undefined,
          border:line?Math.max(1,num(stroke,'w',12700)*tr.sx)+'px solid '+line:undefined,
          color:color(child(run,'solidFill')) ?? color(find(shape,'fontRef')) ?? '#111111',
          fontFamily:font && !font.startsWith('+')?font:'sans-serif',
          fontSize,lineHeight:1.15,fontWeight:attr(run,'b')==='1'?700:400,
          fontStyle:attr(run,'i')==='1'?'italic':undefined,
          textAlign:align==='ctr'?'center':align==='r'?'right':'left',
        }));
      }
    };
    render(find(slide,'spTree'),{left,top,sx:scale,sy:scale});
    const note=all(read(rels.get('notesSlide')),'sp').filter(sp=>attr(find(sp,'ph'),'type')==='body').map(textOf).join('\n');
    deck.pages.push({elements,note,background});
  }
  return deck.finish(name);
}
