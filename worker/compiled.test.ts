import { describe, expect, it } from 'vitest';
import { moduleOffset } from '../packages/core/src/editing/module-edits';
import { createDirectMcpToken } from './auth.js';
import worker from './index.js';
import type { Env } from './types.js';

const env:Env={};
async function api(user:string, path:string, body?:object,method=body?'POST':'GET'){
  const token=await createDirectMcpToken(env,user+'@example.org');
  return worker.fetch(new Request('https://slides.example.org'+path,{
    method,
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+token.token},
    body:JSON.stringify(body),
  }),env,{} as ExecutionContext);
}
const source=`import {Badge} from './helper';
export const notes=['Private speaker notes', 'Last note'];
const First=()=> <div><h1>Before</h1><Badge/></div>;
const Last=()=> <div>Last</div>;
export default [First,Last];`;
const helper='export const Badge=()=> <span>Beta</span>;';
const first={line:3,column:source.split('\n')[2].indexOf('<h1>')};
const badge={line:1+moduleOffset('helper.tsx'),column:helper.indexOf('<span>')};
async function setup(id:string){
  const res=await api('editor','/api/slides/import',{
    id,pageCount:2,notes:['Private speaker notes','Last note'],
    bundle:{entry:'./index.tsx',modules:{'./index.tsx':'before','./helper.tsx':'helper'}},
    rawFiles:{'index.tsx':source,'helper.tsx':helper},
  });
  expect(res.status).toBe(200);
}

