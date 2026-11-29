# Bundled data

`words-web2.txt.gz`: the `web2` word list (Webster's Second International Dictionary, 1934) from BSD's `/usr/share/dict`, lowercased, deduplicated and gzipped. Its 1934 copyright has lapsed (see the FreeBSD `share/dict/README`). The PDF extractor (`harness/lib/extract.mjs`) uses it to repair ligature letters that some PDFs drop ("irst" → "first"), so the repair also works on Windows and Linux machines without a system word list.
