# tariffmap

Who pays for a tariff? A world map where you raise or cut a tariff and see which countries end up better or worse off, in English and Italian. A trade model runs in your browser each time you change something, so there is no server.

![The map after the 2018-19 trade war: China and the United States lose, Vietnam, Mexico and Cambodia gain](docs/map.png)

Pick who sets the tariff, whose goods it hits, which goods and how much. Add several, or let the other side hit back. The map shows the change in **real income**: what a country's income can buy once wages, prices and trade have settled. Click a country to see where its result comes from. Any scenario can be shared by copying the link.

It says where the economy comes to rest, not what happens next month. It is not a forecast.

## Running it

You need [uv](https://docs.astral.sh/uv/), which installs Python 3.12 itself, and [Node.js](https://nodejs.org/) 22 or later.

```
cd site
npm ci
npm run dev        # the site at http://localhost:5173
```

The data the site needs is already in `site/data/`. To rebuild it from the sources:

```
uv sync
uv run tariffmap fetch     # downloads 130 MB into data/raw/
uv run tariffmap build     # writes site/data/economy.json and economy.bin
uv run tariffmap cases     # solves the cases the browser's model is checked against
```

And to try a scenario without the site:

```
uv run tariffmap run "USA>CHN:all:18;CHN>USA:all:13.1"
```

## The model

It is an Eaton-Kortum model. Each country buys each good from whoever is cheapest once transport and tariffs are added. There are nine manufacturing industries, and one sector for everything that isn't traded. Workers change industry but not country, tariff revenue goes back to households, and trade deficits keep their size.

It is solved in changes from the real starting point ("exact hat algebra"), so it needs only trade, tariffs, GDP and one number per industry for how easily buyers switch supplier. The unknowns are 157 wages. Newton's method finds them in about five rounds, a fraction of a second.

| Where | What |
|---|---|
| `src/tariffmap/build.py` | From the source files to the economy of 2017 |
| `src/tariffmap/model.py` | The model, with the economics explained |
| `site/src/model.ts` | The same model for the browser |
| `site/src/worker.ts` | Runs it without freezing the page |

## The data

- **Trade, sales inside each country, and tariffs:** [CEPII TradeProd](https://www.cepii.fr/CEPII/en/bdd_modele/bdd_modele_item.asp?id=5), June 2026 edition (Etalab 2.0 licence).
- **GDP:** World Bank, through [datasets/gdp](https://github.com/datasets/gdp).
- **How trade reacts to tariffs:** [Fontagné, Guimbard and Orefice, CEPII working paper 2019-17](https://www.cepii.fr/PDF_PUB/wp/2019/wp2019-17.pdf), Table A3, averaged to the nine industries.
- **Trade-war tariffs:** averages by [Chad Bown, Peterson Institute](https://www.piie.com/research/piie-charts/2019/us-china-trade-war-tariffs-date-chart).
- **Country shapes:** Natural Earth.

The starting year is **2017** because the source leaves out the duties the US and China have added since 2018. They are a scenario here.

Choices made with the data:

- Only 31% of each sale counts as income. The rest pays for materials, which would be counted twice. The figure makes world manufacturing 16.3% of world GDP, as the World Bank reports, and is the same for every country.
- Seven economies join the rest of the world. Eritrea has no GDP figure. Iraq, Somalia, Syria, Turkmenistan and Venezuela have imports recorded as zero. The Marshall Islands' imports come out at 59 times GDP. Taiwan is not separate in the source.
- Missing tariffs (3% of trade, mostly Vietnam's) take the importer's average, or the world's if it has none.
- Sales at home are estimated in every industry for many countries, mostly small ones. The site says so on their cards.

## How it is checked

1. **Properties that must always hold.** No change in tariffs has no effect, every market clears, world income adds up, reordering countries changes nothing, undoing a change returns to the start, and real wages follow a published formula that the solver never uses.
2. **Two solvers.** The Python and browser versions agree to nine decimals on seven scenarios.
3. **A published study.** `uv run tariffmap compare` runs the 2018 tariffs next to [Fajgelbaum and others](https://www.nber.org/papers/w25638).

The first two run on every push.

## What failed, and what is missing

- **It does not reproduce the published US loss from the 2018 tariffs.** The study finds −0.04% of GDP. This model finds +0.0005%, which is zero for any practical purpose. Two likely reasons: it spreads tariffs over all goods, while the real ones were steep on a few, which does more damage; and it leaves out parts and materials.
- **Parts and materials moving between industries are left out.** Including them usually makes the effects larger, so these numbers tend to be too small.
- **Fixed trade deficits have side effects.** A country with a large deficit gains when its prices fall, whatever the policy. The site shows this part separately as "Trade balance", because for places like Hong Kong it is large.
- The first solver nudged wages up and down until markets cleared, and had not finished after 5,000 rounds. Newton's method replaced it.
- The source fills absent reports with zeros. Iraq and Venezuela seemed to import nothing until a check caught it.
- The starting tariffs are simple averages over products, not weighted by trade.
- Services, unprocessed farm goods, exchange rates, unemployment and the time it takes to adjust are not in the model.
