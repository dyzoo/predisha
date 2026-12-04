# AI Prediction Architecture

> Portable reference for the football prediction / AI bet-slip subsystem in `predisha-app`.
>
> Purpose: document the subsystem completely enough to **remove it from this project or lift it into a standalone service** without re-reading the whole codebase. Every section points at the implementing file(s).
>
> Scope: prediction engine, data pipeline, bet-slip builder, persistence/settlement, explanation layer, APIs, entitlements, and betting integration. The Live Arena and Settlo Pay payment rail are mentioned only where they touch this subsystem.

---

## 1. What the subsystem does (and does not do)

It is a **statistical sports-analysis** feature, not a bookmaker.

- Ingests football fixtures, teams, competitions and final scores.
- Builds leakage-safe per-team features (Elo + goals/form).
- Predicts a score distribution with a Poisson model and derives market probabilities (1X2, double chance, totals, BTTS).
- Ranks upcoming predictions and builds a multi-selection "AI bet slip" under a risk profile.
- Persists user slips, settles them against final scores, and reports Brier score / log loss.
- Optionally adds a **constrained explanation layer** on top of the model (LLM may explain, never predict).
- Gates premium detail by entitlement, with one free preview per account.

It explicitly does **not**:

- Guarantee outcomes or imply profitability.
- Fabricate teams, odds, injuries, or probabilities for the live product.
- Let the LLM generate or alter probabilities.
- Hold funds or act as a bookmaker (the betting/wallet layer is separate).

---

## 2. High-level data flow

```
 Providers / DB                         Pure model layer
 ───────────────                        ────────────────
 football-data.org ┐
 TheSportsDB       ├─► sports/service.ts ─► buildMatchAnalyses()
 Demo provider     ┘        │                   │
                            │            buildMatchFeatures()  (engine.ts)
                            │                   │
                      SportsDataset       predictMatch()  (Poisson + Elo)
                            │                   │
                            │            rankPredictions()
                            │                   │
                            ▼                   ▼
                     view-model.ts (MatchView) ──► serialize.ts (public JSON)
                                                        │
                                                        ▼
                                          API routes + React pages
                                                        │
                     builder.ts (buildPredictionSlip) ◄─┘
                              │
                              ▼
                     history.ts (savePredictionSlip) ─► Prisma
                              │
                              ▼
                     history-settlement.ts (settleSelections, Brier)
```

Key principle: **probabilities are produced only by `engine.ts`.** `explanation-service.ts` consumes those numbers and only writes prose.

---

## 3. File inventory

### Pure prediction layer (`src/lib/predictions/`)
| File | Responsibility |
| --- | --- |
| `engine.ts` | Model constants, `buildMatchFeatures`, `predictMatch`, `validatePrediction`, `evaluatePrediction`, `rankPredictions`, `outcomeForScore`, `marketRiskFor`. No DB/network. |
| `model-registry.ts` | Static `MODEL_REGISTRY` and `getActiveModel()`. |
| `odds-service.ts` | `impliedProbability`, `overround`, `marginAdjustedProbability` helpers. |
| `builder.ts` | `buildPredictionSlip` — picks one option per fixture under a risk profile. |
| `builder-types.ts` | Shared types (`BuilderRisk`, `BuilderSelection`, `BuilderResult`), currency list/formatting, risk configs. |
| `history.ts` | DB persistence (`savePredictionSlip`), `listPredictionHistory`, `SlipLimitExceededError`. |
| `history-settlement.ts` | Pure settlement rules, Brier scoring, `summarizeHistory`. |
| `backtest.ts` | `runChronologicalBacktest` (placeholder). |
| `engine.test.ts`, `history.test.ts` | Unit coverage for engine math and settlement. |

