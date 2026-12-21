const {Equipment}=require('./control.cjs')
const assert=require('node:assert/strict')
async function run(){
 const eq=new Equipment()
 let calls=0
 eq.obs={ready:true,call:async()=>++calls}
 const read=()=>eq.call('GetCurrentProgramScene')
 await Promise.all(Array.from({length:30},read))
 assert.equal(calls,1)
 const old=read()
 eq.catalog.switching=true
 eq.catalog.collectionChanged()
 await assert.rejects(old)
 assert.throws(read)
 assert.equal(calls,2)
 eq.catalog.switching=false
 await read()
 assert.equal(calls,3)
 console.log('PASS shared bus reads, blocked switching and discarded stale response')
}
run().catch(e=>{console.error(e);process.exitCode=1})
