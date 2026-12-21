const assert=require('node:assert/strict');
const {fault,warning}=require('./disconnect.cjs');
const eq={obs:{ready:false},devices:new Map([['1',{online:false}],['2',{online:true}]])};
const obs={type:'scene',scene:'CAM'}, at={type:'atem',device:'1',op:'cut'}, good={...at,device:'2'};
assert.equal(fault([good],eq,null),null);
assert.equal(fault([{type:'camera'}],eq,{}),null);
assert.equal(fault([{type:'camera'}],eq,null).label,'OBS');
assert.equal(fault([obs,at],eq,null).label,'OBS + ATEM');
assert.equal(fault([at,good],eq,null,'skip').partial,true);
assert.equal(fault([at,good],eq,null,'stop').partial,false);
assert.match(warning(fault([at],eq,null),'A&B'),/A&amp;B/);
let timer,unit;
const control=require('./control.cjs');
control.Equipment=class{
 constructor(){unit=this;Object.assign(this,eq);this.catalog={resolve:x=>x,data:{},generation:0};}
 async setup(){} connect(){}
 async call(){return {currentProgramSceneName:'CAM'}}
};
control.ctrl=async()=>null;
const interval=global.setInterval;
const last={};
const ws={readyState:1,send(s){const m=JSON.parse(s);if(m.event==='setImage')last[m.context]=Buffer.from(m.payload.image.split(',')[1],'base64').toString()}};
const {app}=require('./streamdeck.cjs');
global.setInterval=(f,t)=>{if(t===650)timer=f};
app(ws,'test','register');
global.setInterval=interval;
const send=(event,context,settings)=>ws.onmessage({data:JSON.stringify({event,context,payload:{settings}})});
async function run(){
 await send('didReceiveGlobalSettings','root',{obsEnabled:true,devices:[{id:'1'},{id:'2'}]});
 for(const [c,a] of [['a',at],['b',obs]])await send('willAppear',c,{title:'A',steps:[a],appearance:{background:'#101123'}});
 const tick=async()=>{timer();await new Promise(r=>setImmediate(r));};
 await tick();await tick();
 assert.match(last.a,/ATEM 1/);assert.match(last.b,/OBS/);assert.match(last.a,/연결 끊김/);
 unit.obs.ready=true;await tick();assert.doesNotMatch(last.b,/연결 끊김/);assert.match(last.b,/#101123/);
 unit.devices.set('1',{online:true,atem:{state:{video:{mixEffects:[{}]}}}});await tick();
 assert.doesNotMatch(last.a,/연결 끊김/);
 unit.obs.ready=false;await tick();assert.match(last.b,/연결 끊김/);assert.doesNotMatch(last.a,/연결 끊김/);
 console.log('PASS per-device warning, partial failure, red X, recovery and original appearance');
}
run().catch(e=>{console.error(e);process.exitCode=1});
