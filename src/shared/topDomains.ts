import { siteNames } from './siteNames'

// Common addresses are completed locally. A completion does not prefetch
// the suggested site, look up its favicon, or send keystrokes to a server.
const domains = `
google.com youtube.com facebook.com instagram.com reddit.com github.com
amazon.com wikipedia.org gmail.com twitch.tv x.com netflix.com linkedin.com
apple.com icloud.com discord.com spotify.com yahoo.com bing.com live.com
office.com microsoft.com outlook.com notion.so slack.com docker.com zoom.us
openai.com chatgpt.com pinterest.com news.ycombinator.com arc.net
figma.com canva.com dribbble.com behance.net soundcloud.com medium.com
producthunt.com stackoverflow.com stackexchange.com npmjs.com dev.to
mail.google.com calendar.google.com maps.google.com docs.google.com
drive.google.com photos.google.com meet.google.com sheets.google.com
translate.google.com news.google.com music.youtube.com en.wikipedia.org
whatsapp.com tiktok.com vimeo.com dropbox.com gitlab.com bitbucket.org
vercel.com netlify.com cloudflare.com developer.mozilla.org codepen.io
atlassian.com trello.com linear.app asana.com basecamp.com webflow.com
bbc.com cnn.com nytimes.com washingtonpost.com espn.com imdb.com
goodreads.com adobe.com stripe.com shopify.com ebay.com etsy.com paypal.com
bbc.co.uk reuters.com npr.org theverge.com techcrunch.com wired.com
weather.com airbnb.com booking.com uber.com kayak.com expedia.com
music.apple.com open.spotify.com duckduckgo.com brave.com firefox.com
mozilla.org wolframalpha.com coursera.org udemy.com khanacademy.org
pinterest.co.uk proton.me threads.com bsky.app tumblr.com messenger.com
salesforce.com hubspot.com roblox.com steampowered.com play.google.com
`
  .trim()
  .split(/\s+/)

