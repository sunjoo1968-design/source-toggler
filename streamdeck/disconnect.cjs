// The active plan already excludes disabled steps and inactive control modes.
function fault(plan,eq,controller,policy,audioDown=false) {
  const missing=new Set();
  let usable=0, blocked=false;
  for(const a of plan){
    if(a.type==="cancel")return null;
    if(a.type==="atem"){
      const id=a.device||"1";
      if(!eq.devices.get(id)?.online){
        missing.add("ATEM "+id);
        if(policy==="stop")blocked=true;
        continue;
      }
    }else if(a.type==="camera"){
      if(!controller){missing.add("OBS");continue;}
    }else if(["audio","mic"].includes(a.type)){
      if(audioDown){missing.add("OBS");continue;}
    }else if(!eq.obs?.ready){
      missing.add("OBS");
      if(["scene","visible","media","mute","transition"].includes(a.type))blocked=true;
      continue;
    }
    usable++;
  }
  if(!missing.size)return null;
  const label=missing.size===1?[...missing][0]:missing.has("OBS")?"OBS + ATEM":"ATEM";
  return {label,partial:!blocked&&usable>0};
}
const esc=s=>String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
function warning({label,partial},name){
  const color=partial?"#ffbb29":"#ff414f";
  const mark=partial?'M72 13V38 M72 49V50':'M55 14L89 48 M89 14L55 48';
  const title=Array.from(String(name).replace(/\s+/g," ")).slice(0,10).join("");
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144">',
    '<rect x="3" y="3" width="138" height="138" rx="15" fill="#120d13" stroke="'+color+'" stroke-width="6"/>',
    '<path d="'+mark+'" stroke="'+color+'" stroke-width="11" stroke-linecap="round"/>',
    '<g text-anchor="middle" font-weight="bold" font-family="Segoe UI,Malgun Gothic,sans-serif">',
    '<text x="72" y="77" fill="white" font-size="'+(label.length>7?19:24)+'">'+esc(label)+'</text>',
    '<rect x="6" y="83" width="132" height="30" fill="'+color+'"/>',
    '<text x="72" y="106" fill="#100e14" font-size="22">'+(partial?"일부 끊김":"연결 끊김")+'</text>',
    '<text x="72" y="133" fill="white" font-size="'+(title.length>7?12:16)+'">'+esc(title)+'</text></g></svg>'
  ].join("");
}
module.exports={fault,warning};
