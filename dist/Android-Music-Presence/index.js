((function () {
  "use strict";
  var metro = vendetta.metro, common = metro.common;
  var React = common.React, RN = common.ReactNative, h = React.createElement;
  var URI = "content://com.crane.notivault.presence/current";
  var active = false, timer, cancelRead, key = "", status = "Waiting for NotiVault.";
  var connection, republish = false;
  function dispatch(activity) {
    common.FluxDispatcher.dispatch({type:"LOCAL_ACTIVITY_UPDATE", pid:2314, socketId:"BalancedLight.AndroidMusic", activity:activity});
  }
  function clear() { if (key) { dispatch(null); key = ""; } }
  function tidy(s) { return typeof s === "string" ? s.trim().slice(0,256) : ""; }
  function receive(data) {
    var title = tidy(data && data.title), artist = tidy(data && data.artist);
    if (data && data.status === "playing" && title) {
      var next = JSON.stringify([title,artist]);
      if (republish || key !== next) {
        dispatch({name:title,details:title,state:artist,type:2,status_display_type:1,
          application_id:"1054951789318909972",flags:0});
        key = next;
        republish = false;
      }
      status = "Publishing: " + title + (artist ? " · " + artist : "");
    } else {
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
    return h(RN.ScrollView,{contentContainerStyle:{padding:16}},h(RN.Text,{
      selectable:true,style:{color:dark?"#f2f3f5":"#17191c"}},ui[0]));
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
    clearTimeout(timer);
    if (cancelRead) cancelRead();
    try { common.FluxDispatcher.unsubscribe("CONNECTION_OPEN",connection); } catch (e) {}
    try { clear(); } catch (e) {}
  }};
})())
