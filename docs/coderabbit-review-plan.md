# SMD Jewellery ERP — CodeRabbit review plan

This is a **private Windows desktop codebase**. Do not make it public to obtain a no-cost open-source CodeRabbit plan, and do not upload customer/stock data, real invoices, photos or live credentials to pull requests.

## Review strategy

1. Publish the audited source to a **new, private** `formaexlabs/smd-jewellery-erp` GitHub repository. Never publish to Bankverto.
2. Install the CodeRabbit GitHub App for *only this repo*, through the CodeRabbit/GitHub authorization flow. Plan or seat requirements may apply to private repositories.
3. Open a feature branch and a small pull request that changes only one topic at a time. CodeRabbit reviews the **diff on the PR**, not the already committed main branch by itself.
4. Ask for review with `@coderabbitai review` in the PR if needed. The repository-root `.coderabbit.yaml` gives reviewer-specific safety instructions. The assistant should review findings and correct confirmed bugs before merging.
5. Review in this order: custody and unique tag safety, manufacturing source accuracy, INR/fine-metal postings, backup/restore, hardware behavior, then operator UX.
6. Run `pytest -q`, `python -m compileall -q .`, and `node --check static/app.js` before each merge. On Windows build/launch the packaged executable and repeat the actual device acceptance procedure. Do not treat GitHub or CodeRabbit comments as sufficient production certification.

## Important limitations

- The connected ChatGPT GitHub connector **does not include repository creation**. The new repository must exist and be accessible to the connector before it can push files.
- CodeRabbit is a separate GitHub App and cannot be installed by merely connecting ChatGPT's GitHub connector.
- Local SQLite remains the default. The separate Supabase schema does not mean the desktop app has cloud sync.
- No GitHub Actions workflows are added, in keeping with the preference for manually triggered, low-cost releases.

## Reviewer scope

A good review must preserve the original approved SMD brand assets and never reformat or delete audit history. It should favor narrow, test-backed fixes, not feature expansion.
