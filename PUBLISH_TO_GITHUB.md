# GitHub publishing instructions for SMD Jewellery ERP v1.0

The connected GitHub interface cannot create a new repository in this session. Nothing has been pushed yet. Do not push this code to `bankverto-web` or `bankverto-ocr-standalone`.

**Easiest option for Windows:** Extract the v1.0 ZIP, install Git and the GitHub CLI, then run `publish_to_github_windows.ps1` in PowerShell. The script uses `gh auth login` if required and runs `gh repo create formaexlabs/smd-jewellery-erp --private --source . --remote origin --push`. This creates a private repository and pushes only the source files, respecting `.gitignore`.

**Alternative:** Create an empty private repo at https://github.com/new under owner `formaexlabs`, name `smd-jewellery-erp`, without initializing a README. Then run:

```bash
git init -b main
git add .
git commit -m "SMD Jewellery ERP v1.0"
git remote add origin https://github.com/formaexlabs/smd-jewellery-erp.git
git push -u origin main
```

Exclude `.env` files, keys, private database connection strings, images containing client data, SQLite databases, and exports. The packaged source archive excludes Git internals and any demo databases. A separate Git bundle includes the tested development history.