describe('editable imports',()=>{
  it('persists edits in entry and helper files, rejects stale targets and hides raw sources and notes from shares',async()=>{
    const slideId='edit-zip';
    await setup(slideId);
    const edits=[
      {...first,ops:[{kind:'set-text',prevText:'Before',value:'After'}]},
      {...badge,ops:[{kind:'set-text',value:'Ready'},{kind:'set-style',key:'color',value:'red'}]},
    ];
    expect((await api('visitor','/__edit/batch',{slideId,edits})).status).toBe(403);
    const preview=await api('editor','/__edit/batch',{slideId,edits,dryRun:true});
    expect(await preview.json()).toMatchObject({changed:false,results:[{ok:true},{ok:true}]});
    const aborted=await api('editor','/__edit/batch',{slideId,edits:[...edits,{line:999,ops:[{kind:'set-style',key:'color',value:'red'}]}],atomic:true});
    expect(await aborted.json()).toMatchObject({aborted:true,changed:false});
    const saved=await api('editor','/__edit/batch',{slideId,edits,atomic:true});
    expect(await saved.json()).toMatchObject({changed:true,results:[{ok:true},{ok:true}]});
    const deck=await (await api('editor','/api/slides/'+slideId)).json() as any;
    expect(deck.sources).toBeUndefined();
    expect(deck.bundle.modules['./index.tsx']).toContain('After');
    expect(deck.bundle.modules['./helper.tsx']).toContain('Ready');
    expect(deck.bundle.modules['./helper.tsx']).toContain('red');
    expect(deck.bundle.modules['./helper.tsx']).toContain(badge.line+':'+badge.column);
    const {token}=await (await api('editor','/__slides/'+slideId+'/share',{})).json() as {token:string};
    const shared=await (await api('visitor','/api/share/'+token)).text();
    expect(shared).toContain('Ready');
    expect(shared).not.toContain('Private speaker notes');
    expect(shared).not.toContain('sources');
  });
  it('recompiles page operations and aligns personal deck notes',async()=>{
    const id='edit-pdf';
    await setup(id);
    const action=async(op:string,body={},method='POST')=> {
      const result=await api('editor','/__slides/'+id+'/'+op,body,method);
      expect(result.status).toBe(200);
      return (await result.json() as any).slide;
    };
    const reordered=await action('reorder',{order:[1,0]},'PUT');
    expect(reordered.notes).toEqual(['Last note','Private speaker notes']);
    const duplicate=await action('pages/0/duplicate');
    expect(duplicate.pageCount).toBe(3);
    expect(duplicate.notes[1]).toEqual('Last note');
    const blank=await action('pages/1/add');
    expect(blank.pageCount).toBe(4);
    expect(blank.notes[2]).toBeNull();
    const removed=await action('pages/2',{},'DELETE');
    expect(removed.pageCount).toBe(3);
    expect(removed.bundle.modules['./index.tsx']).not.toEqual(reordered.bundle.modules['./index.tsx']);
  });
  it('can edit a legacy Sucrase archive without uploading it again',async()=>{
    const id='legacy-sucrase';
    const oldCode=`"use strict";var _jsxruntime = require("react/jsx-runtime");Object.defineProperty(exports, "__esModule", {value: true});
      const A=()=> _jsxruntime.jsx.call(void 0, 'div', { style: {color:"blue"}, children: _jsxruntime.jsx.call(void 0, 'h1', { children: "Legacy"})});exports. default = [A];`;
    const imported=await api('editor','/api/slides/import',{id,pageCount:1,bundle:{entry:'./index.tsx',modules:{'./index.tsx':oldCode}}});
    expect(imported.status).toBe(200);
    const deck=await (await api('editor','/api/slides/'+id)).json() as any;
    const code=deck.bundle.modules['./index.tsx'];
    const loc=Array.from(code.matchAll(/data-slide-loc["']:\s*["'](\d+):(\d+)/g)) as RegExpMatchArray[];
    expect(loc).toHaveLength(2);
    const response=await api('editor','/__edit',{slideId:id,line:Number(loc[1][1]),column:Number(loc[1][2]),ops:[{kind:'set-text',value:'Revised'}]});
    expect(response.status).toBe(200);
    expect((await (await api('editor','/api/slides/'+id)).text())).toContain('Revised');
  });
  it('lets a signed-in user broadcast a bundled deck but not one stored under another account', async () => {
    await setup('live-owned');
    const requests: Request[] = [];
    const envLive: Env = {
      LIVE_SESSIONS: {
        getByName: () => ({
          fetch: async (url: string, init: RequestInit) => {
            requests.push(new Request(url, init));
            return new Response(null, { status: 204 });
          },
        }),
      } as unknown as DurableObjectNamespace,
    };
    const start = async (email: string, slideId: string) => {
      const token = await createDirectMcpToken(envLive, `${email}@example.org`);
      return worker.fetch(
        new Request('https://slides.example.org/api/live', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token.token}` },
          body: JSON.stringify({
            slideId,
            title: 'Demo',
            mode: 'both',
            position: { index: 0, pageCount: 2, stepIndex: 0, stepCount: 0, blackout: null },
          }),
        }),
        envLive,
        {} as ExecutionContext,
      );
    };
    expect((await start('guest', 'bundled-demo-deck')).status).toBe(200);
    expect((await start('guest', 'live-owned')).status).toBe(403);
    expect((await start('editor', 'live-owned')).status).toBe(200);
    expect(requests).toHaveLength(2);
  });
  it('stores page speakers per deck, normalizes them and only lets the owner change them', async () => {
    const slideId = 'speakers-deck';
    await setup(slideId);
    const payload = {
      slideId,
      speakers: [{ id: 'ada', name: ' Ada ' }, { id: 'ghost', name: 'Ada' }],
      pages: { '0': [{ speaker: 'ada', priority: 500, notes: 'Welcome' }, { speaker: 'nobody' }] },
    };
    expect((await api('guest', '/__speakers', payload, 'PUT')).status).toBe(403);
    const saved = await api('editor', '/__speakers', payload, 'PUT');
    expect(saved.status).toBe(200);
    const expected = {
      speakers: [{ id: 'ada', name: 'Ada' }],
      pages: { '0': [{ speaker: 'ada', priority: 99, notes: 'Welcome' }] },
    };
    expect(await saved.json()).toEqual(expected);
    const read = await api('guest', `/__speakers?slideId=${slideId}`);
    expect(await read.json()).toEqual(expected);
    expect((await api('editor', '/__speakers', { slideId, speakers: [] }, 'PUT')).status).toBe(200);
    expect(await (await api('editor', `/__speakers?slideId=${slideId}`)).json()).toEqual({
      speakers: [],
      pages: {},
    });
  });
  it('only allows an authenticated owner to create a real-time room',async()=>{
    const slideId='live-permission';
    await setup(slideId);
    const requests:Request[]=[];
    const envLive:Env={LIVE_SESSIONS:{getByName:()=>({fetch:async (url:string,init:RequestInit)=>{
      requests.push(new Request(url,init));
      return new Response(null,{status:204});
    }})} as unknown as DurableObjectNamespace};
    const connect=async(email?:string)=>{
      const token=email && await createDirectMcpToken(envLive,email+'@example.org');
      return worker.fetch(new Request('https://slides.example.org/api/live',{method:'POST',headers:token?{Authorization:'Bearer '+token.token}:{},body:JSON.stringify({
        slideId,title:'Demo',mode:'both',position:{index:0,pageCount:2,stepIndex:0,stepCount:0,blackout:null},
      })}),envLive,{} as ExecutionContext);
    };
    expect((await connect()).status).toBe(401);
    expect((await connect('visitor')).status).toBe(403);
    const owner=await connect('editor');
    expect(owner.status).toBe(200);
    expect(requests).toHaveLength(1);
  });
});
