# openevsys2026.thepowerofdocumentation.org

The mini site that presents OpenEvsys 2026: the demo sign-in, the Aceh test cases, the Findings page, the security review of the original, the rebuild and the hosting choices.

- `build.py` writes every page into `public/` (run `python3 build.py` after editing the text in it).
- `public/` is what gets served: pages, `site.css`, `site.js`, screenshots in `img/`, share image `og.jpg`, icons, `robots.txt`, `sitemap.xml`, `llms.txt`, `_headers`, `404.html`.
- Deploys as the Cloudflare Worker `openevsys2026-site` (static assets only), built from this folder of the repo on every push to `main`.
