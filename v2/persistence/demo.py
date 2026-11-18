"""Run only fictional, throwaway 50-piece Jangad acceptance on an isolated SQLite file."""
import json
import tempfile
from pathlib import Path

from v2.persistence.jangad_store import JangadPilotStore, PilotArticle


def main() -> None:
    with tempfile.TemporaryDirectory(prefix="smd-v2-jangad-demo-") as temp:
        store = JangadPilotStore.create_new(Path(temp) / "fictional.db")
        tags = [f"TAG-{i:04d}" for i in range(1, 51)]
        store.seed_fictional_tenant(
            "DEMO", "OWNER",
            [PilotArticle(tag, "SMD", 123456, "4.8075", "0.5000") for tag in tags],
        )
        store.create_draft("DEMO", "OWNER", "JNG-100", "BUYER-XYZ", tags, "DRAFT-100")
        proposed_issue = store.review_issue("DEMO", "OWNER", "JNG-100")
        store.post_issue("DEMO", "OWNER", "JNG-100", proposed_issue["review_hash"],
                         "FICTIONAL-MEMO", "ISSUE-100")
        proposed_return = store.review_return("DEMO", "OWNER", "JNG-100", tags[:45])
        position = store.receive_return(
            "DEMO", "OWNER", "JNG-100", tags[:45], proposed_return["review_hash"],
            "FICTIONAL-RECEIPT", "RETURN-100",
        )
        audit = store.audit("DEMO", "OWNER")
        assert (position["issued"], position["returned"], len(position["outstanding"])) == (50, 45, 5)
        assert audit["balanced"] and audit["events"] == 95
        assert position["charge_paise"] == 0
        print(json.dumps({"demo": "FICTIONAL ONLY", "position": position, "audit": audit}, indent=2))


if __name__ == "__main__":
    main()
