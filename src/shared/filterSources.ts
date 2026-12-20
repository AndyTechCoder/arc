// Fixed public subscriptions. An option identifies a feed, never an arbitrary
// address. No publisher requests are made while browsing or on startup.
export type FilterCategory = 'ads' | 'trackers' | 'cookies' | 'regional'
export interface FilterSource {
  id: string
  title: string
  category: FilterCategory
  urls: string[]
}
function list(
  id: string,
  title: string,
  category: FilterCategory,
  base: string,
  files?: string[],
): FilterSource {
  return { id, title, category, urls: files ? files.map((f) => base + f) : [base] }
}

export const bundledSources: FilterSource[] = [
  { id: 'ads', title: 'EasyList', category: 'ads', urls: [] },
  { id: 'trackers', title: 'EasyPrivacy', category: 'trackers', urls: [] },
  { id: 'fanboy', title: 'CookieMonster by Fanboy', category: 'cookies', urls: [] },
  { id: 'adguard', title: 'AdGuard – Cookie Notices', category: 'cookies', urls: [] },
]

export const optionalSources: FilterSource[] = [
  list(
    'AdGuardAds',
    'AdGuard - Ads',
    'ads',
    'https://filters.adtidy.org/extension/ublock/filters/2_without_easylist.txt',
  ),
  list('uBlock', 'uBlock Origin filters', 'ads', 'https://ublockorigin.github.io/uAssets/filters/', [
    'filters.txt',
    'filters-2020.txt',
    'filters-2021.txt',
    'filters-2022.txt',
    'filters-2023.txt',
    'filters-2024.txt',
    'ubo-link-shorteners.txt',
  ]),
  list(
    'AdGuardSpyware',
    'AdGuard Tracking Protection',
    'trackers',
    'https://filters.adtidy.org/extension/ublock/filters/3.txt',
  ),
  list(
    'EasyListSocial',
    'EasyList - Social Widgets',
    'trackers',
    'https://ublockorigin.github.io/uAssets/thirdparties/easylist-social.txt',
  ),
  list(
    'AdGuardSocial',
    'AdGuard – Social Widgets',
    'trackers',
    'https://filters.adtidy.org/extension/ublock/filters/4.txt',
  ),
  list(
    'FanBoyThirdParty',
    'Fanboy – Anti-Facebook',
    'trackers',
    'https://secure.fanboy.co.nz/fanboy-antifacebook.txt',
  ),
  list(
    'pl',
    'EasyList - Polska lista',
    'regional',
    'https://raw.githubusercontent.com/MajkiIT/polish-ads-filter/master/polish-adblock-filters/',
    ['adblock.txt', 'adblock_ublock.txt'],
  ),
  list('ua', 'RU AdList', 'regional', 'https://raw.githubusercontent.com/easylist/ruadlist/master/', [
    'advblock/adservers.txt',
    'advblock/first_level.txt',
    'advblock/general_block.txt',
    'advblock/general_hide.txt',
    'advblock/popup.txt',
    'advblock/specific_antisocial.txt',
    'advblock/specific_block.txt',
    'advblock/specific_hide.txt',
    'advblock/specific_special.txt',
    'advblock/thirdparty.txt',
    'advblock/whitelist.txt',
    'AWRL-non-sync.txt',
  ]),
  list(
    'al',
    'Adblock List for Albania',
    'regional',
    'https://raw.githubusercontent.com/AnXh3L0/blocklist/master/albanian-easylist-addition/Albania.txt',
  ),
  list('bg', 'Adblock List for Bulgaria', 'regional', 'https://stanev.org/abp/adblock_bg.txt'),
  list(
    'zn',
    'AdGuard Chinese (中文)',
    'regional',
    'https://filters.adtidy.org/extension/ublock/filters/224.txt',
  ),
  list(
    'cssk',
    'EasyList Czech and Slovak',
    'regional',
    'https://raw.githubusercontent.com/tomasko126/easylistczechandslovak/master/',
    ['filters.txt', 'filters_ublock.txt'],
  ),
  list('de', 'EasyList Germany', 'regional', 'https://easylist.to/easylistgermany/easylistgermany.txt'),
  list(
    'ee',
    'Eesti saitidele kohandatud filter (Estonian)',
    'regional',
    'https://ubo-et.lepik.io/list.txt',
  ),
  list('ar', 'Liste AR', 'regional', 'https://easylist-downloads.adblockplus.org/liste_ar.txt'),
  list(
    'espt',
    'AdGuard Spanish/Portuguese',
    'regional',
    'https://filters.adtidy.org/extension/ublock/filters/9.txt',
  ),
  list(
    'es',
    'EasyList Spanish',
    'regional',
    'https://easylist-downloads.adblockplus.org/easylistspanish.txt',
  ),
  list(
    'fi',
    'Adblock List for Finland',
    'regional',
    'https://raw.githubusercontent.com/finnish-easylist-addition/finnish-easylist-addition/gh-pages/',
    ['Finland_adb.txt', 'Finland_adb_uBO_extras.txt'],
  ),
  list(
    'fr',
    'AdGuard Français',
    'regional',
    'https://filters.adtidy.org/extension/ublock/filters/16.txt',
  ),
  list('gr', 'Greek AdBlock Filter', 'regional', 'https://www.void.gr/kargig/void-gr-filters.txt'),
  list(
    'hr',
    "Dandelion Sprout's Serbo-Croatian filters",
    'regional',
    'https://raw.githubusercontent.com/DandelionSprout/adfilt/master/SerboCroatianList.txt',
  ),
  list(
    'hu',
    'hufilter (Hungarian)',
    'regional',
    'https://cdn.jsdelivr.net/gh/hufilter/hufilter@gh-pages/hufilter-ublock.txt',
  ),
  list(
    'ind',
    'ABPindo (Indonesia/Malaysia)',
    'regional',
    'https://raw.githubusercontent.com/ABPindo/indonesianadblockrules/master/subscriptions/abpindo.txt',
  ),
  list(
    'il',
    'EasyList Hebrew',
    'regional',
    'https://raw.githubusercontent.com/easylist/EasyListHebrew/master/',
    ['EasyListHebrew.txt', 'EasyListHebrew-uBO.txt'],
  ),
  list('in', 'IndianList', 'regional', 'https://easylist-downloads.adblockplus.org/indianlist.txt'),
  list(
    'persian',
    'PersianBlocker',
    'regional',
    'https://raw.githubusercontent.com/MasterKia/PersianBlocker/main/',
    ['PersianBlockerAds.txt', 'PersianBlockerTrackers.txt'],
  ),
  list(
    'cold',
    'Icelandic ABP List',
    'regional',
    'https://raw.githubusercontent.com/brave/adblock-lists/master/custom/is.txt',
  ),
  list(
    'it',
    'EasyList Italy',
    'regional',
    'https://easylist-downloads.adblockplus.org/easylistitaly.txt',
  ),
  list(
    'jp',
    'AdGuard Japanese',
    'regional',
    'https://filters.adtidy.org/extension/ublock/filters/7.txt',
  ),
  list('kr', 'List-KR (Korean)', 'regional', 'https://cdn.jsdelivr.net/gh/List-KR/List-KR@latest/', [
    'filters-share/3rd_domains.txt',
    'filters-share/1st_domains.txt',
    'filters-share/general_elemhide.txt',
    'filters-share/general_url.txt',
    'filters-share/specific_URL.txt',
    'filters-share/specific_ELEMHIDE.txt',
    'filters-share/allowlist.txt',
    'filters-uBO/specific_ELEMHIDE.txt',
    'filters-uBO/allowlist.txt',
  ]),
  list(
    'lt',
    'EasyList Lithuania',
    'regional',
    'https://raw.githubusercontent.com/EasyList-Lithuania/easylist_lithuania/master/easylistlithuania.txt',
  ),
  list(
    'lv',
    'Latvian List',
    'regional',
    'https://raw.githubusercontent.com/Latvian-List/adblock-latvian/master/lists/latvian-list.txt',
  ),
  list(
    'mk',
    'Macedonian adBlock Filters',
    'regional',
    'https://raw.githubusercontent.com/DeepSpaceHarbor/Macedonian-adBlock-Filters/master/Filters',
  ),
  list('dk', 'AdGuard Dutch', 'regional', 'https://filters.adtidy.org/extension/ublock/filters/8.txt'),
  list(
    'nodkice',
    'Dandelion Sprouts nordiske filtre (Norway/Denmark/Iceland)',
    'regional',
    'https://raw.githubusercontent.com/DandelionSprout/adfilt/master/',
    [
      'NorwegianList.txt',
      'NorwegianExperimentalList%20alternate%20versions/AntiAdblockEntries.txt',
      'NorwegianExperimentalList%20alternate%20versions/NordicFilters-NotFirefox.txt',
      'NorwegianExperimentalList%20alternate%20versions/NordicFilters-NotBrave.txt',
      'NorwegianExperimentalList%20alternate%20versions/AdditionalGenericEntriesForUBO.txt',
    ],
  ),
  list(
    'ro',
    'Romanian Ad (ROad) Block List Light',
    'regional',
    'https://raw.githubusercontent.com/tcptomato/ROad-Block/master/',
    ['road-block-filters-light.txt', 'road-ubo.txt'],
  ),
  list(
    'se',
    "Frellwit's Swedish Filter",
    'regional',
    'https://raw.githubusercontent.com/lassekongo83/Frellwits-filter-lists/master/Frellwits-Swedish-Filter.txt',
  ),
  list(
    'slovenia',
    'Slovenian List',
    'regional',
    'https://raw.githubusercontent.com/betterwebleon/slovenian-list/master/filters.txt',
  ),
  list(
    'th',
    'EasyList Thailand',
    'regional',
    'https://raw.githubusercontent.com/easylist-thailand/easylist-thailand/master/subscription/',
    ['easylist-thailand.txt', 'ublock.txt'],
  ),
  list(
    'tr',
    'AdGuard Turkish',
    'regional',
    'https://filters.adtidy.org/extension/ublock/filters/13.txt',
  ),
  list(
    'vn',
    'ABPVN List (Vietnamese)',
    'regional',
    'https://raw.githubusercontent.com/abpvn/abpvn/master/filter/abpvn_ublock.txt',
  ),
]
export const filterSources = [...bundledSources, ...optionalSources]
export const availableSources = new Map(optionalSources.map((s) => [s.id, s]))
