(/*!
 * Last.fm for Revenge. Based on amsryq/letup's Last.fm plugin.
 * SPDX-License-Identifier: GPL-3.0-only
 */
(function () {
  "use strict";
  const { metro, plugin } = vendetta;
  const { React, ReactNative: RN, FluxDispatcher: flux } = metro.common;
  const storage = plugin.storage;
  const APP_ID = "1054951789318909972";
  const VERSION = "0.1.8";
  const SOCKET = "Last.fm.Revenge.Personal";
  const h = React.createElement;

  let active = false, revision = 0, scheduled, request, requestDeadline, connection;
  let published = null, lastKey = "", failures = 0;
  let pageTrace = [];
  let status = "Enter a Last.fm username to get started.";
  const clean = value => typeof value === "string" ? Array.from(value.trim()).slice(0, 128).join("") : "";
  const lookupStore = name => { try { return metro.findByStoreName(name); } catch { return undefined; } };
  const config = () => ({
    username: clean(storage.username),
    apiKey: clean(storage.apiKey),
    interval: Math.max(15, Math.min(120, Math.round(Number(storage.interval) || 20))) * 1000,
    showTimestamp: storage.showTimestamp === true,
    preferSpotify: storage.preferSpotify !== false,
  });

  function publish(activity) {
    flux.dispatch({ type: "LOCAL_ACTIVITY_UPDATE", activity, pid: 2312, socketId: SOCKET });
    published = activity;
  }

  function clear() {
    lastKey = "";
    if (published !== null) publish(null);
  }

  function cancel() {
    revision++;
    if (scheduled !== undefined) clearTimeout(scheduled);
    scheduled = undefined;
    if (requestDeadline !== undefined) clearTimeout(requestDeadline);
    requestDeadline = undefined;
    request?.abort();
    request = undefined;
  }

  function disconnect() {
    if (!connection) return;
    const cb = connection;
    connection = undefined;
    flux.unsubscribe?.("CONNECTION_OPEN", cb);
  }

  function spotifyPlaying() {
    try {
      const store = lookupStore("SelfPresenceStore");
      const isSpotify = a => a?.type === 2 && Boolean(a.sync_id) && a.application_id !== APP_ID;
      return Boolean(store?.findActivity?.(isSpotify) ?? store?.getActivities?.()?.some?.(isSpotify));
    } catch { return false; }
  }

  function fromHtml(value) {
    const named = {amp:"&",lt:"<",gt:">",quot:'"',apos:"'",nbsp:" ",ndash:"–",mdash:"—",hellip:"…",rsquo:"’",lsquo:"‘",rdquo:"”",ldquo:"“"};
    return clean(value.replace(/<[^>]*>/g,"").replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, key) => {
      if (key[0] !== "#") return Object.prototype.hasOwnProperty.call(named,key) ? named[key] : all;
      const n = key[1]?.toLowerCase() === "x" ? parseInt(key.slice(2),16) : Number(key.slice(1));
      return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : all;
    }).replace(/\s+/g," "));
  }

  async function readPublicPage(url, signal, report) {
    const res = await fetch(url, {signal,credentials:"omit",cache:"no-store",headers:{Accept:"text/html, application/xhtml+xml;q=0.9","Cache-Control":"no-cache"}});
    const mimeRaw = res.headers?.get?.("content-type")?.split(";")[0]?.trim()?.toLowerCase();
    const mime = /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(mimeRaw ?? "") ? mimeRaw : null;
    const label = url.endsWith("/library") ? "Library" : "Profile";
    const route = !res.url ? "path unavailable" : res.url.split(/[?#]/,1)[0] === url ? "expected path" : "other path";
    const meta = label + ": HTTP " + (Number(res.status) || "unknown") + ", " + route;
    if (!res.ok) report(meta);
    if (res.status === 404) throw new Error("Check the Last.fm username.");
    if (res.status === 429) throw new Error("Last.fm is rate limiting requests.");
    if (res.status >= 500 && res.status <= 600) throw new Error("Last.fm public profile is temporarily unavailable. Retrying automatically.");
    if (!res.ok) throw new Error("Last.fm public profile request failed (HTTP " + Number(res.status) + ").");
    const html = await res.text();
    const flags = [];
    if (/\brecent-tracks-section\b/i.test(html)) flags.push("recent section");
    if (/\btracklist-section\b/i.test(html)) flags.push("library section");
    if (/\bchartlist\b/i.test(html)) flags.push("track table");
    if (/\bchartlist-row--now-scrobbling\b/i.test(html)) flags.push("live row");
    if (/\b(?:enable|requires?|turn on)\s+javascript\b/i.test(html)) flags.push("mentions JavaScript");
    if (/<noscript\b/i.test(html)) flags.push("noscript tag");
    const title = fromHtml(/<title\b[^>]*>([^<]*)<\/title>/i.exec(html)?.[1] ?? "");
    const maintenance = /<(?:title|h1)\b[^>]*>[^<]*temporarily unavailable/i.test(html);
    const verification = /\b(?:captcha|verif(?:y|ication)|just a moment|access denied)\b/i.test(title)
      || /\/(?:cdn-cgi\/challenge-platform|captcha\/challenge)\b/i.test(html);
    const signIn = /\b(?:log in|sign in)\b/i.test(title)
      || (typeof res.url === "string" && /\/(?:login|signin)(?:[/?#]|$)/i.test(res.url));
    const kind = verification ? "verification page" : signIn ? "sign-in page" : maintenance ? "maintenance page" : null;
    const fingerprint = meta + ", " + html.length + " chars" + (mime ? ", " + mime : "")
      + ", " + (flags.join("/") || "no track markers") + (kind ? ", " + kind : "");
    report(kind && mime ? fingerprint.replace(", "+mime+", no track markers, "+kind, ", "+mime+", "+kind+", no track markers") : fingerprint);
    if (maintenance) throw new Error("Last.fm public profile is temporarily unavailable. Retrying automatically.");
    if (verification || signIn) {
      const error = new Error(verification ? "Last.fm returned a verification page to Revenge. Automatic checks paused." : "Last.fm asked Revenge to sign in. Automatic checks paused.");
      error.pausePolling = true;
      throw error;
    }
    return {html,title};
  }

  async function fetchPublicTrack(cfg, signal, report) {
    const url = "https://www.last.fm/user/" + encodeURIComponent(cfg.username);
    const profile = await readPublicPage(url, signal, report);
    let section = /<section\b[^>]*\bid\s*=\s*["']recent-tracks-section["'][^>]*>([\s\S]*?)<\/section>/i.exec(profile.html)?.[1];
    if (section == null && /\|\s*Last\.fm$/i.test(profile.title)) {
      // Desktop Vencord looks for the first chartlist, not an outer section ID.
      // Still require a live row, never a timestamped scrobble from another chart.
      for (const [,attrs,body] of profile.html.matchAll(/<table\b([^>]*)>([\s\S]*?)<\/table>/gi)) {
        const tokens = /\bclass\s*=\s*(["'])([\s\S]*?)\1/i.exec(attrs)?.[2]?.split(/\s+/) ?? [];
        if (!tokens.includes("chartlist")) continue;
        if (/\bchartlist-row--now-scrobbling\b/.test(body)) section = body;
        break;
      }
    }
    if (section == null && /\|\s*Last\.fm$/i.test(profile.title)) {
      const library = await readPublicPage(url + "/library", signal, report);
      section = /<section\b[^>]*\bclass\s*=\s*["'][^"']*\btracklist-section\b[^"']*["'][^>]*>([\s\S]*?)<\/section>/i.exec(library.html)?.[1];
    }
    if (section == null) throw new Error("Last.fm returned a page without readable Recent Tracks. Open your profile in a private tab while playing a track to compare.");
    const rows = section.matchAll(/<tr\b([^>]*)>([\s\S]*?)<\/tr>/gi);
    for (const [,attrs,body] of rows) {
      const classes = /\bclass\s*=\s*(["'])([\s\S]*?)\1/i.exec(attrs)?.[2]?.split(/\s+/) ?? [];
      if (!classes.includes("chartlist-row--now-scrobbling")) continue;
      const cell = (flag) => {
        for (const [,cellAttrs,contents] of body.matchAll(/<td\b([^>]*)>([\s\S]*?)<\/td>/gi)) {
          const tokens = /\bclass\s*=\s*(["'])([\s\S]*?)\1/i.exec(cellAttrs)?.[2]?.split(/\s+/) ?? [];
          if (!tokens.includes(flag)) continue;
          const link = /<a\b([^>]*\bhref\s*=\s*["'](?:https:\/\/www\.last\.fm)?\/music\/[^"']*["'][^>]*)>([\s\S]*?)<\/a>/i.exec(contents);
          const title = link && /(?:^|\s)title\s*=\s*(["'])([\s\S]*?)\1/i.exec(link[1])?.[2];
          return link ? fromHtml(title || link[2]) : "";
        }
        return "";
      };
      const name = cell("chartlist-name");
      if (!name) throw new Error("Last.fm returned a live row without a readable title.");
      return {name,artist:cell("chartlist-artist"),album:""};
    }
    return null;
  }

  async function fetchTrack(cfg, signal, report) {
    if (!cfg.apiKey) return fetchPublicTrack(cfg,signal,report);
    const query = new URLSearchParams({method:"user.getrecenttracks",user:cfg.username,api_key:cfg.apiKey,format:"json",limit:"1"});
    const res = await fetch("https://ws.audioscrobbler.com/2.0/?" + query.toString(), {signal,credentials:"omit"});
    let json;
    try { json = await res.json(); } catch { /* HTTP errors may not be JSON. */ }
    if (json?.error === 33 || json?.error === 10 || res.status === 403) return fetchPublicTrack(cfg,signal,report);
    if (!res.ok) throw new Error("Last.fm request failed (HTTP " + Number(res.status) + ").");
    if (json?.error) {
      const hints = {6:"Check the Last.fm username.",29:"Last.fm is rate limiting requests."};
      throw new Error(hints[json.error] || "Last.fm returned an API error.");
    }
    const tracks = json?.recenttracks?.track;
    if (!Array.isArray(tracks)) throw new Error("Last.fm returned an unexpected response.");
    const t = tracks.find(item => item?.["@attr"]?.nowplaying === "true" || item?.["@attr"]?.nowplaying === true);
    if (!t) return null;
    const name = clean(t.name);
    if (!name) throw new Error("Last.fm returned a track without a title.");
    return { name, artist:clean(t.artist?.["#text"] ?? t.artist?.name ?? t.artist), album:clean(t.album?.["#text"] ?? t.album) };
  }

  async function poll(run, cfg) {
    if (!active || revision !== run) return;
    let deadline, local, pausePolling = false;
    const trace = [];
    try {
      if (cfg.preferSpotify && spotifyPlaying()) {
        clear();
        failures = 0;
        status = "Spotify presence is active.";
        return;
      }
      local = typeof AbortController === "function" ? new AbortController() : undefined;
      request = local;
      const timeout = new Promise((_, reject) => {
        requestDeadline = deadline = setTimeout(() => {
          reject(new Error("Last.fm did not respond in time."));
          local?.abort();
        }, 10000);
      });
      const track = await Promise.race([fetchTrack(cfg, local?.signal, line => { if (active && revision === run) trace.push(line); }),timeout]);
      if (!active || revision !== run) return;
      if (!track || (cfg.preferSpotify && spotifyPlaying())) {
        clear();
        status = track ? "Spotify presence is active." : "Last.fm reports no track playing.";
      } else {
        const key = JSON.stringify([track.name, track.artist, track.album]);
        if (key !== lastKey) {
          const activity = {
            name: track.name, details: track.name, type: 2, status_display_type: 1,
            application_id: APP_ID, flags: 0,
          };
          if (track.artist) activity.state = track.artist;
          if (cfg.showTimestamp) activity.timestamps = {start:Date.now()};
          publish(activity);
          lastKey = key;
        }
        status = "Activity sent to Discord.";
      }
      failures = 0;
    } catch (error) {
      if (!active || revision !== run) return;
      pausePolling = error?.pausePolling === true;
      failures++;
      if (pausePolling || failures >= 2) { try { clear(); } catch {} }
      // Never log the request URL, credentials, or raw network errors.
      const message = String(error?.message ?? "");
      status = /^(Last\.fm (request failed|returned|rejected|is rate|did not|public|asked)|Check the Last\.fm username)/.test(message)
        ? message : "Could not refresh presence. Retrying automatically.";
    } finally {
      if (deadline !== undefined) clearTimeout(deadline);
      if (active && revision === run) {
        request = undefined;
        requestDeadline = undefined;
        pageTrace = trace;
        if (!pausePolling) scheduled = setTimeout(() => { scheduled = undefined; void poll(run,cfg); },
          Math.min(300000,cfg.interval * 2 ** Math.max(0,Math.min(4,failures-1))));
      }
    }
  }

  function restart() {
    cancel();
    try { clear(); } catch {}
    failures = 0;
    if (!active) return;
    const cfg = config();
    if (!cfg.username) { status = "Enter a Last.fm username to get started."; return; }
    if (cfg.apiKey && !/^[a-f\d]{32}$/i.test(cfg.apiKey)) { status = "The Last.fm API key must be 32 hexadecimal characters."; return; }
    if (connection) { status = "Waiting for Discord to connect."; return; }
    status = "Checking Last.fm…";
    void poll(revision, cfg);
  }

  function Settings() {
    const [username, setUsername] = React.useState(storage.username ?? "");
    const [key, setKey] = React.useState(storage.apiKey ?? "");
    const [interval, setIntervalValue] = React.useState(String(storage.interval ?? 20));
    const [elapsed, setElapsed] = React.useState(storage.showTimestamp === true);
    const [spotify, setSpotify] = React.useState(storage.preferSpotify !== false);
    const [feedback, setFeedback] = React.useState("");
    const dark = (RN.useColorScheme?.() ?? "dark") === "dark";
    const fg = dark ? "#f2f3f5" : "#17191c";
    const surface = dark ? "#2b2d31" : "#e8e9ed";
    const label = (content, extra={}) => h(RN.Text,{style:{color:fg,fontSize:15,marginBottom:8,...extra}},content);
    const input = (title,value,onChangeText,extra={}) => h(RN.View,{style:{marginBottom:16}},
      label(title), h(RN.TextInput,{value,onChangeText,autoCapitalize:"none",autoCorrect:false,accessibilityLabel:title,
        style:{color:fg,backgroundColor:surface,padding:12,borderRadius:8},...extra}));
    const button = (title,onPress) => h(RN.Pressable,{onPress,accessibilityRole:"button",style:{padding:12,marginBottom:8,borderRadius:8,backgroundColor:"#4752c4"}},
      h(RN.Text,{style:{color:"#fff",fontSize:15}},title));
    const save = () => {
      if (key.trim() && !/^[a-f\d]{32}$/i.test(key.trim())) { setFeedback("Enter a 32-character Last.fm API key or leave it blank."); return; }
      if (!Number.isInteger(Number(interval)) || Number(interval)<15 || Number(interval)>120) { setFeedback("Pick a refresh interval between 15 and 120 seconds."); return; }
      storage.username=username.trim(); storage.apiKey=key.trim(); storage.interval=Number(interval);
      storage.showTimestamp=elapsed; storage.preferSpotify=spotify;
      restart();
      setFeedback(status);
    };
    const copyLogs = () => {
      const lines = ["Last.fm for Revenge " + VERSION, status, ...pageTrace].join("\n");
      const fallback = () => setFeedback("Clipboard unavailable. Press and hold the report to copy it.\n" + lines);
      try {
        const clipboard = metro.common.clipboard ?? RN.Clipboard;
        if (typeof clipboard?.setString === "function") {
          return Promise.resolve(clipboard.setString(lines)).then(
            () => setFeedback("Logs copied.\n" + lines),
            fallback
          );
        }
      } catch { /* Keep a selectable report if the clipboard module fails. */ }
      fallback();
    };
    return h(RN.ScrollView,{contentContainerStyle:{padding:16},keyboardShouldPersistTaps:"handled"},
      label("Last.fm for Revenge " + VERSION,{fontSize:21,fontWeight:"bold"}),
      input("Last.fm username",username,setUsername),
      input("Pro API key (optional; leave blank for public profile)",key,setKey,{secureTextEntry:true}),
      input("Refresh interval (15–120 seconds)",interval,setIntervalValue,{keyboardType:"number-pad"}),
      button("Show time since detected: "+(elapsed?"On":"Off"),()=>setElapsed(!elapsed)),
      button("Prefer Spotify status: "+(spotify?"On":"Off"),()=>setSpotify(!spotify)),
      button("Save & refresh",save),
      button("Check latest result",()=>setFeedback([status, ...pageTrace].join("\n"))),
      button("Copy logs",copyLogs),
      h(RN.Text,{selectable:true,style:{color:fg,fontSize:15,marginBottom:8}},feedback || [status, ...pageTrace].join("\n")),
      label("Your current track can appear to other Discord users according to your activity privacy settings."));
  }

  return {
    settings:Settings,
    onLoad() {
      if (active) return;
      active = true;
      // The legacy plugin initializes the activity module before dispatching.
      try { metro.findByProps("SET_ACTIVITY"); } catch {}
      const users = lookupStore("UserStore");
      if (users?.getCurrentUser && !users.getCurrentUser() && flux.subscribe) {
        connection = () => { disconnect(); restart(); };
        flux.subscribe("CONNECTION_OPEN",connection);
      }
      restart();
    },
    onUnload() {
      active = false;
      cancel();
      disconnect();
      try { clear(); } catch {}
    },
  };
})())
