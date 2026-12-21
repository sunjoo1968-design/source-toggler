// OBS display reads only. Execution and preflight always use Equipment.call directly.
function shared(map,key,fetch){
  if(!map.has(key))map.set(key,fetch());
  return map.get(key);
}
const events=["CurrentProgramSceneChanged","CurrentPreviewSceneChanged",
  "SceneItemEnableStateChanged","InputMuteStateChanged"];
class Feedback {
  entries=new Map();
  revision=0;
  changes={bus:0,mute:0,visible:0};
  constructor(eq){this.eq=eq;}
  reset(){
    this.entries.clear();
    this.revision++;
  }
  bind(ws){
    this.reset();
    this.socket=ws;
    for(const event of events)ws.on(event,data=>{
      if(this.eq.obs!==ws||!ws.ready||this.eq.catalog.switching)return;
      this.change(event,data);
    });
  }
  read(type,args){
    const eq=this.eq;
    if(!eq.obs?.ready||eq.catalog.switching||this.socket!==eq.obs)
      return eq.call(type,args);
    const key=JSON.stringify([type,args]);
    const now=Date.now(),old=this.entries.get(key);
    if(old && (old.pending||now<old.until))return old.promise;
    const entry={pending:true};
    if(this.entries.size>=512)this.entries.delete(this.entries.keys().next().value);
    this.entries.set(key,entry);
    entry.promise=Promise.resolve().then(()=>eq.call(type,args)).then(value=>{
      entry.pending=false;
      entry.until=Date.now()+3000;
      entry.value=value;
      return value;
    }).catch(err=>{
      if(this.entries.get(key)===entry)this.entries.delete(key);
      throw err;
    });
    return entry.promise;
  }
  // After a local write, don't wait for the periodic refresh if OBS omitted an event.
  afterWrite(kind,prior){
    if(this.changes[kind]!==prior)return;
    const types=kind==="visible"?["GetSceneItemList","GetGroupSceneItemList"]:
      kind==="mute"?["GetInputMute"]:["GetCurrentProgramScene","GetCurrentPreviewScene"];
    for(const key of this.entries.keys())if(types.includes(JSON.parse(key)[0]))this.entries.delete(key);
    this.notify?.(kind);
  }
  change(event,d){
    const catalog=this.eq.catalog;
    const item=event==="SceneItemEnableStateChanged";
    const mute=event==="InputMuteStateChanged";
    const preview=event==="CurrentPreviewSceneChanged";
    const patch=data=>{
      if(!data||mute)return;
      if(item){
        const row=data.tree?.[d.sceneName]?.find(r=>r.id===d.sceneItemId);
        if(row)row.on=d.sceneItemEnabled;
      }else data[preview?"preview":"program"]=d.sceneName;
    };
    patch(catalog.data);
    if(catalog.pending){
      const generation=catalog.generation;
      catalog.pending.then(()=>{
        if(generation===catalog.generation&&!catalog.switching)patch(catalog.data);
      });
    }
    const update=(type,args,apply)=>{
      const key=JSON.stringify([type,args]),entry=this.entries.get(key);
      if(!entry)return;
      if(entry.pending||!apply(entry.value))this.entries.delete(key);
    };
    if(item){
      for(const type of ["GetSceneItemList","GetGroupSceneItemList"]){
        update(type,{sceneName:d.sceneName},value=>{
          const row=value.sceneItems?.find(r=>r.sceneItemId===d.sceneItemId);
          if(!row)return false;
          row.sceneItemEnabled=d.sceneItemEnabled;
          return true;
        });
      }
    }else if(mute){
      update("GetInputMute",{inputName:d.inputName},value=>{
        value.inputMuted=d.inputMuted;return true;
      });
    }else{
      update(preview?"GetCurrentPreviewScene":"GetCurrentProgramScene",undefined,value=>{
        value[preview?"currentPreviewSceneName":"currentProgramSceneName"]=d.sceneName;
        value[preview?"currentPreviewSceneUuid":"currentProgramSceneUuid"]=d.sceneUuid;
        return true;
      });
    }
    const kind=item?"visible":mute?"mute":"bus";
    this.changes[kind]++;
    this.notify?.(kind);
  }
}
module.exports={Feedback,shared};
