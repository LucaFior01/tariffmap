// The text of the "About the model" dialog.

import type { Economy, EconomyMeta } from "./economy";
import { formatNumber, formatPercent, industryName } from "./i18n";
import type { Language } from "./state";

const REPO = "https://github.com/LucaFior01/tariffmap";
const LINKS = {
  tradeprod: "https://www.cepii.fr/CEPII/en/bdd_modele/bdd_modele_item.asp?id=5",
  elasticities: "https://www.cepii.fr/PDF_PUB/wp/2019/wp2019-17.pdf",
  bown: "https://www.piie.com/research/piie-charts/2019/us-china-trade-war-tariffs-date-chart",
  fajgelbaum: "https://www.nber.org/papers/w25638",
  boehm: "https://www.nber.org/papers/w27064",
  fed: "https://www.federalreserve.gov/econres/notes/feds-notes/long-run-effects-on-chinese-gdp-from-us-china-tariff-hikes-20190715.htm",
  caliendo: "https://www.nber.org/papers/w30335",
  icio: "https://www.oecd.org/en/data/datasets/inter-country-input-output-tables.html",
};

const link = (href: string, text: string): string => `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;

export function aboutHtml(lang: Language, economy: Economy, meta: EconomyMeta, name: (code: string) => string): string {
  const { checks } = meta;
  const pct = (value: number): string => formatPercent(lang, value, 0).replace("+", "");
  const folded = checks.folded_into_rest_of_world.map(name).join(", ");
  const filled = checks.tariff_filled_importers.map(name).join(", ");
  const estimated = checks.home_sales_all_estimated.filter((code) => code !== "ROW").length;
  const elasticities = meta.industries
    .map(({ key, theta, theta_short: short }) => `<div><dt>${industryName(lang, key)}</dt><dd>${formatNumber(lang, theta, 1)} (${formatNumber(lang, short, 1)})</dd></div>`)
    .join("");
  const borrowed = checks.inputs_borrowed.length;
  const countries = economy.codes.length - 1;

  if (lang === "it") {
    return `
