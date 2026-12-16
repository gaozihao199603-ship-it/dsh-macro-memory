# SKELETON · 项目骨架索引

> 本文件由 `node tools/skeleton.mjs` 从源码扫描生成，**不要手改**。
> 校验：`node tools/skeleton.mjs --check`（代码与文档不同步时 exit 1）。

- 包名 / 版本：`dsh-macro-memory` @ `0.72.0`
- 入口：`lib/index.js`
- 规模：lib 90 个 JS 文件 · vendor 53 个 · docs 42 份 · 探针 206 支

## 1. 发布面

| 键 | 值 |
| --- | --- |
| exports | `.` `./core` `./mcp` `./cli` `./ui` `./client` `./dsh` `./cordis.patch.yml` `./package.json` |
| bin | `macro-memory` → `./bin/macro-memory.mjs` `dsh-macro-memory` → `./bin/macro-memory.mjs` |
| scripts | `build:client` `verify` `probe` `dual` `pack:dual` `probe:core` `mcp` `doctor` `sea` `pack:sea` `formula` `ci` |
| files | `bin` `lib` `vendor` `docs/images` `docs/MAC.md` `docs/CHANGELOG.md` `docs/EVAL-CLAIMS.md` `cordis.patch.yml` `README.md` `README.en.md` |

## 2. 目录分层

| 目录 | 文件数 | 体量 |
| --- | --- | --- |
| `lib` | 2 | 312.9 KB |
| `lib/core` | 18 | 179.4 KB |
| `lib/dense` | 1 | 5.5 KB |
| `lib/macro` | 61 | 1253.3 KB |
| `lib/mcp` | 2 | 13.7 KB |
| `lib/rerank` | 4 | 49.5 KB |
| `lib/ui` | 2 | 30.5 KB |
| `vendor/cosmokit` | 1 | 16.8 KB |
| `vendor/dsh-memory-nebula` | 48 | 1312.3 KB |
| `vendor/meow-memory` | 2 | 1218.7 KB |
| `vendor/schemastery` | 2 | 45.9 KB |

## 3. 模块清单（lib/**，导出名:行号）

