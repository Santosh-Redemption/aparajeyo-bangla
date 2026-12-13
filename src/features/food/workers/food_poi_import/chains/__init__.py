"""The BD chain adapters (v0.6 B-6), chosen by the feasibility check recorded on 2026-12-14.

Each module reads one chain's own website and shares nothing with the others. An adapter never
names a Google map host: `scripts/compliance-grep.sh` refuses it (ADR-F07).
"""

from food_poi_import.chain_scraper import ChainAdapter
from food_poi_import.chains.kacchi_bhai import KacchiBhai
from food_poi_import.chains.mr_baker import MrBaker
from food_poi_import.chains.north_end import NorthEnd
from food_poi_import.chains.sultans_dine import SultansDine
from food_poi_import.chains.tasty_treat import TastyTreat

ADAPTERS: tuple[ChainAdapter, ...] = (
    KacchiBhai(),
    SultansDine(),
    MrBaker(),
    TastyTreat(),
    NorthEnd(),
)
