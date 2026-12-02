# Android Media Probe

Manual test for classic Revenge. It reads a fabricated track from an in-app content URI; it does not test cross-app access, read notifications, or touch NotiVault. It sends only the fake track to Discord, for 30 seconds or until cleared or disabled. The Last.fm main branch is unchanged.

Run the mocked tests with `node --test dist/Android-Media-Probe/probe.test.cjs`.
