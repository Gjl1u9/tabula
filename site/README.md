# Product page

`public/index.html` is the whole Tabula product page: one self-contained file (inline favicon; fonts from Google Fonts). It is deployed to Cloudflare Pages as the `tabula-atlas` project, at https://tabula-atlas.pages.dev. Only `public/` is uploaded, so this README stays off the site.

`public/read/` is the web reader, built from `app/` and the examples; it is not committed. Build it, then deploy:

```bash
node scripts/build_site.mjs
npx wrangler pages deploy site/public --project-name tabula-atlas --branch main
```

The first-launch and Agent Skill loops are drawn in HTML and CSS from the page's own tokens (`.demo`), so they follow the theme; their copy lives in each frame's `data-cap`.

The download rows link a fixed release in the markup and switch to the latest GitHub release's assets at load time (GitHub's public releases API), so a new release needs no edit here.

The repository README's screenshot (`docs/assets/atlas-chart.png`) is taken from the same build, in a fresh browser profile, so it shows only the bundled examples: run `node scripts/readme_screenshot.mjs` after `build_site.mjs`. It serves `scripts/fixtures/what-is-real.en.atlas.json`, an English copy of `examples/what-is-real` with the same structure and verbatim excerpts, and frames the page as the macOS desktop window (traffic lights where Electron draws them).

The How It Works loop (`public/demo/`) is the animation in `video/promo/`, copied by `node video/promo/publish.mjs`. It is HTML drawn from a timeline, so the page embeds it live in an iframe; it pauses while scrolled out of view and shows one still frame under reduced motion. Regenerate its map stills with `node scripts/build_site.mjs && node video/stills.mjs` first, and render the same timeline to MP4 with `node video/promo/render.mjs`.
