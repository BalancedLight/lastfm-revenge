const {test}=require("node:test"), a=require("node:assert/strict"), fs=require("node:fs"), vm=require("node:vm"), crypto=require("node:crypto");
const src=fs.readFileSync(__dirname+"/index.js","utf8");
const manifest=require("./manifest.json");
function harness(mode="pass"){
  const dispatched=[], timers=new Map(), blobs=new Map();
  let message="", id=0, latest, revoked=0;
  const react={createElement:(type,props,...children)=>({type,props,children}),useState:()=>[message,v=>message=v],useEffect:()=>{}};
  const rn={Text:"Text",Pressable:"Pressable",ScrollView:"ScrollView"};
  class Blob {constructor(chunks){if(mode==="blob-missing")throw new Error("Blob disabled");this.value=chunks.join("");} close(){}}
  const URL={createObjectURL(b){if(mode==="url-missing")throw new Error("URL disabled");const url=(mode==="scheme"?"blob:":"content://probe/")+"fixture";blobs.set(url,b);return url;},revokeObjectURL(u){blobs.delete(u);revoked++;}};
  class XMLHttpRequest{
    open(method,url){a.equal(method,"GET");this.url=url;latest=this;}
    send(){
      a.equal(this.responseType,"blob");
      if(mode==="delay")return;
      this.readyState=4;
      if(mode==="error")return this.onerror();
      this.response=new Blob([mode==="wrong"?"wrong":blobs.get(this.url).value]);
      this.onload();
    }
    abort(){this.aborted=true;}
  }
  class FileReader{readAsText(b){this.result=b.value;this.onload();}}
  const env={Blob,URL,XMLHttpRequest,FileReader,setTimeout:(fn,delay)=>{timers.set(++id,{fn,delay});return id;},clearTimeout:n=>timers.delete(n)};
  const plugin=vm.runInNewContext("vendetta=>{return "+src+"}",env)({metro:{common:{React:react,ReactNative:rn,FluxDispatcher:{dispatch:v=>dispatched.push(v)}},findByProps(){}}});
  return {dispatched,timers, run:()=>plugin.settings().children[0].props.onPress(),clear:()=>plugin.settings().children[1].props.onPress(),presence:()=>plugin.settings().children[2].props.onPress(),unload:()=>plugin.onUnload(),get message(){return message;},get latest(){return latest;},get revoked(){return revoked;}};
}
test("manifest matches and no mobile-incompatible async arrows",()=>{a.equal(manifest.hash,crypto.createHash("sha256").update(src).digest("hex"));a.doesNotMatch(src,/\basync\s*\([^)]*\)\s*=>/);});
test("only publishes matching local data, then clears after 30 seconds",()=>{const h=harness();a.equal(h.dispatched.length,0);h.run();a.match(h.message,/PASS/);a.equal(h.revoked,1);a.equal(h.dispatched[0].activity.name,"Android Media Test");const [timer]=h.timers.values();a.equal(timer.delay,30000);timer.fn();a.equal(h.dispatched[1].activity,null);a.equal(h.dispatched[0].socketId,h.dispatched[1].socketId);});
for(const mode of ["scheme","error","wrong"])test(mode+" does not publish",()=>{const h=harness(mode);h.run();a.equal(h.dispatched.length,0);a.match(h.message,/Nothing was posted/);});
test("timeout cancels the read",()=>{const h=harness("delay");h.run();const [timer]=h.timers.values();a.equal(timer.delay,5000);timer.fn();a.match(h.message,/timed out/);a.equal(h.latest.aborted,true);a.equal(h.dispatched.length,0);});
test("unload clears published status and manual clear cancels pending reads",()=>{const h=harness();h.run();h.unload();a.equal(h.dispatched[1].activity,null);const idle=harness("delay");idle.run();idle.clear();a.equal(idle.latest.aborted,true);a.equal(idle.timers.size,0);a.equal(idle.dispatched.length,0);});
test("probe is a grouped expression in conservative syntax accepted by the loader wrapper",()=>{
  const Module=require("node:module"), m=new Module("acorn");
  m._compile(process.binding("natives")["internal/deps/acorn/acorn/dist/acorn"],"acorn.js");
  a.match(src,/^\(\(function/);
  m.exports.parse(src,{ecmaVersion:5});
  new vm.Script("vendetta=>{return "+src+"}\n//# sourceURL=https://example.invalid/Android-Media-Probe/");
});

for (const [mode,stage] of [["blob-missing","Create test data"],["url-missing","Create local Android URL"]]) test(mode+" reports the failing step without publishing",()=>{
  const h=harness(mode);h.run();a.match(h.message,new RegExp(stage));a.equal(h.dispatched.length,0);
});
test("manual presence test works even if Android content support is unavailable",()=>{
  const h=harness("blob-missing");h.presence();a.match(h.message,/30 seconds/);a.equal(h.dispatched[0].activity.name,"Android Media Test");
  const [timer]=h.timers.values();a.equal(timer.delay,30000);timer.fn();a.equal(h.dispatched[1].activity,null);
});
