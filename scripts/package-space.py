"""Create a flat web-upload package without including private local artifacts."""
from pathlib import Path
import shutil
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parent.parent
staging = root / 'artifacts' / 'huggingface-space'
output = root / 'artifacts' / 'huggingface-upload'
if output.resolve().parent != (root / 'artifacts').resolve():
    raise RuntimeError('Unexpected upload directory')
if output.exists():
    shutil.rmtree(output)
output.mkdir(parents=True)
with ZipFile(output / 'application.zip', 'w', ZIP_DEFLATED) as bundle:
    for item in sorted(staging.rglob('*')):
        if item.is_file():
            relative = item.relative_to(staging).as_posix()
            if relative == 'app.py':
                relative = 'app_impl.py'
            bundle.write(item, relative)
shutil.copy2(root / 'deploy/huggingface/bootstrap.py', output / 'app.py')
for name in ('README.md', 'requirements.txt', 'requirements-inference.txt', 'packages.txt'):
    shutil.copy2(staging / name, output / name)
print(f'Flat browser-upload package: {output}')
