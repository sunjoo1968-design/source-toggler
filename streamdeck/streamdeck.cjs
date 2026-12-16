// SJ-Controller · SunjooAn 1.1.0
const WebSocket=require("ws");
const net = require("node:net");
const arg = name => process.argv[process.argv.indexOf("-" + name) + 1];
const ws = new WebSocket("ws://127.0.0.1:" + Number(arg("port")));
const keys = new Map();
const send = obj => { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); };
ws.onopen = () => send({event:arg("registerEvent"), uuid:arg("pluginUUID")});
ws.onclose = () => process.exit(0);
ws.onerror = () => process.exit(1);
function call(req) {
  return new Promise((resolve,reject) => {
    const sock=net.createConnection("\\\\.\\pipe\\SunjooAn.SJController.v1");
    let text="";
    sock.setEncoding("utf8");
    sock.setTimeout(950,()=>sock.destroy(new Error("timeout")));
    sock.on("error",reject);
    sock.on("connect",()=>sock.write(JSON.stringify(req)+"\n"));
    sock.on("data",d=>{
      text+=d.toString();
      if(text.length>65536) sock.destroy(new Error("size"));
      if(!text.includes("\n")) return;
      sock.end();
      try {resolve(JSON.parse(text));}catch(e){reject(e);}
    });
    sock.on("end",()=>{if(!text.includes("\n"))reject(new Error("closed"));});
  });
}
function command(s) {
  const target=s.target||"1", camera=Number(s.camera||2);
  if(target==="cut"||target==="mix")return {action:target};
  return {action:"select",camera,...(/^[1-8]$/.test(target)?{me:Number(target)}:{group:target})};
}
function draw(context,k,state){
  const cmd=command(k.settings), mode=cmd.action!=="select";
  const target=cmd.me?"ME"+cmd.me:cmd.group==="all"?"ALL":"GR "+cmd.group;
  const list=(state?.banks||[]).filter(x=>cmd.me?x.me===cmd.me:cmd.group==="all"||x.group===cmd.group);
  let active=mode?state?.mode===cmd.action.toUpperCase():list.length&&list.every(x=>x.camera===cmd.camera);
  const warning=!state||(!mode&&(!list.length||list.some(x=>x.alerts?.some(a=>a.camera===cmd.camera))));
  const title=mode?cmd.action.toUpperCase():target+"\nCAM "+cmd.camera;
  const color=warning?2:active?1:0;
  if(k.color!==color||k.text!==(state?title:"OFF")){
    send({event:"setState",context,payload:{state:color}});
    send({event:"setTitle",context,payload:{title:state?title:"OFF",target:0}});
    k.color=color;k.text=state?title:"OFF";
  }
}
let checking=false;
async function poll(){
  if(!keys.size||checking)return;
  checking=true;
  const state=await call({action:"status"}).catch(()=>null);
  checking=false;
  for(const [context,k] of keys)draw(context,k,state);
}
ws.onmessage=async({data})=>{
  const {event,context,payload}=JSON.parse(data);
  if(event==="willDisappear"){keys.delete(context);return;}
  if(event==="willAppear"||event==="didReceiveSettings"){
    keys.set(context,{settings:payload.settings||{}});poll();
  }
  if(event==="keyDown"){
    const result=await call(command(payload.settings||keys.get(context)?.settings||{})).catch(()=>null);
    if(!result?.ok)send({event:"showAlert",context});
    poll();
  }
};
setInterval(poll,400);
