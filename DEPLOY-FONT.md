# Deploying the document font update to the live server

The whole text of the official documents now renders in the Avant Garde
Gothic title style, using the bundled free equivalent **URW Gothic**
(family name in CSS: `"Avant Garde Gothic"`), with real Avant Garde /
Century Gothic used automatically when installed on the viewer's machine.

## Files to copy to the server

Everything lives under the frontend web root (served by
`express.static("frontend")`):

```
frontend/style.css          (updated)
frontend/verify.html        (updated)
frontend/transcript.html, clearance.html, grade-report.html,
receipt.html, registration-slip.html, id-card.html
                            (updated: stylesheet link now style.css?v=20261212)
frontend/fonts/URWGothic-Book.woff2        (new)
frontend/fonts/URWGothic-Demi.woff2        (new)
frontend/fonts/URWGothic-BookOblique.woff2 (new)
frontend/fonts/URWGothic-DemiOblique.woff2 (new)
frontend/fonts/NotoSansEthiopic-Variable.woff2 (new — Amharic glyph coverage)
```

Or deploy the ready-made patch archive:
`UCRSM-avantgarde-font-changes.zip` — unzip it over the web root; its
`UCRSM/frontend/...` structure matches the server layout.

## Steps

1. Back up the current `frontend/style.css` on the server.
2. Copy the files above (or unzip the patch archive over the web root).
3. Restart the service (`sudo systemctl restart ucrsm` once the systemd
   unit from the ops-hardening mission is installed; otherwise restart
   `npm start` however it is currently managed).
4. Hard-refresh one document page (Ctrl+Shift+R) — the font must not be
   re-downloaded per visitor: the woff2 files are same-origin and the
   `?v=20261212` query busts the old cached `style.css`.

## Verify on the server

- Open a transcript: header, labels, tables and footer must all render
  in the geometric Avant Garde style.
- DevTools → Network: `URWGothic-Book.woff2` returns 200.
- DevTools → Console: no CSP violations (the policy already allows
  `font-src 'self'`).
- Print one transcript to PDF: letterforms must survive printing.

## Rollback

`git checkout go-live-candidate-2026-12-12^ -- frontend/` on the server
copy, or restore the backed-up `style.css` and remove the `fonts/`
folder. The `?v=` query can stay; it only busts caches.
