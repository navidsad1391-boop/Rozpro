import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fullBodyVisible } from '../src/calibration.js';
const body=()=>Array.from({length:33},()=>({x:.5,y:.5,visibility:.99}));
test('calibration requires visible head, shoulders, hips and ankles',()=>{const p=body();assert.equal(fullBodyVisible(p),true);p[27].visibility=.1;assert.equal(fullBodyVisible(p),false)});
test('calibration rejects points outside the camera frame and missing data',()=>{const p=body();p[0].y=0;assert.equal(fullBodyVisible(p),false);assert.equal(fullBodyVisible(null),false)});
