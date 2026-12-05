"""Run everything with one command (backend API + the HTML/CSS/JS frontend: frontend/dist, or ./web):

    uvicorn serve:app --port 8000        then open http://localhost:8000
"""
import os
from fastapi.responses import FileResponse, JSONResponse
from main import app

HERE = os.path.dirname(os.path.abspath(__file__))
# Use the built Vite frontend (frontend/dist) when it exists, otherwise the plain ./web copy.
_dist = os.path.join(HERE, "frontend", "dist")
WEB = _dist if os.path.isfile(os.path.join(_dist, "index.html")) else os.path.join(HERE, "web")

# The backend's own "/" status message would shadow the site root; the root serves the app instead.
app.router.routes[:] = [r for r in app.router.routes if getattr(r, "path", None) != "/"]


@app.get("/{path:path}", include_in_schema=False)
def site(path: str):
    # Registered after every API route, so /api/... is always handled first.
    if path.startswith("api/"):
        return JSONResponse({"detail": "Not found"}, status_code=404)
    root = os.path.realpath(WEB)
    target = os.path.realpath(os.path.join(root, path))
    if path and target.startswith(root + os.sep) and os.path.isfile(target):
        return FileResponse(target, headers={"Cache-Control": "no-cache"})
    return FileResponse(os.path.join(root, "index.html"), headers={"Cache-Control": "no-cache"})
