# Engine and checkpoint preflight

From the engine repository root, use Node 24.2 or later with a synchronized clock.
Run the check manually before planning an update. On HarmonyOS, set
`NODE_OPTIONS=--jitless` before starting Node, including for the offline tests.

    NODE_OPTIONS=--jitless node src/build/freshness.mjs INSTALLED_ENGINE_COMMIT /local/EXACT_CACHE_KEY/restore-RUN.json

Use the full lowercase engine repository commit from the installed package's
build record. Supply a trusted local copy of the [vault](checkpoints.md) restore
receipt and its adjacent `manifest.json`. Preserve the cache key directory name
and restore run filename. Keep both files unchanged during the check.

## Reading the result

- **Engine** compares the Chromium pin in [probe.yml](../.github/workflows/probe.yml)
  with the highest version in an active Chrome Linux Stable rollout, including
  partial rollouts. If behind, review the release and port changes before updating
  the build pins. If ahead, confirm the channel and rollout before changing anything.
- **Checkpoint** compares the build commit in the cache key with the supplied
  installed commit. The receipt must agree with the filename, folder, manifest
  key and ciphertext digest. The receipt's `head` identifies the restore checkout.
  The Chromium revision printed above identifies upstream source. Neither identifies
  the installed engine build.
- **Exit 0** means both comparisons matched. **Exit 1** means a difference,
  missing evidence or incorrect arguments. Follow the printed action. A match
  cannot establish device state, security coverage or continued archive availability.
  Use the vault procedure for actual restore verification.

The only network request is an anonymous HTTPS GET to Google's
[VersionHistory API](https://developer.chrome.com/docs/web-platform/versionhistory/reference).
All hosts use `node:https` with default TLS verification. The request bypasses
caches and follows no redirects. It works without `fetch` or WebAssembly.

The command requests live releases with a positive rollout fraction. An ended,
future, malformed or incomplete result leaves the comparison unknown. HTTP Date
must fall within the request interval at whole-second precision, with no positive
cache age. Clock skew can therefore require a retry. The check sets a 60-second
deadline and a 1 MiB limit per input. It schedules nothing and changes no files.

Run the offline fixtures with `NODE_OPTIONS=--jitless node --test test/build/freshness.mjs`.
