"""The trade model, solved in changes from 2017 ("exact hat algebra").

An Eaton-Kortum world with nine traded industries and one sector that is not
traded. Every country buys each good from whoever is cheapest once trade costs
and tariffs are added. Workers move between industries but not between
countries, tariff revenue goes back to households, and each country's trade
deficit keeps its size. World income from work is the unit of account, so it
stays the same in every scenario.

Only the wages are unknown: given wages, everything else follows. They are
found with Newton's method: see how far each country's sales are from its wage
bill, and use the exact slope of that gap to correct all wages at once.

Names: i exporter, j importer, s industry. A "hat" is new value / old value.
"""

from dataclasses import dataclass

import numpy as np

from tariffmap.economy import Array, Economy

TOLERANCE = 1e-11  # largest gap allowed, as a share of world income
MAX_ROUNDS = 60
MAX_STEP = 0.3  # no wage moves by more than about 30% in one round


@dataclass(frozen=True)
class Baseline:
    """The 2017 shares the model starts from. All money is a share of world income from work."""

    spending: Array  # [s, i, j]: share of j's spending on industry s that goes to i, duty included
    weights: Array  # [s, j]: share of j's spending that goes to industry s
    local_weight: Array  # [j]: share that goes to the sector that is not traded
    labour: Array  # [j]: income from work
    revenue: Array  # [j]: tariff revenue
    deficit: Array  # [j]: imports minus exports
    tariff: Array  # [s, i, j]
    theta: Array  # [s]
    unit: float  # million US dollars that make 1 here

    @property
    def income(self) -> Array:
        """What households spend: wages, tariff revenue and the trade deficit."""
        return self.labour + self.revenue + self.deficit


@dataclass(frozen=True)
class Outcome:
    """The new equilibrium. Everything is relative to 2017 unless it says otherwise."""

    real_income: Array  # [j]: change, 0.01 is +1%
    from_wages: Array  # [j]: the part of `real_income` due to what wages can buy
    from_revenue: Array  # [j]: the part due to what tariff revenue can buy
    from_deficit: Array  # [j]: the part due to what the trade deficit can buy
    wage: Array  # [j]: hat, relative to the world's average wage
    price: Array  # [j]: hat of the price of what households buy
    income: Array  # [j]: new spending
    revenue: Array  # [j]: new tariff revenue
    flows: Array  # [s, i, j]: new trade before duty
    gap: float  # largest remaining market gap
    rounds: int


def baseline(economy: Economy) -> Baseline:
    # Only part of each sale is income; the rest pays for materials, which
    # would otherwise be counted twice.
    trade = economy.trade * economy.value_added_share
    duty = trade * economy.tariff
    exports_and_home = trade.sum(axis=(0, 2))
    imports_and_home = trade.sum(axis=(0, 1))
    revenue = duty.sum(axis=(0, 1))
    labour = economy.gdp - revenue
    local = labour - exports_and_home
    if (local <= 0).any():
        bad = [economy.codes[k] for k in np.flatnonzero(local <= 0)]
        raise ValueError(f"Manufacturing is larger than the whole economy in: {bad}")
    by_industry = (trade + duty).sum(axis=1)
    income = by_industry.sum(axis=0) + local
    unit = float(labour.sum())
    return Baseline(
        spending=(trade + duty) / by_industry[:, None, :],
        weights=by_industry / income,
        local_weight=local / income,
        labour=labour / unit,
        revenue=revenue / unit,
        deficit=(imports_and_home - exports_and_home) / unit,
        tariff=economy.tariff,
        theta=economy.theta,
        unit=unit,
    )


def solve(base: Baseline, tariff: Array) -> Outcome:
    n = len(base.labour)
    theta = base.theta[:, None, None]
    # How much a tariff change alone moves each supplier's competitiveness.
    push = base.spending * ((1.0 + tariff) / (1.0 + base.tariff)) ** -theta
    log_wage = np.zeros(n)

    rounds = 0
    while True:
        rounds += 1
        wage = np.exp(log_wage)
        raw = push * wage[None, :, None] ** -theta
        total = raw.sum(axis=1)  # [s, j]: price index of industry s, to the power -theta
        shares = raw / total[:, None, :]
        # Share of j's spending that reaches exporter i before duty, by industry.
        paid = shares / (1.0 + tariff) * base.weights[:, None, :]
        reach = paid.sum(axis=0)  # [i, j]
        # Spending = wages + deficit + revenue, and revenue is itself a share of spending.
        kept = base.local_weight + reach.sum(axis=0)
        labour = wage * base.labour
        income = (labour + base.deficit) / kept
        sales = reach @ income + base.local_weight * income
        excess = sales - labour
        gap = float(np.abs(excess).max())
        if gap < TOLERANCE:
            break
        if rounds == MAX_ROUNDS:
            raise RuntimeError(f"No equilibrium found after {rounds} rounds, gap {gap:.1e}")
        slope = _slope(base, shares, paid, reach, kept, labour, income)
        # The gaps always sum to zero, so one equation is spare. Use it to keep
        # world income from work, the unit of account, at 1.
        slope[-1] = labour
        excess[-1] = labour.sum() - 1.0
        step = np.linalg.solve(slope, -excess)
        log_wage += step * min(1.0, MAX_STEP / float(np.abs(step).max()))

    price = np.exp(
        base.local_weight * log_wage
        - (base.weights * np.log(total) / base.theta[:, None]).sum(axis=0)
    )
    revenue = income - labour - base.deficit
    old = base.income
    return Outcome(
        real_income=income / old / price - 1.0,
        from_wages=(labour / price - base.labour) / old,
        from_revenue=(revenue / price - base.revenue) / old,
        from_deficit=(base.deficit / price - base.deficit) / old,
        wage=wage,
        price=price,
        income=income,
        revenue=revenue,
        flows=paid * income,
        gap=gap,
        rounds=rounds,
    )


def _slope(
    base: Baseline,
    shares: Array,
    paid: Array,
    reach: Array,
    kept: Array,
    labour: Array,
    income: Array,
) -> Array:
    """How each country's market gap [row] moves with the log of each wage [column]."""
    theta = base.theta[:, None, None]
    # A dearer k sells less itself...
    slope = -np.diag((theta * paid * income).sum(axis=(0, 2)))
    # ...and leaves room for its rivals i in every market j.
    for s in range(len(base.theta)):
        slope += base.theta[s] * (paid[s] * income) @ shares[s].T
    # `kept` moves too, because the mix of suppliers changes how much duty is paid.
    lost = -(theta * (paid - shares * paid.sum(axis=1, keepdims=True))).sum(axis=0)  # [k, j]
    spend = reach + np.diag(base.local_weight)  # [i, j]
    slope -= (spend * (income / kept)) @ lost.T
    # A higher wage in k is also more spending by k, and a higher wage bill in k.
    slope += spend * (labour / kept)
    slope -= np.diag(labour)
    return np.asarray(slope)