### Data layer (`src/lib/sports/`)
| File | Responsibility |
| --- | --- |
| `provider.ts` | Provider contract (`SportsDataProvider`) and domain types (`Sport`, `Competition`, `Team`, `Fixture`), `fallbackLogoUrl`. |
| `service.ts` | `getSportsDataset`, `getMatchAnalyses`, `getMatchAnalysis`, `buildMatchAnalyses`, `summarizeEvaluations`; caching, demo/real fallback, live-score refresh. |
| `football-data.ts`, `the-sports-db.ts`, `demo.ts` | Concrete providers. |
| `sync.ts`, `persist.ts` | Fetching/persisting fixtures. |
| `data-quality.ts`, `standings-service.ts` | Data-quality helpers and standings/form. |
| `view-model.ts` | `MatchView`, `toMatchView`, `toRecentResultView`, `buildMatchStatsView`, time formatting. |
| `serialize.ts` | `serializeMatchView` — public JSON, premium fields omitted. |

### AI explanation layer (`src/lib/ai/`)
| File | Responsibility |
| --- | --- |
| `explanation-service.ts` | `StructuredAIInput/Output`, `AI_SYSTEM_INSTRUCTION`, `validateAIOutput`, deterministic `buildAIExplanation`. |

### Betting integration (`src/lib/bet/`)
| File | Responsibility |
| --- | --- |
| `odds.ts` | `buildMarkets`, `buildFallbackMarkets`, `oddsForProbability`, prediction→bet-market mapping, `settleMarket`. |
| `catalog.ts` | `buildBetEvent`, `getBetCatalog`, `getBetEvent`, `getFixtureResults`. |

### API routes (`src/app/api/`)
| Route | Responsibility |
| --- | --- |
| `GET /api/predictions` | Ranked upcoming predictions, preview-limited. |
| `POST /api/predictions/build` | Build + save a slip (limits/free-preview enforced here). |
| `GET /api/predictions/history` | User slip history + summary. |
| `GET /api/fixtures/[fixtureId]/analysis` | Single-fixture analysis, premium-gated detail. |
| `GET /api/results` | Finished predictions + evaluation summary. |

### Entitlements / billing glue (`src/lib/auth/`, `src/lib/billing/`)
| File | Responsibility |
| --- | --- |
| `auth/entitlements.ts` | `Entitlement`, `entitlementFor`, `canViewPremium`, `previewLimit`, `FREE_DAILY_PREVIEW_LIMIT`. |
| `auth/free-preview.ts` | DB-backed one-free-preview claim/consume. |
| `billing/slip-limits.ts` | `resolveSlipLimit` (PREMIUM/ADMIN = unlimited), `hasSlipLimitRemaining`. |
| `billing/plans.ts` | Plan defaults (price, duration, slipLimit, features). |

**Portability note:** the model layer (`engine.ts`, `builder.ts`, `history-settlement.ts`) has **no Prisma or HTTP imports**. `history.ts` and `service.ts` are the only model-adjacent files coupled to Prisma/Next. See §15.

---

## 4. Domain types and data contract

From `src/lib/sports/provider.ts`:

```ts
type FixtureStatus = 'SCHEDULED' | 'LIVE' | 'FINISHED' | 'POSTPONED' | 'CANCELLED' | 'ABANDONED'

interface Fixture {
  id: string
  providerId?: string | null
  competitionId: string
  sportId: string
  homeTeamId: string
  awayTeamId: string
  kickoffUtc: Date
  status: FixtureStatus
  homeScore?: number | null
  awayScore?: number | null
  liveMinute?: number | null
  liveHomeScore?: number | null
  liveAwayScore?: number | null
  halfTimeHomeScore?: number | null
  halfTimeAwayScore?: number | null
  venue?: string | null
  referee?: string | null
  lastSyncedAt?: Date | null
}
```

`SportsDataProvider` = `getSports`, `getCompetitions`, `getTeams`, `getFixtures(from,to)`, `getFixture(id)`, `getHealth`. A new data source only has to map payloads into these shapes and persist provider IDs + sync timestamps.

