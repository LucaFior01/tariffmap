"""The trade model, solved in changes from 2017 ("exact hat algebra").

A Caliendo-Parro world: Eaton-Kortum trade in nine industries, plus one sector
that is not traded, all buying parts, materials and services from each other.
Every country buys each good from whoever is cheapest once trade costs and
tariffs are added. A tariff on steel therefore also makes cars dearer to build,
at home and wherever those cars go next. Workers move between industries but
not between countries, tariff revenue goes back to households, and each
country's trade deficit keeps its size. World income from work is the unit of
account, so it stays the same in every scenario.

The wages are the unknowns. Given wages, prices follow (each cost depends on
the prices of what goes into it), then sales (each purchase sets off purchases
further back). What is left is how far each country's sales are from paying its
wage bill, and Broyden's method corrects the wages until nothing is left: like
Newton's, but the slope is measured once, in 2017, and updated along the way.

Names: i exporter, j importer, s industry, k what is bought. The sector that is
not traded comes after the nine industries. A "hat" is new value / old value.
"""

from dataclasses import dataclass, field, replace

import numpy as np
from numpy.typing import NDArray

from tariffmap.economy import Array, Economy

TOLERANCE = 1e-11  # largest gap allowed, as a share of world income
INNER_TOLERANCE = 1e-14
MAX_ROUNDS = 100
MEASURE_AGAIN = 25  # after this many rounds without an answer, measure the slope afresh
MAX_INNER_ROUNDS = 2000
MAX_STEP = 0.3  # no wage moves by more than about 30% in one round
NUDGE = 1e-5  # the change in each log wage used to measure the slope


class NoEquilibrium(RuntimeError):
    pass


@dataclass(frozen=True)
class Baseline:
    """The world of 2017. All money is a share of world income from work."""

    spending: Array  # [s, i, j]: share of j's spending on industry s that goes to i, duty included
    inputs: Array  # [j, s, k]: share of the sales of j's industry s spent on k
    weights: Array  # [j, k]: share of households' spending that goes to k
    sales: Array  # [j, s]
    labour: Array  # [j]: income from work
    revenue: Array  # [j]: tariff revenue
    deficit: Array  # [j]: imports minus exports
    tariff: Array  # [s, i, j]
    theta: Array  # [s]
    unit: float  # million US dollars that make 1 here
    slope: Array = field(repr=False)  # [i, j]: how the gap of i moves with the log wage of j

    @property
    def income(self) -> Array:
        """What households spend: wages, tariff revenue and the trade deficit."""
        return self.labour + self.revenue + self.deficit

    @property
    def value_added(self) -> Array:
        """[j, s]: share of sales that pays for work."""
        return np.asarray(1.0 - self.inputs.sum(axis=2))


@dataclass(frozen=True)
class Outcome:
    """The new equilibrium. Everything is relative to 2017 unless it says otherwise."""

    real_income: Array  # [j]: change, 0.01 is +1%
    from_wages: Array  # [j]: the part of `real_income` due to what wages can buy
    from_revenue: Array  # [j]: the part due to what tariff revenue can buy
    from_deficit: Array  # [j]: the part due to what the trade deficit can buy
    wage: Array  # [j]: hat, relative to the world's average wage
    price: Array  # [j]: hat of the price of what households buy
    income: Array  # [j]: new household spending
    revenue: Array  # [j]: new tariff revenue
    sales: Array  # [j, s]: new sales
    output: Array  # [j, s]: hat of the amount produced
    flows: Array  # [s, i, j]: new trade before duty
    gap: float  # largest remaining gap
    rounds: int


def baseline(economy: Economy) -> Baseline:
    trade, inputs = economy.trade, economy.inputs
    spending = trade * (1.0 + economy.tariff)
    revenue = spending.sum(axis=(0, 1)) - trade.sum(axis=(0, 1))
    labour = economy.gdp - revenue
    traded_sales = trade.sum(axis=2).T
    value_added = 1.0 - inputs.sum(axis=2)
    # The sector that is not traded earns whatever GDP the industries do not.
    rest = labour - (value_added[:, :-1] * traded_sales).sum(axis=1)
    _require(economy, rest > 0, "Manufacturing is larger than the whole economy")
    local = rest / value_added[:, -1]
    sales = np.column_stack([traded_sales, local])
    bought = np.column_stack([spending.sum(axis=1).T, local])
    # Households buy what firms do not.
    final = bought - np.einsum("jsk,js->jk", inputs, sales)
    _require(economy, (final > 0).all(axis=1), "Firms buy more than there is")
    unit = float(labour.sum())
    exports = trade.sum(axis=(0, 2))
    imports = trade.sum(axis=(0, 1))
    base = Baseline(
        spending=spending / spending.sum(axis=1, keepdims=True),
        inputs=inputs,
        weights=final / final.sum(axis=1, keepdims=True),
        sales=sales / unit,
        labour=labour / unit,
        revenue=revenue / unit,
        deficit=(imports - exports) / unit,
        tariff=economy.tariff,
        theta=economy.theta,
        unit=unit,
        slope=np.empty((0, 0)),
    )
    return replace(base, slope=_measure_slope(_World(base, base.tariff), np.zeros(len(labour))))


def _require(economy: Economy, fine: NDArray[np.bool_], problem: str) -> None:
    if not fine.all():
        raise ValueError(f"{problem} in: {[economy.codes[k] for k in np.flatnonzero(~fine)]}")


