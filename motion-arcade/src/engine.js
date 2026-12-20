// Small independent arcade simulations. All positions are normalized to the camera frame.
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const visible=p=>p && p.visible;
const mid=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2,visible:visible(a)&&visible(b)});

export class ArcadeGame {
  constructor(id,random=Math.random){this.id=id;this.random=random;this.score=0;this.misses=0;this.elapsed=0;this.objects=[];this.next=0;this.baseline=null;this.jumpUntil=0;this.duck=false;this.previousHands=null;this.move=0;this.bird={x:.5,y:.55,vy:0};this.lane=1;this.flash='';this.flashUntil=0;this.lastShot=-2;this.ropeCycle=-1;this.car=.5;this.tracking=false;this.goalkeeperX=.5;this.dive=0;this.pose=null;}
  say(text){this.flash=text;this.flashUntil=this.elapsed+1.1}
  addScore(n=10){this.score+=n;this.say('آفرین! +'+n)}
  miss(text='از دست رفت!'){this.misses++;this.say(text)}
  update(dt,pose){
    dt=clamp(dt,0,.05);
    const l=pose?.left, r=pose?.right, shoulder=pose?.shoulder, hip=pose?.hip;
    this.pose=pose;this.tracking=visible(shoulder)&&visible(hip);
    if(!this.tracking) return;
    this.elapsed+=dt;
    if(this.tracking){
      const y=hip.y;
      if(this.baseline===null)this.baseline=y;
      if(y<this.baseline-.055)this.jumpUntil=this.elapsed+.4;
      this.duck=y>this.baseline+.075;
      if(!this.duck && y>this.baseline-.025)this.baseline=this.baseline*.995+y*.005;
    }
    const hands=[l,r].filter(visible);
    const movingHand=this.id==='tennis'?r:hands[0];
    if(visible(movingHand)&&this.previousHands)this.move=distance(movingHand,this.previousHands)/Math.max(dt,.016);else this.move=0;
    this.previousHands=visible(movingHand)?{...movingHand}:null;
    const jumped=this.elapsed<this.jumpUntil;
    const randomX=()=>.18+this.random()*.64;
    const spawn=(o,delay)=>{this.objects.push(o);this.next=this.elapsed+delay};
    if(this.id==='jump'){
      const cycle=Math.floor(this.elapsed/2.5), phase=(this.elapsed%2.5)/2.5;
      if(phase>.79&&this.ropeCycle!==cycle){this.ropeCycle=cycle;if(jumped)this.addScore();else this.miss('طناب به پا خورد!');}
      return;
    }
    if(this.id==='fly'){
      if(hands.length===2 && this.move>.45)this.bird.vy=-.48;
      this.bird.vy=clamp(this.bird.vy+dt*.42,-.5,.32);this.bird.y=clamp(this.bird.y+this.bird.vy*dt,.12,.85);
      if(this.tracking)this.bird.x=clamp(hip.x,.1,.85);
      if(this.elapsed>this.next)spawn({x:1.05,y:.16+this.random()*.63,type:'star'},1.3);
      for(const o of this.objects){o.x-=dt*.28;if(distance(o,this.bird)<.09){o.dead=true;this.addScore();}}
      this.objects=this.objects.filter(o=>!o.dead&&o.x>-.1);return;
    }
    if(this.id==='race'||this.id==='runner'){
      if(this.id==='race'&&visible(l)&&visible(r))this.car=clamp(this.car+(l.y-r.y)*dt*.9,.14,.86);
      if(this.id==='runner'&&this.tracking)this.lane=hip.x<.4?0:hip.x>.6?2:1;
      if(this.elapsed>this.next){const types=this.id==='race'?['car','coin']:['low','high','coin'];spawn({lane:Math.floor(this.random()*3),z:0,type:types[Math.floor(this.random()*types.length)],checked:false},1.15)}
      for(const o of this.objects){o.z+=dt*.33;if(o.z>.86&&!o.checked){o.checked=true;const x=.22+o.lane*.28;const same=this.id==='race'?Math.abs(this.car-x)<.14:this.lane===o.lane;if(same){if(o.type==='coin')this.addScore();else if(this.id==='runner'&&((o.type==='low'&&jumped)||(o.type==='high'&&this.duck)))this.addScore();else this.miss('برخورد!');}}}
      this.objects=this.objects.filter(o=>o.z<1.1);return;
    }
    if(this.id==='shoot'){
      if(this.elapsed>this.next&&!this.objects.length)spawn({x:randomX(),y:.18+this.random()*.45,type:'target',ttl:4,hold:0},1);
      for(const o of this.objects){o.ttl-=dt;const aim=hands.length===2&&distance(l,r)<.16?mid(l,r):null;if(aim&&distance(aim,o)<.12){o.hold+=dt;if(o.hold>.65){o.dead=true;this.addScore();}}else o.hold=0;if(o.ttl<=0){o.dead=true;this.miss();}}
      this.objects=this.objects.filter(o=>!o.dead);return;
    }
    if(this.id==='football'){
      // Follow the player's position, not the position of an individual hand.
      const bodyX=clamp((hip.x-.15)/.70,.13,.87);
      this.goalkeeperX+=(bodyX-this.goalkeeperX)*Math.min(1,dt*10);
      // Leaning the upper body in either direction performs a dive.
      const lean=shoulder.x-hip.x;
      this.dive=lean>.055?1:lean<-.055?-1:0;
      if(this.elapsed>this.next)spawn({x:.5,y:.23,tx:.16+this.random()*.68,t:0,type:'ball'},2.5);
      for(const o of this.objects){
        o.t+=dt/1.8;o.x=.5+(o.tx-.5)*o.t;o.y=.24+.52*o.t;
        if(o.t>=.91){
          const reach=this.goalkeeperX+this.dive*.11;
          if(Math.abs(o.tx-reach)<(this.dive?.16:.105)){o.dead=true;this.addScore();this.say(this.dive?'شیرجه و مهار!':'مهار عالی!');}
          else {o.dead=true;this.miss('گل شد!');}
        }
      }
      this.objects=this.objects.filter(o=>!o.dead);return;
    }
    if(['pingpong','tennis','volleyball'].includes(this.id)){
      if(this.elapsed>this.next)spawn({x:randomX(),y:.17,vy:.28,type:'ball'},1.7);
      for(const o of this.objects){o.y+=o.vy*dt;
        const hit=this.id==='volleyball'?jumped&&hands.some(h=>distance(h,o)<.16):visible(r)&&distance(r,o)<.14&&(this.id==='pingpong'||this.move>.12);
        if(o.vy>0&&hit){o.vy=-.6;this.addScore();}
        if(o.y>1){o.dead=true;this.miss('توپ از دست رفت!');}if(o.y<-.15)o.dead=true;}
      this.objects=this.objects.filter(o=>!o.dead);return;
    }
    if(this.elapsed>this.next)spawn({x:randomX(),y:-.08,type:'bonus'},1);
    for(const o of this.objects){o.y+=dt*.22;if(hands.some(h=>distance(h,o)<.1)){o.dead=true;this.addScore();}if(o.y>1.1)o.dead=true;}
    this.objects=this.objects.filter(o=>!o.dead);
  }
  draw(ctx,w,h){
    const px=x=>x*w,py=y=>y*h;ctx.save();ctx.textAlign='center';ctx.textBaseline='middle';
    const line=(x1,y1,x2,y2,color='#ffffffaa',width=5)=>{ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();ctx.moveTo(px(x1),py(y1));ctx.lineTo(px(x2),py(y2));ctx.stroke()};
    const text=(s,x,y,size=48)=>{ctx.font=`${size}px sans-serif`;ctx.fillStyle='#fff';ctx.fillText(s,px(x),py(y))};
    const avatar=(x,y,poseMode='stand')=>{
      ctx.save();ctx.translate(px(x),py(y));ctx.strokeStyle='#263451';ctx.lineWidth=10;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(-10,16);ctx.lineTo(-17,39);ctx.moveTo(10,16);ctx.lineTo(17,39);ctx.stroke();ctx.fillStyle='#ffbf44';ctx.beginPath();ctx.roundRect(-18,-22,36,43,9);ctx.fill();ctx.strokeStyle='#ffbf44';ctx.beginPath();ctx.moveTo(-16,-12);ctx.lineTo(-33,poseMode==='jump'?-32:4);ctx.moveTo(16,-12);ctx.lineTo(33,poseMode==='jump'?-32:4);ctx.stroke();ctx.fillStyle='#f4c59b';ctx.beginPath();ctx.arc(0,-33,13,0,7);ctx.fill();ctx.restore();
    };
    const backdrop=(top,bottom)=>{const gradient=ctx.createLinearGradient(0,0,0,h);gradient.addColorStop(0,top);gradient.addColorStop(1,bottom);ctx.fillStyle=gradient;ctx.fillRect(0,0,w,h);};
    const hipX=this.pose?.hip?.x??.5;
    if(this.id==='football'){
      // Opaque pitch: the camera is used for control, not as the game background.
      const sky=ctx.createLinearGradient(0,0,0,h);sky.addColorStop(0,'#72caff');sky.addColorStop(.34,'#c6e8f0');sky.addColorStop(.341,'#65b855');sky.addColorStop(1,'#1e864a');ctx.fillStyle=sky;ctx.fillRect(0,0,w,h);
      ctx.fillStyle='#31475b';ctx.fillRect(0,py(.25),w,py(.10));for(let i=0;i<38;i++){ctx.fillStyle=['#f1d26a','#ec7374','#e8edf1','#75cbe7'][i%4];ctx.beginPath();ctx.arc(px((i+.5)/38),py(.30),3,0,7);ctx.fill();}
      ctx.fillStyle='#298e4e';ctx.beginPath();ctx.moveTo(px(.15),py(.34));ctx.lineTo(px(.85),py(.34));ctx.lineTo(w,h);ctx.lineTo(0,h);ctx.fill();
      for(let i=0;i<5;i++){ctx.fillStyle=i%2?'#ffffff0b':'#0000000b';ctx.fillRect(0,py(.36+i*.13),w,py(.065));}
      line(.15,.34,0,1,'#ffffffbb',3);line(.85,.34,1,1,'#ffffffbb',3);line(0,.90,1,.90,'#ffffffcc',3);
      // Goal mouth and net frame the keeper from the player's point of view.
      line(.07,.18,.07,.89,'#ffffff',8);line(.93,.18,.93,.89,'#ffffff',8);line(.07,.18,.93,.18,'#ffffff',8);
      for(let x=.17;x<.93;x+=.1)line(x,.18,x,.88,'#ffffff33',1);for(let y=.28;y<.89;y+=.1)line(.07,y,.93,y,'#ffffff33',1);
      // The striker waits at the far end.
      text('⚽',.50,.41,17);ctx.fillStyle='#e95343';ctx.beginPath();ctx.arc(px(.5),py(.315),9,0,7);ctx.fill();ctx.fillRect(px(.491),py(.33),px(.018),py(.055));line(.5,.38,.48,.41,'#243748',4);line(.5,.38,.52,.41,'#243748',4);
      for(const o of this.objects)text('⚽',o.x,o.y,Math.round(20+o.t*53));
      // Draw the keeper as a character, rotated when diving.
      const gx=px(this.goalkeeperX+this.dive*.055),gy=py(.77);ctx.save();ctx.translate(gx,gy);ctx.rotate(this.dive*.85);
      ctx.strokeStyle='#172a43';ctx.lineWidth=14;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(-14,25);ctx.lineTo(-23,55);ctx.moveTo(14,25);ctx.lineTo(23,55);ctx.stroke();
      ctx.fillStyle='#ffcf3f';ctx.beginPath();ctx.roundRect(-24,-28,48,61,12);ctx.fill();
      ctx.strokeStyle='#ffcf3f';ctx.lineWidth=13;ctx.beginPath();ctx.moveTo(-22,-18);ctx.lineTo(-47,4);ctx.moveTo(22,-18);ctx.lineTo(47,4);ctx.stroke();
      ctx.fillStyle='#f4c59b';ctx.beginPath();ctx.arc(0,-40,17,0,Math.PI*2);ctx.fill();ctx.fillStyle='#27344a';ctx.beginPath();ctx.arc(0,-46,15,Math.PI,Math.PI*2);ctx.fill();
      ctx.fillStyle='white';ctx.beginPath();ctx.arc(-49,5,8,0,7);ctx.arc(49,5,8,0,7);ctx.fill();ctx.restore();
      text('به چپ یا راست برو؛ برای شیرجه بدنت را خم کن',.5,.08,23);
    }else if(['pingpong','tennis','volleyball'].includes(this.id)){
      backdrop('#496da1',this.id==='pingpong'?'#204b69':'#36945d');
      ctx.fillStyle='#25354c';ctx.fillRect(0,py(.18),w,py(.12));for(let x=.05;x<1;x+=.04)text('•',x,.24,18);
      ctx.fillStyle=this.id==='pingpong'?'#175e95':this.id==='tennis'?'#be7658':'#d7a867';ctx.fillRect(px(.08),py(.62),px(.84),py(.38));line(.1,.78,.9,.78,'white',4);line(.1,.62,.9,.62,'#ffffffaa',3);line(.1,.42,.9,.42,'#ffffffbb',3);
      avatar(clamp(hipX,.1,.9),this.elapsed<this.jumpUntil?.67:.82,this.elapsed<this.jumpUntil?'jump':'stand');
      if(visible(this.pose?.right)&&this.id!=='volleyball')text(this.id==='tennis'?'🎾':'🏓',this.pose.right.x,this.pose.right.y,40);
      if(this.id==='volleyball')for(const hand of [this.pose?.left,this.pose?.right].filter(visible))text('✋',hand.x,hand.y,30);
      for(const o of this.objects)text(this.id==='volleyball'?'🏐':this.id==='tennis'?'🎾':'⚪',o.x,o.y,50);
    }else if(this.id==='jump'){
      backdrop('#8bd7ea','#54b85e');avatar(clamp(hipX,.15,.85),this.elapsed<this.jumpUntil?.62:.78,this.elapsed<this.jumpUntil?'jump':'stand');let p=(this.elapsed%2.5)/2.5;ctx.strokeStyle='#ffd35e';ctx.lineWidth=9;ctx.beginPath();ctx.moveTo(px(.2),py(.75));ctx.quadraticCurveTo(px(.5),py(.75-Math.sin(p*Math.PI*2)*.65),px(.8),py(.75));ctx.stroke();text('وقتی طناب پایین رسید بپر!',.5,.12,27);
    }else if(this.id==='fly'){
      backdrop('#65c2ec','#d7f3f3');text('☁️',.18,.22,72);text('☁️',.8,.34,85);text('🕊️',this.bird.x,this.bird.y,70);for(const o of this.objects)text('⭐',o.x,o.y,42);text('بال بزن!',.5,.08,26);
    }else if(this.id==='runner'||this.id==='race'){
      backdrop('#68a9c6','#72ab6d');ctx.fillStyle='#18212d';ctx.beginPath();ctx.moveTo(px(.4),py(.15));ctx.lineTo(px(.6),py(.15));ctx.lineTo(px(1),h);ctx.lineTo(0,h);ctx.fill();for(const x of [.36,.64])line(.5+(x-.5)*.2,.15,x,1,'#ffffff99',3);
      for(const o of this.objects){let x=.5+((.22+o.lane*.28)-.5)*(.25+.75*o.z),y=.18+o.z*.72;text(o.type==='coin'?'🪙':o.type==='low'?'🧱':o.type==='high'?'🚧':'🚙',x,y,25+o.z*65)}
      if(this.id==='race')text('🏎️',this.car,.9,70);else avatar(.22+this.lane*.28,this.elapsed<this.jumpUntil?.69:this.duck?.91:.84,this.elapsed<this.jumpUntil?'jump':'stand');
    }else if(this.id==='shoot'){
      backdrop('#4c5669','#283341');avatar(clamp(hipX,.1,.9),.87);const hands=[this.pose?.left,this.pose?.right].filter(visible);if(hands.length===2&&distance(hands[0],hands[1])<.16){const aim=mid(hands[0],hands[1]);text('✚',aim.x,aim.y,45)}for(const o of this.objects){text('🎯',o.x,o.y,75);ctx.strokeStyle='#c1ff65';ctx.lineWidth=5;ctx.beginPath();ctx.arc(px(o.x),py(o.y),50,-Math.PI/2,-Math.PI/2+Math.PI*2*o.hold/.65);ctx.stroke();}text('دو دست را کنار هم روی هدف نگه دار',.5,.08,24);
    }else{backdrop('#9cd9ed','#64bb83');avatar(clamp(hipX,.1,.9),.85);for(const hand of [this.pose?.left,this.pose?.right].filter(visible))text('✋',hand.x,hand.y,32);const icon=this.id==='fruit'?'🍎':this.id==='stars'?'🌟':'🫧';for(const o of this.objects)text(icon,o.x,o.y,52)}
    if(this.flash&&this.elapsed<this.flashUntil){ctx.fillStyle='#121a27bb';ctx.fillRect(px(.35),py(.82),px(.3),py(.1));text(this.flash,.5,.87,27)}
    if(!this.tracking){ctx.fillStyle='#13152ddd';ctx.fillRect(px(.2),py(.4),px(.6),py(.12));text('بدنت را کامل در تصویر قرار بده',.5,.46,25)}
    ctx.restore();
  }
}
