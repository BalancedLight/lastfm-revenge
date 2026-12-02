((function () {
  "use strict";
  var common = vendetta.metro.common;
  var React = common.React, RN = common.ReactNative, flux = common.FluxDispatcher;
  var h = React.createElement;
  var title = "Android Media Test";
  var artist = "Synthetic local track";
  var payload = JSON.stringify({title: title, artist: artist});
  var socketId = "BalancedLight.AndroidMediaProbe";
  var pid = 2313;
  var cancelRead, clearTimer, published = false;
  function dispatch(activity) {
    flux.dispatch({type: "LOCAL_ACTIVITY_UPDATE", pid: pid, socketId: socketId, activity: activity});
  }
  function publishTest() {
    try { vendetta.metro.findByProps("SET_ACTIVITY"); } catch (error) {}
    dispatch({name: title, details: title, state: artist, type: 2, status_display_type: 1,
      application_id: "1054951789318909972", flags: 0});
    published = true;
    clearTimer = setTimeout(function () { try { clear(); } catch (error) {} }, 30000);
  }
  function clear() {
    if (clearTimer !== undefined) clearTimeout(clearTimer);
    clearTimer = undefined;
    if (published) { dispatch(null); published = false; }
  }
  function stopRead() {
    var cancel = cancelRead;
    cancelRead = undefined;
    if (cancel) cancel();
  }
  function release(value) {
    try { if (value && typeof value.close === "function") value.close(); } catch (error) {}
  }
  function run(report) {
    stopRead();
    clear();
    var original, url, xhr, reader, result, timeout;
    var done = false;
    function finish(message) {
      if (done) return;
      done = true;
      cancelRead = undefined;
      if (timeout !== undefined) clearTimeout(timeout);
      if (xhr) {
        xhr.onload = xhr.onerror = xhr.onabort = null;
        try { if (xhr.readyState !== 4) xhr.abort(); } catch (error) {}
      }
      if (reader) {
        reader.onload = reader.onerror = null;
        try { if (reader.readyState === 1) reader.abort(); } catch (error) {}
      }
      release(result);
      try { if (url) URL.revokeObjectURL(url); } catch (error) {}
      release(original);
      if (message) report(message);
    }
    cancelRead = function () { finish(); };
    var stage = "Create test data";
    try {
      original = new Blob([payload], {type: "application/json"});
      stage = "Create local Android URL";
      url = URL.createObjectURL(original);
      if (typeof url !== "string" || url.indexOf("content://") !== 0) {
        finish("No Android content:// URL from this build. Nothing was posted.");
        return;
      }
      stage = "Open Android content read";
      xhr = new XMLHttpRequest();
      xhr.open("GET", url, true);
      xhr.responseType = "blob";
      xhr.onerror = xhr.onabort = function () { finish("Android content:// read failed. Nothing was posted."); };
      xhr.onload = function () {
        if (done) return;
        try {
          result = xhr.response;
          if (!result) { finish("Android returned no test data. Nothing was posted."); return; }
          reader = new FileReader();
          reader.onerror = function () { finish("Android returned data but could not decode it. Nothing was posted."); };
          reader.onload = function () {
            if (done) return;
            if (reader.result !== payload) { finish("Test data did not match. Nothing was posted."); return; }
            try {
              publishTest();
              finish("PASS: local Android content read. Fake track sent to Discord for 30 seconds.");
            } catch (error) { finish("PASS: local Android content read. Discord activity dispatch failed."); }
          };
          reader.readAsText(result);
        } catch (error) { finish("Android returned data but could not decode it. Nothing was posted."); }
      };
      timeout = setTimeout(function () { finish("Android content:// read timed out. Nothing was posted."); }, 5000);
      stage = "Send Android content read";
      xhr.send();
    } catch (error) { finish(stage + " failed. Nothing was posted."); }
  }
  function Settings() {
    var feedbackState = React.useState("Ready (0.1.2).");
    var feedback = feedbackState[0], setFeedback = feedbackState[1];
    React.useEffect(function () { return stopRead; }, []);
    var button = function (label, action) { return h(RN.Pressable, {onPress: action, accessibilityRole: "button",
      style: {padding: 14, marginBottom: 12, borderRadius: 8, backgroundColor: "#4752c4"}},
      h(RN.Text, {style: {color: "#fff"}}, label)); };
    var fg = ((typeof RN.useColorScheme === "function" && RN.useColorScheme()) || "dark") === "dark" ? "#f2f3f5" : "#17191c";
    return h(RN.ScrollView, {contentContainerStyle: {padding: 16}},
      button("Run fake-track test", function () {
        setFeedback("Reading a fake track from Android…");
        try { run(setFeedback); } catch (error) { setFeedback("Could not start the test."); }
      }),
      button("Clear test status", function () {
        stopRead();
        try { clear(); setFeedback("Test stopped. Test activity cleared."); }
        catch (error) { setFeedback("Discord rejected the clear request."); }
      }),
      button("Test Discord status only", function () {
        stopRead();
        try {
          clear();
          publishTest();
          setFeedback("Sent Android Media Test to Discord for 30 seconds. Check your profile.");
        } catch (error) { setFeedback("Discord rejected the test status."); }
      }),
      h(RN.Text, {selectable: true, style: {color: fg}}, feedback));
  }
  return {settings: Settings, onUnload: function () { stopRead(); try { clear(); } catch (error) {} }};
})())
