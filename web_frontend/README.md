# Frontend: plain HTML, CSS and JavaScript

No frameworks, no npm, no build step. The backend serves the `web/` folder.

    web/index.html            page shell
    web/css/base.css          design tokens, layout, components (light + dark)
    web/css/<page>.css        per-page styles
    web/js/core.js            DOM helpers, formatting, API client, theme, icons
    web/js/ui.js              cards, metrics, tables, states
    web/js/charts.js          hand-drawn SVG charts (no chart library)
    web/js/shell.js           sidebar, top bar, command palette (Cmd/Ctrl+K)
    web/js/app.js             hash router
    web/js/pages/*.js         the 7 pages (+ product and customer detail)

Run (from the project folder that contains main.py, data/ and web/):

    pip install -r requirements.txt
    uvicorn serve:app --port 8000
    # open http://localhost:8000

Routes use the URL hash (#/products, #/customers/14911, ...), so any static host works without rewrite rules.
