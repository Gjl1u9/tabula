# Product page

`public/index.html` is the whole Tabula product page: one self-contained file (inline favicon; fonts from Google Fonts). It is deployed to Cloudflare Pages as the `tabula-atlas` project, at https://tabula-atlas.pages.dev. Only `public/` is uploaded, so this README stays off the site:

```bash
npx wrangler pages deploy site/public --project-name tabula-atlas --branch main
```

The download rows link a fixed release in the markup and switch to the latest GitHub release's assets at load time (GitHub's public releases API), so a new release needs no edit here.
