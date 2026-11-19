"""Generate a read-only, *fictional* operator snapshot from a disposable pilot DB.

Creates NO real customer inventory. Never opens the installed SMD data profile.
The JSON is unencrypted and can be served to anyone able to reach a dev server:
only synthesize fictional data here, never customer data or actual documents.
"""
from __future__ import annotations

import argparse
from pathlib import Path
import json
import os
import tempfile

from v2.operator.read_model import InventoryReadModel
from v2.persistence.jangad_store import JangadPilotStore, PilotArticle, StockConflict


OUTPUT = Path(__file__).resolve().parent / "web" / "public" / "pilot-data.json"


def build_fictional_snapshot() -> dict:
    with tempfile.TemporaryDirectory(prefix="smd-v2-fictional-workbench-") as folder:
        store = JangadPilotStore.create_new(Path(folder) / "fictional.sqlite")
        tags = [f"SMD-{i:04d}" for i in range(1, 61)]
        store.seed_fictional_tenant(
            "FICTION", "DEMO",
            [PilotArticle(tag, "SMD", 125000 + i * 11001,
                          "4.8075" if i % 3 else "8.2560",
                          "0.5000" if i % 3 == 0 else None)
             for i, tag in enumerate(tags, 1)],
        )
        store.create_draft("FICTION", "DEMO", "JNG-0001", "PARTY-A", tags[:12], "DRAFT-1")
        issue_review = store.review_issue("FICTION", "DEMO", "JNG-0001")
        store.post_issue("FICTION", "DEMO", "JNG-0001",
                         issue_review["review_hash"], "FICTIONAL-SIGNED-MEMO", "ISSUE-1")
        return_review = store.review_return("FICTION", "DEMO", "JNG-0001", tags[:7])
        store.receive_return("FICTION", "DEMO", "JNG-0001", tags[:7],
                             return_review["review_hash"], "FICTIONAL-RETURN-RECEIPT", "RETURN-1")
        # One DRAFT voucher demonstrates review-without-stock-movement.
        store.create_draft("FICTION", "DEMO", "JNG-0002", "PARTY-B", tags[20:24], "DRAFT-2")
        if not store.audit("FICTION", "DEMO")["balanced"]:
            raise StockConflict("Refusing an unbalanced example")
        return InventoryReadModel(store.path).offline_snapshot("FICTION", "DEMO")


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate fictional SMD v2 read-only workbench data")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    args = parser.parse_args()
    target = args.output.expanduser().resolve()
    # Explicit narrow destination: only a local web/public/pilot-data.json file.
    if target != OUTPUT:
        parser.error("Only the v2/operator/web/public/pilot-data.json fixture path is permitted")
    snapshot = build_fictional_snapshot()
    target.parent.mkdir(parents=True, exist_ok=True)
    fd = os.open(target, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(snapshot, handle, ensure_ascii=False, indent=2)
            handle.write("\n")
    except Exception:
        target.unlink(missing_ok=True)
        raise
    print(f"FICTIONAL ONLY: exported {len(snapshot['stock'])} tagged pieces to {target}")
    print("This file contains no real stock. Never replace it with a customer-data export.")


if __name__ == "__main__":
    main()
