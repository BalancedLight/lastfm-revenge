const a=require("node:assert/strict"), vm=require("node:vm"), fs=require("node:fs"), {test}=require("node:test");
const js=fs.readFileSync(__dirname+"/index.js","utf8");
function harness() {
 const events=[], timers=new Map(), requests=[], assets=[], storage={};
 let n=0, calls=0, reconnect;
 class Xhr {
  open(method,url){a.equal(method,"GET");a.equal(url,"content://com.crane.notivault.presence/current")}
  send(){a.equal(this.responseType,"blob");requests.push(this)}
  abort(){this.aborted=true;}
 }
 class Reader { readAsText(payload){this.result=payload;this.onload();} }
 const context={Blob:function(){}, XMLHttpRequest:Xhr,FileReader:Reader,
  setTimeout:(fn,ms)=>{timers.set(++n,{fn,ms});return n;},clearTimeout:id=>timers.delete(id)};
 const plugin=vm.runInNewContext("vendetta=>{return "+js+"}\n//# sourceURL=https://example.invalid/Android-Music-Presence/",context)({
  plugin:{storage}, metro:{common:{React:{},ReactNative:{},FluxDispatcher:{dispatch:v=>events.push(v),subscribe:(event,fn)=>{reconnect=fn;},unsubscribe(){}}},findByProps(name){calls++;if(name==="getAssetIds")return {fetchAssetIds:(id,urls)=>new Promise(resolve=>assets.push(resolve))};}}
 });
 return {plugin,events,requests,assets,storage, reconnect:()=>reconnect(), reply(data){
  const req=requests.at(-1);req.status=0;req.response=JSON.stringify(data);req.onload();
 }, tick(ms=4000){const e=[...timers.entries()].find(([,t])=>t.ms===ms);a.ok(e);timers.delete(e[0]);e[1].fn();}};
}
test("status 0 with valid JSON works, track replaces and paused clears",()=>{
 const h=harness();h.plugin.onLoad();h.reply({status:"playing",title:"Song A",artist:"Artist A"});
 a.equal(h.events[0].activity.details,"Song A");h.tick();h.reply({status:"playing",title:"Song B",artist:"Artist A"});
 a.equal(h.events[1].activity.details,"Song B");h.tick();h.reply({status:"idle"});a.equal(h.events[2].activity,null);
});
test("same track no repeat, permission removal clears",()=>{
 const h=harness();h.plugin.onLoad();const t={status:"playing",title:"A",artist:"B"};h.reply(t);h.tick();h.reply(t);
 a.equal(h.events.length,1);h.tick();h.requests.at(-1).onerror();a.equal(h.events[1].activity,null);
});
test("onUnload aborts active read and prevents stale publication",()=>{
 const h=harness();h.plugin.onLoad();const q=h.requests[0], late=q.onload;h.plugin.onUnload();a.equal(q.aborted,true);late();
 a.equal(h.events.length,0);
});
test("timeout clears and polling continues",()=>{
 const h=harness();h.plugin.onLoad();h.reply({status:"playing",title:"A",artist:"B"});h.tick();
 const req=h.requests.at(-1);h.tick(3500);a.equal(req.aborted,true);a.equal(h.events[1].activity,null);h.tick();a.equal(h.requests.length,3);
});

test("reconnect followed by idle still clears the last published activity",()=>{
 const h=harness();h.plugin.onLoad();h.reply({status:"playing",title:"Song A",artist:"Artist A"});
 h.reconnect();h.tick();h.reply({status:"idle"});a.equal(h.events[1].activity,null);
});
test("album is shown on the activity without cover or an external request",()=>{
 const h=harness();h.plugin.onLoad();h.reply({status:"playing",title:"Song",artist:"Artist",album:"Album"});
 a.equal(h.events[0].activity.state,"Artist · Album");a.equal(h.events[0].activity.assets,undefined);a.equal(h.assets.length,0);
});
test("saved cover is resolved once, and a late result cannot overwrite an inactive track",async()=>{
 const h=harness();h.storage.covers={[JSON.stringify(["Artist","Album"])]: "https://i.example.org/cover.png"};
 h.plugin.onLoad();const track={status:"playing",title:"Song",artist:"Artist",album:"Album"};h.reply(track);
 a.equal(h.assets.length,1);h.assets[0](["mp:external/test"]);await new Promise(setImmediate);
 h.tick();h.reply(track);a.equal(h.events.at(-1).activity.assets.large_image,"mp:external/test");a.equal(h.events.at(-1).activity.assets.large_text,"Album");
 h.storage.covers={[JSON.stringify(["Artist","Second"])]: "https://i.example.org/next.png"};
 h.tick();h.reply({...track,album:"Second"});a.equal(h.assets.length,2);h.tick();h.reply({status:"idle"});
 h.assets[1](["mp:external/late"]);await new Promise(setImmediate);a.equal(h.events.at(-1).activity,null);
});
test("automatic cover needs no saved URL and publishes after Discord resolves it",async()=>{
 const h=harness();h.plugin.onLoad();const track={status:"playing",title:"Real track",artist:"Artist",album:"Album"};
 h.reply({...track,coverStatus:"uploading"});a.equal(h.assets.length,0);
 const ready={...track,coverStatus:"ready",coverUrl:"https://relay.example.org/covers/"+"a".repeat(64)+".jpg"};
 h.tick();h.reply(ready);a.equal(h.assets.length,1);h.assets[0](["mp:external/automatic"]);await new Promise(setImmediate);
 h.tick();h.reply(ready);a.equal(h.events.at(-1).activity.assets.large_image,"mp:external/automatic");
 h.tick();h.reply({...track,title:"Next",coverStatus:"no_cover"});a.equal(h.events.at(-1).activity.assets,undefined);
});
