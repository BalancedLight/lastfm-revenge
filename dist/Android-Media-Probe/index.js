(function () {
  "use strict";
  const { React, ReactNative: RN, FluxDispatcher: flux } = vendetta.metro.common;
  const h = React.createElement;
  const title = "Android Media Test";
  const artist = "Synthetic local track";
  const payload = JSON.stringify({title, artist});
  const socketId = "BalancedLight.AndroidMediaProbe";
  const pid = 2313;
  let cancelRead, clearTimer, published = false;
  function dispatch(activity) {
    flux.dispatch({type: "LOCAL_ACTIVITY_UPDATE", pid, socketId, activity});
  }
  function clear() {
    if (clearTimer !== undefined) clearTimeout(clearTimer);
    clearTimer = undefined;
    if (published) { dispatch(null); published = false; }
  }
  function stopRead() {
    const cancel = cancelRead;
    cancelRead = undefined;
    if (cancel) cancel();
  }
  function release(value) {
    try { if (value && typeof value.close === "function") value.close(); } catch {}
  }
  function run(report) {
    stopRead();
    clear();
    let original, url, xhr, reader, result, timeout;
    let done = false;
    function finish(message) {
      if (done) return;
      done = true;
      cancelRead = undefined;
      if (timeout !== undefined) clearTimeout(timeout);
      if (xhr) {
        xhr.onload = xhr.onerror = xhr.onabort = null;
        try { if (xhr.readyState !== 4) xhr.abort(); } catch {}
      }
      if (reader) {
        reader.onload = reader.onerror = null;
        try { if (reader.readyState === 1) reader.abort(); } catch {}
      }
      release(result);
      try { if (url) URL.revokeObjectURL(url); } catch {}
      release(original);
      if (message) report(message);
    }
    cancelRead = () => finish();
    try {
      original = new Blob([payload], {type: "application/json"});
      url = URL.createObjectURL(original);
      if (typeof url !== "string" || url.indexOf("content://") !== 0) {
        finish("No Android content:// URL from this build. Nothing was posted.");
        return;
      }
      xhr = new XMLHttpRequest();
      xhr.open("GET", url, true);
      xhr.responseType = "blob";
      xhr.onerror = xhr.onabort = () => finish("Android content:// read failed. Nothing was posted.");
      xhr.onload = () => {
        if (done) return;
        try {
          result = xhr.response;
          if (!result) { finish("Android returned no test data. Nothing was posted."); return; }
          reader = new FileReader();
          reader.onerror = () => finish("Android returned data but could not decode it. Nothing was posted.");
          reader.onload = () => {
            if (done) return;
            if (reader.result !== payload) { finish("Test data did not match. Nothing was posted."); return; }
            try {
              try { vendetta.metro.findByProps("SET_ACTIVITY"); } catch {}
              dispatch({name: title, details: title, state: artist, type: 2, status_display_type: 1,
                application_id: "1054951789318909972", flags: 0});
              published = true;
              clearTimer = setTimeout(() => { try { clear(); } catch {} }, 30000);
              finish("PASS: local Android content read. Fake track sent to Discord for 30 seconds.");
            } catch { finish("PASS: local Android content read. Discord activity dispatch failed."); }
          };
          reader.readAsText(result);
        } catch { finish("Android returned data but could not decode it. Nothing was posted."); }
      };
      timeout = setTimeout(() => finish("Android content:// read timed out. Nothing was posted."), 5000);
      xhr.send();
    } catch { finish("This build could not start the Android content test. Nothing was posted."); }
  }
  function Settings() {
    const [feedback, setFeedback] = React.useState("Ready.");
    React.useEffect(() => () => stopRead(), []);
    const button = (label, action) => h(RN.Pressable, {onPress: action, accessibilityRole: "button",
      style: {padding: 14, marginBottom: 12, borderRadius: 8, backgroundColor: "#4752c4"}},
      h(RN.Text, {style: {color: "#fff"}}, label));
    const fg = (RN.useColorScheme?.() ?? "dark") === "dark" ? "#f2f3f5" : "#17191c";
    return h(RN.ScrollView, {contentContainerStyle: {padding: 16}},
      button("Run fake-track test", () => {
        setFeedback("Reading a fake track from Android…");
        try { run(setFeedback); } catch { setFeedback("Could not start the test."); }
      }),
      button("Clear test status", () => {
        stopRead();
        try { clear(); setFeedback("Test stopped. Test activity cleared."); }
        catch { setFeedback("Discord rejected the clear request."); }
      }),
      h(RN.Text, {selectable: true, style: {color: fg}}, feedback));
  }
  return {settings: Settings, onUnload() { stopRead(); try { clear(); } catch {} }};
})()
