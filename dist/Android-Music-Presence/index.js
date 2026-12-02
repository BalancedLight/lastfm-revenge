((function () {
  "use strict";
  var metro = vendetta.metro, common = metro.common;
  var React = common.React, RN = common.ReactNative, h = React.createElement;
  var URI = "content://com.crane.notivault.presence/current";
  var active = false, timer, cancelRead, key = "", status = "Waiting for NotiVault.";
  var connection, republish = false;
  var preferences=vendetta.plugin && vendetta.plugin.storage || {};
  function enabled(name) { return preferences[name]!==false; }
  var APP_ID="1054951789318909972";
  var lastUrl="", coverAsset="", coverRetry=0;
  function checkedUrl(value) {
    var url=typeof value==="string"?value.trim():"";
    if(url.length>2048||!/^https:\/\/(?:[a-z0-9-]+\.)+[a-z]{2,63}\/[^\s?#]+$/i.test(url))return "";
    if(/\.(?:localhost|local|internal|test|example|invalid)\//i.test(url))return "";
    return url;
  }
  function assetFor(url) {
    if(lastUrl!==url){lastUrl=url;coverAsset="";coverRetry=0;}
    if(!url || coverAsset || Date.now()<coverRetry)return coverAsset;
    coverRetry=Date.now()+60000;
    try {
      var manager=metro.findByProps("getAssetIds");
      if(!manager || typeof manager.fetchAssetIds!=="function")return "";
      Promise.resolve(manager.fetchAssetIds(APP_ID,[url])).then(function (result) {
        var asset=result && result[0];
        if(active && lastUrl===url && typeof asset==="string" && /^(?:mp:external\/[^\s]{1,1024}|[0-9]{1,32})$/.test(asset))coverAsset=asset;
      },function () {});
    } catch(e) {}
    return coverAsset;
  }
  function dispatch(activity) {
    common.FluxDispatcher.dispatch({type:"LOCAL_ACTIVITY_UPDATE", pid:2314, socketId:"BalancedLight.AndroidMusic", activity:activity});
  }
  function clear() { if (key) { dispatch(null); key = ""; } }
  function tidy(s) { return typeof s === "string" ? s.trim().slice(0,256) : ""; }
  function receive(data) {
    var title = tidy(data && data.title), artist = tidy(data && data.artist), album=tidy(data && data.album);
    if (data && data.status === "playing" && title) {
      var url=enabled("showArtwork")?checkedUrl(data.coverUrl):"", asset=assetFor(url);
      var byLine=artist&&enabled("showArtist")?"by "+artist:"";
      var onLine=album&&enabled("showAlbum")?"on "+album:"";
      var second=asset ? byLine : (byLine && onLine ? byLine+" · "+onLine : byLine||onLine);
      var next = JSON.stringify([title,second,onLine,asset]);
      if (republish || key !== next) {
        var activity={name:title,details:title.slice(0,128),type:2,status_display_type:0,application_id:APP_ID,flags:0};
        if(second)activity.state=second.slice(0,128);
        if(asset) {
          activity.assets={large_image:asset};
          if(onLine)activity.assets.large_text=onLine.slice(0,128);
        }
        dispatch(activity);
        key = next;
        republish = false;
      }
      status = "Publishing: " + title + (byLine ? "\n"+byLine : "") + (onLine ? "\n"+onLine : "") + (album?"":"\nNo album tag received from the player.") +
        (!enabled("showArtwork")?"\nArtwork hidden.":asset?"\nCover sent to Discord.":url?"\nWaiting for Discord to resolve the cover.":
          data.coverStatus==="uploading"?"\nUploading cover to your relay.":
          data.coverStatus==="no_cover"?"\nThe player supplied no cover.":
          data.coverStatus==="bad_key"?"\nThe relay rejected its upload key.":
          data.coverStatus==="bad_image"?"\nThe relay rejected this cover image.":
          data.coverStatus==="unreachable"?"\nCould not reach the cover relay. It will retry.":
          /^relay_http_/.test(data.coverStatus||"")?"\nCover relay returned HTTP "+data.coverStatus.slice(11)+".":
          "\nSet up automatic album art in NotiVault if you want covers.");
    } else {
      lastUrl="";coverAsset="";coverRetry=0;
      clear();
      var state = data && data.status;
      if (state === "idle") status = "Waiting for playback in your selected app.";
      else if (state === "select_source") status = "Pick a music source in NotiVault.";
      else if (state === "notification_access_off") status = "Enable NotiVault's Android notification access.";
      else if (state === "media_unavailable") status = "Android media sessions are unavailable.";
      else status = "Cannot read NotiVault. In Options → Discord music status, allow or reconnect this Revenge app.";
    }
  }
  function poll() {
    if (!active || cancelRead) return;
    var xhr, reader, deadline, done = false, warmup;
    function finish(data) {
      if (done) return;
      done = true;
      cancelRead = undefined;
      clearTimeout(deadline);
      if (xhr) {
        xhr.onload = xhr.onerror = xhr.onabort = null;
        if (xhr.readyState !== 4) try { xhr.abort(); } catch (e) {}
      }
      if (reader) {
        reader.onload = reader.onerror = null;
        if (reader.readyState === 1) try { reader.abort(); } catch (e) {}
      }
      try {
        if (xhr && xhr.response && typeof xhr.response.close === "function") xhr.response.close();
      } catch (e) {}
      try { if (warmup && typeof warmup.close === "function") warmup.close(); } catch (e) {}
      if (!active) return;
      try { receive(data); } catch (e) {status = "Discord activity update failed; retrying.";}
      timer = setTimeout(poll,4000);
    }
    cancelRead = finish;
    deadline = setTimeout(finish,3500);
    try {
      // Ensure React Native initializes Blob support, without creating an object URL.
      warmup = new Blob([""]);
      xhr = new XMLHttpRequest();
      xhr.open("GET",URI,true);
      xhr.responseType = "blob";
      xhr.onerror = xhr.onabort = function () { finish(); };
      xhr.onload = function () {
        if (done) return;
        try {
          if (!xhr.response) { finish(); return; }
          reader = new FileReader();
          reader.onerror = function () { finish(); };
          reader.onload = function () {
            var parsed;
            try {
              if (typeof reader.result === "string" && reader.result.length <= 4096) parsed = JSON.parse(reader.result);
            } catch (e) {}
            finish(parsed);
          };
          reader.readAsText(xhr.response);
        } catch (e) { finish(); }
      };
      xhr.send();
    } catch (e) { finish(); }
  }
  function settings() {
    var ui = React.useState(status);
    React.useEffect(function () {
      var disposed = false, tick;
      function refresh() { if (!disposed) { ui[1](status); tick = setTimeout(refresh,1000); } }
      refresh();
      return function () { disposed = true; clearTimeout(tick); };
    },[]);
    var dark = typeof RN.useColorScheme === "function" && RN.useColorScheme() === "dark";
    var fg=dark?"#f2f3f5":"#17191c";
    var redraw=React.useState(0);
    function toggle(label,field) {
      return h(RN.View,{style:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",paddingVertical:10}},
        h(RN.Text,{style:{color:fg}},label),
        h(RN.Switch,{accessibilityLabel:label,value:enabled(field),onValueChange:function(value){
          preferences[field]=value;republish=true;redraw[1](function(n){return n+1;});
        }}));
    }
    return h(RN.ScrollView,{contentContainerStyle:{padding:16}},
      h(RN.Text,{selectable:true,style:{color:fg,marginBottom:12}},ui[0]),
      toggle("Show artist","showArtist"),
      toggle("Show album","showAlbum"),
      toggle("Show cover artwork","showArtwork"),
      h(RN.Text,{style:{color:fg,marginTop:10}},"Artwork is automatic when the NotiVault relay is configured. Turn off uploads in NotiVault."));

  }
  return {settings:settings,onLoad:function () {
    if (active) return;
    active = true;
    try { metro.findByProps("SET_ACTIVITY"); } catch (e) {}
    connection = function () { republish = true; };
    try { common.FluxDispatcher.subscribe("CONNECTION_OPEN",connection); } catch (e) {}
    poll();
  },onUnload:function () {
    active = false;
    lastUrl="";coverAsset="";coverRetry=0;
    clearTimeout(timer);
    if (cancelRead) cancelRead();
    try { common.FluxDispatcher.unsubscribe("CONNECTION_OPEN",connection); } catch (e) {}
    try { clear(); } catch (e) {}
  }};
})())