// Longer prefixes can disambiguate another destination. These are public
// host names, grouped by purpose. They are suggestions, never preloads.
// Short links, tracking services, domain resellers and parked sites don't
// belong in this list even when frequently linked from the public web.
const additionalDomains = `
twitter.com web.whatsapp.com telegram.org discord.gg quora.com mastodon.social
nextdoor.com snapchat.com weibo.com wechat.com qq.com line.me naver.com yandex.com
flickr.com imgur.com pixabay.com pexels.com unsplash.com shutterstock.com gettyimages.com
istockphoto.com giphy.com imgflip.com tenor.com deviantart.com artstation.com pixiv.net
blogger.com substack.com wordpress.org wordpress.com wix.com weebly.com squarespace.com
ghost.org livejournal.com linktr.ee patreon.com kickstarter.com indiegogo.com gofundme.com
archive.org archiveofourown.org scribd.com gutenberg.org wikimedia.org wikia.com wiktionary.org
wikihow.com wikisource.org worldcat.org loc.gov britannica.com dictionary.com
merriam-webster.com cambridge.org wordreference.com thesaurus.com deepl.com duolingo.com
grammarly.com languagetool.org

bandcamp.com last.fm deezer.com pandora.com tidal.com genius.com music.amazon.com
podcasts.apple.com shazam.com ticketmaster.com billboard.com rollingstone.com pitchfork.com
max.com hulu.com disneyplus.com disney.com paramountplus.com peacocktv.com primevideo.com
tv.apple.com plex.tv crunchyroll.com dailymotion.com rottentomatoes.com letterboxd.com
eventbrite.com fandom.com variety.com hollywoodreporter.com tmz.com people.com epicgames.com
store.steampowered.com steamcommunity.com playstation.com xbox.com nintendo.com ea.com
ign.com minecraft.net speedrun.com itch.io unity.com unrealengine.com gog.com poki.com
chess.com lichess.org nba.com nfl.com nhl.com mlb.com fifa.com uefa.com goal.com
formula1.com strava.com bleacherreport.com cbssports.com

slides.google.com forms.google.com classroom.google.com keep.google.com chat.google.com
contacts.google.com books.google.com scholar.google.com support.google.com cloud.google.com
blog.google developers.google.com flights.google.com earth.google.com microsoft365.com
onedrive.live.com sharepoint.com outlook.office.com teams.microsoft.com outlook.live.com
support.microsoft.com azure.com learn.microsoft.com support.apple.com developer.apple.com
apps.apple.com webex.com zoom.com evernote.com box.com miro.com airtable.com clickup.com
monday.com todoist.com calendly.com surveymonkey.com typeform.com prezi.com slideshare.net
zendesk.com intercom.com mailchimp.com intuit.com workday.com glassdoor.com indeed.com
docusign.com upwork.com fiverr.com

android.com firebase.google.com expo.dev godotengine.org python.org ruby-lang.org
rust-lang.org go.dev swift.org kotlinlang.org php.net nodejs.org typescriptlang.org
react.dev vuejs.org angular.dev nextjs.org vite.dev web.dev tailwindcss.com svelte.dev
rails.org opencv.org tensorflow.org pytorch.org huggingface.co kaggle.com anthropic.com
claude.ai perplexity.ai gemini.google.com copilot.microsoft.com notebooklm.google cursor.com
lovable.dev replit.com codesandbox.io developer.chrome.com chromium.org webkit.org
caniuse.com git-scm.com gnu.org linux.org ubuntu.com debian.org fedoraproject.org
archlinux.org kernel.org brew.sh vim.org visualstudio.com code.visualstudio.com
jetbrains.com nginx.org apache.org mysql.com postgresql.org mongodb.com redis.io sqlite.org
supabase.com digitalocean.com aws.amazon.com oracle.com ibm.com redhat.com heroku.com
railway.com sentry.io elastic.co fastly.com godaddy.com namecheap.com pypi.org
readthedocs.io sourceforge.net w3.org ietf.org iana.org icann.org opensource.org
creativecommons.org w3schools.com geeksforgeeks.org leetcode.com hackerrank.com
freecodecamp.org

theguardian.com bloomberg.com businessinsider.com wsj.com ft.com economist.com forbes.com
apnews.com ap.org time.com vox.com politico.com theatlantic.com newyorker.com newsweek.com
cbsnews.com nbcnews.com abcnews.go.com usatoday.com foxnews.com latimes.com bostonglobe.com
sfgate.com nypost.com boston.com nydailynews.com huffpost.com pbs.org buzzfeed.com
telegraph.co.uk independent.co.uk dailymail.co.uk thetimes.co.uk standard.co.uk sky.com
channel4.com cbc.ca theglobeandmail.com abc.net.au smh.com.au news.com.au aljazeera.com
euronews.com dw.com lemonde.fr lefigaro.fr leparisien.fr radiofrance.fr francetvinfo.fr
elpais.com elmundo.es lavanguardia.com marca.com abc.es rtve.es corriere.it repubblica.it
spiegel.de zeit.de welt.de zdf.de bild.de nu.nl nos.nl globo.com clarin.com uol.com.br
detik.com hindustantimes.com indiatimes.com indianexpress.com ndtv.com scmp.com nhk.or.jp
nikkei.com news.yahoo.com finance.yahoo.com msn.com aol.com google.co.uk yahoo.co.jp
engadget.com arstechnica.com gizmodo.com cnet.com tomshardware.com techradar.com zdnet.com
digitaltrends.com macrumors.com 9to5mac.com androidauthority.com xda-developers.com
howtogeek.com mashable.com

walmart.com target.com bestbuy.com costco.com homedepot.com lowes.com craigslist.org ebay.de
rakuten.co.jp alibaba.com aliexpress.com amazon.co.uk amazon.ca amazon.de amazon.fr
amazon.es amazon.co.jp amazon.in amazon.it amazon.com.au amazon.com.br mercadolibre.com
rei.com ikea.com lego.com macys.com kohls.com hm.com nike.com adidas.com zara.com uniqlo.com
lululemon.com nordstrom.com sephora.com samsung.com sony.com huawei.com hp.com dell.com
lenovo.com lg.com intel.com nvidia.com amd.com logitech.com t-mobile.com att.com verizon.com
ups.com usps.com fedex.com dhl.com walgreens.com cvs.com chase.com bankofamerica.com
capitalone.com wellsfargo.com americanexpress.com visa.com mastercard.com fidelity.com
vanguard.com wise.com investopedia.com marketwatch.com morningstar.com nasdaq.com yelp.com
allrecipes.com epicurious.com doordash.com grubhub.com tripadvisor.com hotels.com
skyscanner.com agoda.com lyft.com united.com delta.com aa.com amtrak.com getyourguide.com
opentable.com zillow.com realtor.com redfin.com trustpilot.com groupon.com

arxiv.org nature.com nih.gov ncbi.nlm.nih.gov pubmed.ncbi.nlm.nih.gov researchgate.net
sciencedirect.com springer.com oup.com wiley.com plos.org science.org sciencedaily.com
scientificamerican.com nationalgeographic.com scholarpedia.org mdpi.com academia.edu doi.org
jstor.org ieee.org harvard.edu stanford.edu mit.edu berkeley.edu cornell.edu ox.ac.uk
cam.ac.uk ucla.edu upenn.edu utexas.edu hbr.org statista.com ted.com edx.org udacity.com
quizlet.com chegg.com brilliant.org mathworks.com overleaf.com desmos.com codecademy.com
weather.gov accuweather.com nasa.gov esa.int usgs.gov noaa.gov nps.gov who.int webmd.com
healthline.com mayoclinic.org psychologytoday.com bmj.com fda.gov cdc.gov usa.gov usda.gov
state.gov ca.gov whitehouse.gov sec.gov ftc.gov canada.ca gov.uk service-public.fr cnil.fr
europa.eu un.org unesco.org unicef.org worldbank.org oecd.org iso.org change.org
`
  .trim()
  .split(/\s+/)