`MatchAnalysis` (`service.ts`) bundles `fixture`, `competition`, `sport`, `home`, `away`, `features`, `prediction`, `evaluation`, `explanation`, `isDemo`.

`MatchView` (`view-model.ts`) is the UI-ready shape: adds `effectiveStatus`, formatted times, `probability`, `expectedGoals`, `marketOptions`, `topOutcome`, `qualityFlags`, `form`, `dataAsOf`, `evaluation`.

---

## 5. Data pipeline (`src/lib/sports/service.ts`)

`getSportsDataset(now?, allowCache = true)`:

1. Reads `Sport`, `Competition`, `Team`, `Fixture` from Prisma for `[now-60d, now+30d]`. If the DB is unreachable it returns an empty dataset.
2. Calls the configured provider for health; if `live`, refreshes up to 3 live/recent fixtures' scores (1-minute memoized via `liveFixtureRefresh`).
3. Decides `needsFreshData` when stored fixtures `< 20`, data is stale (latest finished ≥ 21 days old), or there is no historical model data.
4. Optionally fetches from the primary provider (`football-data` / configured), merging sports/competitions/teams/fixtures and historical fixtures for training.
5. Optionally falls back to `TheSportsDBProvider` for real fixtures/logos (`DISABLE_REAL_FIXTURE_FALLBACK`).
6. Optionally falls back to `DemoSportsProvider` (dev-only unless `ALLOW_DEMO_FALLBACK=true`).
7. Sets `isDemo` accordingly and caches the dataset for **90 s** (`DATASET_CACHE_MS`).

`effectiveAnalysisAsOf(dataset, now)`: if the latest finished kickoff is older than `MODEL_CONFIG.maxInputAgeHours` (504 h = 21 days), the analysis cutoff is advanced to just after that kickoff so predictions are still built from the freshest available history. This is what keeps predictions from being permanently blocked by `STALE_INPUT` when data stops syncing.

`buildMatchAnalyses(dataset, now)` runs `buildMatchFeatures` → `predictMatch` per fixture, plus `evaluatePrediction` for finished fixtures, and attaches a deterministic `buildExplanation` string.

Historical inputs:
- `fixtures` = display window (roughly last 30 days → +30 days).
- `modelFixtures` = older finished fixtures used only for feature building; merged with `fixtures` inside `buildMatchAnalyses`.

---

## 6. Feature engineering (`src/lib/predictions/engine.ts`)

Model identity / defaults:

```ts
MODEL_VERSION = 'elo-poisson-0.1.0'
MODEL_NAME    = 'Elo + Poisson baseline'
MODEL_CONFIG = {
  startingElo: 1500,
  kFactor: 24,
  homeAdvantageElo: 70,
  leagueAverageGoals: 1.35,
  homeGoalFactor: 1.16,
  awayGoalFactor: 0.92,
  minimumMatches: 3,
  formWindow: 5,
  statsWindow: 10,
  maxInputAgeHours: 504,      // 21 days
  rankingMinimumProbability: 0.42,
  maxGoals: 8,
}
```

### 6.1 Leakage-safe eligibility
Only fixtures that are `FINISHED`, have both scores, and have `kickoffUtc < asOf` are used. The target fixture is always excluded. Future results are never read.

### 6.2 Elo
Process eligible fixtures oldest → newest:

```
expectedHome = 1 / (1 + 10^((awayElo - (homeElo + homeAdvantageElo)) / 400))
actual       = 1 (home win) | 0.5 (draw) | 0 (away win)
goalMult     = 1 + min(|homeScore - awayScore|, 3) * 0.15
change       = kFactor * goalMult * (actual - expectedHome)
homeElo += change; awayElo -= change
```

### 6.3 Team features (last `statsWindow` = 10 matches)
Per team: `matches`, `wins`, `draws`, `losses`, `goalsFor`, `goalsAgainst`, `elo`, and `form` (last `formWindow` = 5 as `W/D/L`).

