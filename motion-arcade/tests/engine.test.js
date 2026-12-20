import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ArcadeGame } from '../src/engine.js';
const p=(x,y)=>({x,y,visible:true});
const pose={left:p(.1,.9),right:p(.9,.9),shoulder:p(.5,.3),hip:p(.5,.6)};
function step(g, seconds, data=pose){for(let i=0;i<Math.ceil(seconds/.05);i++)g.update(.05,data)}
test('goalkeeper concedes a shot that is not saved',()=>{const g=new ArcadeGame('football',()=>0);step(g,2);assert.equal(g.misses,1);assert.equal(g.score,0)});
test('goalkeeper saves when body is in the shot path',()=>{const g=new ArcadeGame('football',()=>.5);step(g,2);assert.equal(g.score,10);assert.equal(g.misses,0)});
test('goalkeeper can dive toward the shot',()=>{const g=new ArcadeGame('football',()=>0);const diving={...pose,hip:p(.4,.6),shoulder:p(.3,.3)};step(g,2,diving);assert.equal(g.dive,-1);assert.equal(g.score,10)});
test('runner collides with a low obstacle without jumping',()=>{const g=new ArcadeGame('runner',()=>0);g.objects.push({lane:1,z:.85,type:'low',checked:false});g.update(.05,pose);assert.equal(g.misses,1)});
test('runner jumps over a low obstacle',()=>{const g=new ArcadeGame('runner',()=>0);g.update(.05,pose);g.objects.push({lane:1,z:.85,type:'low',checked:false});g.update(.05,{...pose,hip:p(.5,.5)});assert.equal(g.score,10)});
test('shooting requires two hands held together on target',()=>{const g=new ArcadeGame('shoot',()=>.5);g.objects.push({x:.5,y:.4,type:'target',ttl:4,hold:0});step(g,.8,{...pose,left:p(.49,.4),right:p(.51,.4)});assert.equal(g.score,10)});
test('football ball travels from the shooter towards the goal',()=>{const g=new ArcadeGame('football',()=>.5);g.update(.05,pose);const y=g.objects[0].y;step(g,.3);assert.ok(g.objects[0].y<y)});
test('football uses the loaded 3D character renderer',()=>{const g=new ArcadeGame('football',()=>.5);g.update(.05,pose);let called=0;g.character={draw(){called++}};const gradient={addColorStop(){}};const ctx=new Proxy({createLinearGradient(){return gradient}}, {get:(o,k)=>o[k]??(()=>{}),set:(o,k,v)=>(o[k]=v,true)});g.draw(ctx,960,540);assert.equal(called,2)});
test('football switches to the real 3D scene renderer',()=>{const g=new ArcadeGame('football',()=>.5);g.update(.05,pose);let calls=0;g.footballScene={draw(ctx,w,h,state){calls++;assert.equal(state,g)}};const ctx=new Proxy({}, {get:()=>()=>{},set:()=>true});g.draw(ctx,960,540);assert.equal(calls,1)});
test('football shot reaches goal before it is removed',()=>{const g=new ArcadeGame('football',()=>.5);g.update(.05,pose);step(g,1);assert.ok(g.objects[0]?.resolved);assert.ok(g.objects[0].t<1.17);step(g,.3);assert.equal(g.objects.length,0)});
