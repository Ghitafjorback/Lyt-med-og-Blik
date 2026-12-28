const test = require('node:test');
const assert = require('node:assert/strict');
const {beginDrag,dragRect,usable} = require('../tvRect');
test('tv-rammen kan tegnes i begge retninger, flyttes og tilpasses i hvert hjørne', () => {
  const size=[400,200], rect=[.25,.25,.5,.5];
  const draw=(r,from,to)=>dragRect(beginDrag(r,from,size),to,size);
  assert.deepEqual(draw(null,[300,150],[100,50]),rect);
  assert.deepEqual(draw(rect,[200,100],[500,-10]),[.5,0,.5,.5]);
  for (const x of [0,1]) for (const y of [0,1])
    assert.deepEqual(draw(rect,[100+x*200,50+y*100],[400*x,200*y]),[x*.25,y*.25,.75,.75]);
  assert.deepEqual(draw(rect,[0,0],[200,100]),[0,0,.5,.5]);
  assert.equal(usable(rect),true);
  for (const bad of [null,[0,0,.09,.7],[0,0,.3,NaN],[0,0,.5,0],[.5,.4,.7,.5]]) assert.equal(usable(bad),false);
});
