#!/usr/bin/env python3
"""Regenerate the page menu catalogue from a local Chromium 156.0.8078.159 checkout.

Run python3 scripts/page-menu-locales.py /path/to/chromium/src from this repository.
Only the 54 public Chromium commands used in the page menu are included.
See assets/page-menu/LICENSE for the Chromium authors' terms.
"""

import argparse
import json
from pathlib import Path
import re
from xml.etree import ElementTree


# English captions used by the app and matching Chromium GRIT translation IDs.
# The title-case Mac variants differ from the default strings for many commands.
CHROME = {
    "Back": "3943582379552582368",
    "Forward": "6691936601825168937",
    "Reload": "5370819323174483825",
    "Save As…": "5509693895992845810",
    "Print…": "1175364870820465910",
    "Cast…": "7710568461918838723",
    "Translate to $1": "5979421442488174909",
    "View Page Source": "7421925624202799674",
    "View Frame Source": "3021678814754966447",
    "Reload Frame": "2114326799768592691",
    "Inspect": "998747458861718449",
    "Open Link in New Tab": "9027459031423301635",
    "Open Link in New Window": "1769104665586091481",
    "Open Link in Incognito Window": "8661290697478713397",
    "Save Link As…": "4478664379124702289",
    "Copy Link Address": "3511307672085573050",
    "Copy Email Address": "6824564591481349393",
    "Copy Link Text": "1047431265488717055",
    "Copy link to highlight": "398477389655464998",
    "Open Image in New Tab": "7849264908733290972",
    "Save Image As…": "5910363049092958439",
    "Copy Image": "6206311232642889873",
    "Copy Image Address": "7966241909927244760",
    "Search $1 for Image": "3948116654032448504",
    "Loop": "994289308992179865",
    "Show all controls": "3909701002594999354",
    "Open Video in New Tab": "4643612240819915418",
    "Save Video Frame As…": "3390442085511866400",
    "Save Video As…": "4256316378292851214",
    "Copy Video Frame": "5149602533174716626",
    "Copy Video Address": "7947962633355574091",
    "Picture-in-Picture": "916607977885256133",
    "Open Audio in New Tab": "2019718679933488176",
    "Save Audio As…": "5116628073786783676",
    "Copy Audio Address": "1465176863081977902",
    "Undo": "9170848237812810038",
    "Redo": "2972581237482394796",
    "Cut": "3909791450649380159",
    "Copy": "7814458197256864873",
    "Paste": "9033857511263905942",
    "Paste and Match Style": "8449008133205184768",
    "Add to Dictionary": "4022426551683927403",
    "Select All": "6264365405983206840",
    "Language Settings": "1476607407192946488",
    "Translate Selection to $1": "3409513286451883969",
    "Search $1 for \"$2\"": "3797900183766075808",
    "Go to $1": "4593021220803146968",
    "Select password": "2652129567809778422",
}
UI = {
    "Look up '$1'": "3618849550573277856",
    "Writing direction": "1859234291848436338",
    "Default": "8798099450830957504",
    "Left to right": "1368832886055348810",
    "Right to left": "6974053822202609517",
    "Emoji and symbols": "5463830097259460683",
}
BUNDLES = [
    (CHROME, "chrome/app/resources/generated_resources_{}.xtb"),
    (UI, "ui/strings/translations/ui_strings_{}.xtb"),
]
LOCALES = (
    "af am ar bg bn ca cs da de el en-GB es es-419 et fa fi fil fr gu iw hi hr hu "
    "id it ja kn ko lt lv ml mr ms no nl pl pt-BR pt-PT ro ru sk sl sr sv sw ta "
    "te th tr uk ur vi zh-CN zh-TW"
).split()
PLACEHOLDERS = {"LANGUAGE": "$1", "SEARCH_ENGINE": "$1", "SEARCH_TERMS": "$2", "LOOKUP_STRING": "$1", "URL": "$1"}


def caption(entry):
    text = entry.text or ""
    for child in entry:
        if child.tag != "ph":
            raise ValueError(f"Unexpected markup in {entry.attrib['id']}")
        text += PLACEHOLDERS[child.attrib["name"]] + (child.tail or "")
    # Electron supplies its own menu bindings. Keep escaped, literal
    # ampersands and remove Chromium keyboard mnemonics (including CJK).
    text = re.sub(r" *\(&[a-zA-Z]\)", "", text)
    text = re.sub(r"&&|&", lambda m: "&&" if m[0] == "&&" else "", text)
    return text.replace("...", "…")


def generate(root):
    labels = {key: [] for table, _ in BUNDLES for key in table}
    locales = []
    for lang in LOCALES:
        locales.append({"iw": "he", "no": "nb"}.get(lang, lang))
        for table, pattern in BUNDLES:
            path = root / pattern.format(lang)
            bundle = ElementTree.parse(path)
            wanted = set(table.values())
            rows = {e.attrib["id"]: caption(e) for e in bundle.iter("translation") if e.attrib["id"] in wanted}
            for key, code in table.items():
                value = rows[code]
                if not value or sorted(re.findall(r"\$\d", value)) != re.findall(r"\$\d", key):
                    raise ValueError(f"Check {key} in {path}")
                labels[key].append(value)
    # The Simplified Chinese Mac dictionary command uses the system
    # wording for Look Up. Keep the Chromium argument and quotation marks.
    labels["Look up '$1'"][locales.index("zh-CN")] = "查找“$1”"
    return {"locales": locales, "labels": labels}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("chromium", type=Path)
    args = parser.parse_args()
    data = generate(args.chromium)
    Path("assets/page-menu/labels.json").write_text(
        json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
