# Last.fm for Revenge (classic)

Personal GPL-3.0 build based on [amsryq/letup](https://github.com/amsryq/letup/tree/2146f638984c917ea1f6cc89fca677ff3683ca80/plugins/Last.fm). Targets the **classic Revenge Vendetta plugin loader**, not Revenge Next's native plugin format.

- Sends Discord a Listening activity with the Last.fm song title in both the activity name and details, plus the artist in state. This is designed to avoid the generic “Listening to Music” label. The actual label and who can see it depend on the Discord client and activity privacy.
- Settings use plain React Native components, not the legacy Vendetta form/header components implicated by the unmount trace. The exact offending native view has not been confirmed on a device.
- Polling is sequential, retries temporary errors, clears this plugin's own activity when playback stops, handles a missing artist or album, and cancels stale work on disable. Optional elapsed time measures time since the track was detected, not the actual playback position.
- Reads **now playing from Last.fm**, not from Android's media session. Your player or scrobbler must send now-playing updates. The plugin omits album art rather than making presence depend on a second network call.

## Quick install in classic Revenge

1. Disable the old Last.fm plugin.
2. In Revenge, open **Settings → Plugins → +** and paste this URL:

   `https://raw.githubusercontent.com/BalancedLight/lastfm-revenge/refs/heads/main/dist/Last.fm/`

3. Open the new plugin's settings, enter your Last.fm username, and tap **Save & refresh**. Start a track in a player that sends a now-playing update to Last.fm. Leave the API key blank to read the public Recent Tracks section on your Last.fm profile. Your profile must show the track as **Scrobbling now**; a finished scrobble is never treated as live. The default refresh is 20 seconds.

## Optional local install


Built plugin files are in `dist/Last.fm`. The regular GitHub repository page is not an install URL: the classic loader fetches the manifest and JS as ordinary requests without GitHub credentials. Do not put a GitHub token in an install URL.

1. On a computer with Node.js and Android platform-tools, run `node serve.cjs` from this folder. The server only serves the two built files and binds to loopback by default.
2. With the phone connected by USB and authorized for ADB, run `adb reverse tcp:8787 tcp:8787`.
3. Disable the old Last.fm plugin to prevent competing activities. In Revenge's plugin installer paste `http://127.0.0.1:8787/Last.fm/`. If your build blocks HTTP, the fallback is to serve the same two files on a trusted private HTTPS host; don't weaken Android or expose credentials. Once installed, disable automatic updates for the plugin if the host won't stay running. The classic loader caches the installed code.
4. Open the plugin's settings, enter your scrobbling account's **Last.fm username**, and tap **Save & refresh**. Leave the optional API key blank for the public-profile mode. If you already have Last.fm Pro you can use your own API key. An API refusal falls back to the public profile.
5. Start a song, tap **Check latest result** after roughly one refresh interval, and check “Listening to [song]” from a second Discord account or desktop. Change tracks, stop playback, then open and close settings twice. If something fails, note your Discord and Revenge versions and which step failed.

If you already have Termux and Node.js on Android, you can instead extract the ZIP into its working directory and run `node serve.cjs` there, then paste the same loopback URL while the server is running. No ADB is needed for that route.

No login or user session is sent to the plugin host; the plugin sends the username, and your API key only if you entered one, to Last.fm. Your current music may be visible on Discord depending on your activity settings.

## Build and verify

```sh
node build.cjs
node --test
```

The fixture evaluates the bundle with the classic Revenge loader expression and mocks Discord dispatch, network, and time. It does not prove on-device rendering, Discord's on-wire presence normalization, or install compatibility on a specific APK.
