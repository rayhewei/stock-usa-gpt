# Data sources for the expanded universe

Shared CSVs in StockData contain US session date, open, high, low, close in USD and share volume. Use [universe.csv](universe.csv) for actual date ranges and exclusions. [Coverage](coverage.json) records refresh status. The updater refreshes the whole roster. Only symbols with a current close above $9 enter new research or monitoring. A status of `price` means the ticker closed at or below $9. Stale series no longer receive a historical-only analysis. The historical-only CSV is a legacy archive.

The expanded updater uses [Nasdaq historical prices](https://www.nasdaq.com/market-activity/stocks/anvs/historical), with [Stock Analysis](https://stockanalysis.com/stocks/anvs/history/) or [Sina](https://stock.finance.sina.com.cn/usstock/api/json_v2.php/US_MinKService.getDailyK?symbol=AMZN) as fallbacks. It keeps a contiguous valid series, trimming history after unresolved defects. A daily refresh can revise prior data. A same-day rerun reuses current files.

For histories limited by the Nasdaq ten-year window, node V1/backfill.cjs attempts an extension to January 2015 using Sina. It tests 15 overlap closes against the median price ratio within 0.5%, rescales earlier prices and inversely scales volume. It stops at a gap, invalid bar or absolute overnight log return above 0.27. See [backfill details](backfill.json). These checks do not guarantee every split, ticker reuse, distribution or corporate action is handled correctly. The original five histories were initially sourced from Eastmoney. The older note below documents only that initial import. The current updater supersedes its commands.

## Initial five-symbol archive

# 美股日线来源与复现

从项目根目录运行 `node V1/update.cjs 2026-12-15`。省略日期时采用 V1/calendar.cjs 给出的最近收盘交易日。需要 Node.js 和 curl。每次下载全部日线并覆盖 StockData 中对应的 CSV，指定历史日期会将数据截短至该日。所有股票均通过首末日期、日期顺序、交易日对齐和量价范围检查后才写入。

来源为[东方财富日 K 线接口](https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=105.AAPL&fields1=f1,f2,f3&fields2=f51,f52,f53,f54,f55,f56&klt=101&fqt=0&end=20261215&beg=20150101)，klt=101、fqt=0，字段 f51 至 f56 分别为美国交易日、开盘、收盘、最高、最低、成交股数。输出按日期升序，价格单位为美元，不含现金分红再投资。AAPL 在 2020-08-31 前的价格除以 4，成交股数乘以 4。新增股票或未来发生拆并股时需手动核对并更新代码中的市场编号与拆股规则。

2026-12-16 下载的快照截至 2026-12-15。AA 从数据源首日 2016-11-01 起共 2544 条，未拼接此前同名代码。AAL、AAOI、AAP、AAPL 均从 2015-01-02 起各 3006 条。

使用 [Nasdaq 历史日线](https://api.nasdaq.com/api/quote/AA/historical?assetclass=stocks&fromdate=2015-01-01&todate=2026-12-15&limit=5000) 核对每只股票最近 2513 个收盘价，12565 项中有 4 项相对偏差超过 0.1%，分别为 AA 的 2017-07-12、2017-08-01 和 AAP 的 2017-07-11、2017-08-03。保留东方财富原始报价以便复现。不同来源的成交量也可能存在差异。历史行情可能修订。


