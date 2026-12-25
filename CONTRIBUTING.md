# Contributing

## Add a theme pack

Create `themes/<id>/`, where `<id>` is a lowercase, hyphenated directory name.
Add `theme.json`, `palette.json`, `artwork.json`, `provenance.json`, and an
`assets/` directory. Theme packs contain JSON and static SVG, PNG, JPEG, or WebP
assets only; executable code and remote asset references are not accepted.

Keep colors within the schema and meet the built-in WCAG contrast thresholds.
Use local asset paths relative to `assets/`. The build verifies byte limits,
image signatures and dimensions, SVG safety, and path containment.

Run:

```sh
npm test
npm run build
npm run verify
```

The build must be deterministic and privacy-clean. Do not commit `dist/`,
personal paths, downloaded source archives, or machine-specific files.

## Artwork provenance

Every theme must document the artwork title, artist, year, institution,
accession number, source URL, license basis, source SHA-256, and processing
notes in `provenance.json`. Set `redistributionVerified` to `true` only after
confirming that the specific source asset may legally be redistributed. Add a
short entry to `ARTWORK_SOURCES.md`. Public-domain status of an artwork alone
does not establish the license of every photograph or digital surrogate.