### 6.4 Quality flags
- `DEMO_DATA` — demo provider.
- `LOW_SAMPLE` — either side `< minimumMatches` (3).
- `MISSING_INPUT` — no eligible history at all.
- `STALE_INPUT` — latest eligible kickoff older than `maxInputAgeHours`.

The **blocking** flags (`LOW_SAMPLE`, `STALE_INPUT`, `MISSING_INPUT`) cause `predictMatch` to return `null` and are filtered out of ranking/builder.

---

## 7. Prediction math (`predictMatch`)

### 7.1 Expected goals
```
leagueAvg   = 1.35
homeAttack  = (home.goalsFor / home.matches) / leagueAvg
awayDefence = (away.goalsAgainst / away.matches) / leagueAvg
awayAttack  = (away.goalsFor / away.matches) / leagueAvg
homeDefence = (home.goalsAgainst / home.matches) / leagueAvg

eloDiff     = home.elo + homeAdvantageElo - away.elo
eloAdj      = clamp(1 + eloDiff / 800, 0.55, 1.65)

homeXG = clamp(leagueAvg * homeAttack * awayDefence * homeGoalFactor * eloAdj,      0.15, 4.5)
awayXG = clamp(leagueAvg * awayAttack * homeDefence * awayGoalFactor * (1/eloAdj),  0.15, 4.5)
```

### 7.2 Poisson score grid
For `homeGoals, awayGoals ∈ [0..8]`:
```
P(h,a) = Poisson(homeXG, h) * Poisson(awayXG, a)
```
Accumulate:
- 1X2 by `outcomeForScore(h,a)` (HOME/DRAW/AWAY).
- `OVER_1_5` (total > 1.5), `OVER_2_5` (> 2.5), `UNDER_3_5` (< 3.5).
- `BTTS_YES` (both > 0).

All probabilities are normalised by `total = home + draw + away`.

### 7.3 Markets emitted
`marketOptions` (11): `HOME`, `DRAW`, `AWAY`, `DC_HOME_DRAW`, `DC_DRAW_AWAY`, `DC_HOME_AWAY`, `OVER_1_5`, `OVER_2_5`, `UNDER_3_5`, `BTTS_YES`, `BTTS_NO`.

Each carries `key`, `market`, `label`, `shortLabel`, `probability`, `impliedOdds (1/p)`, and `risk` via `marketRiskFor`:
- `p >= 0.72` → `low`
- `p >= 0.56` → `medium`
- else `high`

### 7.4 Validation
`validatePrediction`: exactly 3 outcomes with HOME/DRAW/AWAY present, each probability finite in `[0,1]`, probabilities sum to 1 within `1e-6`, expected goals finite. `predictMatch` returns the prediction only if valid.

### 7.5 Evaluation
`evaluatePrediction(prediction, homeScore, awayScore)`:
- `Brier = Σ (p_i - y_i)^2` over 3 outcomes (`y` = one-hot actual).
- `logLoss = -ln(max(p_actual, 1e-15))`.
- `correct = (p_actual === max outcome probability)`.

### 7.6 Ranking
`rankPredictions` keeps items with top-outcome probability `>= 0.42`, no blocking flags, sorted descending by probability. This is a **display ordering**, not a promise.

---

## 8. Model registry & odds helpers

- `model-registry.ts`: `MODEL_REGISTRY` currently has one active entry (`elo-poisson-0.1.0`) with config and an empty evaluation summary. `getActiveModel()` throws if none active. Intended home for versioned model approvals/metrics.
- `odds-service.ts`:
  - `impliedProbability(decimalOdds) = 1/odds` (0 if invalid `< 1`).
  - `overround(probs) = (sum - 1)/sum`.
  - `marginAdjustedProbability(rawProb, overround) = rawProb / (1 + overround)`.

> Note: in the current product the displayed bookmaker odds are **model-implied** (`oddsForProbability` in `bet/odds.ts` adds a 6% book margin); no real bookmaker feed is used.

---

## 9. AI bet-slip builder (`src/lib/predictions/builder.ts`)