<h3>Che cosa mostra</h3>
<p>La variazione del <strong>reddito reale</strong>: quanto può comprare il reddito di un paese dopo che salari, prezzi e commercio si sono assestati sui nuovi dazi. Non è una previsione.</p>
<h3>Il modello</h3>
<p>Ogni paese compra ciascun bene da chi costa meno, contando trasporto e dazi (modello di Eaton e Kortum, con le estensioni di Caliendo e Parro). Ci sono nove industrie manifatturiere e un settore per tutto ciò che non si scambia. Le industrie comprano materiali e componenti l'una dall'altra, anche all'estero: un dazio sull'acciaio rende più care anche le auto. I lavoratori cambiano industria ma non paese. Le entrate dei dazi tornano alle famiglie. I saldi commerciali restano della stessa dimensione. Il calcolo gira nel tuo browser.</p>
<h3>Lungo e breve periodo</h3>
<p>Il <strong>lungo periodo</strong> è il mondo quando tutti si sono adattati. Il <strong>breve periodo</strong> è circa un anno dopo. Cambiare fornitore richiede tempo: secondo ${link(LINKS.boehm, "Boehm, Levchenko e Pandalai-Nayar")} dopo un anno il commercio reagisce per circa il 36% di quanto reagisce dopo dieci, quindi riduciamo così ogni industria. Per la guerra dei dazi il breve periodo usa anche i dazi in vigore nel 2019, industria per industria, da ${link(LINKS.fed, "Ferraro e Van Leemput, Federal Reserve")}.</p>
<p>Nel breve periodo il reddito di chi mette i dazi appare migliore di quanto sia probabile: gli Stati Uniti guadagnano lo 0,06%. Nel modello, chi non può perdere subito i clienti assorbe parte del dazio. Nella realtà ${link(LINKS.fajgelbaum, "gli acquirenti americani hanno pagato quasi tutto")}. Fidati del breve periodo per il commercio più che per il reddito.</p>
<h3>Le tre parti del risultato</h3>
<ul>
<li><strong>Quanto comprano i salari:</strong> salari e prezzi insieme.</li>
<li><strong>Entrate dai dazi:</strong> quanto lo Stato incassa e restituisce.</li>
<li><strong>Saldo commerciale:</strong> un paese che importa più di quanto esporta riceve denaro dall'estero, e quel denaro vale di più se i suoi prezzi scendono. È un effetto dell'ipotesi sui saldi fissi, non della politica, e con dazi enormi diventa la parte più grande.</li>
</ul>
<h3>Limiti</h3>
<ul>
<li>Restano fuori il commercio di servizi, prodotti agricoli grezzi, cambi, disoccupazione e il percorso dal breve al lungo periodo.</li>
<li>Un dazio su pochi prodotti è spalmato su tutta l'industria. I dazi di partenza sono medie semplici, non pesate per il commercio.</li>
<li><strong>Confronto con studi pubblicati, per gli Stati Uniti.</strong> Per i dazi fino al 2019, ${link(LINKS.caliendo, "Caliendo e Parro")}, con un modello simile, trovano salari reali a −0,16% e reddito reale a −0,14%. Qui i salari reali scendono dello 0,17%, ma il reddito solo dello 0,04%. Per i dazi del 2018, ${link(LINKS.fajgelbaum, "Fajgelbaum e altri")} trovano una perdita di reddito dello 0,04%, che non distinguono con certezza da zero. Qui è zero. Quindi il modello coglie il danno ai salari, ma può essere troppo ottimista sul reddito di chi mette i dazi.</li>
</ul>
<h3>Confronto con la realtà</h3>
<p>Ecco lo scenario della guerra dei dazi accanto al commercio reale di manufatti: quanto cambia la quota di ogni venditore nelle importazioni tra il 2017 e il 2019, in punti percentuali.</p>
<table>
<thead><tr><td></td><th scope="col">Lungo periodo</th><th scope="col">Breve periodo</th><th scope="col">Reale</th></tr></thead>
<tbody>
<tr><th scope="row">Cina, import USA</th><td>−10,7</td><td>−3,9</td><td>−3,8</td></tr>
<tr><th scope="row">Stati Uniti, import della Cina</th><td>−6,2</td><td>−2,0</td><td>−3,0</td></tr>
<tr><th scope="row">Messico, import USA</th><td>+1,7</td><td>+0,7</td><td>+1,6</td></tr>
<tr><th scope="row">Vietnam, import USA</th><td>+0,4</td><td>+0,1</td><td>+0,6</td></tr>
<tr><th scope="row">Canada, import USA</th><td>+1,1</td><td>+0,5</td><td>−0,1</td></tr>
<tr><th scope="row">Giappone, import USA</th><td>+1,2</td><td>+0,5</td><td>−0,4</td></tr>
</tbody>
</table>
<p>Nel breve periodo gli spostamenti tra Cina e Stati Uniti si avvicinano molto alla realtà. Le reazioni degli acquirenti vengono da uno studio pubblicato e non sono state scelte per far tornare questi numeri. Nel lungo periodo, che non è ancora arrivato nel 2019, sono da due a tre volte più grandi. In entrambi i casi il modello individua male chi ci guadagna: secondo lui tutti i 30 maggiori altri venditori agli Stati Uniti guadagnano quota, ma 8 non l'hanno fatto. In quegli anni sono cambiate anche altre cose, e questo confronto riguarda il commercio, non il reddito.</p>
<h3>I dati</h3>
<ul>
<li>Commercio, vendite interne e dazi: ${link(LINKS.tradeprod, "CEPII TradeProd")}, edizione di giugno 2026, licenza Etalab 2.0. PIL: Banca mondiale.</li>
<li>Si parte dal <strong>2017</strong>, prima della guerra dei dazi: ${countries} paesi più il resto del mondo.</li>
<li>In ${estimated} paesi le vendite interne sono stimate in tutte le industrie. Pesano poco (${pct(checks.home_sales_estimated_share)} di tutte le vendite interne), ma i loro risultati sono approssimativi.</li>
<li>Chi compra da chi: ${link(LINKS.icio, "tavole input-output dell'OCSE")}, edizione 2023, anno 2017. Per ${borrowed} paesi che non copre, quasi tutti piccoli, usiamo la sua media per il resto del mondo.</li>
<li>Mancava il dazio per il ${pct(checks.tariff_filled_share_of_trade)} del commercio: usiamo medie. In gran parte riguarda ${filled}.</li>
<li>Contati nel resto del mondo perché i dati mancano o non hanno senso: ${folded}.</li>
<li>Dazi della guerra commerciale: ${link(LINKS.bown, "Chad Bown, Peterson Institute")}.</li>
</ul>
<h3>Quanto reagisce il commercio</h3>
<p>Un numero più alto vuol dire che gli acquirenti cambiano fornitore più facilmente. Tra parentesi, nel breve periodo. Da ${link(LINKS.elasticities, "Fontagné, Guimbard e Orefice")}.</p>
<dl class="card-rows">${elasticities}</dl>
<p>${link(REPO, "Codice, dati e verifiche")}</p>`;
  }
  return `
