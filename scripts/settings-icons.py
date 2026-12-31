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
PRIVACY = 'chrome/browser/resources/settings/privacy_icons.html.ts'
ALL_SITES = 'chrome/browser/resources/settings/site_settings/all_sites_icons.html.ts'
LINK = 'ui/webui/resources/images/open_in_new.svg'
IMAGES = {
    'delete-gray': 'icon_delete_gray.svg',
    'clear': 'icon_clear.svg',
    'edit': 'icon_edit.svg',
}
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
SITE_SYMBOLS = (
    'all-sites:logout-custom',
    'all-sites:offline-custom',
    'cr:arrow-back',
    'cr:arrow-right',
    'cr:check-circle',
    'cr:chevron-right',
    'cr:chrome-extension-filled',
    'cr:delete',
    'cr:download',
    'cr:fullscreen',
    'cr:help',
    'cr:info-filled',
    'cr:keyboard-arrow-down',
    'cr:more-vert',
    'cr:open-in-new',
    'cr:security',
    'cr:sync',
    'cr:videocam',
    'privacy:code',
    'privacy:code-off',
    'privacy:content-paste',
    'privacy:content-paste-off',
    'privacy:cookie',
    'privacy:database',
    'privacy:developer-board',
    'privacy:developer-board-off',
    'privacy:devices-off',
    'privacy:drive-pdf',
    'privacy:file-download-off',
    'privacy:font-download',
    'privacy:font-download-off',
    'privacy:hide-image',
    'privacy:imagesmode',
    'privacy:location-off',
    'privacy:mic',
    'privacy:mic-off',
    'privacy:notifications',
    'privacy:notifications-off',
    'privacy:open-in-browser',
    'privacy:open-in-new-off',
    'privacy:piano',
    'privacy:piano-off',
    'privacy:protocol-handler',
    'privacy:protocol-handler-off',
    'privacy:select-window',
    'privacy:select-window-off',
    'privacy:sensors',
    'privacy:sensors-off',
    'privacy:sync-disabled',
    'privacy:usb',
    'privacy:usb-off',
    'privacy:videocam-off',
    'privacy:videogame-asset',
    'privacy:videogame-asset-off',
    'privacy:volume-off',
    'privacy:volume-up',
    'privacy:vr180-create2d',
    'privacy:web-asset',
    'privacy:zoom-in',
    'settings20:desktop-access-disabled',
    'settings20:desktop-windows',
    'settings20:filter-list',
    'settings20:front-hand',
    'settings20:keyboard-lock',
    'settings20:keyboard-lock-off',
    'settings20:link',
    'settings20:router',
    'settings20:router-off',
    'settings20:undo',
    'settings:bluetooth',
    'settings:devices',
    'settings:forward',
    'settings:language',
    'settings:location-on',
    'settings:picture-in-picture',
)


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
    symbols = {key: ('cr' if key == 'help' else 'settings20' if key == 'ai' else 'settings', symbol)
               for key, symbol in NAMES.items()}
    for key in SITE_SYMBOLS:
        source, symbol = key.split(':')
        symbols[key] = (source, symbol)
    for file in (SETTINGS, COMMON, PRIVACY, ALL_SITES):
        text = (root / file).read_text(encoding='utf-8')
        rounded = text.split('} else {', 1)[0]
        if 'webuiRoundedIconsEnabled' not in rounded and 'webui-rounded-icons' not in rounded:
            raise ValueError(f'No rounded icons in {file}')
        for name, size, body in re.findall(
            r'<cr-iconset name="([\w-]+)" size="(\d+)">(.*?)</cr-iconset>', rounded, flags=re.S
        ):
            for key, (source, symbol) in symbols.items():
                if name != source:
                    continue
                assert int(size) == (20 if source.endswith('20') or source == 'all-sites' else 24)
                group = re.search(r'<g id="' + symbol + r'"[^>]*>.*?</g>', body, flags=re.S)
                if not group:
                    raise ValueError(f'Missing {symbol} in {source}')
                node = ElementTree.fromstring(group.group())
                expected = '0 -960 960 960' if source == 'privacy' else None
                if source == 'all-sites':
                    expected = '0 0 24 24'
                    if symbol == 'offline-custom':
                        # Its path stays inside this box. The iconset has no
                        # matching clip definition. Do not retain URL references.
                        if node[0].attrib.pop('clip-path', None) != 'url(#b)':
                            raise ValueError('Review the offline symbol')
                if node.get('viewBox') != expected:
                    raise ValueError(f'Review the bounds of {symbol} in {source}')
                icons[key] = path_data(node)
    ordered = {key: icons[key] for key in NAMES}
    ordered['external'] = path_data(ElementTree.parse(root / LINK).getroot())
    ordered.update({key: icons[key] for key in SITE_SYMBOLS})
    for name, file in IMAGES.items():
        image = ElementTree.parse(root / 'ui/webui/resources/images' / file).getroot()
        if (image.get('width'), image.get('height')) != ('24', '24'):
            raise ValueError(f'Review the bounds of the {name} symbol')
        ordered[f'images:{name}'] = path_data(image)
    return ordered


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    glyphs = extract(parser.parse_args().source)
    Path('assets/webui/settings-icons.json').write_text(
        json.dumps(glyphs, indent=2) + '\n', encoding='utf-8'
    )