`buildPredictionSlip(matches: MatchView[], options: BuildSlipOptions)` builds **one selection per eligible fixture**.

Eligibility: `effectiveStatus === 'SCHEDULED'`, `probability !== null`, no blocking flags.

Risk profiles (`BUILDER_RISK_CONFIG` in `builder-types.ts`):

| Risk | Default selections | Target probability | Minimum probability |
| --- | --- | --- | --- |
| conservative | 4 | 0.78 | 0.58 |
| balanced | 6 | 0.65 | 0.48 |
| aggressive | 10 | 0.52 | 0.40 |

For each match, `bestCandidate` filters `marketOptions` to `p >= minimum` (and optional `maxProbability`), scores each with `scoreOption`, and picks the best:

```
score = p*100 - |p - target|*85
conservative: +12 if low risk, -10 if high risk, - max(0, odds-1.65)*12
balanced:     +4 if low risk, -3 if high risk, - |odds-1.75|*5
aggressive:   + min(odds,3.4)*7, +4 if high risk
```

Candidates are sorted by score; near-equal candidates (within 1 point) are lightly shuffled for variety. The first `selectionCount` (default from risk config) are chosen, clamped to `[1, maxSelections]`.

Each `BuilderSelection` snapshots fixture/team info, market, `outcomeKey`, reason text, up to 3 alternatives, probability, implied odds, the 1X2 probabilities, data-as-of, and quality flags.

Slip aggregates:
```
impliedCombinedOdds = Π selection.impliedOdds
combinedProbability = Π selection.probability
usedOdds            = user odds (if supplied and >= 1) else impliedCombinedOdds
potentialReturn     = stake * usedOdds
netProfit           = potentialReturn - stake
oddsSource          = 'user' | 'model-implied'
correlationWarning  = set if duplicate fixture ids
```

The builder emits `defaultCurrency()` from `BILLING_CURRENCY` unless the caller passes one.

---

## 10. Persistence & settlement

### 10.1 Save (`history.ts`)
`savePredictionSlip(userId, result, { limit, since })` writes a `PredictionSlip` + nested `PredictionSlipSelection[]`. Selections are **immutable snapshots** of model output at build time.

- `limit === null` → insert immediately.
- finite limit → serializable transaction: count slips since `since`, throw `SlipLimitExceededError` if `used >= limit`, else insert.

### 10.2 Read/settle (`history.ts` + `history-settlement.ts`)
`listPredictionHistory(userId, limit=25)` loads slips, fetches current fixture results, runs `settleSelections`, persists any settlement change, and returns items + `summarizeHistory`.

`settleSelections` rules:
- Missing fixture → void.
- `FINISHED` with scores → evaluate; unknown market key → void.
- `SCHEDULED`/`LIVE` → pending.
- Otherwise (postponed/cancelled/abandoned) → void.
- Slip status: any wrong → `LOST`; else any pending → `PENDING`; else any void → `VOID`; else `WON`.
- Slip Brier = mean of scored selections.

Market-correct rules (`marketCorrect`) mirror `settleMarket` for: 1X2, double chance, over/under 1.5/2.5/3.5, BTTS.

Brier:
- 1X2 → 3-outcome Brier.
- Binary market with stored `probability` → `(p - correct?1:0)^2`.

`summarizeHistory` → `{ total, won, lost, pending, void, averageBrier }`.

---

## 11. AI explanation layer (`src/lib/ai/explanation-service.ts`)

- `StructuredAIInput` passes only verified facts: fixture identity, data source/timestamps/quality, match counts, model name/version, probabilities, expected goals.
- `AI_SYSTEM_INSTRUCTION` is a strict policy: explain only supplied facts, never invent, never change probabilities, no "guaranteed/sure bet/risk-free" language, flag insufficient data.
- `buildAIExplanation` currently returns a **deterministic** explanation (no external LLM call is wired in this file). `LLM_PROVIDER` / `LLM_API_KEY` / `LLM_MODEL` exist in env for a future server-side adapter.
- `validateAIOutput` enforces the structured output shape.

