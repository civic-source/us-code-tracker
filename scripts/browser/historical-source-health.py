"""Check the bounded historical reader and its actual download on a local static build."""
import argparse
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[2]
COLLECTION = "olrc-pilot-5264964aa90d521b91e8c9f4fbe6a5e252eae8e2b7a65f091bb408bf2706c0ad"
ROUTE = f"history/collection/{COLLECTION}/18/1001/"
SIZES = ((390, 844), (1440, 900))


def source_witness(html):
    fixtures = ROOT / "scripts/__tests__/fixtures/genuine-olrc"
    provenance = json.loads((fixtures / "provenance.json").read_bytes())
    record = next(item for item in provenance["records"]
                  if item["releaseId"] == "pl-119-142" and item["section"] == "1001")
    with TemporaryDirectory() as tmp:
        path = Path(tmp) / "reader.html"
        path.write_bytes(html)
        run = subprocess.run(
            [sys.executable, "-B", str(ROOT / "scripts/python/uslm_fidelity.py"), "--xml",
             str(fixtures / record["fixture"]), "--html", str(path), "--section", "/us/usc/t18/s1001",
             "--expected-source-sha256", record["fixtureSha256"]],
            text=True, capture_output=True, timeout=20,
        )
    assert run.returncode in (0, 1), run.stderr
    return run.returncode, json.loads(run.stdout)


def continuation_text():
    witnesses = ROOT / "packages/transformer/src/__tests__/fixtures/pl-119-142-witnesses.json"
    return next(item["continuation"] for item in json.loads(witnesses.read_bytes())["sections"]
                if item["section"] == "1001")


def detached_control(page, clean, expected):
    html = page.locator("#current-statute-body").evaluate("""(body, literal) => {
        const clone = body.cloneNode(true);
        const parent = clone.querySelector('#subsec-a');
        const children = [...parent.children].filter(p => p.tagName === 'P' && p.textContent === literal);
        if (children.length !== 1) throw Error('Missing unique attached continuation');
        parent.after(children[0]);
        return clone.outerHTML;
    }""", expected)
    code, changed = source_witness(html.encode())
    assert code == 1 and not changed["accepted"]
    assert changed["canonical_text_sha256"] == clean["canonical_text_sha256"]
    reasons = [issue["reason"] for issue in changed["issues"]]
    assert "continuation_parent_or_count" in reasons, reasons


def visible_fields(panel, width):
    fields = {}
    for label in panel.locator("dt").all():
        value = label.locator("xpath=following-sibling::*[1]")
        expect(value).to_be_visible()
        for element in (label, value):
            bounds = element.bounding_box()
            assert bounds and bounds["x"] >= -1 and bounds["x"] + bounds["width"] <= width + 1
            assert element.evaluate("(e) => e.scrollWidth <= e.clientWidth + 1"), element.inner_text()
        fields[label.inner_text()] = value.inner_text()
    return fields


