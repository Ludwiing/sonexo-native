#!/usr/bin/env python3
"""Publish one CI-validated iPhone/iPad IPA to an AltStore Classic/BariStore source.

Stage the output on ios-channel atomically in a single Git commit. The feed and
its digest are served by the same origin. The digest detects mismatched bytes,
not a compromise of the publishing account. No Apple account/key is needed.
"""

import argparse
import datetime
import hashlib
import io
import json
from pathlib import Path
import plistlib
import re
import tempfile
import zipfile

BASE = 'https://raw.githubusercontent.com/Ludwiing/sonexo-native/ios-channel/'
BUNDLE = 'app.sonexo.ludwiing.isonexo'
PREFIX = 'Payload/iSonexo.app/'
VERSION = r'(?:0|[1-9][0-9]{0,5})'
PNG = bytes.fromhex('89504e470d0a1a0a0000000d49484452')
LIMIT = 64 * 1024 * 1024


def check(ok, msg):
    if not ok:
        raise ValueError(msg)


def version_tuple(v):
    check(isinstance(v, str) and re.fullmatch(rf'{VERSION}\.{VERSION}\.{VERSION}', v),
          'Expected a numeric major.minor.patch release')
    return tuple(map(int, v.split('.')))


def inspect_ipa(raw):
    check(0 < len(raw) <= LIMIT, 'IPA size out of range')
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        names = z.namelist()
        check(len(names) == len(set(names)), 'Duplicate entries')
        check(sum(e.file_size for e in z.infolist()) <= LIMIT * 4, 'Oversize payload')
        check([n for n in names if re.fullmatch(r'Payload/[^/]+\.app/Info\.plist', n)]
              == [PREFIX + 'Info.plist'], 'Expected the iSonexo app')
        check(not any(n.endswith('embedded.mobileprovision') for n in names),
              'Never distribute a personal provisioning profile')
        check(z.testzip() is None, 'Corrupt archive')
        p = plistlib.loads(z.read(PREFIX + 'Info.plist'))
        check(p.get('CFBundleIdentifier') == BUNDLE, 'Wrong bundle identifier')
        check(p.get('CFBundleExecutable') == 'iSonexo' and
              z.getinfo(PREFIX + 'iSonexo').file_size > 0, 'Missing executable')
        check(p.get('CFBundleSupportedPlatforms') == ['iPhoneOS'] and
              p.get('DTPlatformName') == 'iphoneos' and
              sorted(p.get('UIDeviceFamily', [])) == [1, 2], 'Expected a device IPA for iPhone and iPad')
        check(re.fullmatch(r'[0-9]{1,6}(\.[0-9]{1,6}){0,2}', p.get('MinimumOSVersion', '')),
              'Invalid iOS deployment target')
        version_tuple(p.get('CFBundleShortVersionString'))
        icon = z.read(PREFIX + 'AppIcon60x60@3x.png')
        check(icon.startswith(PNG), 'Expected the PNG app icon')
    return p, icon