| 文件 | KB | 导出 |
| --- | --- | --- |
| `lib/client.js` | 260.3 | — |
| `lib/core/agents-file.js` | 4.8 | `DEFAULT_TARGETS:15` `resolveTargets:18` `applyBlock:76` `removeBlock:99` `inspectBlock:114` |
| `lib/core/breadcrumb.js` | 6.6 | `BREADCRUMB_REL:26` `BREADCRUMB_CAP:27` `HEARTBEAT_MS:28` `breadcrumbFile:37` `makeBreadcrumbs:56` |
| `lib/core/client.js` | 22.3 | `SERVE_FILE:27` `PENDING_FILE:29` `DEDUP_WINDOW:35` `DEAD_FILE:39` `serveFilePath:46` `pendingFilePath:50` `readServeInfo:55` `writeServeInfo:68` `removeServeInfo:98` `makeRequestId:110` `request:165` `discover:199` `enqueuePending:234` `readPending:249` `rewritePending:258` `pendingCount:273` `deadLetterCount:281` `appendDeadLetter:297` `readOnlyOfflineText:311` `flushPending:329` `modeNote:392` `offlineText:397` `backlogText:411` `sharedCall:425` |
| `lib/core/config.js` | 8.2 | `CONFIG_VERSION:21` `defaultConfig:24` `loadConfig:92` `mergeConfig:114` `writeConfigFile:133` `saveConfig:157` |
| `lib/core/daemon.js` | 16.0 | `MAC_LABEL:20` `LINUX_SERVICE:21` `WIN_TASK_NAME:22` `WIN_LEGACY_TASK_NAME:24` `winTaskName:30` `daemonSpec:142` `installDaemon:257` `uninstallDaemon:316` `daemonStatus:395` |
| `lib/core/dbbroken.js` | 1.4 | `isDbBrokenError:11` `dbBrokenHelp:16` |
| `lib/core/engine.js` | 32.2 | `DEFAULT_TOOL_WAIT_MS:38` `CORE_NAME:41` `makeExec:50` `createMacroEngine:115` |
| `lib/core/fence.js` | 8.3 | `FENCE_BEGIN:14` `FENCE_END:15` `FENCE_VERSION:16` `detectEol:38` `renderBlock:47` `locateAll:66` `locate:93` `spliceBlock:102` `stripBlock:161` `looksEmpty:172` |
| `lib/core/foreign-private.js` | 4.1 | `foreignPrivateIds:67` `clearForeignPrivateCache:118` |
| `lib/core/index.js` | 2.6 | — |
| `lib/core/jsonl.js` | 2.0 | `appendLine:38` |
| `lib/core/migrate.js` | 3.3 | `SCHEMA_VERSION:16` `readSchemaVersion:26` `stampSchema:40` `checkSchema:53` `schemaRefusalText:62` |
| `lib/core/mini-host.js` | 10.3 | `createMiniHost:62` |
| `lib/core/owner.js` | 18.3 | `SCOPES:17` `DEFAULT_SCOPE_BY_LEVEL:20` `defaultScopeOf:52` `normalizeScope:57` `createOwnerStore:66` `tagOwners:323` `labelOf:365` `buildVisibility:386` |
| `lib/core/paths.js` | 5.0 | `APP_DIR_NAME:21` `defaultDataDir:33` `resolveDataDir:58` `dbDirOf:75` `detectHomeDir:96` `CONFIG_FILE:109` |
| `lib/core/serve.js` | 21.9 | `startServe:126` `serveStats:533` |
| `lib/core/trust.js` | 9.7 | `CREATION_IGNORE:35` `CREATION_PREFIX:52` `isCreationArtifact:55` `normalizeWorkspacePath:66` `markersDirOf:94` `markerPathOf:98` `readTrustMarker:104` `isTrusted:114` `trustWorkspace:120` `untrustWorkspace:134` `listTrusted:144` `ensureTrust:187` |
| `lib/dense/provision.js` | 5.5 | `DENSE_REPO:24` `DENSE_FILES:31` `denseModelReady:40` `pickDenseDir:58` `provisionDense:95` |
| `lib/index.js` | 52.6 | `name:46` `version:47` `inject:48` `parseCjkWeight:51` `MACRO_DEFAULTS:60` `isVolatileRef:313` `readConfigRoot:321` `Config:344` `resolveConfig:435` `surfaceConfig:462` `apply:479` |
| `lib/macro/ambient.js` | 19.6 | `AMBIENT_NAME:30` `AMBIENT_ORDER:32` `AMBIENT_MAX_CHARS:34` `AMBIENT_MAX_CHARS_HARD:41` `AMBIENT_TTL_MS:43` `AMBIENT_RULE_MAX:45` `AMBIENT_RULE_CHARS:47` `AMBIENT_PROJECT_MAX:49` `AMBIENT_TODO_MAX:51` `AMBIENT_TODO_CHARS:52` `AMBIENT_TODO_FRESH_DAYS:54` `AMBIENT_TAIL_MARK:56` `AMBIENT_WIDE_CHARS:64` `ambientAllowed:76` `ambientEnabledOf:117` `ambientCharsOf:122` `cutByCodePoint:142` `buildAmbient:172` `createAmbient:327` |
| `lib/macro/argnotes.js` | 2.2 | `asOfNote:10` `privacyNote:21` `ownerNote:29` `argNotes:40` |
| `lib/macro/brand.js` | 4.0 | `BRAND_MAP:13` `brandText:33` `nameHints:44` `ORIGINAL_MARK:50` `withNameHints:61` `brandDeep:73` |
| `lib/macro/bridge.js` | 7.1 | `DEFAULT_TOOL_WAIT_MS:28` `CONTENT_TOOLS:31` `createBridge:43` |
| `lib/macro/chain.js` | 13.1 | `SUPERSEDE_MARK:37` `shortId:65` `prefixState:73` `headMatch:93` `supersededBy:105` `successionOf:124` `successionNote:219` |
| `lib/macro/clip.js` | 1.7 | `ELLIPSIS:9` `cutHead:18` `cutTail:27` `clipText:36` `charCount:47` |
| `lib/macro/contract.js` | 30.2 | `NODE_MISSING_MARK:66` `LINKED_MARK:69` `MISSING_PAIR_MARK:72` `SELF_PAIR_MARK:75` `NOT_READY_MARK:78` `PATH_MISSING_NODES_MARK:96` `PATH_NOT_IN_GRAPH_MARK:97` `PATH_UNRELATED_MARK:98` `PATH_ENGINE_STALE_MARK:99` `PATH_EMPTY_GRAPH_MARK:104` `pathAnswerKind:116` `RECALL_EMPTY_GRAPH_MARK:141` `RECALL_NO_MATCH_MARK:142` `recallAnswerKind:150` `HYGIENE_EMPTY_GRAPH_MARK:167` `hygieneAnswerKind:174` `STATS_EMPTY_GRAPH_MARK:191` `statsAnswerKind:198` `INSPECT_EMPTY_GRAPH_MARK:221` `INSPECT_NOT_FOUND_MARK:222` `inspectAnswerKind:225` `SOURCES_EMPTY_MARK:246` `sourcesAnswerKind:249` `BRIDGE_EMPTY_MARK:266` `BRIDGE_NOT_EMPTY_MEMORY_MARK:267` `bridgeAnswerKind:270` `SIMILAR_NOT_COMPUTED_MARK:292` `SIMILAR_NONE_MARK:293` `SIMILAR_AMBIGUOUS_MARK:295` `SIMILAR_NOT_FOUND_MARK:296` `similarAnswerKind:299` `PROJECT_NAME_NOT_FOUND_MARK:321` `PROJECT_OTHER_LAYERS_MARK:322` `PROJECT_TRULY_EMPTY_MARK:323` `projectAnswerKind:326` `DREAM_NOTHING_MARK:344` `DREAM_BUSY_MARK:345` `DREAM_NOT_STARTED_MARK:346` `dreamAnswerKind:349` `UPDATE_NOTHING_MARK:367` `UPDATE_PARTIAL_MARK:368` `UPDATE_NOT_FOUND_MARK:369` `UPDATE_NOOP_PREFIX:373` `UPDATE_MISSING_TEXT:376` `updateAnswerKind:379` `REMEMBER_LEVEL_FALLBACK_MARK:401` `REMEMBER_DROPPED_MARK:402` `REMEMBER_MERGED_MARK:403` `rememberAnswerKind:406` `SEARCH_LEVEL_NONE_MARK:427` `SEARCH_LEVEL_PARTIAL_MARK:428` `SEARCH_SCOPE_ONLY_MARK:429` `SEARCH_NO_REPLY_MARK:430` `SEARCH_EMPTY_LIB_MARK:445` `SEARCH_NO_SUCH_WORD_MARK:446` `SEARCH_NOT_RANKED_MARK:447` `SEARCH_STATUS_NONE_MARK:453` `SEARCH_MODE_BAD_MARK:454` `searchAnswerKind:457` `READ_AMBIGUOUS_MARK:486` `READ_NOT_FOUND_MARK:487` `READ_NO_REPLY_MARK:488` `readAnswerKind:491` `SLOT_KEYS:517` |
| `lib/macro/cost.js` | 10.1 | `recordCall:54` `costScope:103` `readCost:135` `costReport:230` `withCost:235` |
| `lib/macro/dreamledger.js` | 83.6 | `workspaceOfExec:20` `supersedeCommandOf:742` `readDreamPanel:1229` |
| `lib/macro/evidence.js` | 4.3 | `evidenceOn:17` `degreesOf:25` `degreeFor:48` `fetchDegrees:71` |
| `lib/macro/expiry.js` | 20.1 | `expiryOn:23` `parseExpiryHint:157` `inferExpiry:218` `expiryOf:240` `expiryClockOf:253` `expiryStateOf:270` `expiryDateOf:284` `expiryNote:295` `saveExpiry:322` `clearExpiry:340` `readExpiry:355` `readExpiries:402` `expiryNoteFor:426` `restoreExpirySnapshot:436` `expiryAfterWrite:459` |
| `lib/macro/facade.js` | 4.2 | `createFacade:15` `wrapPlugin:127` |
| `lib/macro/fakesites.js` | 4.9 | `EMPTY_DB_WAL_BYTES:15` `judgeEmptyDb:22` `judgeVersionDrift:45` `judgeConfigStale:65` `judgeMcpWorkspace:85` |
| `lib/macro/fusion.js` | 10.1 | `RRF_K:10` `graphNodesOf:29` `uidOf:65` `fuseRanked:85` `routeOf:156` `fusedText:173` |
| `lib/macro/graphfilter.js` | 7.0 | `GRAPH_FILTER_KEYS:21` `GRAPH_LEVELS:24` `graphFiltersOf:38` `projectCoversAny:70` `filterGraphNodes:91` `graphFilterNote:137` |
| `lib/macro/injectbudget.js` | 11.5 | `readInjectionBudgetPanel:78` `setInjectionBudget:131` `injectBudgetDreamReport:217` |
| `lib/macro/injectledger.js` | 49.7 | `parseInjectLog:181` `readInjectPanel:339` |
| `lib/macro/ledgerroute.js` | 5.3 | `installLedgerRoute:73` |
| `lib/macro/leverage.js` | 12.9 | `LEVERAGE_WINDOW_DEF:27` `leverageRows:60` `readLeveragePanel:150` |
| `lib/macro/linkflow.js` | 32.9 | `LINK_NOTE:20` `LINKS_SCHEMA:23` `linkArgs:49` `normalizeLinks:85` `linkDropNote:95` `saysMissing:127` `LINK_AMBIGUOUS_LINE:140` `LINK_UNAVAILABLE_LINE:142` `LINK_MISSING_LINE:144` `LINK_HIDDEN_LINE:148` `FLUSH_LINKS_BUDGET_MS:158` `FLUSH_LINKS_LIMIT:159` `FLUSH_NOW_BUDGET_MS:160` `FLUSH_NOW_LIMIT:161` `POLL_STEP_MS:164` `createLinkFlow:171` |
| `lib/macro/links.js` | 30.7 | `PENDING_REASONS:29` `REASON_ORDER:43` `reasonCounts:52` `PENDING_MAX:67` `PENDING_TTL_MS:69` `MISSING_GRACE_MS:84` `belongsToWorkspace:104` `hiddenPendingCount:115` `readPending:122` `queuePending:205` `dropPending:222` `pendingCount:235` `MIN_STEP_MS:254` `LINK_CALL_MS:265` `LINKS_PER_WRITE:275` `LINK_BATCH_MS:283` `isTimedOut:289` `describeMs:297` `withBudget:306` `flushPending:333` `pendingReport:440` `isLinkedText:507` `isSelfPairText:518` `saysMissingNodes:528` `isNotReady:542` `planFixDebts:579` `retargetPending:605` `dropDeadPending:621` |
| `lib/macro/list.js` | 20.4 | `LIST_LEVELS:24` `LIST_SORTS:25` `LIST_STATUSES:26` `LIST_DEFAULT_LIMIT:28` `LIST_MAX_LIMIT:29` `LIST_MAX_OFFSET:30` `LIST_PREVIEW_DEFAULT:31` `LIST_PREVIEW_MAX:32` `listPage:144` `libraryCounts:243` `renderListPage:330` `runList:359` `listModeNotes:364` |
| `lib/macro/neighbor.js` | 61.3 | `NEIGHBOR_DEFAULT_MAX:25` `NEIGHBOR_DEFAULT_CHARS:27` `NEIGHBOR_MIN_QUERY:29` `NEIGHBOR_SEEN_MAX:31` `NEIGHBOR_SCAN_MAX:33` `NEIGHBOR_OFFTOPIC_KEEP:45` `NEIGHBOR_OFFTOPIC_SCORE:53` `NEIGHBOR_MIN_SCORE:60` `NEIGHBOR_TAIL_RESERVE:73` `NEIGHBOR_UNRELATED_MARK:79` `NEIGHBOR_SUSPECT_TURNS:92` `NEIGHBOR_SUSPECT_MAX:94` `NEIGHBOR_SUSPECT_DECAY:101` `NEIGHBOR_FIX_MAX:107` `NEIGHBOR_FIX_KEEP_DAYS:113` `NEIGHBOR_TURN_MAX_CHARS:123` `NEIGHBOR_TURN_MIN_BLOCK:131` `NEIGHBOR_SOLO_EDGE_SCORE:141` `appendNeighborLog:155` `neighborSourceIdOf:173` `readSuspectLedger:186` `clearSuspectEdge:244` `readNeighborFixLedger:270` `recordNeighborFix:334` `readNeighborFixes:361` `dropNeighborFix:379` `readSuspectPanel:409` `NEIGHBOR_TOOL:503` `NEIGHBOR_SOURCE_KIND:505` `neighborQueryOf:513` `neighborTokens:546` `injectedIdsOf:585` `injectedCharsOf:617` `neighborBlockOf:682` `createNeighborInjector:861` |
| `lib/macro/panel.js` | 5.5 | `PANEL_BRAND:18` `panelHead:21` `panelText:28` `stripHead:39` `limitOf:59` `CARD_DETAIL_MAX:96` `cardTitle:98` |
| `lib/macro/patterns.js` | 5.4 | `PATTERN_PREFIX:9` `PATTERN_KEY_RE:10` `PATTERN_CANDIDATE_ROWS:11` `PATTERN_CANDIDATE_TASKS:12` `normalizePatternKey:15` `patternKeywordOf:23` `patternKeysOfKeywords:28` `collectPatternStats:45` `isPatternCandidate:100` `patternProgressNote:105` |
| `lib/macro/platform.js` | 9.1 | `PLATFORMS:27` `currentPlatform:35` `pathFor:44` `isWindows:48` `isMac:53` `isLinux:58` `currentArch:63` `udsMaxPathBytes:71` `normalizePathNFC:80` `browserOpenSpec:88` `macGuiPath:104` `platformName:129` `SAMPLE_HOME:140` `homeFor:150` `defaultDshHome:163` `resolveMacroHome:174` `resolveMemoryHome:186` `HOME_HINT:191` `hostFacts:197` |
| `lib/macro/portability.js` | 46.5 | `LEVELS:37` `portableDbPath:95` `nebulaDbPath:106` `splitLevelsArg:118` `collectEntries:180` `normalizeEntry:221` `readLinkRows:253` `parseNodeId:288` `workspaceKeyOf:298` `attachLinks:332` `entryToLine:361` `toJsonl:371` `humanTime:378` `toMarkdown:389` `cardIinOk:446` `luhnOk:461` `cnIdOk:479` `scanSensitive:504` `sensitiveReport:534` `importStamp:548` `parseJsonl:556` `importJsonl:748` `restoreLinks:945` `exportMemories:1031` `writeExportFile:1076` `readImportFile:1096` |
| `lib/macro/precomputed.js` | 16.6 | `hiddenSignature:67` `precomputedMode:76` `precomputedFile:81` `precomputedRuntime:135` `precomputedKey:177` `precomputedWatermark:228` `precomputedValid:242` `precomputedLookup:289` `precomputedBump:307` `precomputedStore:333` `PRECOMPUTED_HIT_THRESHOLD:389` `PRECOMPUTED_WINDOW_MS:390` |
| `lib/macro/project-registry.js` | 37.5 | `PROJECT_REGISTRY_FILE:23` `PROJECT_REGISTRY_VERSION:24` `PROJECT_ALIAS_MAX:25` `projectVariantKey:36` `isGlobalProjectName:49` `projectPathBareName:59` `projectRegistryPath:70` `readProjectRegistry:83` `writeProjectRegistry:148` `resolveProjectName:181` `projectGroups:220` `projectRepairPlan:389` `applyProjectRepair:655` `projectRepairText:728` `projectRepairSummary:826` `canonicalizeProjectField:834` `projectCanonicalNote:861` |
| `lib/macro/projectprofile.js` | 10.9 | `PROFILE_MAX_CHARS:18` `PROFILE_GROUP_ORDER:21` `profileHead:44` `versionsIn:88` `releaseVersions:105` `buildProjectProfile:136` |
| `lib/macro/projects.js` | 21.1 | `PROJECT_INDEX_LEVELS:25` `PROJECT_INDEX_LIMIT:28` `splitProjectNames:31` `projectAnchor:78` `projectAnchorLine:89` `canonicalProjectName:121` `projectIndex:136` `suggestProjects:227` `projectIndexText:256` `projectScopeText:303` `projectAliasNote:343` `projectSuggestionText:380` `projectSearchMissText:407` |
| `lib/macro/prompt.js` | 8.7 | `GUIDE_NAME:11` `GUIDE_ORDER:12` `GUIDE_MAX_CHARS:22` `GUIDE_MIN_HEADROOM:24` `GUIDE_TAIL_MARK:26` `GUIDE_TEXT:28` `NAV_TEXT:49` `guideBudget:75` `clampGuide:106` `buildFullGuide:123` |
| `lib/macro/provenance.js` | 7.0 | `provenanceOf:59` `provenanceNote:116` |
| `lib/macro/reclaim.js` | 12.5 | `SESSIONS_DIR:25` `SESSIONS_ARCHIVE_DIR:27` `SESSIONS_KEEP_DAYS:29` `SESSIONS_MAX_FILES:31` `SESSIONS_PROTECT_MS:33` `sessionsRoot:42` `stampText:50` `sessionsArchiveRoot:62` `planSessionPrune:88` `applySessionPrune:168` `reclaimText:255` |
| `lib/macro/redact.js` | 8.0 | `REDACT_MODES:17` `REDACT_TOOLS:23` `REDACT_RULE_COUNT:69` `scanSecrets:82` `redactText:114` `maybeRedact:151` |
| `lib/macro/render.js` | 1.1 | `errText:9` `renderToolText:15` |
| `lib/macro/revisions.js` | 20.6 | `dropPrivateEraHistory:106` `resyncValidityCurrent:131` `currentRow:164` `applyPatches:228` `appendTo:253` `shrinkGuard:265` `REWRITE_MIN:284` `rewriteGuard:286` `saveRevision:301` `revisionCount:367` `listRevisions:379` `revisionRecord:403` `revisionContent:424` `revisionNote:436` |
| `lib/macro/secret.js` | 6.1 | `secretKindLabel:46` `recordSecretHits:62` `secretNote:87` `importSecretNote:115` |
| `lib/macro/shared.js` | 8.3 | `LEVELS:10` `PROJECT_SUBCATEGORIES:15` `TEXT_OUT:21` `hiddenHit:30` `shapeOf:52` `shapeArgError:60` `boolArg:74` `safeJson:86` `pick:95` `countParam:117` `neighborSection:150` `neighborGapNote:164` |
| `lib/macro/shortid.js` | 5.2 | `SHORT_ID_MIN:28` `shortIdsOf:39` `shortenId:85` |
| `lib/macro/slots.js` | 12.3 | `clausesOf:64` `timeOnlyOf:72` `timeInOf:80` `conclusionOf:86` `slotsOf:100` `SLOT_LABELS:152` `slotsLineOf:160` `saveSlots:187` `deleteSlots:216` `readSlots:232` `slotsNote:277` |
| `lib/macro/snapshot.js` | 54.4 | `sqliteAvailable:70` `sqliteReason:75` `SNAPSHOT_KEEP:88` `SNAPSHOT_GAP_MS:90` `stampOf:97` `snapshotDir:113` `listSnapshots:147` `pruneSnapshots:174` `dataMtimeOf:195` `takeSnapshot:214` `VERSION_KEEP:294` `versionDir:297` `listVersionArchives:344` `pluginVersion:390` `archiveVersion:405` `humanBytes:468` `restoreHint:484` `SNAPSHOT_LEVELS:520` `openReadOnly:523` `withReadOnly:566` `readShape:584` `shapeDiff:622` `pickSnapshot:641` `compareWithLive:684` `pickByStamp:808` `restorePlan:837` `restoreMissingNote:937` `levelTally:946` `compareLines:965` `snapshotScope:1017` `humanStamp:1026` `readSnapshotPanel:1046` `createSnapshotGuard:1164` |
| `lib/macro/spend.js` | 15.0 | `WASTE_MIN_HITS:35` `readSpend:86` `readSpendPanel:165` |
| `lib/macro/store.js` | 12.1 | `macroHome:31` `dirKeyOf:50` `ledgerPath:67` `pendingPath:72` `neighborSeenPath:86` `neighborSuspectPath:102` `neighborFixesPath:116` `NEIGHBOR_SEEN_MAX_IDS:128` `pruneNeighborSeen:145` `readJsonlDetail:209` `readJsonl:244` `appendJsonlDetail:253` `appendJsonl:259` |
| `lib/macro/supersede.js` | 20.8 | `SUPERSEDE_ROWS:21` `SUPERSEDE_MAX:22` `SUPERSEDE_SIM:23` `SUPERSEDE_REPEAT:24` `tokensOf:46` `conflictOf:192` `supersedeMode:236` `shortenerFor:250` `conflictCandidatesOf:262` `supersedeSuggestNote:311` `supersedeApplyLead:324` `DUP_HEAD:343` `DUP_TITLE:346` `duplicateCandidatesOf:356` `supersedeAdvice:396` |
| `lib/macro/tokencost.js` | 5.4 | `COST_SHOW_MIN:24` `COST_HINT_MIN:27` `BUDGET_MIN:30` `estTokens:33` `fmtTokens:41` `budgetOf:56` `costSentence:93` `readCostTail:102` |
| `lib/macro/tools.js` | 5.3 | `createUnifiedTools:87` `createAliasTools:107` |
| `lib/macro/topicpages.js` | 14.0 | `TOPIC_MIN_SHARED_KEYWORDS:30` `TOPIC_MIN_MEMBERS:31` `TOPIC_MIN_GRAPH_LINKS:32` `TOPIC_PAGE_MEMBER_MAX:41` `TOPIC_TITLE_MAX:43` `TOPIC_SUMMARY_MAX:45` `topicPagesMode:48` `keywordsOf:65` `topicRowsOf:114` `sharedKeywords:139` `buildTopicPages:162` `pageBytesOf:271` `coveredBytesOf:281` `inflateRatioOf:294` `topicNavOf:304` |
| `lib/macro/tree.js` | 8.0 | `treeOf:47` `treeNote:148` |
| `lib/macro/visibility.js` | 6.2 | `ownerStoreFor:59` `recordOwnerFor:76` `touchOwnerFor:95` `visibilityFor:111` `withVisibility:142` `hiddenHit:158` |
| `lib/macro/vocab.js` | 11.3 | `VOCAB_LEVELS:20` `VOCAB_INDEX_LIMIT:23` `MIN_SUGGEST_SCORE:30` `keywordsOf:41` `cleanTerm:59` `termScore:128` `vocabIndex:162` `suggestTerms:247` `termMissText:273` |
| `lib/macro/why.js` | 16.0 | `buildWhy:168` |
| `lib/mcp/server.js` | 8.2 | `serveStdio:43` |
| `lib/mcp/stdio.js` | 5.5 | `versionOf:27` `workspaceOf:37` `startMcp:62` `main:119` |
| `lib/rerank/download.js` | 3.3 | `FILES:19` `CJK_REPO:28` `CJK_FILES:29` `downloadModel:57` |
| `lib/rerank/provider.js` | 29.5 | `defaultModelDir:29` `sharedModelRoot:46` `modelCandidates:58` `resolveModelDir:70` `defaultCjkModelDir:81` `cjkModelCandidates:90` `resolveCjkModelDir:100` `textModeOf:113` `pairText:121` `skipReasonOf:162` `pickRerankLang:180` `createRerank:186` `RERANK_DEPTH_FACTOR:554` `capRerankHits:555` |
| `lib/rerank/runtime.js` | 9.8 | `MODEL_FILES:18` `SP_MODEL_FILES:27` `tokenizerKindOf:34` `modelFilePathOf:45` `modelFilesOf:58` `modelReady:61` `openRuntime:117` |
| `lib/rerank/tokenizer.js` | 6.9 | `WordPieceTokenizer:109` |
| `lib/ui/page.js` | 21.8 | `PAGE_HTML:11` |
| `lib/ui/server.js` | 8.7 | `startUi:79` |

