const { JSDOM } = require("jsdom"),
  fs = require("fs"),
  assert = require("node:assert/strict");
const dir = "com.sunjooan.sj-controller.sdPlugin/";
const { window: w } = new JSDOM(
  fs.readFileSync(dir + "settings.html", "utf8"),
  { runScripts: "outside-only", url: "https://localhost/" },
);
w.scrollTo = () => {};
w.setInterval = () => 0;
w.assert = assert;
w.eval(
  fs.readFileSync(dir + "appearance.js", "utf8") +
    "\n" +
    fs.readFileSync(dir + "editor.js", "utf8") +
    `
const issued=[]
send=x=>issued.push(x)
s={steps:[fresh("transition"),fresh("media"),{...fresh("visible"),scope:'named',scene:'방송'}]}
st={time:123,obs:true,scenes:['방송'],program:'방송',sceneRows:[{name:'방송',id:'id1'}],media:[{name:'테스트 영상',id:'clip',cue:{enabled:true,start:3,end:42}}],inputs:['테스트 영상','노래'],inputRows:[{name:'테스트 영상',id:'clip',kind:'ffmpeg_source'}],effects:['자르기','밀어내기'],transitions:[{name:'자르기',fixed:true,id:'t1'}],tree:{방송:[{name:'그룹',container:true,id:1,uuid:'grp'}],그룹:[{name:'로고',id:1,uuid:'logo',on:true}]}}
render()
const find=t=>[...document.querySelectorAll('button')].find(b=>b.textContent===t)
const pick=(n,q,result)=>{
 document.querySelectorAll('.choose')[n].click()
 const search=document.querySelector('.chooser input');search.value=q;search.oninput()
 const options=document.querySelectorAll('.choices button')
 assert.equal(options[0].textContent,result);options[0].click()
}
expanded=s.steps[0];render();pick(0,'ㅈㄹㄱ','자르기')
assert.equal(s.steps[0].name,'자르기')
assert.equal(document.querySelector('article input[type=number]').disabled,true)
expanded=s.steps[1];render();pick(0,'ㅌㅅ','테스트 영상 · CUE')
assert.ok(document.body.textContent.includes('0:42'))
assert.equal(s.steps[1].source,'테스트 영상')
assert.ok(matches('ABC DEF','abc'))
expanded=s.steps[2];render();const tree=document.querySelector('.tree')
const q=tree.querySelector('input');q.value='ㄹㄱ';q.oninput()
assert.equal(tree.querySelectorAll('.node').length,1)
tree.querySelector('.node input').click()
assert.equal(s.steps[2].picks[0].parent,'그룹')
find('↻ 수동 동기화').click()
assert.equal(issued.at(-1).op,'sync')
s.steps[1].refs={source:{name:'테스트 영상',id:'clip'}}
receive({update:true,manual:true,status:{...st,inputRows:[{name:'화면',id:'clip'}],media:[{name:'화면',id:'clip'}]}})
assert.equal(s.steps[1].source,'화면')
assert.equal(s.steps[2].picks[0].name,'로고')
find('고급 설정').click();find('전체 검사').click()
assert.equal(issued.at(-1).op,'audit')
console.log("PASS picker, fixed duration, media IN/OUT, Korean search, group, UUID, manual sync and audit")
`,
);