Guardrail: the LLM is **explanation-only**; probabilities always come from `engine.ts`.

---

## 12. Backtesting (`src/lib/predictions/backtest.ts`)

`runChronologicalBacktest` is a **placeholder** returning zero metrics. A real implementation must:
- Walk fixtures chronologically, rebuilding features using only data available before each kickoff.
- Never read the target or future results.
- Output Brier, log loss, calibration buckets, and sample size.

---

## 13. API contracts

### `GET /api/predictions`
- Ranked `SCHEDULED` fixtures with `probability` + `topOutcome`.
- `previewLimit(viewer, isDemo)` truncates for free users (1).
- Returns `{ data: SerializedMatchView[], meta: { total, returned, limited, previewLimit, rankingRule, demo, provider, disclaimer } }`.
- Premium detail excluded via `serializeMatchView({ includeExplanation: false })`.

### `POST /api/predictions/build`
Body (Zod):
```
{ stake?: number(>0, default 1), risk?: 'conservative'|'balanced'|'aggressive',
  odds?: number|null, currency?: /^[A-Za-z]{3}$/, timeRange?: 'day'|'week'|'month',
  fixtureIds?: string[] }
```
Flow: same-origin + rate limit (`12/min`) → require sign-in → load analyses → compute `slipLimit` (premium/admin = unlimited) → count used slips in period → enforce limit → free-preview check → filter by time range/fixture ids → `buildPredictionSlip` → `savePredictionSlip` → consume free preview if applicable.

Response: `{ data: BuilderResult & { slipId? }, meta: { demo, saved, freePreview, slipLimit } }`.

### `GET /api/predictions/history`
Sign-in required, rate limit `30/min`. Returns `{ data: PredictionHistoryItem[], meta: { ...summary, limit: 25 } }`.

### `GET /api/fixtures/[fixtureId]/analysis`
Returns fixture view + prediction + sample info. `structuredFacts`, `form`, and `explanation` are included only when `canViewPremium(viewer)` or demo. Meta exposes `premium` and a probability disclaimer.

### `GET /api/results`
Finished, evaluated fixtures + `summarizeEvaluations` (`sampleSize`, `brierScore`, `logLoss`, `accuracy`, `from`, `to`), sorted newest first. Postponed/cancelled/abandoned excluded from evaluation.

---

## 14. Entitlements, free preview, and limits

`entitlements.ts`:
```
entitlementFor(role, status):
  role ADMIN/SUPER_ADMIN      -> ADMIN
  status ACTIVE/TRIALING      -> PREMIUM
  else                        -> FREE

canViewPremium = PREMIUM || ADMIN
previewLimit(viewer, demo):
  demo || canViewPremium -> null (unlimited)
  else -> 1 (FREE_DAILY_PREVIEW_LIMIT)
```

`free-preview.ts`: one `UserFreePreview` row per user; the entitlement is **consumed only when a saved slip is attached** (`consumeFreePreview` conditional update prevents concurrent double-use). `claimFreePreview` records intent without consuming.

`slip-limits.ts` (current rule):
```
resolveSlipLimit({ entitlement, plan }):
  PREMIUM || ADMIN -> null (unlimited)
  else -> plan.slipLimit ?? plan.monthlyLimit ?? plan.weeklyLimit (if positive) else null
```
So a premium account assigned by an admin (which becomes `SubscriptionStatus ACTIVE` → `PREMIUM`) has **no per-period prediction cap**. FREE is bounded by the one-preview policy instead. `SubscriptionPlan.slipLimit/weeklyLimit/monthlyLimit` still exist for display/plan metadata but no longer restrict PREMIUM.

Admin assignment path: `PATCH /api/admin/users/[userId]` accepts `{ role, subscriptionStatus, planId, isSpecial }`; activating a non-INACTIVE status with a plan creates/updates `Subscription` with `currentPeriodStart/End` from `planDurationMs(plan)`.

