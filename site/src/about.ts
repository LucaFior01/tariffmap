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
};

const link = (href: string, text: string): string => `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;

export function aboutHtml(lang: Language, economy: Economy, meta: EconomyMeta, name: (code: string) => string): string {
  const { checks } = meta;
  const pct = (value: number): string => formatPercent(lang, value, 0).replace("+", "");
  const folded = checks.folded_into_rest_of_world.map(name).join(", ");
  const filled = checks.tariff_filled_importers.map(name).join(", ");
  const estimated = checks.home_sales_all_estimated.filter((code) => code !== "ROW").length;
  const elasticities = meta.industries
    .map(({ key, theta }) => `<div><dt>${industryName(lang, key)}</dt><dd>${formatNumber(lang, theta, 1)}</dd></div>`)
    .join("");
  const share = pct(meta.value_added_share);
  const countries = economy.codes.length - 1;

  if (lang === "it") {
    return `
<h3>Che cosa mostra</h3>
<p>La variazione del <strong>reddito reale</strong>: quanto può comprare il reddito di un paese dopo che salari, prezzi e commercio si sono assestati sui nuovi dazi. Dice dove si ferma l'economia, non che cosa succede il mese prossimo. Non è una previsione.</p>
<h3>Il modello</h3>
<p>Ogni paese compra ciascun bene da chi costa meno, contando trasporto e dazi (modello di Eaton e Kortum). Ci sono nove industrie manifatturiere e un settore per tutto ciò che non si scambia. I lavoratori cambiano industria ma non paese. Le entrate dei dazi tornano alle famiglie. I saldi commerciali restano della stessa dimensione. Il calcolo gira nel tuo browser.</p>
<h3>Le tre parti del risultato</h3>
<ul>
<li><strong>Quanto comprano i salari:</strong> salari e prezzi insieme.</li>
<li><strong>Entrate dai dazi:</strong> quanto lo Stato incassa e restituisce.</li>
<li><strong>Saldo commerciale:</strong> un paese che importa più di quanto esporta riceve denaro dall'estero, e quel denaro vale di più se i suoi prezzi scendono. È un effetto dell'ipotesi sui saldi fissi, non della politica.</li>
</ul>
<h3>Limiti</h3>
<ul>
<li><strong>Mancano gli scambi di componenti e materiali tra industrie.</strong> Di solito aumentano gli effetti, quindi questi numeri tendono a essere troppo piccoli. Per non contare due volte i materiali, solo il ${share} di ogni vendita è reddito.</li>
<li>Restano fuori servizi, prodotti agricoli grezzi, cambi, disoccupazione e il tempo che serve per adattarsi.</li>
<li>Un dazio su pochi prodotti è spalmato su tutta l'industria. I dazi di partenza sono medie semplici, non pesate per il commercio.</li>
<li><strong>Confronto con uno studio pubblicato.</strong> Per i dazi del 2018, ${link(LINKS.fajgelbaum, "Fajgelbaum e altri")} trovano per gli Stati Uniti una perdita dello 0,04% del PIL. Questo modello dà circa zero: non riproduce la perdita, in parte perché distribuisce i dazi su tutti i beni.</li>
</ul>
<h3>I dati</h3>
<ul>
<li>Commercio, vendite interne e dazi: ${link(LINKS.tradeprod, "CEPII TradeProd")}, edizione di giugno 2026, licenza Etalab 2.0. PIL: Banca mondiale.</li>
<li>Si parte dal <strong>2017</strong>, prima della guerra dei dazi: ${countries} paesi più il resto del mondo.</li>
<li>In ${estimated} paesi le vendite interne sono stimate in tutte le industrie. Pesano poco (${pct(checks.home_sales_estimated_share)} di tutte le vendite interne), ma i loro risultati sono approssimativi.</li>
<li>Mancava il dazio per il ${pct(checks.tariff_filled_share_of_trade)} del commercio: usiamo medie. In gran parte riguarda ${filled}.</li>
<li>Contati nel resto del mondo perché i dati mancano o non hanno senso: ${folded}.</li>
<li>Dazi della guerra commerciale: ${link(LINKS.bown, "Chad Bown, Peterson Institute")}.</li>
</ul>
<h3>Quanto reagisce il commercio</h3>
<p>Un numero più alto vuol dire che gli acquirenti cambiano fornitore più facilmente. Da ${link(LINKS.elasticities, "Fontagné, Guimbard e Orefice")}.</p>
<dl class="card-rows">${elasticities}</dl>
<p>${link(REPO, "Codice, dati e verifiche")}</p>`;
  }
  return `
<h3>What it shows</h3>
<p>The change in <strong>real income</strong>: how much a country's income can buy once wages, prices and trade have settled on the new tariffs. It says where the economy comes to rest, not what happens next month. It is not a forecast.</p>
<h3>The model</h3>
<p>Each country buys each good from whoever is cheapest, counting transport and tariffs (the Eaton-Kortum model). There are nine manufacturing industries, and one sector for everything that isn't traded. Workers change industry but not country. Tariff revenue goes back to households. Trade balances keep their size. The calculation runs in your browser.</p>
<h3>The three parts of a result</h3>
<ul>
<li><strong>What wages buy:</strong> wages and prices together.</li>
<li><strong>Tariff revenue:</strong> what the government collects and gives back.</li>
<li><strong>Trade balance:</strong> a country that imports more than it exports receives money from abroad, and that money buys more when its prices fall. This comes from the assumption that balances are fixed, not from the policy.</li>
</ul>
<h3>Limits</h3>
<ul>
<li><strong>Parts and materials moving between industries are left out.</strong> They usually make the effects larger, so these numbers tend to be too small. To avoid counting materials twice, only ${share} of each sale counts as income.</li>
<li>Also left out: services, unprocessed farm goods, exchange rates, unemployment, and the time it takes to adjust.</li>
<li>A tariff on a few products is spread over the whole industry. The starting tariffs are simple averages, not weighted by trade.</li>
<li><strong>Next to a published study.</strong> For the 2018 tariffs, ${link(LINKS.fajgelbaum, "Fajgelbaum and others")} find that the US lost 0.04% of GDP. This model gives about zero: it does not reproduce the loss, partly because it spreads the tariffs over all goods.</li>
</ul>
<h3>The data</h3>
<ul>
<li>Trade, sales at home and tariffs: ${link(LINKS.tradeprod, "CEPII TradeProd")}, June 2026 edition, Etalab 2.0 licence. GDP: World Bank.</li>
<li>The starting point is <strong>2017</strong>, before the trade war: ${countries} countries plus the rest of the world.</li>
<li>In ${estimated} countries, sales at home are estimated in every industry. They are small (${pct(checks.home_sales_estimated_share)} of all home sales), but their results are rough.</li>
<li>The tariff was missing for ${pct(checks.tariff_filled_share_of_trade)} of trade, and averages are used instead. Most of it concerns ${filled}.</li>
<li>Counted in the rest of the world, because their data is missing or makes no sense: ${folded}.</li>
<li>Trade-war tariffs: ${link(LINKS.bown, "Chad Bown, Peterson Institute")}.</li>
</ul>
<h3>How strongly trade reacts</h3>
<p>A higher number means buyers switch supplier more easily. From ${link(LINKS.elasticities, "Fontagné, Guimbard and Orefice")}.</p>
<dl class="card-rows">${elasticities}</dl>
<p>${link(REPO, "Code, data and checks")}</p>`;
}
