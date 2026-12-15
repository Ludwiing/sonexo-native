// Solo una arista observada puede fijar un origen. No inferir vínculos por historial.
function previousNode(net,v){
 const target=net?.records.find(p=>p.el&&p.v.id===v.id);
 if(!target||target.rank)return null;
 const parent=target.parent>=0?net.records[target.parent].v:net.root;
 return parent.id!==v.id&&!!parent.t===!!v.t?parent:null;
}
function keepOrigin(v,list,origin,external=false){
 if(!origin||affinityKey(origin)===affinityKey(v)||!allowsSong(v,origin))return list;
 const key=affinityKey(origin);
 const seen=list.find(m=>keyOf(m.v)===keyOf(origin));
 const relation=seen||(!external&&match(v,origin));
 const entry=relation?.linked||seen?{...relation,origin:true}:{v:origin,score:0,linked:false,reasons:['conexión de origen'],origin:true};
 const others=list.filter(m=>affinityKey(m.v)!==key);
 const index=seen&&list.indexOf(seen)===0?0:Math.min(1,others.length);
 others.splice(index,0,entry);
 return others.slice(0,8);
}