## 4. 工具面（memory_* 注册点）

| 工具 | 位置 |
| --- | --- |
| `memory_admin` | `lib/macro/defs/admin.js:750` |
| `memory_audit` | `lib/macro/defs/audit.js:971` |
| `memory_dream` | `lib/macro/defs/dream.js:48` |
| `memory_link` | `lib/macro/defs/link.js:296` |
| `memory_project` | `lib/macro/defs/project.js:407` |
| `memory_read` | `lib/macro/defs/read.js:43` |
| `memory_remember` | `lib/macro/defs/remember.js:513` |
| `memory_search` | `lib/macro/defs/search.js:1639` |
| `memory_update` | `lib/macro/defs/update.js:97` |

## 5. HTTP 路由面

| 提供方 | 方法 | 路由 | 注册点 |
| --- | --- | --- | --- |
| nebula | POST | `/unlock` | `vendor/dsh-memory-nebula/lib/host/http.js:728` |
| nebula | GET | `/diagnostics` | `vendor/dsh-memory-nebula/lib/host/http.js:833` |
| nebula | GET | `/progress` | `vendor/dsh-memory-nebula/lib/host/http.js:866` |
| nebula | GET | `/ping` | `vendor/dsh-memory-nebula/lib/host/http.js:880` |
| nebula | GET | `/graph` | `vendor/dsh-memory-nebula/lib/host/http.js:900` |
| nebula | GET | `/node` | `vendor/dsh-memory-nebula/lib/host/http.js:943` |
| nebula | GET | `/recall` | `vendor/dsh-memory-nebula/lib/host/http.js:957` |
| nebula | GET | `/path` | `vendor/dsh-memory-nebula/lib/host/http.js:976` |
| nebula | GET | `/overview` | `vendor/dsh-memory-nebula/lib/host/http.js:990` |
| nebula | GET | `/project` | `vendor/dsh-memory-nebula/lib/host/http.js:998` |
| nebula | GET | `/hygiene` | `vendor/dsh-memory-nebula/lib/host/http.js:1006` |
| nebula | GET | `/mutes` | `vendor/dsh-memory-nebula/lib/host/http.js:1013` |
| nebula | GET | `/star/regions` | `vendor/dsh-memory-nebula/lib/host/http.js:1019` |
| nebula | GET | `/events` | `vendor/dsh-memory-nebula/lib/host/http.js:1025` |
| nebula | POST | `/link` | `vendor/dsh-memory-nebula/lib/host/http.js:1046` |
| nebula | POST | `/unlink` | `vendor/dsh-memory-nebula/lib/host/http.js:1055` |
| nebula | POST | `/mute` | `vendor/dsh-memory-nebula/lib/host/http.js:1063` |
| nebula | POST | `/unmute` | `vendor/dsh-memory-nebula/lib/host/http.js:1072` |
| nebula | GET | `/bridge` | `vendor/dsh-memory-nebula/lib/host/http.js:1083` |
| nebula | GET | `/sources` | `vendor/dsh-memory-nebula/lib/host/http.js:1115` |
| nebula | POST | `/ingest` | `vendor/dsh-memory-nebula/lib/host/http.js:1119` |
| nebula | GET | `/ledger` | `vendor/dsh-memory-nebula/lib/host/http.js:1140` |
| nebula | GET | `/export` | `vendor/dsh-memory-nebula/lib/host/http.js:1147` |
| nebula | GET | `/share` | `vendor/dsh-memory-nebula/lib/host/http.js:1159` |
| nebula | POST | `/refresh` | `vendor/dsh-memory-nebula/lib/host/http.js:1189` |
| nebula | GET | `/blueprint/templates` | `vendor/dsh-memory-nebula/lib/host/http.js:1226` |
| nebula | POST | `/blueprint/from-template` | `vendor/dsh-memory-nebula/lib/host/http.js:1230` |
| nebula | GET | `/blueprint/trash` | `vendor/dsh-memory-nebula/lib/host/http.js:1237` |
| nebula | POST | `/blueprint/node` | `vendor/dsh-memory-nebula/lib/host/http.js:1265` |
| nebula | POST | `/blueprint/restore` | `vendor/dsh-memory-nebula/lib/host/http.js:1277` |
| nebula | GET | `/blueprint/preview` | `vendor/dsh-memory-nebula/lib/host/http.js:1285` |
| nebula | GET | `/blueprint/export` | `vendor/dsh-memory-nebula/lib/host/http.js:1291` |
| nebula | POST | `/blueprint/import` | `vendor/dsh-memory-nebula/lib/host/http.js:1297` |
| nebula | POST | `/blueprint/duplicate` | `vendor/dsh-memory-nebula/lib/host/http.js:1304` |
| nebula | POST | `/blueprint/reorder` | `vendor/dsh-memory-nebula/lib/host/http.js:1312` |
| nebula | GET | `/blueprint/candidates` | `vendor/dsh-memory-nebula/lib/host/http.js:1321` |
| nebula | POST | `/blueprint/adopt` | `vendor/dsh-memory-nebula/lib/host/http.js:1335` |
| nebula | GET | `/blueprint/publishes` | `vendor/dsh-memory-nebula/lib/host/http.js:1343` |
| nebula | POST | `/blueprint/rollback` | `vendor/dsh-memory-nebula/lib/host/http.js:1351` |
| nebula | POST | `/blueprint/publish` | `vendor/dsh-memory-nebula/lib/host/http.js:1363` |

