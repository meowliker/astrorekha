# AstroRekha releases

- Start from the latest `origin/main` in a clean worktree. Preserve unrelated local changes. Keep temporary work on this machine.
- For an authorized release, test the candidate and push only a fast-forward to `origin/main`. Do not publish temporary branches. Vercel builds production from that push. Do not also run a separate CLI deployment.
- Verify the Git revision, production status and live domains. If the build fails, diagnose it and fix the source on main. Keep the prior good production release in place.
- After a successful release, clean up redundant Codex branches only after checking their exact tips landed in main and production. Preserve open pull requests, unmerged work and long-lived branches.
