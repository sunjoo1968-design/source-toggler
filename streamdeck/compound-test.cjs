const assert=require("node:assert/strict");
const control=require("./control.cjs");

let tick,eq,visible=false;
const log=[],frames=[];
control.Equipment=class extends control.Equipment{
 constructor(){
  super();eq=this;
  this.catalog={resolve:x=>x,data:{time:1},generation:0,prepare:async()=>{},check:()=>[]};
  this.obs={ready:true};
  this.devices.set("1",{online:true,atem:{state:{video:{mixEffects:[{}]},macro:{macroProperties:[{isUsed:true}],macroPlayer:{}}}}});
 }
 connect(){}
 async setup(p){this.p=p;}
 async atem(a){log.push(a.op)}
 call=async(type,r)=>{
  if(type==="GetSceneItemList")return {sceneItems:[{sourceName:"CAM",sceneItemId:1,sceneItemEnabled:visible}]};
  if(type==="SetSceneItemEnabled"){log.push("show");visible=r.sceneItemEnabled;return {}}
  throw Error(type);
 }
};
control.ctrl=async()=>null;
const {app}=require("./streamdeck.cjs");const ws={readyState:1,send(data){
 const m=JSON.parse(data);
 if(m.event==="setImage")frames.push(Buffer.from(m.payload.image.split(",")[1],"base64").toString());
}};
const original=global.setInterval;
global.setInterval=(fn,ms)=>{if(ms===650)tick=fn};
app(ws,"test","register");global.setInterval=original;
const emit=(event,settings)=>ws.onmessage({data:JSON.stringify({event,context:"K",payload:{settings}})});
const refresh=async()=>{tick();await new Promise(r=>setImmediate(r))};
const fill=()=>frames.at(-1).match(/<rect [^>]*fill="([^"]+)"/)[1];
async function run(){
 await emit("didReceiveGlobalSettings",{obsEnabled:true,devices:[{id:"1"}]});
 const settings={title:"CAM",appearance:{background:"#101123"},steps:[
  {type:"atem",op:"macro",device:"1",macro:1},{type:"wait",ms:80},
  {type:"visible",scope:"named",scene:"Studio",source:"CAM",op:"show"}
 ]};
 await emit("willAppear",settings);await refresh();await refresh();
 assert.equal(fill(),"#101123");
 const key=emit("keyDown",settings);await new Promise(r=>setTimeout(r,30));
 const pending=fill();await key;await refresh();await refresh();
 assert.deepEqual(log,["macro","show"]);
 console.log("idle #101123 / waiting",pending,"/ active",fill());
 assert.equal(fill(),"#d7212d");assert.equal(pending,"#1455cc");
 visible=false;await refresh();assert.equal(fill(),"#101123");
 visible=true;await refresh();assert.equal(fill(),"#d7212d");
 eq.obs.ready=false;await refresh();assert.match(frames.at(-1),/연결 끊김/);
 eq.obs.ready=true;await refresh();assert.equal(fill(),"#d7212d");
 console.log("PASS macro, wait, OBS show, external hide/show, loss and recovery");
 let channel="DSK 1",scene="";
 eq.vendor=async(_,op,data)=>{
  if(op==="get_downstream_keyers")return {downstream_keyers:[{name:channel,scenes:[{name:"CG"}],scene}]};
  assert.equal(data.dsk_name,channel);
  if(op==="dsk_get_scene")return {scene};
  assert.equal(op,"dsk_select_scene");scene=data.scene;
 };
 const dsk={steps:[{type:"dsk",name:"DSK 1",scene:"CG",op:"toggle",fade:false}]};
 await emit("didReceiveSettings",dsk);await refresh();await refresh();
 assert.equal(fill(),"#282f3b");
 channel="DSK 2";await emit("keyDown",dsk);await refresh();await refresh();
 assert.equal(scene,"CG");assert.equal(fill(),"#1455cc");
 channel="DSK 3";await emit("keyDown",dsk);await refresh();await refresh();
 assert.equal(scene,"");assert.equal(fill(),"#282f3b");
 console.log("PASS DSK move 1 to 2 to 3 and button feedback");
}
run().catch(e=>{console.error(e);process.exitCode=1});
