const { JSDOM } = require("jsdom"),
  fs = require("fs"),
  assert = require("assert/strict");
const dir = "com.sunjooan.sj-controller.sdPlugin/";
const { window: w } = new JSDOM(
  fs.readFileSync(dir + "settings.html", "utf8"),
  { runScripts: "outside-only" },
);
w.scrollTo = () => {};
w.setInterval = () => 0;
w.eval(
  fs.readFileSync(dir + "appearance.js", "utf8") +
    "\n" +
    fs.readFileSync(dir + "editor.js", "utf8") +
    `
s={steps:Object.keys(names).map(fresh)}
render()
if(document.querySelectorAll('article').length!==Object.keys(names).length)throw Error('actions')
for(const a of s.steps){
 if(a.type==='camera')a.link={...fresh('atem'),op:'macro'}
 if(a.type==='visible')a.scope='named'
}
render()
const click=t=>Array.from(document.querySelectorAll('button')).find(x=>x.textContent===t).click()
click('＋ 액션 추가');click('＋ 대기 추가');click('복제');click('삭제')
if(s.steps.length!==Object.keys(names).length+2)throw Error('add')
click('장비 설정');click('＋ ATEM 추가')
if(document.body.textContent.includes("공통 장비"))throw Error("old page")
const oldKey=s
s={steps:[{type:"camera",mapId:"legacy"}]}
p.maps=[{id:"legacy",type:"camera",target:"me",mes:{1:2,2:3},link:{type:"atem",op:"macro",macro:7}}]
convertLegacyKeys()
if(s.steps[0].mapId||s.steps[0].mes[2]!==3||s.steps[0].link.macro!==7)throw Error("legacy")
s=oldKey
click('백업 관리');click('버튼 설정')
for(const a of s.steps){expanded=a;render()}
s={steps:[fresh('mic')]};render();if(!document.body.textContent.includes('MIC ROUTER'))throw Error('mic')
p.devices=[];render();if(document.body.textContent.includes('ATEM'))throw Error('obs only')
click('장비 설정');click('＋ ATEM 추가');click('OBS 제거');click('버튼 설정')
if(document.body.textContent.includes("OBS")||p.mode!=='atem')throw Error('atem only')
click('장비 설정');click('삭제');if(p.mode!=='none')throw Error('remove')
click('복원 · ATEM 1');click('＋ OBS 추가');if(p.mode!=='both')throw Error('both')
click('버튼 설정');s={title:'A',steps:[{...fresh("camera"),mes:{1:3}}]};render()
for(const [k,v] of Object.entries({background:"#101123",border:"#ff6622",text:"#22ff33",size:"15"})){
const n=document.querySelector('[data-style="'+k+'"]');n.value=v;if(k==="size")n.onchange();else n.oninput()
}
for(const h of ['left','center','right'])for(const v of ['top','middle','bottom']){
for(const dir of [h,v])document.querySelector('[data-align="'+dir+'"]').click()
if(s.appearance.hAlign!==h||s.appearance.vAlign!==v||document.querySelectorAll('.alignBtn[aria-pressed=true]').length!==2)throw Error("alignment")
}
console.log("PASS 9 key alignments")
const expected=JSON.stringify(s.appearance)
if(!document.querySelector('.keyPreview').style.color.includes('34, 255, 51'))throw Error("preview")
click("스타일 복사")
const target={title:"B",steps:[{...fresh("atem"),op:"macro",macro:6},fresh("wait")]}
s=clone(target);render();const beforePaste=JSON.stringify(s.steps);click("스타일 붙여넣기")
if(JSON.stringify(s.appearance)!==expected||s.title!=="B"||JSON.stringify(s.steps)!==beforePaste)throw Error("style copy")
let saved;send=v=>saved=clone(v);click("저장");start(saved.s,"x.combo")
if(document.querySelector('[data-style="size"]').value!=="15"||JSON.stringify(s.appearance)!==expected)throw Error("reload")
click("기본값 복원");if(s.appearance||s.steps[0].macro!==6)throw Error("reset")
if(!KeyLook.format("CAM 02",KeyLook.resolve(s)).native)throw Error("native")
console.log("PASS style preview, copy, independent macro, save, restore and reset")
console.log("PASS editor, device filtering, recover, mic, all actions")
p.obsEnabled=true;p.devices=[{id:"1",name:"ATEM 1"}]
s={title:"A",steps:[fresh("wait"),fresh("scene"),fresh("media")]};render()
let capture;send=v=>capture=clone(v)
click("전체 동작 복사")
if(capture.clip.steps.length!==3)throw Error("whole copy")
const pick=document.querySelector('input[title="복사할 동작 선택"]')
pick.click();click("선택 복사")
if(capture.clip.steps.length!==1)throw Error("partial copy")
s={title:"B",steps:[fresh("scene")]};receive({actionClip:capture.clip,append:true})
if(s.title!=="B"||s.steps[1].type!=="wait")throw Error("append")
const grip=document.querySelector(".grip");grip.ondragstart({dataTransfer:{setData(){}}})
document.querySelectorAll("article")[1].ondrop({preventDefault(){},stopPropagation(){}})
if(s.steps[0].type!=="wait")throw Error("reorder")
console.log("PASS action copy, selection, cross-key append, drag reorder")
st={dsk:[{name:"DSK 1",scenes:["자막A"]},{name:"DSK 2",scenes:["자막B","자막A"]}]}
s={steps:[{type:"audio",op:"toggle"},{...fresh("dsk"),scene:"자막B"}]}
render()
if(s.steps.length!==1||s.steps[0].type!=="dsk"||root.textContent.includes("오디오 라우터"))throw Error("retire audio")
if(document.querySelector("article").textContent.includes("채널"))throw Error("channel")
document.querySelector("article .choose").click()
const text=document.querySelector(".choices").textContent
if(!text.includes("자막B")||text.split("자막A").length!==2)throw Error("combined DSK list: "+text)
closePicker()
s={steps:[fresh("media")]};render()
const ops=Array.from(document.querySelectorAll("article select")).find(x=>x.querySelector("option[value=PLAY_STOP]"))
if(!ops||ops.options[0].text!=="재생 / 정지"||ops.options[1].value!=="TOGGLE"||ops.value!=="PLAY_STOP")throw Error("play stop")
console.log("PASS combined DSK, retired audio, media order")
`,
);
