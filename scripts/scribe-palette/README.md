# The Scribe palette of the site

The Scribe command palette is the search of the site, from a prebuilt bundle. The search of the
shared header and footer opens it (`search` in `site/site.js`). On ember-workbench.dev, the
palette of the Workbench takes its place, and reads the same index.

- `sync.mjs` copies the bundle into `site/vendor/scribe-palette/` and `buildIndex` into
  `build-index.mjs` here. The files come from the build of Scribe PR #16, commit `1574cd5`
  (`packages/palette/dist/standalone`). After the Scribe release, copy them from the npm
  package `@scribe-ts/palette` at a pinned version.
- `index.mjs` writes `site/search-index.json` from the HTML pages. The Pages workflow
  runs it. Git ignores the file.
