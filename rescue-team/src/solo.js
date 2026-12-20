// A deliberately single-device practice session; it does not create a network room.
export function createSoloSession(name, receive) {
  let mission=null, alert=false;
  const player={id:'solo',name:String(name||'فرمانده').trim().slice(0,30),role:'commander',arrived:false};
  const emit=message=>queueMicrotask(()=>receive(message));
  const state=()=>emit({type:'state',players:[{...player}],mission,alert});
  return {readyState:1,send(raw){const m=JSON.parse(raw);
    if(m.type==='create'){emit({type:'joined',id:player.id,code:'تمرینی'});state()}
    else if(m.type==='mission'){mission={...m.mission,id:String(Date.now()),createdAt:Date.now()};alert=false;state();emit({type:'notice',message:'مأموریت تمرینی ذخیره شد.'})}
    else if(m.type==='alarm'){if(!mission){emit({type:'error',message:'اول یک مأموریت بساز.'});return}alert=true;state();emit({type:'alarm',mission})}
    else if(m.type==='role'){player.role=m.role;player.arrived=false;state()}
    else if(m.type==='arrive'){if(!mission||!alert||!player.role||player.role==='commander'){emit({type:'error',message:'ابتدا نقش انتخاب کن و منتظر فراخوان بمان.'});return}player.arrived=true;state()}
    else if(m.type==='leave')this.close();
  },close(){this.readyState=3}};
}
