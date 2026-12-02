const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const src = fs.readFileSync('dist/Last.fm/index.js', 'utf8');
const track = (name='Reconciliation', nowplaying='true') => ({recenttracks:{track:[{name, artist:{'#text':'Mesmer'}, '@attr':{nowplaying}}]}});
const response = (body) => ({ok:true,json:async()=>body});
async function setup({storage={username:'listener',apiKey:'a'.repeat(32)}, fetcher=async()=>response(track()), spotify=()=>false, user=()=>({}), clipboard}={}) {
  const events=[], timers=new Map(), subscriptions=new Map(); let next=0;
  const common = {
    clipboard,
    React:{createElement:(type,props,...children)=>({type,props,children}),useState:x=>[x,()=>{}]},
    ReactNative:{View:'View',ScrollView:'ScrollView',Text:'Text',TextInput:'TextInput',Pressable:'Pressable'},
    FluxDispatcher:{dispatch:e=>events.push(e),subscribe:(e,c)=>subscriptions.set(e,c),unsubscribe:(e,c)=>{if(subscriptions.get(e)===c) subscriptions.delete(e)}}
  };
  const metro = {common,findByProps:()=>undefined,findByStoreName:n=>n==='UserStore'?{getCurrentUser:user}:{getActivities:()=>spotify()?[{type:2,sync_id:'spotify'}]:[]}};
  const context = {URLSearchParams,AbortController,fetch:fetcher,setTimeout:(f,ms)=>{timers.set(++next,{f,ms});return next},clearTimeout:i=>timers.delete(i)};
  const plugin = vm.runInNewContext('vendetta=>{return '+src+'}',context)({metro,plugin:{storage}});
  const settle = () => new Promise(resolve=>setImmediate(resolve));
  const poll = async()=>{const pair=[...timers].find(([,v])=>v.ms>=15000);assert.ok(pair);timers.delete(pair[0]);pair[1].f();await settle();};
  plugin.onLoad();await settle();
  return {plugin,events,timers,subscriptions,poll,settle,storage};
}
test('classic loader exports native settings and publishes the actual title as Listening',async()=>{
  const x=await setup(), a=x.events[0].activity;
  assert.equal(a.type,2); assert.equal(a.name,'Reconciliation');assert.equal(a.details,a.name);assert.equal(a.state,'Mesmer');assert.equal(a.status_display_type,1);
  assert.equal(x.plugin.settings().type,'ScrollView');
});
test('unchanged track does not republish; stops and resumes same song',async()=>{
  let state='true';const x=await setup({fetcher:async()=>response(track('Song',state))});
  await x.poll();assert.equal(x.events.length,1);
  state='false';await x.poll();assert.equal(x.events.at(-1).activity,null);
  state='true';await x.poll();assert.equal(x.events.at(-1).activity.name,'Song');
});
test('temporary failures do not permanently stop polling',async()=>{
  let failed=false;const x=await setup({fetcher:async()=>failed?{ok:false,status:503}:response(track('Song'))});
  failed=true;await x.poll();assert.equal(x.events.length,1);await x.poll();assert.equal(x.events.at(-1).activity,null);
  for(let i=0;i<4;i++)await x.poll();failed=false;await x.poll();assert.equal(x.events.at(-1).activity.name,'Song');
});
test('disabling during fetch prevents stale activity and cancels timers',async()=>{
  let resolve;const x=await setup({fetcher:()=>new Promise(r=>{resolve=r})});
  x.plugin.onUnload();assert.equal(x.timers.size,0);resolve(response(track()));await x.settle();
  assert.equal(x.events.length,0);assert.equal(x.timers.size,0);
});
test('Spotify clears only this plugin and allows same track to return',async()=>{
  let playing=false;const x=await setup({spotify:()=>playing});playing=true;await x.poll();assert.equal(x.events.at(-1).activity,null);assert.equal(x.events.at(-1).socketId,x.events[0].socketId);
  playing=false;await x.poll();assert.equal(x.events.at(-1).activity.name,'Reconciliation');
});
test('connection subscription is removed on unload',async()=>{
  const x=await setup({user:()=>null});assert.ok(x.subscriptions.has('CONNECTION_OPEN'));x.plugin.onUnload();assert.equal(x.subscriptions.size,0);
});
test('a newer track wins without optional album data and uses epoch milliseconds',async()=>{
  let name='First';const x=await setup({storage:{username:'listener',apiKey:'a'.repeat(32),showTimestamp:true}, fetcher:async()=>response(track(name))});assert.ok(x.events[0].activity.timestamps.start>1e12);
  name='Second';await x.poll();assert.equal(x.events.at(-1).activity.name,'Second');
});
test('missing setup does not send network requests; settings remains accessible',async()=>{
  let calls=0;const x=await setup({storage:{},fetcher:async()=>{calls++;return response(track())}});assert.equal(calls,0);assert.equal(x.plugin.settings().type,'ScrollView');
});
const publicPage = (marker = true) => '<section id="recent-tracks-section"><table class="chartlist"><tr class="chartlist-row '+(marker?'chartlist-row--now-scrobbling':'')+'"><td class="chartlist-name"><a href="/music/a/_/b">You &amp; I &#x2665;</a></td><td class="chartlist-artist"><a href="/music/a">An &lt;Artist&gt;</a></td></tr></table></section>';
test('blank key uses only public profile and publishes only an explicit live row',async()=>{
  let playing=true;
  const x=await setup({storage:{username:'listener'},fetcher:async(url,opts)=>{
    assert.equal(url,'https://www.last.fm/user/listener');assert.equal(opts.credentials,'omit');
    return {ok:true,text:async()=>publicPage(playing)};
  }});
  assert.equal(x.events[0].activity.name,'You & I ♥');assert.equal(x.events[0].activity.state,'An <Artist>');
  playing=false;await x.poll();assert.equal(x.events.at(-1).activity,null);
});
test('missing recent tracks does not turn unrelated live-looking markup into music',async()=>{
  const x=await setup({storage:{username:'listener'},fetcher:async()=>({ok:true,text:async()=>publicPage().replace('recent-tracks-section','elsewhere')})});
  assert.equal(x.events.length,0);
});
test('Pro-required API reply falls back to public profile',async()=>{
  const calls=[];
  const x=await setup({fetcher:async url=>{calls.push(url);return calls.length===1?{ok:false,status:403,json:async()=>({error:33})}:{ok:true,text:async()=>publicPage()}}});
  assert.equal(calls.length,2);assert.equal(x.events[0].activity.name,'You & I ♥');
});
test('maintenance HTML served with HTTP 200 is not a privacy warning',async()=>{
  const x=await setup({storage:{username:'listener'},fetcher:async()=>({ok:true,text:async()=>'<title>Last.fm - Temporarily Unavailable</title><h1>Temporarily unavailable</h1>'})});
  assert.match(JSON.stringify(x.plugin.settings()),/temporarily unavailable/i);
  assert.doesNotMatch(JSON.stringify(x.plugin.settings()),/check your profile visibility/i);
});
test('an unrecognized profile page tries the public library without using old scrobbles',async()=>{
  let playing=true;
  const requests=[];
  const x=await setup({storage:{username:'listener'},fetcher:async(url)=>{
    requests.push(url);
    return {ok:true,text:async()=>url.endsWith('/library')?
      publicPage(playing).replace('id="recent-tracks-section"','class="tracklist-section"'):'<html><title>Listener | Last.fm</title></html>'};
  }});
  assert.equal(requests.length,2); assert.equal(x.events[0].activity.name,'You & I ♥');
  playing=false;await x.poll();assert.equal(x.events.at(-1).activity,null);
});
test('Vencord-style chartlist works without the profile section wrapper or relative links',async()=>{
  const html='<html><title>Listener | Last.fm</title><table class="chartlist"><tr class="chartlist-row--now-scrobbling"><td class="chartlist-name"><a href="https://www.last.fm/music/a/_/b" title="Live &amp; Loud">Short</a></td><td class="chartlist-artist"><a title="The Artist" href="/music/a">Artist</a></td></tr></table></html>';
  const requests=[];
  const x=await setup({storage:{username:'listener'},fetcher:async(url)=>{requests.push(url);return {ok:true,text:async()=>html};}});
  assert.equal(requests.length,1);
  assert.equal(x.events[0].activity.name,'Live & Loud');assert.equal(x.events[0].activity.state,'The Artist');
});
test('unrecognized response reports safe diagnostics, never the HTML or URL',async()=>{
  const x=await setup({storage:{username:'listener'},fetcher:async()=>({ok:true,status:200,url:'https://www.last.fm/other?secret=dont-show',text:async()=>'<html><title>Unrecognized | Example</title>private-body</html>'})});
  const view=JSON.stringify(x.plugin.settings());
  assert.match(view,/Profile: HTTP 200, other path, 62 chars, no track markers/);
  assert.doesNotMatch(view,/private-body|dont-show|Unrecognized/);
});
test('public profile requests HTML and classifies short verification replies without retrying another route',async()=>{
  const calls=[];
  const x=await setup({storage:{username:'listener'},fetcher:async(url,options)=>{
    calls.push([url,options]);
    return {ok:true,status:200,url,headers:{get:name=>name==='content-type'?'text/html; charset=utf-8':null},
      text:async()=>'<html><title>Verification required</title><div>Do not print this body</div></html>'};
  }});
  assert.equal(calls.length,1);
  assert.match(calls[0][1].headers.Accept,/^text\/html/);
  const view=JSON.stringify(x.plugin.settings());
  assert.match(view,/text\/html, verification page/);
  assert.doesNotMatch(view,/Do not print this body/);
});
test('Copy logs copies the latest safe profile summary but not the username, URL or body',async()=>{
  let copied;
  const x=await setup({storage:{username:'private-user-123'},clipboard:{setString:s=>{copied=s;}},fetcher:async()=>({ok:true,status:200,url:'https://www.last.fm/other?secret=dont-show',text:async()=>'<html><title>Example</title><noscript>Please enable JavaScript</noscript>private-body</html>'})});
  const button=x.plugin.settings().children.find(n=>n?.type==='Pressable' && n.children[0].children[0]==='Copy logs');
  assert.ok(button);
  await button.props.onPress();
  assert.match(copied,/Last\.fm for Revenge 0\.1\.8/);
  assert.match(copied,/Profile: HTTP 200/);
  assert.match(copied,/mentions JavaScript/);
  assert.doesNotMatch(copied,/private-user-123|dont-show|private-body|<noscript>/);
});
test('classic Revenge bundle avoids unsupported async arrow syntax',()=>{
  assert.doesNotMatch(src,/\basync\s*(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/);
});
