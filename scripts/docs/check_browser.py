"""Exercise the built documentation in Chromium through a local HTTP server."""

import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import Page, expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
SIDEBAR = ".md-sidebar--secondary"
BASE = "/ArchiNest"


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:
        pass


def check_layout(page: Page) -> None:
    for width in (360, 768, 1024, 1440):
        page.set_viewport_size({"width": width, "height": 900})
        for path in (
            "/",
            "/api_reference/",
            "/api_reference/adapters/",
            "/getting-started/installation/",
            "/getting-started/complete_user_example/",
            "/tutorials/production/",
        ):
            page.goto(f"{BASE}{path}")
            expect(page.locator("article h1").first).to_be_visible()
            overflow = page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
            if overflow > 1:
                raise SystemExit(f"{path} at {width}px overflows by {overflow}px")


def check_diagrams(page: Page) -> None:
    page.goto(f"{BASE}/getting-started/concepts/")
    expect(page.locator("pre.mermaid")).to_have_count(0, timeout=15000)


def check_search(page: Page) -> None:
    page.goto(f"{BASE}/api_reference/")
    page.get_by_role("button", name="Search documentation").click()
    page.get_by_role("combobox", name="Search").fill("RedisAdapter")
    result = page.locator('[role="listbox"]').get_by_text("RedisAdapter", exact=False).first
    expect(result).to_be_visible(timeout=15000)


def check_outline(page: Page) -> None:
    page.goto(f"{BASE}/api_reference/adapters/redis/")
    sidebar = page.locator(SIDEBAR)
    port = sidebar.get_by_role("link", name="RedisPort", exact=True)
    expect(port).to_be_hidden()
    toggle = sidebar.get_by_role("button", name="Subsections of Ports", exact=True)
    toggle.press("Enter")
    expect(port).to_be_visible()
    toggle.press("Space")
    expect(port).to_be_hidden()
    page.goto(f"{BASE}/api_reference/adapters/redis/#redis.RedisPort.ping")
    expect(sidebar.locator('a[href$="#redis.RedisPort.ping"]')).to_be_visible()


def check_mobile(page: Page) -> None:
    page.set_viewport_size({"width": 390, "height": 844})
    page.emulate_media(color_scheme="dark")
    page.goto(f"{BASE}/")
    page.get_by_role("button", name="Search documentation").click()
    search = page.get_by_role("combobox", name="Search")
    expect(search).to_be_visible()
    search.press("Escape")


def main() -> None:
    with TemporaryDirectory() as directory:
        (Path(directory) / BASE.strip("/")).symlink_to(ROOT / "site")
        handler = partial(QuietHandler, directory=directory)
        with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, sync_playwright() as playwright:
            Thread(target=server.serve_forever, daemon=True).start()
            try:
                browser = playwright.chromium.launch(executable_path=os.getenv("CHROME_BIN"))
                page = browser.new_page(base_url=f"http://127.0.0.1:{server.server_port}", reduced_motion="reduce")
                for check in (check_layout, check_diagrams, check_search, check_outline, check_mobile):
                    check(page)
                    print(f"{check.__name__} passed")
                browser.close()
            finally:
                server.shutdown()


if __name__ == "__main__":
    main()
