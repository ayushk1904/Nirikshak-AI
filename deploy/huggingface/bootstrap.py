"""Expand the reviewed application bundle before starting the Space."""
from pathlib import Path
import runpy
from zipfile import ZipFile

root = Path(__file__).resolve().parent
runtime = root / 'runtime'
runtime.mkdir(exist_ok=True)
with ZipFile(root / 'application.zip') as bundle:
    for entry in bundle.infolist():
        target = (runtime / entry.filename).resolve()
        if not target.is_relative_to(runtime.resolve()):
            raise RuntimeError('Unexpected path in application bundle.')
    bundle.extractall(runtime)
runpy.run_path(str(runtime / 'app_impl.py'), run_name='__main__')
