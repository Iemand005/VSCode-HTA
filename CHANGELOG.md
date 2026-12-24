# Change Log

All notable changes to the "hta" extension will be documented in this file.

Check [Keep a Changelog](http://keepachangelog.com/) for recommendations on how to structure this file.

## [0.0.1]

- Associate `.hta` files with HTML language support and provide custom data for `<hta:application>`.

## [0.0.2]

- Add a custom HTA language server for `.hta` files instead of the builtin HTML language support.
- Add TypeScript language server to run for `<script>` blocks.
- Add ActiveX and COM type completions to TypeScript language server inside `.hta` files.
- Autocomplete JSDoc tag openings.
- Add HTA file formatting support.
- Add JSDoc syntax highlight.
- Add HTA syntax and runtime API compatibility diagnostics, with the IE document mode auto-detected from `<meta http-equiv="X-UA-Compatible">` (`IE=edge` resolves to a configurable maximum) and `<HTA:APPLICATION>` warnings for IE10+ modes.
- Add context-aware autocomplete for `<meta http-equiv="X-UA-Compatible" content="...">` values.

## [0.0.3]

- Fix: Bundle TS libs with vsix package.

## [0.0.4]

- Add DefinitelyTyped ActiveX type defs to vsix package.