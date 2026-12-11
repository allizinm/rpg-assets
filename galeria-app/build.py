from pathlib import Path
from datetime import datetime, timezone
from urllib.parse import quote
import hashlib
import json
import os
import shutil
import subprocess
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
APP = ROOT / 'galeria-app'
OUT = ROOT / '_site'
LEGACY = 'rpg_assets_nomesqueofuturoesqueceu'
EXTENSIONS = {'.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.avif', '.bmp', '.ico', '.apng'}
SKIP = {'galeria-app', '_site', 'node_modules', '__pycache__'}

def url(path):
    return '/'.join(quote(part, safe='') for part in path.split('/'))

def files():
    if (ROOT / '.git').exists():
        result = subprocess.check_output(['git', 'ls-files', '-z'], cwd=ROOT)
        paths = (ROOT / os.fsdecode(x) for x in result.split(b'\0') if x)
    else:
        paths = ROOT.rglob('*')
    for p in paths:
        rel = p.relative_to(ROOT)
        if any(part.startswith('.') or part in SKIP for part in rel.parts):
            continue
        if p.is_file() and not p.is_symlink() and p.suffix.lower() in EXTENSIONS:
            yield p, rel

def main():
    entries = sorted(files(), key=lambda item: item[1].as_posix().casefold())
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir()
    for name in ('index.html', 'style.css', 'app.js'):
        shutil.copy2(APP / name, OUT / name)
    thumb_dir = OUT / 'gallery-thumbs'
    thumb_dir.mkdir()
    records = []
    for source, rel in entries:
        path = rel.as_posix()
        if rel.parts[0] == 'gallery-thumbs':
            raise ValueError('gallery-thumbs e reservado para miniaturas geradas')
        dest = OUT / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(source, dest)
        display = '/'.join(rel.parts[1:]) if rel.parts[0] == LEGACY else path
        record = {'path': path, 'display': display, 'url': url(path), 'bytes': source.stat().st_size,
                  'format': source.suffix[1:].upper(), 'width': None, 'height': None, 'thumb': None}
        try:
            with Image.open(source) as image:
                image = ImageOps.exif_transpose(image)
                record['width'], record['height'] = image.size
                image.thumbnail((480, 320), Image.Resampling.LANCZOS)
                image = image.convert('RGBA' if 'A' in image.getbands() or 'transparency' in image.info else 'RGB')
                name = hashlib.sha256(path.encode()).hexdigest()[:24] + '.webp'
                image.save(thumb_dir / name, 'WEBP', quality=80, method=4)
                record['thumb'] = 'gallery-thumbs/' + name
        except Exception as exc:
            # SVG and unsupported formats retain the original URL. No image is modified.
            print(f'Miniatura indisponivel: {path}: {exc}')
        records.append(record)
    manifest = {'version': '1.0', 'generated': datetime.now(timezone.utc).isoformat(), 'images': records}
    (OUT / 'catalogo.json').write_text(json.dumps(manifest, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    (OUT / '.nojekyll').touch()
    print(f'{len(records)} imagens; {sum(r["bytes"] for r in records):,} bytes originais')

if __name__ == '__main__':
    main()
