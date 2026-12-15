"""Inspect the four routes without hydration. Only local and staging GETs."""
import hashlib
import sys
from html.parser import HTMLParser
from pathlib import Path
from subprocess import check_output

ORIGIN = "https://sendmynotes.com"
TARGET = {"local": "http://127.0.0.1:3143",
          "staging": "https://staging.sendmynotes.com",
          "backend": "https://sendmynotes-staging--sendmynotes-staging.us-central1.hosted.app"}[
              sys.argv[1] if len(sys.argv) > 1 else "local"]


def fetch(path):
    return check_output(["curl", "--fail", "--silent", "--show-error", "--max-time", "60",
                         "-A", "facebookexternalhit/1.1", TARGET + path])


class Preview(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tags = {}

    def handle_starttag(self, tag, attrs):
        fields = dict(attrs)
        if tag == "link" and fields.get("rel") == "canonical":
            self.tags["canonical"] = fields["href"]
        if tag == "meta":
            key = fields.get("property") or fields.get("name")
            self.tags[key] = fields.get("content", "")


for route, image, w, h in [
    ("/send/group/christmas-thank-you", "/presets/thank-you-laurel-wreath.jpg", 1275, 1650),
    ("/thank-you/wedding", "/wedding/hero-wedding-photo.jpg", 680, 880),
    ("/thank-you/kids-birthday", "/presets/birthday-balloons.jpg", 896, 1200),
    ("/send/group", "/presets/thinking-of-you-misty-pines.jpg", 1275, 1650),
]:
    preview = Preview()
    preview.feed(fetch(route).decode())
    tags = preview.tags
    assert tags["canonical"] == tags["og:url"] == ORIGIN + route
    assert "noindex" in tags["robots"] and "nofollow" in tags["robots"]
    assert tags["og:image"] == tags["twitter:image"] == ORIGIN + image, tags["og:image"]
    assert tags["og:image:width"] == str(w) and tags["og:image:height"] == str(h)
    assert tags["og:image:alt"] and tags["og:image:type"] == "image/jpeg"
    assert hashlib.sha256(fetch(image)).digest() == hashlib.sha256(Path("public" + image).read_bytes()).digest()
    print("PASS", TARGET + route, image, w, h)
