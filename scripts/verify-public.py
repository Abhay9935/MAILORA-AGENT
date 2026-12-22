"""Check only the public pages required by the current Mailora review."""
from urllib.request import urlopen, Request

site = "https://mailora-agent.pages.dev"
expected = {
    "/about": ["Mailora", 'href="/privacy"', 'href="/terms"', "Gmail"],
    "/privacy": ["Google", "erase", "Faster alerts", "encrypted mobile export", "personal connections", "file stays on"],
    "/permissions": ["Connect Gmail", "Calendar", "Contacts", "Drive", "Stop sharing", 'href="/privacy"'],
    "/terms": ["Mailora"],
    "/googlebe92de866fd88736.html": ["google-site-verification: googlebe92de866fd88736.html"],
}
for path, required in expected.items():
    with urlopen(Request(site + path, headers={"User-Agent":"Mailora-Review/1.0"}), timeout=15) as page:
        html = page.read().decode()
        if page.geturl() != site + path or not all(text in html for text in required):
            raise RuntimeError("Review " + path)
        print(path, page.status, "content checked")
print("Public pages only. Confirm brand and scope approval in Google's Verification Centre.")
