"""The nine manufacturing industries: where they are in each source, and how
strongly their trade reacts to tariffs.

The tariff elasticities are from Fontagné, Guimbard and Orefice, "Product-Level
Trade Elasticities", CEPII working paper 2019-17, Table A3. TradeProd's
industries are wider than that table's, so each one takes the plain average of
the table's sectors it contains.

The paper measures how trade *before duty* reacts to a tariff. In the model the
elasticity theta governs spending *including duty*, which reacts by one less.
"""

from dataclasses import dataclass


@dataclass(frozen=True)
class Industry:
    key: str  # short name used in files and links
    source_label: str  # the label in TradeProd
    tariff_elasticities: tuple[float, ...]  # one per sector of Table A3 it contains, sign dropped
    icio: tuple[str, ...]  # the industries of the OECD's input-output tables it covers

    @property
    def theta(self) -> float:
        return sum(self.tariff_elasticities) / len(self.tariff_elasticities) - 1.0


INDUSTRIES: tuple[Industry, ...] = (
    Industry("food", "Food (15t16)", (4.17,), ("C10T12",)),
    Industry("textiles", "Textiles (17t19)", (4.71,), ("C13T15",)),
    Industry("wood", "Wood-Paper (20t22)", (8.80, 8.21), ("C16", "C17_18")),
    Industry("chemicals", "Chemicals (23t25)", (3.67, 10.56, 6.75), ("C19", "C20", "C21", "C22")),
    Industry("minerals", "Minerals (26)", (4.79,), ("C23",)),
    Industry("metals", "Metals (27t28)", (7.39, 4.22), ("C24", "C25")),
    Industry("machines", "Machines (29t33)", (5.01, 5.14, 4.11), ("C26", "C27", "C28")),
    Industry("vehicles", "Vehicles (34t35)", (8.92, 8.99), ("C29", "C30")),
    Industry("other", "Other (36)", (4.06,), ("C31T33",)),
)
