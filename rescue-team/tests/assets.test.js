import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {startWorldAR} from '../src/world-ar.js';

test('3D mission assets are valid GLB files',async()=>{for(const name of ['house','rock','tree','truck']){const data=await readFile(`public/models/${name}.glb`);assert.equal(data.subarray(0,4).toString(),'glTF');assert.equal(data.readUInt32LE(4),2);assert.equal(data.readUInt32LE(8),data.length)}});
test('AR reports unsupported environments rather than claiming world tracking',async()=>{await assert.rejects(startWorldAR([]),/پشتیبانی نمی‌شود/)});