## 6. 数据模型（CREATE TABLE 事实）

| 文件 | 角色 | 表（名称:行号） |
| --- | --- | --- |
| `vendor/meow-memory/lib/index.js` | meow 七层记忆库与工具实现 | soul:579 · user:580 · project:581 · fact:584 · lesson:586 · topic:589 · rules:592 · dream_log:701 · windows:710 · dream_meta:721 · dream_skip:725 · <REVISION_EXPIRY_TABLE>:11357 · <REVISION_TABLE>:11398 · <VALIDITY_TABLE>:11471 |
| `vendor/dsh-memory-nebula/lib/host/store.js` | nebula 只读索引 sidecar | links:37 · meta:45 · cache:49 · events:54 · mutes:61 · blueprints:68 · blueprint_nodes:78 · blueprint_publishes:97 · star_regions:108 |

## 7. 前端与产物

| 文件 | KB | 说明 |
| --- | --- | --- |
| `lib/client.js` | 260.3 | 由 `build.mjs` 拼接生成，禁止手改 |
| `vendor/dsh-memory-nebula/lib/web/app.js` | 219.6 | 星图单页应用（同源 iframe） |
| `vendor/dsh-memory-nebula/lib/web/api.js` | 18.6 | 前端 API 封装（写操作受 snapshotNo 拦截） |

