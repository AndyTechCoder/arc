#!/usr/bin/env python3
"""Refresh the rounded Settings icons from a local Chromium 156.0.8078.159 checkout.

Run python3 scripts/settings-icons.py /path/to/chromium/src from this repository.
Source artwork copyright 2024 and 2026 The Chromium Authors. The Chromium
license in assets/page-menu/LICENSE also covers the paths in this catalogue.
"""

import argparse
import json
from pathlib import Path
import re
from xml.etree import ElementTree


SETTINGS = 'chrome/browser/resources/settings/icons.html.ts'
COMMON = 'ui/webui/resources/cr_elements/icons.html.ts'
LINK = 'ui/webui/resources/images/open_in_new.svg'
NAMES = {
    '': 'person',
    'autofill': 'password-manager',
    'privacy': 'security',
    'performance': 'speed',
    'ai': 'button-magic',
    'appearance': 'palette',
    'search': 'search',
    'defaultBrowser': 'web-asset',
    'languages': 'translate',
    'downloads': 'download',
    'accessibility': 'accessibility',
    'system': 'build',
    'reset': 'restart-alt',
    'extensions': 'chrome-extension',
    'help': 'chrome-product',
}


def path_data(group):
    # Keep path coordinates only. These glyphs have one visible path each.
    path, = [child for child in group if child.get('fill') != 'none']
    if path.tag.split('}')[-1] != 'path' or set(path.attrib) != {'d'}:
        raise ValueError(f'Unexpected path in {group.get("id")}')
    return path.attrib['d']


def extract(root):
    if (root / 'LICENSE').read_bytes() != Path('assets/page-menu/LICENSE').read_bytes():
        raise ValueError('Review the Chromium license before regenerating these icons.')
    icons = {}
    for file in (SETTINGS, COMMON):
        text = (root / file).read_text(encoding='utf-8')
        rounded = text.split('} else {', 1)[0]
        if 'webuiRoundedIconsEnabled' not in rounded and 'webui-rounded-icons' not in rounded:
            raise ValueError(f'No rounded icons in {file}')
        for name, size, body in re.findall(
            r'<cr-iconset name="(\w+)" size="(\d+)">(.*?)</cr-iconset>', rounded, flags=re.S
        ):
            for key, symbol in NAMES.items():
                source = 'cr' if key == 'help' else 'settings20' if key == 'ai' else 'settings'
                if name != source:
                    continue
                assert int(size) == (20 if key == 'ai' else 24)
                group = re.search(r'<g id="' + symbol + r'">.*?</g>', body, flags=re.S)
                icons[key] = path_data(ElementTree.fromstring(group.group()))
    ordered = {key: icons[key] for key in NAMES}
    ordered['external'] = path_data(ElementTree.parse(root / LINK).getroot())
    return ordered


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    glyphs = extract(parser.parse_args().source)
    Path('assets/webui/settings-icons.json').write_text(
        json.dumps(glyphs, indent=2) + '\n', encoding='utf-8'
    )
