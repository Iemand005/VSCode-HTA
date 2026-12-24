# HTA

Adds HTML Application (HTA) support to Visual Studio Code.

## Features

- `.hta` files are associated with the built-in HTML language support.
- HTML IntelliSense and hover information recognize the `<hta:application>` tag and its attributes.
- JavaScript inside HTA `<script>` blocks receives diagnostics.
- HTA compatibility diagnostics (`HTA Compatibility` source) derive the IE document mode from `<meta http-equiv="X-UA-Compatible">` and use it for both HTML and JavaScript rules: ES2015+ syntax and runtime APIs unavailable in that mode (e.g. arrow functions, `let`/`const`, `Map`, `addEventListener`), plus a warning when `<HTA:APPLICATION>` is used in IE10+ modes. `IE=edge` resolves to the highest IE mode installed (`hta.compatibility.maxIE`, default `11` — not Chromium Edge); `hta.compatibility.fallbackMode` sets the assumed mode when no declaration is present (default `7`). Disable diagnostics with `hta.diagnostics.enable`.
- Autocomplete for the `content` value of `<meta http-equiv="X-UA-Compatible">` (`IE=edge`, numeric IE modes, and `IE=EmulateIE*`), distinguishing the standards-conforming `IE=edge` value from legacy IE-specific options.
- Full TS Language Server support inside `<script>` blocks.
- TS Type definitions for ActiveX and COM objects.

The built-in HTML language support is provided by Visual Studio Code.