def generate(ipa, out, notes):
    raw = ipa.read_bytes()
    digest = hashlib.sha256(raw).hexdigest()
    sidecar = ipa.with_suffix('.ipa.sha256')
    if sidecar.exists():
        check(sidecar.read_text().split()[:1] == [digest], 'Input checksum mismatch')
    p, icon = inspect_ipa(raw)
    version = p['CFBundleShortVersionString']
    filename = 'iSonexo-' + version + '.ipa'
    check(filename == ipa.name, 'IPA filename and Info.plist disagree')
    check(len(notes) <= 1500, 'Release notes exceed 1500 characters')
    manifest = out / 'apps.json'
    if manifest.exists():
        previous = json.loads(manifest.read_text(encoding='utf-8'))['apps'][0]
        check(previous['bundleIdentifier'] == BUNDLE, 'Wrong channel')
        old = previous['versions'][0]
        check(version_tuple(version) >= version_tuple(old['version']), 'Refusing a downgrade')
        if version == old['version']:
            check(old['sha256'] == digest, 'Increment the version before replacing an IPA')
    item = {
        'version': version,
        'buildVersion': str(p['CFBundleVersion']),
        'date': datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
        'localizedDescription': notes or f'iSonexo {version} para iPhone y iPad.',
        'downloadURL': BASE + filename,
        'size': len(raw), 'sha256': digest, 'minOSVersion': p['MinimumOSVersion'],
    }
    source = {
        'name': 'iSonexo', 'identifier': BUNDLE + '.source',
        'sourceURL': BASE + 'apps.json', 'iconURL': BASE + 'icon.png',
        'website': 'https://github.com/Ludwiing/sonexo-native/tree/ios-native/ios',
        'tintColor': '#71D9FF', 'news': [],
        'apps': [{
            'name': 'iSonexo', 'bundleIdentifier': BUNDLE, 'developerName': 'Ludwiing',
            'localizedDescription': 'Explora tu música y descubre conexiones entre canciones en iPhone y iPad.',
            'iconURL': BASE + 'icon.png', 'versions': [item],
            'appPermissions': {'entitlements': [], 'privacy': {k:v for k,v in p.items() if k.startswith('NS') and k.endswith('UsageDescription')}},
        }],
    }
    out.mkdir(parents=True, exist_ok=True)
    (out / filename).write_bytes(raw)
    (out / (filename + '.sha256')).write_text(f'{digest}  {filename}\n', encoding='ascii')
    (out / 'icon.png').write_bytes(icon)
    manifest.write_text(json.dumps(source, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    return item


def self_test():
    def reject(fn):
        try:
            fn()
        except ValueError:
            return
        raise AssertionError('Unsafe input accepted')

    def sample(path, **changes):
        p = dict(CFBundleIdentifier=BUNDLE, CFBundleExecutable='iSonexo',
                 CFBundleSupportedPlatforms=['iPhoneOS'], DTPlatformName='iphoneos',
                 UIDeviceFamily=[1, 2], MinimumOSVersion='16.0', CFBundleVersion='6',
                 CFBundleShortVersionString='0.6.0')
        p.update(changes)
        with zipfile.ZipFile(path, 'w') as z:
            for name, data in [('iSonexo', b'device'), ('AppIcon60x60@3x.png', PNG),
                               ('Info.plist', plistlib.dumps(p, fmt=plistlib.FMT_BINARY))]:
                z.writestr(PREFIX + name, data)

    check(version_tuple('0.10.0') > version_tuple('0.9.99'), 'Version ordering')
    for bad in ('0.6', '0.6.0-beta', '0.06.0', '0.6.1/ipa'):
        reject(lambda: version_tuple(bad))
    with tempfile.TemporaryDirectory() as work:
        ipa, out = Path(work) / 'iSonexo-0.6.0.ipa', Path(work) / 'channel'
        sample(ipa)
        info = generate(ipa, out, 'Prueba')
        doc = json.loads((out / 'apps.json').read_text(encoding='utf-8'))
        check(doc['apps'][0]['versions'][0] == info, 'Incorrect manifest')
        check(info['downloadURL'] == BASE + ipa.name and
              info['sha256'] == hashlib.sha256((out / ipa.name).read_bytes()).hexdigest(), 'Incorrect digest')
        sample(ipa, CFBundleVersion='7')
        reject(lambda: generate(ipa, out, ''))
        older = ipa.with_name('iSonexo-0.5.16.ipa')
        sample(older, CFBundleShortVersionString='0.5.16')
        reject(lambda: generate(older, out, ''))
        for change in ({'CFBundleIdentifier': 'other'}, {'UIDeviceFamily': [1]},
                       {'DTPlatformName': 'iphonesimulator'}):
            sample(ipa, **change)
            reject(lambda: inspect_ipa(ipa.read_bytes()))
        sample(ipa)
        ipa.with_suffix('.ipa.sha256').write_text('0' * 64)
        reject(lambda: generate(ipa, out, ''))
    print('iSonexo channel checks passed')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--ipa', type=Path)
    parser.add_argument('--out', type=Path)
    parser.add_argument('--notes', default='')
    parser.add_argument('--self-test', action='store_true')
    args = parser.parse_args()
    if args.self_test:
        self_test()
    elif args.ipa and args.out:
        print(json.dumps(generate(args.ipa, args.out, args.notes), ensure_ascii=False))
    else:
        parser.error('Supply --ipa and --out, or --self-test')
