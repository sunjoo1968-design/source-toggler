const assert=require("node:assert/strict");
const {EventEmitter}=require("node:events");
const control=require("./control.cjs");
const api=new EventEmitter(), counts={}, keys=new Map();
let tick,eq,visible=false,muted=false,scene="A",settingsWrites=0;
api.ready=true;
api.call=async(type,data)=>{
 counts[type]=(counts[type]||0)+1;
 switch(type){
 case "GetSceneItemList":case "GetGroupSceneItemList":
   return {sceneItems:[{sceneItemId:1,sourceName:"CAM",sceneItemEnabled:visible}]};
 case "GetCurrentProgramScene":return {currentProgramSceneName:scene};
 case "GetInputMute":return {inputMuted:muted};
 case "SetSceneItemEnabled":visible=data.sceneItemEnabled;return {};
 default:throw Error(type);
 }
};
control.Equipment=class extends control.Equipment{
 constructor(){
  super();eq=this;this.obs=api;
  this.catalog={generation:0,data:{time:1},prepare:async()=>{},check:()=>[],resolve:x=>x};
  this.display?.bind(api);
 }
 connect(){} async setup(p){this.p=p;}
};
control.ctrl=async()=>null;
const {app}=require("./streamdeck.cjs");
const original=global.setInterval;
global.setInterval=(fn,ms)=>{if(ms===650)tick=fn};
app({readyState:1,send(raw){
 const m=JSON.parse(raw);
 if(m.event==="setState")keys.set(m.context,m.payload.state);
 if(["setSettings","setGlobalSettings"].includes(m.event))settingsWrites++;
},set onmessage(fn){global.emitTest=fn}},"test","register");
global.setInterval=original;
const emit=(event,context,settings)=>emitTest({data:JSON.stringify({event,context,payload:{settings}})});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const refresh=async()=>{tick();await sleep(8)};
const action={type:"visible",scope:"named",scene:"A",source:"CAM",op:"toggle"};
async function run(){
 await emit("didReceiveGlobalSettings","global",{obsEnabled:true,devices:[]});
 await Promise.all(Array.from({length:30},(_,i)=>emit("willAppear","v"+i,{steps:[action]})));
 await sleep(20);
 eq.display?.reset();
 counts.GetSceneItemList=0;
 for(let i=0;i<5;i++)await refresh();
 console.log("30 keys / 5 display cycles / scene-list requests:",counts.GetSceneItemList);
 if(process.argv.includes("--baseline"))return;
 assert.equal(counts.GetSceneItemList,1);
 assert.equal(keys.size,30);
 await emit("willAppear","pgm",{steps:[{type:"scene",scene:"B"}]});
 await emit("willAppear","mute",{steps:[{type:"mute",source:"Mic"}]});
 await refresh();await refresh();
 const before={...counts};
 const start=performance.now();
 visible=muted=true;scene="B";
 for(let i=0;i<100;i++)api.emit("SceneItemEnableStateChanged",{sceneName:"A",sceneItemId:1,sceneItemEnabled:visible});
 api.emit("InputMuteStateChanged",{inputName:"Mic",inputMuted:true});
 api.emit("CurrentProgramSceneChanged",{sceneName:"B"});
 while([...keys.values()].some(x=>x!==1)&&performance.now()-start<500)await sleep(2);
 assert.equal(keys.size,32);assert([...keys.values()].every(x=>x===1));
 assert.deepEqual(counts,before);
 console.log("32 keys updated without extra requests, simulated event to state (ms)",Math.round(performance.now()-start));
 visible=false;
 await emit("keyDown","v0",{steps:[action]});
 assert.equal(visible,true,"toggle must read actual OBS status");
 assert.equal(counts.SetSceneItemEnabled,1);
 assert.equal(settingsWrites,0);
 await sleep(60);
 assert.equal(counts.GetSceneItemList,3);
 visible=false;
 await sleep(3100);await refresh();
 assert.equal(counts.GetSceneItemList,4);
 assert.equal(keys.get("v0"),0);
 eq.catalog.switching=true;eq.display.reset();
 const last={...counts};await refresh();assert.deepEqual(counts,last);
 console.log("PASS fresh execution, unchanged settings, missed event resync, collection guard");
}
run().catch(e=>{console.error(e);process.exitCode=1});
