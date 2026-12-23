from pathlib import Path
import json, zipfile

root = Path(__file__).resolve().parents[1]
version = json.loads((root / 'manifest.json').read_text(encoding='utf-8'))['version']
excluded = {'.git', 'node_modules', 'dist', 'test-results', 'playwright-report', '__pycache__', '.cache'}
files = sorted(p for p in root.rglob('*') if p.is_file()
               and not any(part in excluded for part in p.relative_to(root).parts)
               and not p.name.startswith('.env') and p.suffix not in {'.log', '.wav'})
target = root / 'dist' / f'mesm-reader-{version}.zip'
target.parent.mkdir(exist_ok=True)
with zipfile.ZipFile(target, 'w', zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
    for path in files:
        info = zipfile.ZipInfo('mesm-reader/' + path.relative_to(root).as_posix(), date_time=(2026, 1, 1, 0, 0, 0))
        info.compress_type = zipfile.ZIP_DEFLATED
        info.external_attr = 0o100644 << 16
        archive.writestr(info, path.read_bytes())
with zipfile.ZipFile(target) as archive:
    assert archive.testzip() is None
    assert not any('/.git/' in name or '/node_modules/' in name for name in archive.namelist())
print(f'Verified {target.name}: {len(files)} files, {target.stat().st_size / 1024**2:.1f} MiB')
