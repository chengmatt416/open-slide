import { defaultDesign } from './design';
import { CANVAS_HEIGHT, CANVAS_WIDTH } from './sdk';
import { type ImportedAssetFile, inferMimeType, type ParsedZipDeck, slugifySlideId } from './zip-import';

type Style=Record<string,string|number|undefined>;
export type ImportedPage={ elements:string[]; background?:string; note?:string };

export function fitPage(width:number,height:number){
  if(!Number.isFinite(width+height) || width<=0 || height<=0)throw new Error('Invalid page size');
  const scale=Math.min(CANVAS_WIDTH/width,CANVAS_HEIGHT/height);
  return {scale, left:(CANVAS_WIDTH-width*scale)/2,top:(CANVAS_HEIGHT-height*scale)/2};
}

export function textElement(value:string,style:Style){
  return '<div style={'+JSON.stringify({position:'absolute',whiteSpace:'pre-wrap',...style})+'}>{'+JSON.stringify(value)+'}</div>';
}

export class DocumentImport {
  private assets=new Map<string,ImportedAssetFile>();
  readonly pages:ImportedPage[]=[];

  picture(name:string,bytes:Uint8Array,style:Style){
    const ext = name.split('.').pop()?.toLowerCase();
    let asset = this.assets.get(name);
    if(!asset){
      const relPath='image-'+(this.assets.size+1)+'.'+ext;
      asset={relPath,bytes,mime:inferMimeType(relPath)};
      this.assets.set(name,asset);
    }
    const identifier=asset.relPath.split('.')[0].replace('-','');
    return '<img alt="" src={'+identifier+'} style={'+JSON.stringify({position:'absolute',...style})+'} />';
  }

  async finish(name:string):Promise<ParsedZipDeck>{
    if(!this.pages.length)throw new Error('No pages found');
    const title=name.replace(/\.(pptx|pdf)$/i,'');
    const suggestedId=slugifySlideId(title);
    const createdAt=new Date().toISOString();
    const design={...defaultDesign,palette:{...defaultDesign.palette,bg:'#ffffff',text:'#111111'}};
    const notes=this.pages.map(p=>p.note ?? '');
    const assets=[...this.assets.values()];
    const urls:Record<string,string>={};
    const names=this.pages.map((_,i)=>'Slide'+(i+1));
    const source=[
      ...assets.map((asset,i)=>{
        const path='./assets/'+asset.relPath;
        urls[path]=asset.relPath;
        return 'import image'+(i+1)+' from '+JSON.stringify(path)+';';
      }),
      'export const meta = '+JSON.stringify({title,createdAt})+';',
      'export const design = '+JSON.stringify(design)+';',
      'export const notes = '+JSON.stringify(notes)+';',
      ...this.pages.map((page,i)=>[
        'const '+names[i]+' = () => (',
        '  <div style={{position:"relative",width:"100%",height:"100%",overflow:"hidden",background:'+JSON.stringify(page.background ?? '#ffffff')+'}}>',
        ...page.elements.map(el=>'    '+el),
        '  </div>',
        ');',
      ].join('\n')),
      'export default ['+names.join(', ')+'];',
    ].join('\n');
    const { transform }=await import('sucrase');
    const compiled=transform(source,{transforms:['typescript','jsx','imports'],jsxRuntime:'automatic',production:true});
    return {title,suggestedId,pageCount:this.pages.length,createdAt,design,notes,
      assets,missingAssets:[],rawFiles:{'index.tsx':source},
      bundle:{entry:'./index.tsx',modules:{'./index.tsx':compiled.code},assets:urls}};
  }
}
