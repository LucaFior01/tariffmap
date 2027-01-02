# tariffmap

> **This map has moved.** It now lives in [my portfolio repository](https://github.com/LucaFior01/lucafior01.github.io/tree/main/tariffmap), with its full history. This repository stays for its old pull requests and is no longer updated. The map itself is at the same address: https://lucafior01.github.io/tariffmap/

Who pays for a tariff? A world map where you raise or cut a tariff and see which countries end up better or worse off, in English and Italian. A trade model runs in your browser each time you change something, so there is no server.

![The map after the 2018-19 trade war: China and the United States lose, Vietnam and Mexico gain](docs/map.png)

Pick who sets the tariff, whose goods it hits, which goods and how much. Add several, or let the other side hit back. The map shows the change in **real income**: what a country's income can buy once wages, prices and trade have settled. Click a country to see where its result comes from. Any scenario can be shared by copying the link.

A switch chooses between the **long run**, once everyone has adjusted, and the **short run**, about a year in. Neither is a forecast.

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
uv run tariffmap fetch     # downloads 220 MB into data/raw/
uv run tariffmap build     # writes site/data/economy.json and economy.bin
uv run tariffmap cases     # solves the cases the browser's model is checked against
```

And to try a scenario without the site:

```
uv run tariffmap run "USA>CHN:all:18;CHN>USA:all:13.1"
uv run tariffmap run war2019 --short
```

## The model

It is an Eaton-Kortum model with the extensions of [Caliendo and Parro](https://doi.org/10.1093/restud/rdu035). Each country buys each good from whoever is cheapest once transport and tariffs are added. There are nine manufacturing industries, and one sector for everything that isn't traded. Industries buy parts, materials and services from each other, also across borders, so a tariff on steel makes cars dearer too. Workers change industry but not country, tariff revenue goes back to households, and trade deficits keep their size.

It is solved in changes from the real starting point ("exact hat algebra"), so it needs only trade, tariffs, GDP, who buys from whom, and one number per industry for how easily buyers switch supplier.

In the **short run** buyers have hardly switched supplier. [Boehm, Levchenko and Pandalai-Nayar](https://www.nber.org/papers/w27064) find a reaction of 0.76 after one year and 2.12 after ten, so every industry's reaction is multiplied by 0.76/2.12. Nothing else in the model changes.

The unknowns are 156 wages. For any wages, the solver finds the prices and sales that follow, and measures how far each country is from paying its wage bill. Broyden's method then corrects all the wages at once. It needs to know how each gap reacts to each wage. That is measured once when the data is built, and refined at every step. Most scenarios take about half a second. Tariffs above 100 points on everyone can take a few seconds.

| Where | What |
|---|---|
| `src/tariffmap/build.py` | From the source files to the economy of 2017 |
| `src/tariffmap/model.py` | The model, with the economics explained |
| `site/src/model.ts` | The same model for the browser |
| `site/src/worker.ts` | Runs it without freezing the page |

## The data

- **Trade, sales inside each country, and tariffs:** [CEPII TradeProd](https://www.cepii.fr/CEPII/en/bdd_modele/bdd_modele_item.asp?id=5), June 2026 edition (Etalab 2.0 licence).
- **Who buys from whom:** [OECD Inter-Country Input-Output tables](https://www.oecd.org/en/data/datasets/inter-country-input-output-tables.html), 2023 edition, year 2017. Only shares computed from them are in this repository.
- **GDP:** World Bank, through [datasets/gdp](https://github.com/datasets/gdp).
- **How trade reacts to tariffs:** [Fontagné, Guimbard and Orefice, CEPII working paper 2019-17](https://www.cepii.fr/PDF_PUB/wp/2019/wp2019-17.pdf), Table A3, averaged to the nine industries.
- **Trade-war tariffs:** averages by [Chad Bown, Peterson Institute](https://www.piie.com/research/piie-charts/2019/us-china-trade-war-tariffs-date-chart).
- **Tariffs of 2019 by industry**, for the short run: [Ferraro and Van Leemput, Federal Reserve](https://www.federalreserve.gov/econres/notes/feds-notes/long-run-effects-on-chinese-gdp-from-us-china-tariff-hikes-20190715.htm), averaged to the nine industries by trade. They count an extra Chinese tariff on American cars that [was suspended for all of 2019](https://www.piie.com/blogs/trade-and-investment-policy-watch/us-china-trade-war-guns-august), so it is left out here.
- **Country shapes:** Natural Earth.

The starting year is **2017** because the source leaves out the duties the US and China have added since 2018. They are a scenario here.

Choices made with the data:

- Eight economies join the rest of the world. Eritrea has no GDP figure. Iraq, Somalia, Syria, Turkmenistan and Venezuela have imports recorded as zero. The Marshall Islands' imports come out at 59 times GDP. Cambodia's factory sales, all estimated, come out at 1.6 times GDP. Taiwan is not separate in the trade data.
- The OECD covers 74 of the 155 countries, with 97% of the sales. The rest take its average for the rest of the world.
- The two sources disagree a little. Where firms would buy more of a good than the country has, their purchases are trimmed to 95% of it, and the rest moved to things that aren't traded. This touches 3% of sales.
- Missing tariffs (3% of trade, mostly Vietnam's) take the importer's average, or the world's if it has none.
- Sales at home are estimated in every industry for many countries, mostly small ones. The site says so on their cards.

## How it is checked

1. **Properties that must always hold.** No change in tariffs has no effect, every market clears, world income adds up, two identical countries match a solution worked out by hand, reordering countries changes nothing, undoing a change returns to the start, and real wages follow a published formula that the solver never uses.
2. **Two solvers.** The Python and browser versions agree to nine decimals on eleven scenarios.
3. **A figure nobody aimed at.** Manufacturing comes out within 2 points of its real share of world GDP, 16.3% in the World Bank's data.
4. **Published studies.** `uv run tariffmap compare` prints the first table below.
5. **Real trade.** `uv run tariffmap backtest` prints the figures of the second one. It needs the files from `uv run tariffmap fetch`.

The first three run on every push.

What the trade war did to the US, in %:

| | Real income here | Real wages here | Published |
|---|---|---|---|
| 2018-19 tariffs, [Caliendo and Parro](https://www.nber.org/papers/w30335) | −0.04 | −0.17 | income −0.14, wages −0.16 |
| 2018 tariffs, [Fajgelbaum and others](https://www.nber.org/papers/w25638) | 0.00 | −0.10 | income −0.04, not distinguishable from zero |
| The same without retaliation | +0.03 | −0.06 | income about +0.003 |

Both studies are matched on average tariffs only, spread evenly over all goods.

The trade-war scenario next to what happened, as the change in each seller's share of manufactured imports from 2017 to 2019, in percentage points (TradeProd):

| | Long run | Short run | Real |
|---|---|---|---|
| China, in US imports | −10.7 | −3.9 | −3.8 |
| US, in China's imports | −6.2 | −2.0 | −3.0 |
| Mexico, in US imports | +1.7 | +0.7 | +1.6 |
| Vietnam, in US imports | +0.4 | +0.1 | +0.6 |
| Canada, in US imports | +1.1 | +0.5 | −0.1 |
| Japan, in US imports | +1.2 | +0.5 | −0.4 |

The long run spreads the September 2019 rates evenly over all goods. The short run uses the rates in force during 2019, by industry. Neither the reaction nor the tariffs were chosen to fit this table.

Both have all 30 of the largest other sellers to the US gaining share. In reality 22 gained. For all goods, US Census figures also show China losing about 3.5 points, from [21.6%](https://www.census.gov/foreign-trade/statistics/highlights/top/top1712yr.html) to [18.1%](https://www.census.gov/foreign-trade/statistics/highlights/top/top1912yr.html).

## What failed, and what is missing

- **It cannot tell who gains from a trade war.** It hands China's lost sales to the other countries almost in proportion to their size. The switch to the short run fixed the size of the shifts between the US and China, but not this.
- **Tariffs by industry did not help everywhere.** With them, the model ranks the industries where China lost most of the US market less well than with one rate for all goods (correlation 0.63 against 0.85).
- **The short run flatters whoever sets the tariff.** The US gains 0.06% in it, because sellers who keep their buyers absorb part of the duty. Studies of 2018-19 found that American buyers paid almost all of it. Trust the short run for trade more than for income.
- **It may be too kind to whoever sets the tariff.** Real wages match the closest study, but the loss of US real income is smaller than in both. Part of the reason may be that tariffs are spread evenly here, while the real ones were steep on a few goods, which does more damage.
- **The first version left out parts and materials**, and its README blamed that for the gap. Adding them made most effects two to three times larger, but did not close it.
- **Fixed trade deficits have side effects.** A country with a large deficit gains when its prices fall, whatever the policy. The site shows this part separately as "Trade balance", because for places like Hong Kong it is large. With huge tariffs it takes over the result, so read those as extremes, not estimates.
- The first solver nudged wages up and down until markets cleared, and had not finished after 5,000 rounds. Newton's method replaced it, and Broyden's replaced that when prices came to depend on each other.
- The source fills absent reports with zeros. Iraq and Venezuela seemed to import nothing until a check caught it.
- The starting tariffs are simple averages over products, not weighted by trade.
- Trade in services, unprocessed farm goods, exchange rates, unemployment and the path from the short run to the long run are not in the model.
