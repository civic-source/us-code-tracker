"""GX presentation checks on the canonical report's evidence rows."""

import os


COLUMNS = (
    "dataset", "unit", "provision", "version", "rule", "rule_version",
    "source_sha256", "source_locator", "severity", "expected", "observed",
    "numerator", "denominator", "disposition",
)


# One selected provision contributes one comparison to this version of the report.
ROW_OUTCOMES = {
    "verified": (1, 1, "info"),
    "verified_missing": (1, 1, "error"),
    "mismatch": (1, 1, "error"),
    "edition_mismatch": (0, 1, "info"),
    "unsupported": (0, 1, "info"),
    "acquisition_gap": (0, 1, "info"),
    "stale": (0, 1, "info"),
    "intentional_absence": (0, 0, "info"),
    "out_of_scope": (0, 0, "info"),
}


def validate(rows):
    """Validate submitted evidence without modifying rows or persisting a GX context."""
    os.environ["GX_ANALYTICS_ENABLED"] = "false"
    import great_expectations as gx
    import pandas as pd
    from great_expectations.data_context.types.base import ProgressBarsConfig

    if not all(isinstance(row, dict) for row in rows):
        return {"success": False, "failed": ["finding_object"]}
    frame = pd.DataFrame.from_records(rows)
    frame["_outcome_matches"] = [
        isinstance(row.get("disposition"), str) and ROW_OUTCOMES.get(row["disposition"]) == (
            row.get("numerator"), row.get("denominator"), row.get("severity")
        )
        for row in rows
    ]
    frame["_has_text_evidence"] = [
        any(isinstance(row.get(key), str) and row[key].strip() for key in ("expected", "observed"))
        for row in rows
    ]
    context = gx.get_context(mode="ephemeral")
    context.variables.progress_bars = ProgressBarsConfig(globally=False)
    source = context.data_sources.add_pandas(name="report")
    asset = source.add_dataframe_asset(name="evidence")
    batch = asset.add_batch_definition_whole_dataframe("scope").get_batch(
        batch_parameters={"dataframe": frame}
    )
    rules = gx.expectations
    schema = rules.ExpectTableColumnsToMatchSet(column_set=list(COLUMNS), exact_match=False)
    if not batch.validate(schema).success:
        return {"success": False, "failed": ["columns"]}

    suite = gx.ExpectationSuite(name="evidence_checks")
    for name, expectation in row_expectations(rules).items():
        expectation.meta = {"check": name}
        suite.add_expectation(expectation)
    result = batch.validate(suite)
    failed = [r.expectation_config.meta["check"] for r in result.results if not r.success]
    return {"success": bool(result.success), "failed": failed}


def row_expectations(rules):
    expectations = {
        "disposition_coverage_and_severity": rules.ExpectColumnValuesToBeInSet(
            column="_outcome_matches", value_set=[True]
        ),
        "text_evidence": rules.ExpectColumnValuesToBeInSet(
            column="_has_text_evidence", value_set=[True]
        ),
        "unique_identity": rules.ExpectCompoundColumnsToBeUnique(
            column_list=["dataset", "unit", "provision", "version", "rule",
                         "rule_version"]
        ),
        "artifact_digest": rules.ExpectColumnValuesToMatchRegex(
            column="source_sha256", regex=r"^[0-9a-f]{64}$"
        ),
        "coverage_bounds": rules.ExpectColumnPairValuesAToBeGreaterThanB(
            column_A="denominator", column_B="numerator", or_equal=True
        ),
    }
    for column in ("expected", "observed"):
        expectations[f"text.{column}"] = rules.ExpectColumnValuesToBeOfType(
            column=column, type_="str"
        )
    for column in COLUMNS:
        expectations[f"present.{column}"] = rules.ExpectColumnValuesToNotBeNull(column=column)
    for column in ("dataset", "unit", "provision", "version", "rule", "rule_version",
                   "source_locator", "severity", "disposition"):
        expectations[f"nonblank.{column}"] = rules.ExpectColumnValuesToMatchRegex(
            column=column, regex=r"\S"
        )
    for column in ("numerator", "denominator"):
        expectations[f"integer.{column}"] = rules.ExpectColumnValuesToBeOfType(
            column=column, type_="int64"
        )
        expectations[f"nonnegative.{column}"] = rules.ExpectColumnValuesToBeBetween(
            column=column, min_value=0
        )

    return expectations
