# Product page

`index.html` is the whole Tabula product page: one self-contained file (inline favicon; fonts from Google Fonts). It is deployed as a Cloudflare Worker named `tabula` that serves this folder as static assets (no Worker code, no config file); `.assetsignore` keeps this README off the site:

```bash
npx wrangler deploy --assets site --name tabula --compatibility-date 2026-11-01
```

The download rows link a fixed release in the markup and switch to the latest GitHub release's assets at load time (GitHub's public releases API), so a new release needs no edit here.