---

## 15. Betting integration (prediction → bet markets)

`src/lib/bet/odds.ts` maps prediction markets into bet markets:
- `1X2` → `1x2`; `Double chance` → `double-chance`; `Total goals` → `total-goals`; `Both teams to score` → `btts`.
- `buildMarkets(prediction)` emits those four groups from `prediction.marketOptions`, then appends `STATIC_MARKETS` (goals, corners, shots, substitutions, cards, red card, GK score, first goal, 0–5 goals, HT/FT, half markets, correct score, odd/even, both halves, win-to-nil, clean sheet, handicaps, extra goal lines).
- `oddsForProbability(p, margin=0.06)` converts probability to simulated decimal odds.
- `buildFallbackMarkets()` provides a safe 1X2/BTTS/totals board when no prediction exists.
- `settleMarket(selectionId, homeScore, awayScore, context)` is the **single source of truth for bet settlement** across ~27 market families, mirroring `marketCorrect`.

`src/lib/bet/catalog.ts` turns analyses into `BetEvent`s (`buildBetEvent`), filters to a 2-day lookback / 30-day lookahead, sorts live→scheduled→finished, and exposes `getBetCatalog`, `getBetEvent`, `getFixtureResults`.

---

## 16. Client surfaces

- `src/app/(public)/predictions/page.tsx` — ranked board, demo/provider banners, free-preview gating.
- `src/app/(public)/results/page.tsx` — finished predictions + evaluation summary.
- `src/components/builder/bet-builder.tsx` — 4-step builder (risk → model ranks → review slip → download/share), calls `POST /api/predictions/build`, renders `BuilderResult`, exports an image (`slip-image.tsx`).
- `src/components/intelligence/match-analysis-panel.tsx` — single-fixture analysis detail.
- `src/components/ui/viewer-provider.tsx` — client viewer/entitlement context.

---

## 17. Prisma models (prediction subsystem)

Copy these models when extracting (names are the same in `prisma/schema.prisma`):

- `Sport`, `Competition`, `Team`, `Fixture` (plus enum `FixtureStatus`), `TeamMatchStat`.
- `ModelVersion`.
- `Prediction` (enum `PredictionStatus`), `PredictionOutcome`, `PredictionEvaluation`.
- `PredictionSlip` (enum `SlipStatus`), `PredictionSlipSelection`, `UserFreePreview`.
- `SubscriptionPlan` (enum `PlanInterval`), `Subscription` (enum `SubscriptionStatus`) — entitlements/limits.
- `SavedFixture` — user-saved matches.
- `BillingEvent`, `OutboundProviderLink` — optional (billing/outbound links).

Relations to watch: `Fixture → predictions[]`, `Prediction → outcomes[] / evaluation?`, `PredictionSlip → selections[] / freePreview?`, `UserFreePreview.slipId @unique`, `Subscription.userId @unique`.

Minimum extra relations you must also carry: `User` (with `role`, `isSpecial`, `subscription`, `predictionSlips`, `freePreview`). See the `User` model in `schema.prisma`.

---

## 18. Configuration / environment

From `.env.example`:
```
SPORTS_DATA_PROVIDER="demo"        # demo | football-data | ...
DISABLE_DEMO_FALLBACK="false"
ALLOW_DEMO_FALLBACK="false"
FOOTBALL_DATA_API_TOKEN=""
FOOTBALL_DATA_BASE_URL="https://api.football-data.org/v4"
THESPORTSDB_API_KEY="123"
DISABLE_REAL_FIXTURE_FALLBACK="false"
BILLING_CURRENCY="TZS"
BILLING_PROVIDER="disabled"        # disabled | settlopay | manual
BILLING_LIVE_ENABLED="false"
BILLING_TEST_MODE="false"
BILLING_WEEKLY_AMOUNT_MINOR="2000"
BILLING_MONTHLY_AMOUNT_MINOR="5000"
BILLING_QUARTERLY_AMOUNT_MINOR="12000"
```
Optional future LLM adapter: `LLM_PROVIDER`, `LLM_API_KEY`, `LLM_MODEL` (server-side only; never expose to the client).

