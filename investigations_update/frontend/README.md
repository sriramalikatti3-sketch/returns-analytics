# Frontend (plain HTML, CSS and JavaScript, run with Vite)

The source is now only `.html`, `.css` and `.js`. Vite is kept as the dev server and bundler, so the same commands work:

    npm install
    npm run dev        # http://localhost:5173  (forwards /api to the backend on port 8000)
    npm run build      # production files in dist/
    npm run preview    # http://localhost:4173

Start the backend first:  `uvicorn main:app --port 8000`

    index.html            page shell
    src/main.js           entry: fonts (npm packages), CSS and the app
    src/css/*.css         tokens, layout, components, per-page styles (light + dark)
    src/js/core.js        DOM helpers, formatting, API client, theme, icons
    src/js/ui.js          cards, metrics, tables, states
    src/js/charts.js      hand-drawn SVG charts (no chart library)
    src/js/shell.js       sidebar, top bar, command palette (Ctrl/Cmd+K)
    src/js/app.js         hash router
    src/js/pages/*.js     the 7 pages (+ product and customer detail)
    vite.config.js        dev/preview proxy
