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

def sha256_file(path):
    h = hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest()

def main():
    entries = sorted(files(), key=lambda item: item[1].as_posix().casefold())
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir()
    for name in ('index.html', 'style.css', 'app.js', 'storage.js'):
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
                  'format': source.suffix[1:].upper(), 'width': None, 'height': None, 'thumb': None, 'thumbBytes': 0, 'sha256': sha256_file(source), 'animated': None}
        try:
            with Image.open(source) as image:
                record['animated'] = bool(getattr(image, 'is_animated', False))
                image = ImageOps.exif_transpose(image)
                record['width'], record['height'] = image.size
                image.thumbnail((480, 320), Image.Resampling.LANCZOS)
                image = image.convert('RGBA' if 'A' in image.getbands() or 'transparency' in image.info else 'RGB')
                name = hashlib.sha256(path.encode()).hexdigest()[:24] + '.webp'
                image.save(thumb_dir / name, 'WEBP', quality=80, method=4)
                record['thumb'] = 'gallery-thumbs/' + name
                record['thumbBytes'] = (thumb_dir / name).stat().st_size
        except Exception as exc:
            # SVG and unsupported formats retain the original URL. No image is modified.
            print(f'Miniatura indisponivel: {path}: {exc}')
        records.append(record)
    (OUT / '.nojekyll').touch()
    original_bytes = sum(r['bytes'] for r in records)
    thumb_bytes = sum(p.stat().st_size for p in thumb_dir.iterdir() if p.is_file())
    other_bytes = sum(p.stat().st_size for p in OUT.rglob('*') if p.is_file()) - original_bytes - thumb_bytes
    storage = {'originalBytes': original_bytes, 'thumbnailBytes': thumb_bytes,
               'otherBytes': other_bytes, 'catalogBytes': 0,
               'publishedBytes': original_bytes + thumb_bytes + other_bytes}
    manifest = {'version': '1.4', 'generated': datetime.now(timezone.utc).isoformat(), 'images': records, 'storage': storage}
    # Include the catalogue itself in the total (iterate until digit counts stabilize).
    while True:
        payload = json.dumps(manifest, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
        if storage['catalogBytes'] == len(payload):
            break
        storage['catalogBytes'] = len(payload)
        storage['publishedBytes'] = original_bytes + thumb_bytes + other_bytes + len(payload)
    (OUT / 'catalogo.json').write_bytes(payload)
    print(f"Site publicado: {storage['publishedBytes']:,} bytes (incluindo miniaturas e catálogo)")
    if storage['publishedBytes'] >= 800_000_000:
        print('::warning::Site acima de 80% do limite de 1 GB do GitHub Pages.')
    print(f'{len(records)} imagens; {sum(r["bytes"] for r in records):,} bytes originais')

if __name__ == '__main__':
    main()