def compare_download(page, panel, base, fields):
    pins = json.loads((ROOT / "data/olrc-history-pilot/source-pins.json").read_bytes())["sources"]
    source = next(item for item in pins if item["releaseId"] == "pl-119-142")
    link = panel.get_by_role("link", name="Download source evidence (JSON)")
    expect(link).to_have_attribute("href", urlsplit(base).path + ROUTE + "source-evidence.json")
    source_link = page.get_by_role("link", name="Original OLRC archive for this exact edition")
    expect(source_link).to_be_visible()
    source_link.focus()
    page.keyboard.press("Tab")
    expect(link).to_be_focused()
    with page.expect_download() as pending:
        page.keyboard.press("Enter")
    download = pending.value
    assert download.failure() is None
    evidence = json.loads(download.path().read_bytes())
    assert evidence["edition"] == source["publisherEdition"]
    assert evidence["collectionId"] == COLLECTION and evidence["sectionIdentifier"] == "/us/usc/t18/s1001"
    assert evidence["releaseId"] == source["releaseId"]
    assert evidence["archiveUrl"] == source["requestedUrl"]
    assert evidence["archiveSha256"] == source["archive"]["sha256"]
    assert evidence["memberSha256"] == source["member"]["sha256"]
    assert evidence["lastSuccessfulObservation"] == fields["Last successful acquisition"] == source["retrievedAt"]
    assert evidence["publisher"] == fields["Publisher"] == source["publisher"]
    assert evidence["freshness"] == fields["Freshness"].lower() == "unknown"
    assert evidence["acquisition"] == fields["Acquisition"].lower() == "succeeded"
    assert evidence["check"] == "complete_no_findings" and "Complete with no findings" in fields["Source check"]
    assert evidence["checkScope"] == "text-lanes-and-list-placement-v1"
    counts = evidence["coverage"]
    assert (counts["checked"], counts["total"]) == (3, source["canonicalProvisionCount"])
    assert f'3 of {counts["total"]} {counts["scope"]}' in fields["Coverage"]
    assert "Tables" in evidence["unqualified"] and "Footnotes" in evidence["unqualified"]
    assert all(item in fields["Outside this check"] for item in evidence["unqualified"])
    expect(source_link).to_have_attribute("href", evidence["archiveUrl"])
    expect(page.get_by_text("Retained publisher edition: " + evidence["edition"])).to_be_visible()
    return evidence


def reader_case(browser, base, width, height):
    context = browser.new_context(java_script_enabled=False, viewport={"width": width, "height": height})
    try:
        context.route("**/*", lambda route: route.continue_() if urlsplit(route.request.url).netloc
                      == urlsplit(base).netloc else route.abort())
        page = context.new_page()
        response = page.goto(base + ROUTE)
        assert response and response.status == 200
        expect(page.get_by_role("heading", name="18 U.S.C. §1001", exact=False)).to_be_visible()
        panel = page.get_by_role("region", name="Source health and coverage")
        expect(panel).to_be_visible(timeout=2000)
        expect(panel.get_by_role("heading", level=2)).to_be_visible()
        fields = visible_fields(panel, width)
        evidence = compare_download(page, panel, base, fields)
        literal = continuation_text()
        continuation = page.locator("#subsec-a").get_by_text(literal, exact=True)
        expect(continuation).to_be_visible()
        continuation.scroll_into_view_if_needed()
        box = continuation.bounding_box()
        assert box and box["width"] > 0 and box["x"] >= -1 and box["x"] + box["width"] <= width + 1
        if width == SIZES[0][0]:
            code, clean = source_witness(response.body())
            assert code == 0 and clean["accepted"], clean["issues"]
            detached_control(page, clean, literal)
        peers = page.get_by_role("navigation", name="Independently checked provisions in this same edition")
        peers.get_by_role("link", name="18 U.S.C. §111", exact=True).click()
        expect(page).to_have_url(base + f"history/collection/{COLLECTION}/18/111/")
        expect(page.locator("#current-statute-body")).to_have_attribute("data-release-id", "pl-119-142")
        expect(page.get_by_role("region", name="Source health and coverage")).to_have_count(0)
        page.go_back()
        expect(panel).to_be_visible()
        return {"width": width, "height": height, "javascript": False, "coverage": evidence["coverage"],
                "edition": evidence["edition"], "collection": evidence["collectionId"]}
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", required=True, help="Local static preview base including the site prefix")
    parser.add_argument("--executable", help="Installed Chromium executable")
    args = parser.parse_args()
    base = args.base.rstrip("/") + "/"
    if urlsplit(base).scheme not in {"http", "https"} or urlsplit(base).hostname not in {
            "localhost", "127.0.0.1", "::1"}:
        parser.error("--base must be a local static preview")
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=args.executable)
        try:
            for width, height in SIZES:
                print(json.dumps(reader_case(browser, base, width, height), sort_keys=True))
        finally:
            browser.close()


if __name__ == "__main__":
    main()
