const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
const point = (p, size) => [clamp(p[0]/size[0],0,1),clamp(p[1]/size[1],0,1)];

// The drawing surface and image have exactly the same bounds. Keep normalized
// coordinates so changes in display scale do not change the selected pixels.
function beginDrag(rect, pixel, size) {
  const [u,v] = point(pixel,size);
  if (rect) {
    const [x,y,w,h] = rect;
    const dx = Math.min(24,w*size[0]*.4), dy = Math.min(24,h*size[1]*.4);
    for (const i of [0,1]) for (const j of [0,1]) {
      if (Math.abs(u-x-i*w)*size[0] <= dx && Math.abs(v-y-j*h)*size[1] <= dy)
        return { anchor:[x+(1-i)*w,y+(1-j)*h], rect };
    }
    if (u>=x && u<=x+w && v>=y && v<=y+h) return { offset:[u-x,v-y],rect };
  }
  return {anchor:[u,v],rect};
}

function dragRect(drag,pixel,size) {
  const [u,v] = point(pixel,size);
  if (drag.offset) {
    const [,,w,h] = drag.rect;
    return [clamp(u-drag.offset[0],0,1-w),clamp(v-drag.offset[1],0,1-h),w,h];
  }
  const [x,y] = drag.anchor;
  return [Math.min(u,x),Math.min(v,y),Math.abs(u-x),Math.abs(v-y)];
}

function usable(rect) {
  return Array.isArray(rect) && rect.length===4 &&
    rect.every(n=>Number.isFinite(n) && n>=0 && n<=1) &&
    rect[2]>=.1 && rect[3]>=.1 && rect[0]+rect[2]<=1.000001 && rect[1]+rect[3]<=1.000001;
}
module.exports = { beginDrag, dragRect, usable };
