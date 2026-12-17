# Frozen quality-triage evaluation corpus

The unit of review is a named comparison between source evidence and an observed artifact. The held-out set has eight comparisons across three source groups. Two additional calibration comparisons use a separate authored source. The corpus is retrospective: the historical cases and source-qualified controls were already public when the labels were frozen. This is a small regression study with known answers. It does not estimate performance on previously unseen legal data.

[Corpus and labels](corpus.json), [split](split.json), [baseline and reviewer rubric](rubric.json), and [frozen SHA-256 values](freeze.json) identify the experiment. Every referenced input has its own byte digest. The fixed rubric also pins the independent oracle. A different corpus, split, rubric or baseline version requires another freeze before scoring. Related variants share their split; no source file or group is shared between calibration and holdout.

[`uslm_fidelity_412.py`](uslm_fidelity_412.py) is the exact original evaluator pinned by the rubric. The frozen replay verifies those bytes before importing that module; it never imports the active fidelity verifier. Do not edit this archived evaluator. A different evaluator requires a separately reviewed cohort version and freeze, not a hash update to this one.

| Cases | Origin and independently assigned truth |
| --- | --- |
| cal-a, cal-b | Authored queue example. The clean output preserves two short paragraphs. The mutation swaps their order. Both remain calibration-only. |
| hold-a | Historic stored § 1002 fragment. Its operative and credit lanes matched but its editorial notes were absent in the independent original-member comparison. |
| hold-b | Historic stored § 1004 fragment. Its operative opening and editorial material were absent. The source's inline footnote also remains structurally unqualified; that limitation supplies no additional labeled defect. |
| hold-c, hold-d | Two pinned complete-page controls for § 1002 and the joint §§ 1008–1009 repeal record. Both passed their independent original-member comparisons. Their HTML is synthetic. |
| hold-e, hold-f | Authored filing example. Both outputs retain the same text in the same order. One moves the continuation outside subsection (a); the other keeps it under its source parent. |
| hold-g, hold-h | The 2025RS Maryland inventory declares two section excerpts. The complete observation contains both actual local byte digests. The paired controlled mutation withholds only § 1–102’s entry in the observed capture. Its label is a local acquisition defect. |

The historic stored fragments were rendered from immutable content-data commit `7297bf86fe00c0f850e1da9df5af5a03383fea70`. The source-derived XML retains exact ranges from the OLRC PL 119-142 original member. The corpus binds both source and page witnesses to their receipts. [Federal source and rendering provenance](../quality_fixtures/README.md). The Maryland control uses exact provision names and SHA-256 values calculated from the two retained statutory excerpts. [State source, rights and local coverage](../maryland_fixtures/README.md).

All variants of federal evidence, including clean and defective renderings of the same section, stay on the holdout side. Maryland's pair and the synthetic hierarchy pair stay together as well. A record is counted once if at least one prespecified symptom is detected. For a clean case, a qualified defect flag counts as a false positive. Evaluate seeded misses separately by type and show denominators. Cases with unsupported-only evidence cannot establish a clean result.

The predeclared human-review protocol separates claim support, disposition and time in the two arms. Retain null for unavailable measurements. A scripted draft or transport smoke test cannot establish how a model performs or how long a human reviewer takes. Keep gold labels, symptoms, rubric conclusions, and scored outputs out of any model prompt.
