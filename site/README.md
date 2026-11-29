# Product page

`public/index.html` is the whole Tabula product page: one self-contained file (inline favicon; fonts from Google Fonts). It is deployed to Cloudflare Pages as the `tabula-atlas` project, at https://tabula-atlas.pages.dev. Only `public/` is uploaded, so this README stays off the site.

`public/read/` is the web reader, built from `app/` and the examples; it is not committed. Build it, then deploy:

```bash
node scripts/build_site.mjs
npx wrangler pages deploy site/public --project-name tabula-atlas --branch main
```

The first-launch and Agent Skill loops are drawn in HTML and CSS from the page's own tokens (`.demo`), so they follow the theme; their copy lives in each frame's `data-cap`.

The download rows link a fixed release in the markup and switch to the latest GitHub release's assets at load time (GitHub's public releases API), so a new release needs no edit here.
