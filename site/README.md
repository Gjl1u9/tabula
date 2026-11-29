# Product page

`index.html` is the whole Tabula product page: one self-contained file (inline favicon; fonts from Google Fonts). It is deployed to Cloudflare Pages as the `tabula` project:

```bash
npx wrangler pages deploy site --project-name tabula
```

The download rows link a fixed release in the markup and switch to the latest GitHub release's assets at load time (GitHub's public releases API), so a new release needs no edit here.
