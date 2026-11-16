# Publish the independent SMD ERP source to GitHub

The connected GitHub account currently shows only two Bankverto repositories. They are unrelated to this ERP and **must not** be modified.

1. On GitHub, select **New repository** under the desired owner (for example, `formaexlabs`).
2. Use repository name `smd-jewellery-erp` and visibility **Private**. Do not initialize it with README or LICENSE: this source already contains README and Git history.
3. From the extracted v0.5 ZIP, open Terminal or PowerShell in the `smd-jewellery-erp` directory.
4. Run:

```bash
git init -b main
git add .
git commit -m "Initial independent SMD Jewellery ERP v0.5"
git remote add origin https://github.com/formaexlabs/smd-jewellery-erp.git
git push -u origin main
```

If an import from a prepared commit is preferred, use the included separate `.bundle` file:

```bash
git clone SMD-Jewellery-ERP-v0.5.bundle smd-jewellery-erp
cd smd-jewellery-erp
git remote remove origin  # if the bundle was recorded as origin
git remote add origin https://github.com/formaexlabs/smd-jewellery-erp.git
git push -u origin main
```

**Do not push any `*.sqlite3`, `.env` or `.env.local`, passwords, connection URIs, exports, backup files, or company data.** The ZIP and bundle are source-only. Production branch protection, code review, release signing and deployment configuration should be done after a remote is created.
