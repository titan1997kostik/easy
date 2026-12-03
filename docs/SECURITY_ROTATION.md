# Security cleanup after public Firebase credential exposure

## 1. Rotate credentials first

- Change passwords for all affected admin and seller accounts in the live system.
- Revoke active sessions where possible.
- Do not reuse the previously published passwords.
- Once the Yandex backend auth is implemented, require every imported account to set a new password.

## 2. Remove the exposed files from the current branch

PR #79 removes the exported Firebase JSON and hard-coded admin password strings from the current repository tree. Merge this cleanup PR before the broader migration PR if the owner has verified that the current login path remains available.

Removing a file from the latest commit does not remove older copies from Git history, forks, caches or existing clones.

## 3. Clean Git history (repository owner operation)

Do this only after saving any required data export into a private encrypted location. Coordinate a maintenance window because this rewrites commit IDs and collaborators must reclone.

1. Install git-filter-repo.
2. Make a mirror clone of the repository.
3. Prepare a private replacement file outside the repository. It must contain every previously committed password literal in git-filter-repo replacement format; do not commit this file.
4. Remove the exported dump from all commits and replace the old hard-coded password literals in every historical version of index.html.

Example command template (replace the local paths; never commit the replacement file):

\`\`\`bash
git clone --mirror https://github.com/titan1997kostik/easy.git easy-clean.git
cd easy-clean.git
git filter-repo --sensitive-data-removal \
  --path easy-f555c-default-rtdb-export.json --invert-paths \
  --replace-text /secure/local/path/passwords-to-redact.txt
git push --force --all
git push --force --tags
\`\`\`

The replacement file is private and should be removed after the history rewrite. All collaborators must discard old clones and clone the cleaned repository again. Review GitHub forks and cached artifacts separately.

Do not treat history cleanup as a substitute for password rotation: old passwords must be considered compromised.
