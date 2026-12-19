import { getDocument, GlobalWorkerOptions, OPS, Util } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { DocumentImport, fitPage, textElement } from './import-document';

GlobalWorkerOptions.workerSrc=workerUrl;

const drawText=new Set<number>([OPS.showText,OPS.showSpacedText,OPS.nextLineShowText,OPS.nextLineSetSpacingShowText]);

export async function importPdf(bytes:Uint8Array,name:string){
  const loading=getDocument({data:bytes, useSystemFonts:true});
  const deck=new DocumentImport();
  const canvas=document.createElement('canvas');
  const ctx=canvas.getContext('2d');
  if(!ctx)throw new Error('Canvas unavailable');
  try{
    const pdf=await loading.promise;
    if(pdf.numPages>500)throw new Error('PDF exceeds 500 pages');
    for(let n=1;n<=pdf.numPages;n++){
      const page=await pdf.getPage(n);
      const original=page.getViewport({scale:1});
      const {left,top,scale}=fitPage(original.width,original.height);
      const viewport=page.getViewport({scale});
      canvas.width=Math.ceil(viewport.width);
      canvas.height=Math.ceil(viewport.height);
      const [content,ops]=await Promise.all([page.getTextContent(),page.getOperatorList()]);
      const items=content.items.filter(item=>'str' in item && item.str.trim() && item.height>0);
      const colors:string[]=[];
      // Keep artwork under the editable text. Suppressing only the paint operators
      // preserves the rest of the PDF graphics state and leaves scans intact.
      await page.render({canvas,viewport,operationsFilter:i=>{
        if(!items.length || !drawText.has(ops.fnArray[i]))return true;
        const glyphs=ops.argsArray[i]?.[0];
        if(Array.isArray(glyphs)){
          for(const glyph of glyphs)if(glyph?.unicode?.trim())colors.push(String(ctx.fillStyle));
        }
        return false;
      }}).promise;
      const image=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/png'));
      if(!image)throw new Error('Unable to render PDF page '+n);
      const elements=[deck.picture('page-'+n+'.png',new Uint8Array(await image.arrayBuffer()),{left,top,width:viewport.width,height:viewport.height})];
      let colorIndex=0;
      for(const item of items){
        if(!('str' in item))continue;
        const [a,b,c,d,x,y]=Util.transform(viewport.transform,item.transform);
        const fontSize=Math.hypot(c,d);
        if(!fontSize)continue;
        const style=content.styles[item.fontName];
        const fontFamily=style?.fontFamily || 'sans-serif';
        const angle=Math.atan2(b,a);
        const ascent=(style?.ascent ?? 0.85)*fontSize;
        ctx.font=fontSize+'px '+fontFamily;
        const width=ctx.measureText(item.str).width;
        const stretch=width>0 ? item.width*scale/width : 1;
        elements.push(textElement(item.str,{
          left:left+x+Math.sin(angle)*ascent,top:top+y-Math.cos(angle)*ascent,
          color:colors[colorIndex] ?? '#111111',fontFamily,fontSize,lineHeight:1,
          transformOrigin:'top left',transform:'rotate('+angle+'rad) scaleX('+stretch+')',
          whiteSpace:'pre',direction:item.dir==='rtl'?'rtl':'ltr',
        }));
        colorIndex+=Array.from(item.str.replace(/\s/g,'')).length;
      }
      deck.pages.push({elements});
      page.cleanup();
    }
    return await deck.finish(name);
  }finally{
    canvas.width=canvas.height=0;
    await loading.destroy();
  }
}
