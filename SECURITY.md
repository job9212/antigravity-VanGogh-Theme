# Security Policy

## Security boundary

The standalone official plugin is the default and requires no debugging port or
runtime injection. Theme packs contain data and validated static assets only.
The compiler never executes theme data and does not use `eval()` or
`new Function()`.

The optional CDP runtime is disabled by default. Explicit runtime enablement
uses `127.0.0.1` for CDP discovery and accepts only loopback WebSocket hosts.
CDP discovery uses `redirect: 'error'`; external origins, remote scripts,
non-loopback listeners, redirects, and untrusted endpoint responses are refused.
The runtime does not modify `app.asar`, disable `webSecurity`, weaken browser
isolation, log DevTools URLs, or record conversation content. Chuanban conflict
detection is fail-closed: an active conflict or an unknown conflict state blocks
runtime installation and admission.

Builds use relative paths and exclude usernames, timestamps, home directories,
machine metadata, and debugging endpoint data. Asset loading rejects traversal,
symlink or junction escapes, active SVG content, mismatched file signatures,
and excessive file or image dimensions.

## Reporting

Privately report suspected vulnerabilities to the repository maintainer with a
minimal reproduction and affected commit. Do not include conversation data,
DevTools URLs, tokens, personal paths, or other secrets in reports.