<h3>What it shows</h3>
<p>The change in <strong>real income</strong>: how much a country's income can buy once wages, prices and trade have settled on the new tariffs. It is not a forecast.</p>
<h3>The model</h3>
<p>Each country buys each good from whoever is cheapest, counting transport and tariffs (the Eaton-Kortum model, extended by Caliendo and Parro). There are nine manufacturing industries, and one sector for everything that isn't traded. Industries buy parts and materials from each other, also across borders, so a tariff on steel makes cars dearer too. Workers change industry but not country. Tariff revenue goes back to households. Trade balances keep their size. The calculation runs in your browser.</p>
<h3>Long run and short run</h3>
<p>The <strong>long run</strong> is the world once everyone has adjusted. The <strong>short run</strong> is about a year in. Switching supplier takes time: ${link(LINKS.boehm, "Boehm, Levchenko and Pandalai-Nayar")} find that after one year trade reacts about 36% as much as after ten, so every industry is scaled down by that. For the trade war, the short run also uses the tariffs in force during 2019, industry by industry, from ${link(LINKS.fed, "Ferraro and Van Leemput, Federal Reserve")}.</p>
<p>In the short run, the income of whoever sets the tariff looks better than it probably is: the US gains 0.06%. In the model, sellers who can't quickly lose their buyers absorb part of the duty. In reality ${link(LINKS.fajgelbaum, "American buyers paid almost all of it")}. Trust the short run for trade more than for income.</p>
<h3>The three parts of a result</h3>
<ul>
<li><strong>What wages buy:</strong> wages and prices together.</li>
<li><strong>Tariff revenue:</strong> what the government collects and gives back.</li>
<li><strong>Trade balance:</strong> a country that imports more than it exports receives money from abroad, and that money buys more when its prices fall. This comes from the assumption that balances are fixed, not from the policy, and for huge tariffs it becomes the largest part.</li>
</ul>
<h3>Limits</h3>
<ul>
<li>Left out: trade in services, unprocessed farm goods, exchange rates, unemployment, and the path from the short run to the long run.</li>
<li>A tariff on a few products is spread over the whole industry. The starting tariffs are simple averages, not weighted by trade.</li>
<li><strong>Next to published studies, for the US.</strong> For the tariffs up to 2019, ${link(LINKS.caliendo, "Caliendo and Parro")}, with a similar model, find real wages down 0.16% and real income down 0.14%. Here real wages fall 0.17%, but income only 0.04%. For the 2018 tariffs, ${link(LINKS.fajgelbaum, "Fajgelbaum and others")} find an income loss of 0.04%, which they cannot tell apart from zero with confidence. Here it is zero. So the model captures the harm to wages, but may be too kind to the income of whoever sets the tariff.</li>
</ul>
<h3>Next to what happened</h3>
<p>Here is the trade-war scenario next to real trade in manufactured goods, as the change in each seller's share of imports from 2017 to 2019, in percentage points.</p>
<table>
<thead><tr><td></td><th scope="col">Long run</th><th scope="col">Short run</th><th scope="col">Real</th></tr></thead>
<tbody>
<tr><th scope="row">China, in US imports</th><td>−10.7</td><td>−3.9</td><td>−3.8</td></tr>
<tr><th scope="row">US, in China's imports</th><td>−6.2</td><td>−2.0</td><td>−3.0</td></tr>
<tr><th scope="row">Mexico, in US imports</th><td>+1.7</td><td>+0.7</td><td>+1.6</td></tr>
<tr><th scope="row">Vietnam, in US imports</th><td>+0.4</td><td>+0.1</td><td>+0.6</td></tr>
<tr><th scope="row">Canada, in US imports</th><td>+1.1</td><td>+0.5</td><td>−0.1</td></tr>
<tr><th scope="row">Japan, in US imports</th><td>+1.2</td><td>+0.5</td><td>−0.4</td></tr>
</tbody>
</table>
<p>In the short run, the shifts between China and the US come much closer to what happened. How strongly buyers react comes from a published study, and was not chosen to fit these numbers. In the long run, which 2019 had not reached, they are two to three times larger. Either way the model is poor at picking who gains: it has all 30 of the largest other sellers to the US gaining share, and 8 did not. Other things changed in those years too, and this checks trade, not income.</p>
<h3>The data</h3>
<ul>
<li>Trade, sales at home and tariffs: ${link(LINKS.tradeprod, "CEPII TradeProd")}, June 2026 edition, Etalab 2.0 licence. GDP: World Bank.</li>
<li>The starting point is <strong>2017</strong>, before the trade war: ${countries} countries plus the rest of the world.</li>
<li>In ${estimated} countries, sales at home are estimated in every industry. They are small (${pct(checks.home_sales_estimated_share)} of all home sales), but their results are rough.</li>
<li>Who buys from whom: ${link(LINKS.icio, "OECD input-output tables")}, 2023 edition, year 2017. For ${borrowed} countries it doesn't cover, most of them small, its average for the rest of the world is used.</li>
<li>The tariff was missing for ${pct(checks.tariff_filled_share_of_trade)} of trade, and averages are used instead. Most of it concerns ${filled}.</li>
<li>Counted in the rest of the world, because their data is missing or makes no sense: ${folded}.</li>
<li>Trade-war tariffs: ${link(LINKS.bown, "Chad Bown, Peterson Institute")}.</li>
</ul>
<h3>How strongly trade reacts</h3>
<p>A higher number means buyers switch supplier more easily. The short run is in brackets. From ${link(LINKS.elasticities, "Fontagné, Guimbard and Orefice")}.</p>
<dl class="card-rows">${elasticities}</dl>
<p>${link(REPO, "Code, data and checks")}</p>`;
}
