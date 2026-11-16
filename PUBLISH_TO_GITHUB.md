# Private GitHub publication — SMD Jewellery ERP

The SMD codebase must remain separate from Bankverto. This is v1.4, adding verified offline backup/restore and a read-only inventory audit; do not publish the recovered backup archives or stock data.

On an authorized Windows workstation with Python, Git and GitHub CLI installed, run `release_smd_windows.ps1` in the extracted project folder. It builds a desktop EXE, verifies the Windows process/branding, and publishes to **private** `formaexlabs/smd-jewellery-erp` after interactive GitHub OAuth sign-in.

For GitHub publishing only, run `publish_to_github_windows.ps1`. It checks for sensitive/generated files, creates the repository if missing, replaces a local bundle `origin` safely, checks private visibility, and pushes `main` without force.

The connected ChatGPT GitHub connector cannot create a new repository; it has NOT pushed this code and has NOT modified either Bankverto repository. See `docs/v13-windows-release-gates.md`.
