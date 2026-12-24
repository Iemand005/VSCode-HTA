# HTA

Adds HTML Application (HTA) support to Visual Studio Code.

## Features

- `.hta` files are associated with the built-in HTML language support.
- HTML IntelliSense and hover information recognize the `<hta:application>` tag and its attributes.
- JavaScript inside HTA `<script>` blocks receives diagnostics.
- HTA compatibility diagnostics (`HTA Compatibility` source, `HTA001`–`HTA054`) flag ES2015+ syntax and runtime APIs that the target HTA host cannot run, such as arrow functions, `let`/`const`, `Map`, or `addEventListener`. Select the target with `hta.compatibility.mode` (`legacy` for IE8/ES5, `ie11` for IE11 mode; default `ie11`), or disable all diagnostics with `hta.diagnostics.enable`.
- Full TS Language Server support inside `<script>` blocks.
- TS Type definitions for ActiveX and COM objects.

The built-in HTML language support is provided by Visual Studio Code.