## 8. 验证面

- 探针：`tools/probe-*.mjs` 共 206 支；全量入口 `node tools/check-all.mjs`，判据源 `tools/criteria.mjs`。
- 构建：`node build.mjs` 生成 `lib/client.js`；`node tools/build-dual.mjs`、`node tools/build-sea.mjs` 负责发行包。
- 同步：`node tools/sync-trees.mjs`（工作树 ↔ 实装目录，`--apply` 才写）。

## 9. 文档面

| 文档 | KB |
| --- | --- |
| `docs/ARCHITECTURE.md` | 25.9 |
| `docs/BENCH-ZH.md` | 19.8 |
| `docs/BLUEPRINT.md` | 14.3 |
| `docs/CHANGELOG.md` | 932.2 |
| `docs/CLAIMS-MATRIX.md` | 8.1 |
| `docs/CONTRIBUTING.md` | 7.1 |
| `docs/DECISIONS.md` | 19.6 |
| `docs/DEVELOPMENT.md` | 14.0 |
| `docs/EVAL-CLAIMS.md` | 329.4 |
| `docs/GLOSSARY.md` | 16.1 |
| `docs/INTERNAL.md` | 2541.5 |
| `docs/INTRO.md` | 9.5 |
| `docs/LIFECYCLE.md` | 2.3 |
| `docs/MAC.md` | 12.2 |
| `docs/NEBULA-UI-CONSTRAINTS.md` | 10.9 |
| `docs/ONBOARDING.md` | 7.8 |
| `docs/OPERATIONS.md` | 13.3 |
| `docs/PLAN-0.4.md` | 60.5 |
| `docs/PLAN-0.6.md` | 194.1 |
| `docs/PLAN-AUDIT.md` | 80.4 |
| `docs/PLAN-BLUEPRINT-UI.md` | 133.1 |
| `docs/PLAN-COMMERCIAL.md` | 67.9 |
| `docs/PLAN-GAIN.md` | 41.1 |
| `docs/PLAN-HISTORY.md` | 5.6 |
| `docs/PLAN-LOCOMO.md` | 22.4 |
| `docs/PLAN-MAC.md` | 9.6 |
| `docs/PLAN-MULTI-AGENT.md` | 90.9 |
| `docs/PLAN-NEBULA-UI.md` | 26.9 |
| `docs/PLAN-NEBULA.md` | 29.8 |
| `docs/PLAN-RECALL.md` | 27.9 |
| `docs/PLAN-SCORE.md` | 66.4 |
| `docs/PLAN-SECURITY.md` | 41.7 |
| `docs/PLAN-SETTINGS.md` | 31.5 |
| `docs/PLAN-UNIVERSAL.md` | 33.4 |
| `docs/PLAN-W5.md` | 31.2 |
| `docs/READINGS.md` | 29.6 |
| `docs/README.md` | 6.8 |
| `docs/RECALL-SCHEMA.md` | 10.7 |
| `docs/REJECTED.md` | 11.1 |
| `docs/RELEASE.md` | 15.7 |
| `docs/SECURITY.md` | 10.2 |
| `docs/TESTING.md` | 10.9 |
