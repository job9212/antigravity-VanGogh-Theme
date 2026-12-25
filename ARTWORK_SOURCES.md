# Artwork Sources

All bundled paintings are by Vincent van Gogh. Painting titles, dates, museum
records, accession numbers, and public-domain or CC0 status describe the original
works and their identified digital sources. They are separate from the processed
assets bundled here.

Each theme's `provenance.json` records `derivedSha256`, the SHA-256 of its processed
`assets/official-home.webp`; `resolveAssets` verifies that hash against the exact
bundled bytes. `digitalSourceUrl` and `digitalSourceNotes` identify the digital
source without presenting a derivative hash as a museum source-file hash. The
tables below cover every bundled official and canvas derivative. Chat SVG files
are stored with deterministic LF line endings.

## Collection and licensing

| Theme | Painting | Collection and accession | Source | Redistribution basis | Post-processing |
|---|---|---|---|---|---|
| `almond-blossom` | *Almond Blossom* (1890) | Van Gogh Museum, Amsterdam; `s0176V1962` | [Museum record](https://www.vangoghmuseum.nl/en/collection/s0176V1962) | Public-domain 1890 artwork | Coordinated crops; warm apricot-paper grading; selective chroma retention; luminance lift; fixed-seed grain; alpha feathering; WebP encoding; original Seigaiha-inspired SVG ornament. |
| `wheatfield-cypresses` | *Wheat Field with Cypresses* (1889) | The Metropolitan Museum of Art, New York; `1993.132` | [Museum record](https://www.metmuseum.org/art/collection/search/436535) | The Met Open Access; **CC0 1.0 Universal Public Domain Dedication** | Coordinated crops; cream-and-oat pastel grading; selective chroma retention; fixed-seed grain; alpha feathering; WebP encoding; original wheat-wave SVG ornament. |
| `starry-night` | *The Starry Night* (1889) | The Museum of Modern Art (MoMA), New York; `472.1941` | [Museum record](https://www.moma.org/collection/works/79802); [Wikimedia Commons / Google Art Project digital source](https://commons.wikimedia.org/wiki/File:Van_Gogh_-_Starry_Night_-_Google_Art_Project.jpg) | Public domain in the United States; **PD-US-expired** | Coordinated crops; midnight grading; amber highlight retention; peak-luminance limiting; fixed-seed grain; alpha feathering; WebP encoding; original celestial-arc SVG ornament. |

The canvas set contains a `1120×630` home image, `640×320` top-left and
`540×380`/`720×380` top-right tiles, plus `580×250`, `360×230`, and `640×250`
bottom ornaments. Official home images are `1600×900`; official chat SVGs embed
the matching canvas tiles as data URIs and contain no remote resource.

## `almond-blossom` asset hashes

Primary derivative (`provenance.derivedSha256`): `assets/official-home.webp`.

| Asset | SHA-256 |
|---|---|
| `official-home.webp` | `93004890aab968f2de56fe69b761caeb4b6dae2621798c02c6e1a2e1b714b73a` |
| `official-chat.svg` | `3517231d51dc2f2886eeb211645e43d4c96bd52fd95f9074b78ccb7a28bf872f` |
| `home.webp` | `4b507ef3cdacf53e4bf6a8489e7229e6e242065808ffe1357f86cc24ce1897c2` |
| `top-left.webp` | `94dd0b4cd5a399d321db3d3db933380043a611fabcf58bf3a6d09c1938cf52ac` |
| `top-right.webp` | `cb719364bbb7021af6a46784dcc0d761b5b93ce439e4d9ac0210dfdf56b2bdb4` |
| `top-right-wide.webp` | `be9f8bce8cc1601c9cbf1d3cfb6e2294d509f410255db86dc82eaf0b9dc0bc62` |
| `bottom-left.svg` | `c6fdd5fbd9183ce249fe962aa3e6262f7c4c1c879e84a21f62d90131eff52e04` |
| `bottom-right.svg` | `648dba9312eea247d789eb8465a5ed4511009c26b0113f27d28eb024f36f731f` |
| `bottom-right-wide.svg` | `f9f9b2649859dc5de90c5d21ee7de5eff923c80eb770e022ac09c2e7d4cf40d7` |

## `wheatfield-cypresses` asset hashes

Primary derivative (`provenance.derivedSha256`): `assets/official-home.webp`.

| Asset | SHA-256 |
|---|---|
| `official-home.webp` | `5c8ef9a9870d3e1411caa6657fd86d9728e80e36f3913fd8f52dad017a8f7352` |
| `official-chat.svg` | `d6cd48c56681febb2766d264d89aec381f57a80cb750f78123910d2d9a33cda3` |
| `home.webp` | `5ccdebcc3c9bb6e8a6eb349530b385020f3c05d4e2a14b7ef0d595c78ed763b6` |
| `top-left.webp` | `6d03919c736f52844f96490e6d4126ec7db6be0f63ca647fb2ff91604a14d4fc` |
| `top-right.webp` | `8b9ec71d5799aeb03e52b47950e968eef4e8eb4ff8cebe933081fe3a75bb58a5` |
| `top-right-wide.webp` | `476a81165db8bf1a7c7e568cd31bf3c63a6cd90928c645b6bd65680ca2621241` |
| `bottom-left.svg` | `7489fd8241cdee47b7cbe94e6d3c09b7dc591641a6df1a3dace4f165a457e51c` |
| `bottom-right.svg` | `590531c719441fc73c5e444dd6d2ac7f5a0dc2b2ad3885d30dc26b85ecccc9c7` |
| `bottom-right-wide.svg` | `cb50395792efe86d9437dfe141335940127998fdc50bdb7f5bc13132aec5f6cb` |

## `starry-night` asset hashes

Primary derivative (`provenance.derivedSha256`): `assets/official-home.webp`.

| Asset | SHA-256 |
|---|---|
| `official-home.webp` | `c7a0c6afafbf57d83c5ee0cb6dbfed6825b1a9c4a3cbd61644a901ee806f4ff7` |
| `official-chat.svg` | `c2542831ddbbd0c4ee7e01d9abff03f2ae370e5481aeed921b875ec4b220f966` |
| `home.webp` | `01ccadda2b33bf8bc0fd7bcc8e148dea2b94cf77e57a0c588fd3ecf9c7e22ca1` |
| `top-left.webp` | `08f580e288159f7734cc8fcc676157078786dee860658daa3235a88ef9642bd1` |
| `top-right.webp` | `ef06371967c759afb0d6af87c1e5cfe6c22eb95905d5f07389e8048bb03690cd` |
| `top-right-wide.webp` | `f8f57f394238e36645b56026db5281d60966b97c5f2a53e68310c3f28c767c01` |
| `bottom-left.svg` | `c9d58c3e822c19ae6b0ffecfccfe2193201479f5e1cf7985a310827471bb4a9e` |
| `bottom-right.svg` | `cdc845336a58253e606e74ddf79e30dccba9a53a89450fcac39f1b666a913f0c` |
| `bottom-right-wide.svg` | `e6be049abc13d9aa0d00178a58396d6aa5e8161f0b604c3ba5b8019b8cc76217` |
