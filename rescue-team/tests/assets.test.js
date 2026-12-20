import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {startWorldAR} from '../src/world-ar.js';

test('3D mission assets are valid GLB files',async()=>{for(const name of ['house','rock','tree','truck']){const data=await readFile(`public/models/${name}.glb`);assert.equal(data.subarray(0,4).toString(),'glTF');assert.equal(data.readUInt32LE(4),2);assert.equal(data.readUInt32LE(8),data.length)}});
test('AR reports unsupported environments rather than claiming world tracking',async()=>{await assert.rejects(startWorldAR([]),/پشتیبانی نمی‌شود/)});

test('single-device practice creates a working mission without pretending to be online',async()=>{
  const {createSoloSession}=await import('../src/solo.js');const messages=[];const s=createSoloSession('رایدر',m=>messages.push(m));
  s.send(JSON.stringify({type:'create'}));await new Promise(queueMicrotask);assert.equal(messages[0].code,'تمرینی');assert.equal(messages[1].players[0].role,'commander');
  s.send(JSON.stringify({type:'mission',mission:{title:'نجات',description:'',markers:[]}}));await new Promise(queueMicrotask);assert.equal(messages.at(-2).mission.title,'نجات');
  s.send(JSON.stringify({type:'alarm'}));await new Promise(queueMicrotask);assert.equal(messages.at(-1).type,'alarm');
});
