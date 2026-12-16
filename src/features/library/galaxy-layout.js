// Geometry shared by the in-app thumbnail and its public JPEG.
function galaxyLayout([root,edges],layout){
  const tracks=[root,...edges.map(e=>e[0])];
  let points=layout?.points;
  if(!Array.isArray(points)||points.length!==tracks.length||!points.every(p=>Array.isArray(p)&&p.length===2&&
     p.every((v,i)=>Number.isInteger(v)&&v>=18&&v<=(i?134:222)))){
   points=[[120,76],...edges.map((_,i)=>{
    const angle=(i+.5)*2*Math.PI/edges.length;
    return [Math.round(120+96*Math.cos(angle)),Math.round(76+53*Math.sin(angle))];
   })];
  }
  const lead=Number.isInteger(layout?.lead)?layout.lead:
   edges.reduce((best,e,i)=>e[3]&&e[5]&&(!best||e[1]>edges[best-1][1])?i+1:best,0);
  return {points,lead};
}
function galaxyCurve([cx,cy],[x,y]){
  return 'M'+cx+' '+cy+' Q'+((cx+x)/2+(y-cy)*.16)+' '+((cy+y)/2-(x-cx)*.12)+' '+x+' '+y;
}
export {galaxyLayout,galaxyCurve};
