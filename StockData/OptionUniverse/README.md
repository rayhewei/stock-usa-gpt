# US option underlying universe

## December 31, 2026 close

The refreshed [option directory](universe.csv) contains 5,908 listed underlyings, including 3,767 non-ETF securities and 2,141 ETFs by Nasdaq classification. The full 5,930-name roster includes seven new symbols (AMBX, BRVE, CAGE, CTRN, QC, SMDS and SPTX). The [22 retained symbols](retained.txt) with no current option listing remain available for subsequent refreshes. Price and volume checks use the latest completed US stock session and require a close strictly above $3 and volume strictly above 100,000 shares.

* All 5,908 active names matched the [OCC equity directory](https://marketdata.theocc.com/daily-delo-download?reportDate=20261231&format=txt) and the [Nasdaq US listing directory](https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqtraded.txt). The latter excluded test issues. The [Cboe directory](https://www.cboe.com/us/options/symboldir/equity_index_options/?download=csv) confirmed 5,232 and [Nasdaq series](https://www.nasdaqtrader.com/dynamic/SymDir/options.txt) confirmed 4,178 with non-pending options expiring after this session. A match in one option directory suffices for a listed security.
* The 29 names with `matchingOCCRoot=N` may have adjusted contracts or different root symbols. Qualification does not guarantee liquidity, availability of standard contracts or any particular expiration.
* [Snapshot metadata](snapshots/20261231/active.json) gives the source URLs and checksums. The dated folder preserves the raw files, the pre-update roster, the previous directory and the resulting lists. The preceding day's OCC file there is for reference only.

From the project root, run `node StockData/OptionUniverse/refresh.cjs` after all four directories are available. The command caches sources by session, checks dates and coverage, appends newly verified names once and replaces the active list. An unconfirmed refresh leaves the previous screen available. `node StockData/OptionUniverse/refresh.cjs --snapshot=20261231` uses that saved snapshot offline and refuses to roll back a newer active date.

## Original expansion on December 22, 2026

StockTicker.txt keeps the 562 original symbols in their original order. The expansion adds 5,361 listed underlyings. The 5,909 directory matches comprise 3,769 non-ETF securities and 2,140 ETFs by Nasdaq classification. US listing is the criterion, regardless of the issuer's domicile. Options on indexes, test instruments and unlisted securities are excluded from additions.

The OCC daily directory for December 21 was the latest available at collection. Its EU records supply the equity underlying symbols, with share classes mapped to exchange notation. We checked the December 22 Cboe and Nasdaq options directories and matched the combined list to Nasdaq's December 22 US exchange listings. A directory match does not guarantee a standard contract, either requested expiration, liquidity or a usable quote. The matchingOCCRoot field flags whether any OCC equity option root exactly matched its underlying before class normalization. Twenty-eight underlying symbols had no such match.

- [OCC directory](https://marketdata.theocc.com/daily-delo-download?reportDate=20261221&format=txt) is stored as 20261221.txt.
- [Cboe directory](https://www.cboe.com/us/options/symboldir/equity_index_options/?download=csv) is stored as cboe.
- [Nasdaq option series](https://www.nasdaqtrader.com/dynamic/SymDir/options.txt) is stored as options.
- [US exchange listings](https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqtraded.txt) is stored as nasdaq.
- universe.csv records the cross-checks. retained.txt lists the 14 prior names without a current listed match. unmatched-occ.txt records 54 unmatched OCC symbols, including previously listed names.
- StockTicker.before-20261222.txt is the original list. expand.cjs reproduces the append operation using these snapshots. It does not refresh the market directories.
- The V1 price reader and updater use _CON.csv and _PRN.csv to avoid reserved Windows filenames.