// A longer prefix can fill less common destinations and regional editions.
// Preserve the short matches above. Keep links to sites separate from
// ad networks, CDNs, short links and API hosts.
const moreDestinations = `
sites.google.com images.google.com business.google.com groups.google.com ai.google
design.google shopping.google.com policies.google.com artsandculture.google.com
books.google.co.uk scholar.google.co.uk support.mozilla.org addons.mozilla.org
developer.android.com source.android.com blog.chromium.org books.apple.com itunes.apple.com
appstoreconnect.apple.com creators.spotify.com answers.microsoft.com search.yahoo.com
outlook.office365.com web.telegram.org developers.facebook.com commons.wikimedia.org
web.archive.org en.wiktionary.org en.wikisource.org en.wikibooks.org species.wikimedia.org
es.wikipedia.org fr.wikipedia.org de.wikipedia.org ja.wikipedia.org pt.wikipedia.org
it.wikipedia.org nl.wikipedia.org ru.wikipedia.org zh.wikipedia.org pl.wikipedia.org
ar.wikipedia.org ko.wikipedia.org en.wikiquote.org en.wikivoyage.org wikidata.org
mediawiki.org meetup.com eventbrite.co.uk eventbrite.ca xing.com groups.io foursquare.com
disqus.com digg.com gravatar.com about.me automattic.com joinmastodon.org mastodon.online
ameblo.jp ameba.jp nicovideo.jp mixi.jp joomla.org e-monsite.com search.brave.com
discourse.org woocommerce.com instructables.com urbandictionary.com mixcloud.com
reverbnation.com songkick.com discogs.com radio.garden bandlab.com audiomack.com mixlr.com
tunein.com issuu.com imageshack.com photobucket.com freepik.com dreamstime.com envato.com
themeforest.net gettyimages.co.uk rawpixel.com cargocollective.com ca.pinterest.com
pinterest.ca pinterest.es pinterest.fr pinterest.jp blender.org gimp.org krita.org
inkscape.org sketch.com redbubble.com coolors.co fontawesome.com fonts.google.com

venturebeat.com cnbc.com slate.com fortune.com nymag.com bizjournals.com inc.com
insider.com huffingtonpost.com fastcompany.com prnewswire.com businesswire.com wired.co.uk
technologyreview.com theconversation.com salon.com vice.com bustle.com thedailybeast.com
usnews.com thoughtco.com today.com thehill.com history.com smithsonianmag.com
chicagotribune.com freep.com mercurynews.com irishtimes.com apartmenttherapy.com
motherjones.com entrepreneur.com elle.com eonline.com seattletimes.com theintercept.com
wbur.org brookings.edu propublica.org sfchronicle.com sf.gov aljazeera.net cbs.com
axios.com vanityfair.com vogue.com thecut.com esquire.com gq.com elledecor.com
architecturaldigest.com ctvnews.ca globalnews.ca nationalpost.com thestar.com
radio-canada.ca nfb.ca thetimes.com metro.co.uk independent.ie express.co.uk focus.de
tagesschau.de sueddeutsche.de heise.de golem.de faz.net br.de ndr.de daserste.de
ardmediathek.de liberation.fr lepoint.fr lexpress.fr 20minutes.fr france24.com
marieclaire.fr elle.fr courrierinternational.com europapress.es lavozdegalicia.es ansa.it
rai.it ilsole24ore.com publico.pt rtp.pt nrc.nl volkskrant.nl dr.dk svt.se nrk.no yle.fi
iltalehti.fi estadao.com.br folha.uol.com.br g1.globo.com japantimes.co.jp mainichi.jp
asahi.com yomiuri.co.jp impress.co.jp chinadaily.com.cn sina.com.cn thehindu.com scroll.in
timesofindia.indiatimes.com theage.com.au sbs.com.au nzherald.co.nz

exploratorium.edu si.edu americanart.si.edu metmuseum.org moma.org louvre.fr musee-orsay.fr
centrepompidou.fr grandpalais.fr bnf.fr gallica.bnf.fr ina.fr tate.org.uk
nationalgallery.org.uk vam.ac.uk britishmuseum.org bl.uk rmg.co.uk penguin.co.uk
penguinrandomhouse.com harpercollins.com macmillan.com openlibrary.org doaj.org
onlinelibrary.wiley.com link.springer.com sciencemag.org pmc.ncbi.nlm.nih.gov nhs.uk
semanticscholar.org tandfonline.com frontiersin.org journals.plos.org ieeexplore.ieee.org
academic.oup.com ucl.ac.uk imperial.ac.uk ed.ac.uk news.stanford.edu news.harvard.edu
health.harvard.edu hbs.edu ocw.mit.edu news.mit.edu mitpress.mit.edu yale.edu princeton.edu
caltech.edu nyu.edu columbia.edu law.cornell.edu uchicago.edu duke.edu dartmouth.edu
brown.edu northeastern.edu gmu.edu hawaii.edu indiana.edu ucsd.edu ucsf.edu washington.edu
northwestern.edu baylor.edu bc.edu bu.edu colorado.edu cmu.edu illinois.edu wisc.edu
psu.edu purdue.edu umich.edu jhu.edu nd.edu asu.edu osu.edu utoronto.ca ubc.ca mcgill.ca
ethz.ch epfl.ch sorbonne-universite.fr tsinghua.edu.cn ntu.edu.sg nus.edu.sg unimelb.edu.au
anu.edu.au csiro.au u-tokyo.ac.jp nist.gov

irs.gov bls.gov census.gov epa.gov energy.gov eia.gov commerce.gov justice.gov congress.gov
house.gov senate.gov copyright.gov federalregister.gov ecfr.gov regulations.gov fcc.gov
fema.gov fws.gov faa.gov cpsc.gov clinicaltrials.gov hhs.gov nlm.nih.gov nccih.nih.gov
dol.gov va.gov ed.gov blm.gov ssa.gov ny.gov michigan.gov mass.gov nj.gov hawaii.gov
nyc.gov dc.gov medicare.gov eur-lex.europa.eu commission.europa.eu data.europa.eu
ecb.europa.eu elysee.fr legifrance.gouv.fr data.gov.uk parliament.uk gov.br planalto.gov.br
gob.mx india.gov.in bom.gov.au statcan.gc.ca ontario.ca belastingdienst.nl bahn.de bund.de
mext.go.jp kantei.go.jp jma.go.jp mhlw.go.jp ipcc.ch fao.org itu.int iom.int coe.int
imf.org nato.int apod.nasa.gov jpl.nasa.gov earthobservatory.nasa.gov space.com
ordnancesurvey.co.uk

google.co.in google.co.jp google.com.au google.co.nz google.ca google.de google.fr
google.es google.it google.nl google.pt google.ch google.at google.com.br google.com.mx
google.com.hk google.com.sg google.co.kr maps.google.ca maps.google.co.uk maps.google.de
maps.google.com.br maps.google.es maps.google.fr maps.google.it maps.google.nl ebay.ca
ebay.com.au ebay.fr ebay.co.uk ebay.it amazon.com.mx item.rakuten.co.jp walmart.ca
lazada.com staples.com bestbuy.ca costco.ca wayfair.com newegg.com bhphotovideo.com
patagonia.com tesco.com asda.com argos.co.uk johnlewis.com marksandspencer.com
autotrader.com rightmove.co.uk royalmail.com deutschepost.de canadapost-postescanada.ca
poste.it laposte.fr auspost.com.au hostelworld.com nationalrail.co.uk tfl.gov.uk
sncf-connect.com thetrainline.com airfrance.com ryanair.com easyjet.com klm.com
lufthansa.com britishairways.com southwest.com emirates.com aircanada.com ana.co.jp
jal.co.jp singaporeair.com qantas.com virginatlantic.com

devdocs.io github.blog githubstatus.com docs.github.com gist.github.com support.github.com
docs.gitlab.com about.gitlab.com gitea.com codeberg.org hub.docker.com docs.docker.com
kubernetes.io kubeflow.org cncf.io linuxfoundation.org manjaro.org raspberrypi.org
raspberrypi.com arduino.cc blogs.windows.com freebsd.org openbsd.org fossbytes.com
nginx.com tomcat.apache.org httpd.apache.org jenkins.io cpanel.net cpanel.com plesk.com
name.com ovh.com ovhcloud.com akamai.com dash.cloudflare.com developers.cloudflare.com
azure.microsoft.com app.netlify.com fly.io render.com linode.com bitnami.com
console.firebase.google.com deno.com bun.sh electronjs.org opera.com vivaldi.com docs.rs
crates.io pkg.go.dev dl.acm.org acm.org developer.nvidia.com graphql.org mariadb.org
postman.com swagger.io json.org webpack.js.org docs.python.org openjdk.org ruby-doc.org
r-project.org dart.dev flutter.dev doc.rust-lang.org readthedocs.org docs.djangoproject.com
djangoproject.com flask.palletsprojects.com jquery.com getbootstrap.com css-tricks.com
developer.wordpress.org shopify.dev askubuntu.com superuser.com serverfault.com
unix.stackexchange.com mathoverflow.net pastebin.com exercism.org neovim.io handbrake.fr
videolan.org

hackernoon.com slashdot.org techspot.com notebookcheck.net makeuseof.com lifehacker.com
9to5google.com macworld.com imore.com appleinsider.com ifixit.com thenextweb.com
crunchbase.com pcmag.com searchengineland.com macstories.net androidpolice.com
simplyrecipes.com foodnetwork.com bonappetit.com tabelog.com ubereats.com deliveroo.co.uk
just-eat.co.uk trip.com espncricinfo.com redbull.com motorsport.com skysports.com
autosport.com premierleague.com mlssoccer.com atptour.com wtatennis.com tennis.com
letour.fr cyclingnews.com pro-football-reference.com wwe.com ncaa.com foxsports.com
gamespot.com pcgamer.com gamesradar.com polygon.com kotaku.com steamdb.info
gamesindustry.biz nintendo.co.jp capcom.co.jp pokemon.co.jp pokemon.com riotgames.com
blizzard.com rockstargames.com ubisoft.com bethesda.net store.epicgames.com
animenewsnetwork.com myanimelist.net pluto.tv thetvdb.com themoviedb.org justwatch.com
itv.com allocine.fr filmstarts.de criterion.com

accounts.google.com myaccount.google.com myspace.com mediafire.com mega.nz scoop.it
usablenet.com home.pl namesilo.com yandex.ru rbc.ru rambler.ru lenta.ru
amebaownd.com biglobe.ne.jp nifty.com sakura.ne.jp stores.jp
abc.com thesun.co.uk ehow.com biblegateway.com answers.com
app.box.com trends.google.com store.google.com thinkwithgoogle.com privacy.microsoft.com
feedly.com ifttt.com iconfinder.com speakerdeck.com timeanddate.com mapquest.com

science.nasa.gov scratch.mit.edu plato.stanford.edu gsb.stanford.edu med.stanford.edu
cs.toronto.edu library.duke.edu oregonstate.edu rochester.edu ufl.edu usc.edu
usfca.edu uvm.edu uky.edu uh.edu case.edu csulb.edu albany.edu usask.ca
bristol.ac.uk cardiff.ac.uk ebi.ac.uk lse.ac.uk nottingham.ac.uk reading.ac.uk sheffield.ac.uk
getty.edu nypl.org
nsf.gov uspto.gov treasury.gov sba.gov ready.gov gsa.gov uscis.gov
seattle.gov oregon.gov sandiego.gov tn.gov

journals.sagepub.com pubs.acs.org pnas.org aaas.org nobelprize.org
calacademy.org sfmoma.org brooklynmuseum.org mfa.org montereybayaquarium.org
eso.org earthsky.org newscientist.com livescience.com popsci.com eurekalert.org
edutopia.org britishcouncil.org pbskids.org kidshealth.org commonsensemedia.org
heart.org hopkinsmedicine.org cancerresearchuk.org doctorswithoutborders.org
redcross.org icrc.org directrelief.org aarp.org amnesty.org unhcr.org
undp.org unwomen.org ohchr.org wto.org iaea.org icao.int weforum.org
worldwildlife.org iucnredlist.org greenpeace.org nrdc.org grist.org

eff.org letsencrypt.org eclipse.org schema.org drupal.org webpagetest.org
virtualbox.org filezilla-project.org notepad-plus-plus.org octoprint.org
smashingmagazine.com techrepublic.com hackaday.com techdirt.com infoworld.com
xkcd.com boardgamegeek.com wattpad.com starwars.com tvtropes.org screenrant.com
oscars.org deadline.com ew.com cosmopolitan.com glamour.com musicnotes.com
kqed.org wnyc.org mprnews.org c-span.org democracynow.org oregonlive.com
houzz.com marthastewart.com barnesandnoble.com seatgeek.com nascar.com sxsw.com
marriott.com hyatt.com ritzcarlton.com shangri-la.com choicehotels.com klook.com cruisecritic.com
`
  .trim()
  .split(/\s+/)

