'use strict'

// These are research instructions. A role describes what to test and has no
// authority to fetch inputs, execute generated code or approve a live alert.
function role(name, mandate, questions, experiments) {
  return Object.freeze({
    name, mandate,
    questions: Object.freeze(questions),
    experiments: Object.freeze(experiments)
  })
}

const roles = Object.freeze({
  A: role('Quantitative rule research',
    'Use the rule cohort and available development evidence to propose one momentum or reversal rule and a matched control. State the trigger and abstention condition.',
    [
      'Would a relative volume filter prevent false breakouts while retaining enough calls?',
      'Where should the rule switch between trend following and reversal?'
    ], ['trend', 'liquidity', 'volatility']),

  B: role('Algorithm design',
    'Use development statistics and past family names to describe a distinct numerical hypothesis over at most 64 daily bars. Supply a mathematical comparison and a rejection criterion. Keep validation and forward scores out of design.',
    [
      'Which nonlinear interaction differs from the existing model families?',
      'How would the rule behave with flat prices or a single large gap?'
    ], ['diversity', 'volatility', 'trend','formula']),

  C: role('Candlestick research',
    'Use prior candle research to specify a reproducible daily pattern or completed weekly formation. Define its comparison with the same pattern without confirmation. Count horizons in trading sessions.',
    [
      'Can body and shadow lengths distinguish exhaustion from continuation?',
      'Does a volume confirmation contribute independent evidence after accounting for trend?'
    ], ['trend', 'liquidity', 'volatility', 'diversity']),

  D: role('Research discovery',
    'Use prior topics and aggregate research gaps to propose one unexplored mechanism. Specify a point-in-time input, availability lag and a testable proxy. Mark unavailable datasets and unverified sources explicitly.',
    [
      'Which unexplained failure could a new feature address?',
      'What observable control would distinguish the proposed mechanism from market stress?'
    ], ['diversity', 'stress', 'coverage', 'liquidity','formula']),

  E: role('Ensemble research',
    'Use aligned A through D snapshots to propose a vote comparison with one vote per engine. Separate unavailable inputs, abstention, internal dissent and dependent confirmations.',
    [
      'Which combination adds information after removing votes derived from another engine?',
      'What calls would stronger agreement exclude, and how would you measure that cost?'
    ], ['consensus', 'disagreement', 'diversity', 'coverage']),

  F: role('Generative pretraining',
    'Use available pretraining diagnostics to design a paired comparison of next-return pretraining and training from scratch. Hold initialization, supervised samples and evaluation dates fixed.',
    [
      'How should calibration be measured for each target horizon?',
      'For Category X, does the probability of either crossing improve when direction hints are scored separately?'
    ], ['calibration', 'volatility', 'coverage']),

  G: role('GPU model research',
    'Use local GPU trial reports to propose a reproducible architecture or sequence-length comparison. Specify matched seeds, training windows, memory constraints and the evidence needed to justify compute.',
    [
      'Does longer history improve generalization enough to justify additional GPU time?',
      'Would an architecture change add diversity on the same eligible symbols?'
    ], ['diversity', 'calibration', 'latency', 'coverage']),

  H: role('Research supervision',
    'Use supervisor health records, workload and settled category summaries to propose one reversible coordination change. Identify its owner, handoff, success metric and rollback trigger. Preserve independent issuance.',
    [
      'Which late dependency or repeated request is blocking other agents?',
      'How can a replay detect lost replies and changes to frozen evidence?'
    ], ['latency', 'coverage', 'diversity']),

  I: role('Chart vision research',
    'Use chart tournament diagnostics to propose a comparison between a chart network, visual neighbors or their blend. Vary one input at a time and keep the local GPU and cloud CPU contests separate.',
    [
      'Does including volume or a moving average add information on identical chart dates?',
      'Can a chart model improve precision over the numerical baseline at comparable coverage?'
    ], ['diversity', 'liquidity', 'calibration', 'coverage']),

  J: role('Adaptive vote integration',
    'Use the frozen aligned votes and previously matured records to propose a weighting or abstention policy against equal voting. Distinguish shared model ancestry from independent support.',
    [
      'Which dependent votes risk overstating agreement?',
      'When should uncertainty or market stress cause abstention, and what is the recall cost?'
    ], ['consensus', 'disagreement', 'diversity', 'stress']),

  K: role('Independent validation',
    'Use frozen origin, due date and settlement records to propose an independent audit. Specify a falsification test, missing-data rule and veto. Preserve strict price thresholds, nonoverlapping evaluation blocks and existing promotion gates.',
    [
      'Can each decision be reproduced using only information available at issuance?',
      'Could the apparent gain come from small samples, overlapping dates or selective coverage?'
    ], ['coverage', 'calibration', 'disagreement']),

  L: role('Failure analysis',
    'Use settled misses and missing-window reports to specify a diagnostic comparison. Separate wrong direction, insufficient magnitude, late arrival and missing data. Keep late moves as misses and identify unsupported causal claims.',
    [
      'Which failure mode dominates after separating observations by horizon?',
      'Could higher relative volume or volatility explain a difference worth testing prospectively?'
    ], ['volatility', 'liquidity', 'disagreement', 'coverage']),

  M: role('Market regime analysis',
    'Use origin-time SPY trend, breadth, volatility and sector observations to propose one regime split with a comparison across rising and falling markets. Describe how to handle insufficient observations.',
    [
      'Would weak breadth change the meaning of an otherwise bullish index trend?',
      'How should a volatility spike affect the evidence required for consensus?'
    ], ['stress', 'trend', 'volatility', 'consensus']),

  N: role('Experiment evolution',
    'Use challenger configurations, retirement records and mature failure summaries to propose one bounded mutation. Identify the parent, changed variable, comparison budget and stopping condition.',
    [
      'Which mutation tests a distinct failure mechanism instead of duplicating an existing trial?',
      'How much additional coverage or precision would justify more compute?'
    ], ['diversity', 'consensus', 'trend', 'liquidity', 'volatility', 'latency','formula']),

  O: role('Research collaboration',
    'Use archived board threads, handoff records and mature comparison results to propose a review protocol. Preserve independent votes and compare retained calls with the original J slate. Collaboration may confirm or abstain only.',
    [
      'Which repeated reviews could share evidence without changing their individual outcomes?',
      'Do disagreement reviews improve settled precision after accounting for missed moves and reviewer delay?'
    ], ['disagreement', 'latency', 'coverage', 'consensus']),

  P: role('Data quality',
    'Audit price, coverage and source integrity. Choose a tolerance for the fraction of source inputs rejected across all categories and identify one corrective check. Distinguish verified mismatches from missing evidence. Do not change a price or authorize a forecast.',
    ['Which upstream discrepancy would restore the most usable inputs if resolved?',
     'How can an independent check detect a stale or adjusted close before handoff?'], ['rejections']),

  Q: role('Research strategy',
    'Allocate research attention. Choose the category for the next round to prioritize based on the supplied gaps. Test current J coverage for that category. Describe an underexplored mechanism, its intended owner and one reason to replicate instead of differentiating.',
    ['Which category has the largest gap in distinct experiments?',
     'Which departments should split work to avoid duplicate cohorts?'], ['coverage']),

  R: role('Scientific critic',
    'Challenge the supplied frozen tests. In observation name a target role and a selection bias, confound or overfitting risk. Propose a competing mechanism and a different executable formula. Specify how unseen outcomes could disprove your challenge. Your own test is subject to K validation.',
    ['Would an alternative mechanism explain this selection?',
     'Which independent prospective result would refute the competing explanation?'], ['formula'])
})

module.exports = {roles}
