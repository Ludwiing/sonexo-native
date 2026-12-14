// Se reservan franjas para la navegación, los títulos y el zoom.
function geometry(w,h,n){
 const short=h<430,tablet=w<900,mobile=w<=680&&h>w*.75;
 const spec={cx:w*.5,cy:h*.442,size:Math.round(Math.min(w*.168,h*.209,198)),label:Math.min(w*.273,334),spots:[]};
 let pts=[],s,width;
 if(mobile){
  const top=59,end=h-53,usable=end-top;
  width=Math.round(Math.min(w*.30,148));
  if(usable>=397){
   s=Math.floor(Math.min(96,w*.205,(usable-226)/3.6));
   spec.size=Math.round(Math.min(w*.31,s*1.51,146));spec.label=Math.round(w*.432);
   let free=usable-(s*2+88+spec.size+108);
   const y=top+s/2+free*.15,low=end-s*.5-45-free*.15;
   spec.cy=top+s+44+free*.50+spec.size/2;
   pts=[[w*.265,y,1],[w*.737,y+2,.98],[w*.747,low,.98],[w*.252,low-2,1]];
   if(usable>=484&&w>=346){
    const sy=spec.cy-13;
    pts.push([w*.147,sy,.86],[w*.853,sy-2,.86]);
   }
  }else{
   s=Math.round(Math.min(w*.175,usable*.185,70));
   const y=top+usable*.18,low=end-45-s/2;
   width=Math.round(w*.20);spec.size=Math.round(Math.min(w*.285,usable*.26,110));spec.label=Math.round(w*.392);
   spec.cy=top+usable*.39;
   pts=[[w*.115,y,1],[w*.885,y,1],[w*.885,low,.96],[w*.115,low,.96]];
  }
 }else if(short){
  s=Math.round(limit(h*.18,38,74));width=Math.min(w*.215,158);spec.size=Math.round(limit(h*.245,45,98));spec.cy=h*.385;spec.label=w*.315;
  const high=Math.max(53+s*.5,h*.29),low=h-(innerHeight<=500?77:106)-s*.48;
  pts=[[w*.24,high,1],[w*.76,high,1],[w*.155,low,.9],[w*.845,low,.92]];
  if(low-high<s+34)pts=[[w*.197,h*.464,1],[w*.803,h*.464,1]];
 }else if(h<580||w<790){
  s=Math.round(Math.min(h*.151,w*.102,98));width=Math.min(w*.164,155);
  spec.size=Math.round(Math.min(w*.172,h*.218,151));spec.cy=h*.421;spec.label=w*.29;
  const high=Math.max(79+s*.55,h*.214),low=h-(innerHeight<=620?108:126)-s*.52;
  pts=[[w*.275,high,1],[w*.725,high-3,1.04],[w*.112,h*.466,.93],[w*.888,h*.473,.97],[w*.262,low,1.01],[w*.738,low-3,1.02]];
  if(h<553)pts.splice(2,2);
 }else{
  s=Math.floor(Math.min(h*.126,w*.091,128));width=Math.min(w*.175,228);
  const upper=Math.max(h*.182,(tablet?65:77)+s*.56),lower=Math.min(.761*h,h-121-s*.52);
  const wide=Math.min(w,1810),X=t=>w/2+(t-.5)*wide;
  pts=[[X(.301),upper+12,1.035],[X(.687),upper-1,.97],[X(.128),h*.389,1],[X(.879),h*.392,1.05],[X(.319),lower,.97],[X(.689),lower-12,1.02],[X(.145),h*.655,.904],[X(.86),h*.684,.925]];
  if(h<650){pts[2][1]+=9;pts[3][1]+=18;pts[6][1]-=7;pts[7][1]+=2}
 }
 if(n<pts.length&&n===2){pts[0][1]=spec.cy;pts[1][1]=spec.cy;pts[0][0]=w*.21;pts[1][0]=w*.79}
 if(n===4&&pts.length===8)pts=[pts[0],pts[1],pts[4],pts[5]];
 spec.spots=pts.slice(0,n).map(([x,y,k],i)=>({x:Math.round(x),y:Math.round(y),s:Math.round(s*k),l:Math.floor(mobile&&i>=4?Math.min(width,w*.239):width)}));
 return spec;
}
// Solo unimos vecinos si comparten afinidad musical. Se descartan enlaces
// que atraviesen la portada central u otra portada del grupo.
function crossLinks(graph,indices){
 const {center,records}=graph,candidates=[],degree=new Map(),out=[];
 const start=indices[0],local=indices.map(i=>records[i]);
 for(const i of indices){
  const a=records[i];
  for(let j=start;j<i;j++){
   const b=records[j];
   if(a.parent===j||a.depth-b.depth>1)continue;
   const dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy);
   if(d>Math.max(2.1*(a.s+b.s),graph.w*.18))continue;
   const rel=match(a.v,b.v);
   if(!rel.linked||rel.score<3.2)continue;
   const crosses=c=>{
    if(c===a||c===b)return false;
    const t=limit(((c.x-a.x)*dx+(c.y-a.y)*dy)/(d*d),0,1);
    return Math.hypot(a.x+dx*t-c.x,a.y+dy*t-c.y)<c.s*.73;
   };
   if(crosses(center)||local.some(crosses))continue;
   candidates.push({i,j,priority:rel.score/d});
  }
 }
 for(const {i,j} of candidates.sort((a,b)=>b.priority-a.priority)){
  if((degree.get(i)||0)>=2||(degree.get(j)||0)>=2)continue;
  const a=records[i],b=records[j];
  const x=(a.x+b.x)*.5+(a.y-b.y)*.076,y=(a.y+b.y)*.5+(b.x-a.x)*.076;
  out.push('<path class="branch" data-between="'+i+' '+j+'" d="M'+a.x+' '+a.y+' Q'+x+' '+y+' '+b.x+' '+b.y+'"/>');
  for(const n of [i,j])degree.set(n,(degree.get(n)||0)+1);
 }
 return out.join('');
}
function routes(graph,indices,collapsed=false){
 const lines=[graph.atlas||graph.disc&&indices[0]===0?'':crossLinks(graph,indices)];
 for(const i of indices){
  const p=graph.records[i],parent=p.parent<0?graph.center:graph.records[p.parent];
  const a=collapsed?{x:graph.w/2,y:graph.h/2}:p.depth?projectPoint(graph,parent,p.depth):parent;
  const dx=p.x-a.x,dy=p.y-a.y,deep=p.parent>=0,mobileLower=!graph.disc&&!deep&&graph.w<681&&dy>graph.h*.21;
  const x1=a.x+dx*(mobileLower?1.54:.47),y1=a.y+dy*(mobileLower?.34:deep?.19:.054);
  const x2=p.x-dx*(mobileLower?-.22:.35),y2=p.y-dy*(mobileLower?.35:deep?.16:.06);
  const fan=graph.disc&&!p.depth;
  const d=fan?'M'+a.x+' '+a.y+' Q'+(a.x+dx*.52-dy*.064)+' '+(a.y+dy*.52+dx*.064)+' '+p.x+' '+p.y:'M'+a.x+' '+a.y+' C'+x1+' '+y1+' '+x2+' '+y2+' '+p.x+' '+p.y;
  const strength=p.strength??0;
  const width=p.number?1:p.depth?1+strength*2.15:fan?1.25+strength*3.45:1.4+strength*4.05;
  const opacity=p.number?.36:p.depth?.42+.43*strength:.49+.48*strength;
  const t=[.59,.64,.46,.63,.63,.62,.56,.39][i%8],u=1-t;
  const at=(v,c1,c2,z)=>u*u*u*v+3*u*u*t*c1+3*u*t*t*c2+t*t*t*z;
  const x=at(a.x,x1,x2,p.x),y=at(a.y,y1,y2,p.y);
  const dot=deep||fan?'':'<circle cx="'+x+'" cy="'+y+'" r="'+(2.4+strength*2).toFixed(1)+'" class="joint"/>';
  lines.push('<g class="wire" data-line="'+i+'" style="--weight:'+width.toFixed(3)+';--alpha:'+opacity.toFixed(3)+'"><path d="'+d+'" class="route" pathLength="1"/>'+dot+'</g>');
 }
 return lines.join('');
}
