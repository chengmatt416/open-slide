import { LiveRoom, newRoom, planNotes, type RoomData, type LivePosition, type LiveMode } from '../packages/core/src/app/lib/live-room';
import { getUserFromRequest } from './auth.js';
import { canUserEditSlide, getSlide } from './storage.js';
import type { Env } from './types.js';

export async function liveRequest(request: Request, env: Env, url: URL): Promise<Response> {
  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin) return new Response(null, {status:403});
  const sessions = env.LIVE_SESSIONS;
  if (!sessions) return new Response('Live sessions unavailable', {status:503});
  const match = url.pathname.match(/^\/api\/live\/([a-f\d-]{36})$/);
  if (match && request.method==='GET' && request.headers.get('Upgrade')?.toLowerCase()==='websocket') {
    return sessions.getByName(match[1]).fetch(request);
  }
  if (url.pathname !== '/api/live' || request.method !== 'POST') return new Response(null, {status:404});
  const user = await getUserFromRequest(request,env);
  if (!user) return new Response(null,{status:401});
  const raw = await request.text();
  if (raw.length > 1200000) return new Response(null,{status:413});
  const body = (() => { try { return JSON.parse(raw) as {slideId:string; title:string; mode:LiveMode; position:LivePosition; plan?:unknown; script?:unknown}; } catch { return null; } })();
  if (!body || typeof body.slideId!=='string' || !/^[a-z\d_-]+$/i.test(body.slideId)) return new Response(null,{status:400});
  // A room only relays what the host's browser sends, so a signed-in user may broadcast any deck
  // they can present; only decks stored under another user's space are refused.
  if (await getSlide(env, body.slideId) && !(await canUserEditSlide(env, body.slideId, user)).allowed) return new Response(null,{status:403});
  const data = newRoom(body.title,body.mode,body.position,body.plan,body.script);
  if (!data) return new Response(null,{status:400});
  const id = crypto.randomUUID();
  const res = await sessions.getByName(id).fetch('https://session/start',{method:'POST',body:JSON.stringify({room:data,notes:planNotes(data,body.plan)})});
  if(!res.ok)return res;
  return Response.json({id,key:data.host},{headers:{'Cache-Control':'no-store'}});
}

export class LiveSession {
  private room?: LiveRoom;
  constructor(private ctx: DurableObjectState) {
    const sql = ctx.storage.sql;
    sql.exec('CREATE TABLE IF NOT EXISTS session (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    const raw = this.read('room');
    if (raw) this.restore(JSON.parse(raw));
  }

  private read(key:string) {
    return this.ctx.storage.sql.exec<{value:string}>('SELECT value FROM session WHERE key=?',key).toArray()[0]?.value;
  }

  private write(key:string,value:string) {
    this.ctx.storage.sql.exec('INSERT OR REPLACE INTO session VALUES(?,?)',key,value);
  }

  private restore(data:RoomData){
    this.room = new LiveRoom(data,{
      save: next=>{
        if(next) this.write('room',JSON.stringify(next));
        else {
          this.ctx.storage.sql.exec('DELETE FROM session');
          this.room=undefined;
        }
      },
      readNote:(key,page)=>this.read(key+':'+page) ?? '',
      writeNote:(key,page,text)=>this.write(key+':'+page,text),
    });
    for(const ws of this.ctx.getWebSockets()){
      const identity = ws.deserializeAttachment();
      if(identity)this.room.peers.set(ws,identity);
    }
  }

  async fetch(request:Request) {
    if(request.method==='POST'){
      const {room:data,notes} = await request.json<{room:RoomData; notes:Array<{key:string; page:number; text:string}>}>();
      this.write('room',JSON.stringify(data));
      for(const note of notes) this.write(note.key+':'+note.page,note.text);
      this.restore(data);
      await this.ctx.storage.setAlarm(data.expires);
      return new Response(null,{status:204});
    }
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    if(!this.room)server.close(4000);
    return new Response(null,{status:101,webSocket:client});
  }

  webSocketMessage(ws:WebSocket,message:string | ArrayBuffer){
    const room=this.room;
    if(!room)return ws.close(4000);
    room.receive(ws,message);
    if(typeof message==='string')ws.serializeAttachment(room.peers.get(ws) ?? null);
  }

  webSocketClose(ws:WebSocket){
    this.room?.disconnect(ws);
    ws.close();
  }

  webSocketError(ws:WebSocket){
    this.room?.disconnect(ws);
  }

  async alarm(){
    this.room?.end();
    await this.ctx.storage.deleteAll();
  }
}