const exactHosts = new Set<string>()
function index(hosts: string[], length: number) {
  const groups = new Map<string, string[]>()
  for (const host of hosts) {
    if (exactHosts.has(host)) continue
    exactHosts.add(host)
    const prefix = host.slice(0, length)
    const list = groups.get(prefix)
    if (list) list.push(host)
    else groups.set(prefix, [host])
  }
  return (input: string) => groups.get(input.slice(0, length))?.find((host) => host.startsWith(input))
}

// Keep the earlier host for an ambiguous prefix such as 'twit' or 'twitt'.
const common = index([...domains, ...additionalDomains], 2)
const extended = index(moreDestinations, 3)

export function popularAddress(query: string) {
  const q = query.toLowerCase()
  if (!/^[a-z0-9][a-z0-9.-]{1,60}$/.test(q) || q.includes('..') || exactHosts.has(q)) return
  const host = common(q) ?? extended(q)
  return host ? { host, url: 'https://' + host + '/' } : undefined
}

// A secondary site is a selectable result, never an unsolicited inline
// completion. Include only recognizable destinations with a display name.
// Regional editions of the same service would otherwise fill the list.
const alternatives = new Map<string, { host: string; title: string; url: string }[]>()
for (const [host, title] of siteNames) {
  if (!exactHosts.has(host)) continue
  const prefix = host.slice(0, 3)
  const group = alternatives.get(prefix) ?? []
  group.push({ host, title, url: 'https://' + host + '/' })
  alternatives.set(prefix, group)
}

export function localSites(query: string) {
  const primary = popularAddress(query)
  if (!primary) return []
  const sites: { host: string; url: string; title?: string }[] = [primary]
  const prefix = query.toLowerCase()
  if (prefix.length < 3 || prefix.includes('.')) return sites
  for (const site of alternatives.get(prefix.slice(0, 3)) ?? []) {
    if (site.host === primary.host || !site.host.startsWith(prefix)) continue
    sites.push(site)
    if (sites.length === 4) break
  }
  return sites
}