class _World:
    """Prices, sales and gaps under one set of tariffs, for any wages asked for.

    Each search starts from the last answer, so nearby wages are quick.
    """

    def __init__(self, base: Baseline, tariff: Array) -> None:
        self.base = base
        self.tariff = tariff
        self.value_added = base.value_added
        # How much a tariff change alone moves each supplier's competitiveness.
        change = (1.0 + tariff) / (1.0 + base.tariff)
        self.push = base.spending * change ** -base.theta[:, None, None]
        self.log_price = np.zeros_like(base.sales)
        self.sales = base.sales

    def gaps(self, log_wage: Array) -> Array:
        """What each country's sales pay for work, minus its wage bill."""
        self._find_prices(log_wage)
        self.labour = np.exp(log_wage) * self.base.labour
        self._find_sales()
        return np.asarray((self.value_added * self.sales).sum(axis=1) - self.labour)

    def _find_prices(self, log_wage: Array) -> None:
        theta = self.base.theta
        for _ in range(MAX_INNER_ROUNDS):
            log_cost = self.value_added * log_wage[:, None] + np.einsum(
                "jsk,jk->js", self.base.inputs, self.log_price
            )
            appeal = np.exp(-theta * log_cost[:, :-1]).T  # [s, i]
            total = np.einsum("sij,si->js", self.push, appeal)
            new = np.column_stack([-np.log(total) / theta, log_cost[:, -1]])
            moved = np.abs(new - self.log_price).max()
            self.log_price = new
            if moved < INNER_TOLERANCE:
                break
        else:
            raise NoEquilibrium("Prices did not settle")
        self.log_cost = log_cost
        self.shares = self.push * appeal[:, :, None] / total.T[:, None, :]

    def _find_sales(self) -> None:
        base = self.base
        paid = self.shares / (1.0 + self.tariff)  # share of spending that reaches the exporter
        duty = 1.0 - paid.sum(axis=1).T  # [j, s]: share that is tariff revenue
        kept = 1.0 - (base.weights[:, :-1] * duty).sum(axis=1)
        for _ in range(MAX_INNER_ROUNDS):
            by_firms = np.einsum("jsk,js->jk", base.inputs, self.sales)
            # Households spend the revenue, including the revenue on their own purchases.
            income = (self.labour + base.deficit + (by_firms[:, :-1] * duty).sum(axis=1)) / kept
            bought = by_firms + base.weights * income[:, None]
            new = np.column_stack([np.einsum("sij,js->is", paid, bought[:, :-1]), bought[:, -1]])
            moved = np.abs(new - self.sales).max()
            self.sales = new
            if moved < INNER_TOLERANCE:
                break
        else:
            raise NoEquilibrium("Sales did not settle")
        self.income = income
        self.flows = paid * bought[:, :-1].T[:, None, :]


def _measure_slope(world: _World, log_wage: Array) -> Array:
    """Nudge each wage in turn, and see how every gap moves."""
    n = len(log_wage)
    start = world.gaps(log_wage)
    slope = np.empty((n, n))
    for k in range(n):
        slope[:, k] = (world.gaps(log_wage + np.eye(n)[k] * NUDGE) - start) / NUDGE
    return slope


def _invert(slope: Array, labour: Array) -> Array:
    """The inverse of the slope, with one equation swapped.

    The gaps always sum to zero, so one equation is spare. The last one keeps
    world income from work, the unit of account, at 1 instead.
    """
    swapped = slope.copy()
    swapped[-1] = labour
    return np.asarray(np.linalg.inv(swapped))


def solve(base: Baseline, tariff: Array) -> Outcome:
    world = _World(base, tariff)
    inverse = _invert(base.slope, base.labour)

    def residual(log_wage: Array) -> Array:
        gaps = world.gaps(log_wage)
        gaps[-1] = world.labour.sum() - 1.0
        return gaps

    log_wage = np.zeros(len(base.labour))
    gaps = residual(log_wage)
    rounds = 1
    while float(np.abs(gaps).max()) > TOLERANCE:
        if rounds == MAX_ROUNDS:
            raise NoEquilibrium(f"Wages did not settle in {rounds} rounds")
        if rounds % MEASURE_AGAIN == 0:
            inverse = _invert(_measure_slope(world, log_wage), world.labour)
        rounds += 1
        step = -inverse @ gaps
        step *= min(1.0, MAX_STEP / float(np.abs(step).max()))
        log_wage = log_wage + step
        new = residual(log_wage)
        # Broyden's update: the smallest change to the slope that explains what just happened.
        seen = inverse @ (new - gaps)
        inverse += np.outer(step - seen, step @ inverse) / (step @ seen)
        gaps = new

    price = np.exp((base.weights * world.log_price).sum(axis=1))
    labour, income = world.labour, world.income
    revenue = income - labour - base.deficit
    old = base.income
    return Outcome(
        real_income=income / old / price - 1.0,
        from_wages=(labour / price - base.labour) / old,
        from_revenue=(revenue / price - base.revenue) / old,
        from_deficit=(base.deficit / price - base.deficit) / old,
        wage=np.exp(log_wage),
        price=price,
        income=income,
        revenue=revenue,
        sales=world.sales,
        output=world.sales / base.sales / np.exp(world.log_cost),
        flows=world.flows,
        gap=float(np.abs(gaps).max()),
        rounds=rounds,
    )
