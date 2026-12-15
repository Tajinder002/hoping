from pathlib import Path
import shutil
root=Path(__file__).resolve().parent
app=Path('app.js')
src=app.read_text()
marker='app.get("/admin/nodes", requirePageAdmin,'
if src.count(marker)!=1 or any(Path(f).exists() for f in ['app.js.pre-standalone','standalone.cjs']):
    raise SystemExit('Unexpected ALPM version or already installed. No changes made.')
shutil.copy2(app,'app.js.pre-standalone')
shutil.copy2(root/'standalone.cjs','standalone.cjs')
tmp=Path('app.js.standalone.tmp')
with tmp.open('x') as f:
    f.write(src.replace(marker,'require("./standalone.cjs")(app, db, requireAuth, requireAdmin, csrf);\n'+marker))
shutil.copymode(app,tmp)
tmp.replace(app)