---

## 19. Extraction checklist (lift to standalone)

**Copy as-is (pure, no framework deps):**
- `src/lib/predictions/engine.ts`
- `src/lib/predictions/builder.ts`
- `src/lib/predictions/builder-types.ts`
- `src/lib/predictions/history-settlement.ts`
- `src/lib/predictions/odds-service.ts`
- `src/lib/predictions/model-registry.ts`
- `src/lib/ai/explanation-service.ts`

**Copy with adaptation (framework/DB coupled):**
- `src/lib/sports/provider.ts` (pure types) — keep.
- `src/lib/sports/service.ts` — depends on Prisma + `next/server` `connection()`. In a standalone service, replace `getSportsDataset` with your own loader/persistence and keep `buildMatchAnalyses`/caching logic.
- `src/lib/sports/view-model.ts`, `serialize.ts` — depend on `date-fns-tz` and bet formatting constants; keep `date-fns` but inline timezone constants.
- `src/lib/predictions/history.ts` — Prisma; rewrite repository against your DB.
- `src/lib/auth/entitlements.ts`, `free-preview.ts`, `billing/slip-limits.ts` — adapt to your auth/billing.
- API routes — re-implement transport; request/response shapes in §13 are the contract.
- Prisma models — see §17.

**Dependencies used:** `zod` (API/validation), `date-fns` + `date-fns-tz` (formatting), `@prisma/client` (DB layer only), `next` (only in routes/`service.ts` via `connection`). The pure engine/builder/settlement need **only TypeScript**.

**Remove or stub for a predictions-only product:**
- Betting/wallet layer (`AdminBetSlip`, `AdminBetEntry`, `BetTicket`, wallet, Live Arena) — the builder is provider-agnostic and does not require it.
- Settlo Pay mobile-money rail.
- Demo provider fallback in production unless explicitly desired.

**Keep these invariants during extraction:**
1. Probabilities only from `engine.ts`; explanation layer never mutates them.
2. Feature building is strictly chronological (no future leakage).
3. Blocking flags (`LOW_SAMPLE`, `STALE_INPUT`, `MISSING_INPUT`) still gate predictions/ranking/builder.
4. Stored slip selections are immutable snapshots.
5. Premium/admin unlimited; free preview capped at 1 unless product rules change.

---

## 20. Known gaps / roadmap

- `runChronologicalBacktest` is a stub (`0` Brier/log loss, empty calibration).
- `MODEL_REGISTRY` has one entry and no persisted evaluation summary.
- Explanation is deterministic; the HTTP LLM adapter is not implemented.
- Live-score refresh is capped at 3 fixtures/minute and best-effort.
- `Prediction`/`ModelVersion` tables exist but the runtime currently computes predictions in memory from the dataset; it does not appear to persist every prediction via those models in the main flow (only slips are persisted). Confirm before relying on `Prediction` history.
- `SubscriptionPlan` slip limits are now non-enforcing for PREMIUM (kept as metadata); simplify if you do not need the fields.
- No persistence of draft `Prediction` rows before kickoff in the current flow; the spec expects immutable pre-kickoff prediction records for audit.

---

## 21. Tests (copy as behavior spec)

- `src/lib/predictions/engine.test.ts` — Elo/Poisson math, validation, ranking, evaluation.
- `src/lib/predictions/history.test.ts` — save/list/settle, slip-limit behavior.
- `src/lib/sports/service.test.ts`, `view-model.test.ts`, `data-quality.test.ts`, `standings-form.test.ts`.
- `src/lib/billing/slip-limits.test.ts` — PREMIUM/ADMIN unlimited.
- `src/lib/auth/entitlements.test.ts` — entitlement derivation and preview limits.
