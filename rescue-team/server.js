import express from 'express';
import {createServer} from 'node:http';
import {randomBytes,randomUUID} from 'node:crypto';
import {WebSocketServer,WebSocket} from 'ws';
import {existsSync} from 'node:fs';
import path from 'node:path';

const app=express();const server=createServer(app);const wss=new WebSocketServer({server,path:'/ws',maxPayload:100_000});
const rooms=new Map();const roles=new Set(['commander','chase','marshall','skye','rubble','rocky','zuma','everest','tracker']);
const icons=new Set(['house','fire','person','tree','water','rock','animal','vehicle']);
const commands=new Set(['gather','go','help','done']);
const roleTools={chase:['بلندگو','آژیر','قلاب','تور','توپ'],marshall:['نردبان','آب‌پاش','کپسول','کمک‌های اولیه'],skye:['پرواز','قلاب نجات','دوربین'],rubble:['بولدوزر','ابزار','حفاری'],rocky:['تعمیر','بازیافت','چراغ'],zuma:['قایق','حلقه نجات','غواصی'],everest:['برف‌روب','قلاب','سورتمه'],tracker:['شنوایی','مسیریاب','چراغ']};
const maxPeers=12;
const clean=(value,n=80)=>String(value??'').trim().slice(0,n);
function send(ws,msg){if(ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify(msg));}
function broadcast(room,msg,exclude){for(const p of room.players.values())if(p!==exclude)send(p,msg)}
function state(room){return {type:'state',players:[...room.players.values()].map(p=>({id:p.id,name:p.name,role:p.role,arrived:!!p.arrived})),mission:room.mission,alert:room.alert}}
function update(room){broadcast(room,state(room));}
function makeCode(){const abc='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';let result;do{result=Array.from(randomBytes(6),x=>abc[x%abc.length]).join('')}while(rooms.has(result));return result}
function reject(ws,message){send(ws,{type:'error',message})}
function validMission(m){return m&&typeof m==='object'&&typeof m.title==='string'&&m.title.trim().length>0&&m.title.length<=80&&Array.isArray(m.markers)&&m.markers.length<=30&&m.markers.every(x=>x&&icons.has(x.icon)&&Number.isFinite(x.x)&&x.x>=0&&x.x<=1&&Number.isFinite(x.y)&&x.y>=0&&x.y<=1)}
function leave(ws){let room=rooms.get(ws.room);if(!room)return;room.players.delete(ws.id);broadcast(room,{type:'peer-left',id:ws.id});if(!room.players.size)rooms.delete(ws.room);else{if(ws.role==='commander'){room.alert=false;room.mission=null;broadcast(room,{type:'notice',message:'فرمانده از اتاق خارج شد؛ یک نفر باید فرمانده شود.'})}update(room)}ws.room=null}
wss.on('connection',ws=>{ws.id=randomUUID();ws.alive=true;ws.isAlive=true;ws.on('pong',()=>ws.isAlive=true);let count=0,epoch=Date.now();
ws.on('message',raw=>{if(Date.now()-epoch>10000){epoch=Date.now();count=0}if(++count>200){ws.close(1008,'rate limit');return}let m;try{m=JSON.parse(raw.toString())}catch{return reject(ws,'پیام نامعتبر است.')}if(!m||typeof m.type!=='string')return;
 if(m.type==='create'){if(ws.room)return;const room={code:makeCode(),players:new Map(),mission:null,alert:false};rooms.set(room.code,room);ws.room=room.code;ws.name=clean(m.name,30)||'فرمانده';ws.role='commander';room.players.set(ws.id,ws);send(ws,{type:'joined',code:room.code,id:ws.id});update(room);return}
 if(m.type==='join'){if(ws.room)return;const code=clean(m.code,6).toUpperCase();const room=rooms.get(code);if(!room)return reject(ws,'اتاق پیدا نشد. کد را بررسی کن.');if(room.players.size>=maxPeers)return reject(ws,'اتاق پر است.');ws.name=clean(m.name,30)||'هم‌تیمی';ws.role=null;ws.room=code;room.players.set(ws.id,ws);send(ws,{type:'joined',code,id:ws.id});update(room);return}
 const room=rooms.get(ws.room);if(!room)return reject(ws,'ابتدا وارد اتاق شوید.');
 if(m.type==='role'){if(!roles.has(m.role))return reject(ws,'نقش معتبر نیست.');if(m.role==='commander'&&[...room.players.values()].some(p=>p.role==='commander'&&p!==ws))return reject(ws,'اتاق قبلاً فرمانده دارد.');if([...room.players.values()].some(p=>p.role===m.role&&p!==ws))return reject(ws,'این نقش را شخص دیگری انتخاب کرده است.');ws.role=m.role;ws.arrived=false;update(room);return}
 if(m.type==='mission'){if(ws.role!=='commander')return reject(ws,'فقط فرمانده می‌تواند مأموریت بسازد.');if(!validMission(m.mission))return reject(ws,'اطلاعات مأموریت معتبر نیست.');room.mission={title:clean(m.mission.title,80),description:clean(m.mission.description,300),markers:m.mission.markers.map(({icon,x,y})=>({icon,x,y})),id:randomUUID(),createdAt:Date.now()};room.alert=false;for(const p of room.players.values())p.arrived=false;update(room);broadcast(room,{type:'notice',message:'مأموریت تازه آماده شد!'}) ;return}
 if(m.type==='alarm'){if(ws.role!=='commander')return reject(ws,'فقط فرمانده آژیر را فعال می‌کند.');if(!room.mission)return reject(ws,'اول یک مأموریت بساز.');room.alert=true;update(room);broadcast(room,{type:'alarm',mission:room.mission});return}
 if(m.type==='arrive'){if(!ws.role||ws.role==='commander'||!room.mission||!room.alert)return reject(ws,'ابتدا یک نقش انتخاب کن و منتظر فراخوان بمان.');ws.arrived=true;update(room);broadcast(room,{type:'notice',message:`${ws.name} به محل رسید.`});return}
 if(m.type==='command'){if(ws.role!=='commander'||!commands.has(m.command))return;broadcast(room,{type:'command',command:m.command,from:ws.name});return}
 if(m.type==='tool'){if(!room.alert||!room.mission||!ws.arrived)return reject(ws,'ابتدا به محل مأموریت برس.');if(!roleTools[ws.role]?.includes(m.tool))return reject(ws,'این ابزار متعلق به نقش شما نیست.');broadcast(room,{type:'tool',role:ws.role,tool:m.tool,from:ws.name},ws);return}
 if(m.type==='signal'){const peer=room.players.get(clean(m.to,80));if(peer&&peer!==ws&&m.data&&typeof m.data==='object')send(peer,{type:'signal',from:ws.id,data:m.data});return}
 if(m.type==='leave')leave(ws);
});ws.on('close',()=>leave(ws));ws.on('error',()=>{});
});
const heartbeat=setInterval(()=>{for(const ws of wss.clients){if(!ws.isAlive){ws.terminate();continue}ws.isAlive=false;ws.ping()}},30000);heartbeat.unref();
app.get('/api/health',(_req,res)=>res.json({ok:true}));const dist=path.resolve('dist');if(existsSync(dist)){app.use(express.static(dist));app.get('/{*path}',(_req,res)=>res.sendFile(path.join(dist,'index.html')))}
const port=Number(process.env.PORT||4101);server.listen(port,'0.0.0.0',()=>console.log(`Rescue base listening on ${port}`));
