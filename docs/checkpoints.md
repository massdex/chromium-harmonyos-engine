# Encrypted checkpoint storage

Run the two Node entry points as commands. Neither exports JavaScript symbols.
The runner uses checkpoint.mjs only through the pinned workflow. The operator uses
vault.mjs from a clean reviewed checkout of the cache owner branch with Node 24,
git, gh, dbxcli and Composio connected to the same private Dropbox. Use an existing
dedicated folder and one operator at a time across the entire folder. Do not
share its contents. The operator commands run only when invoked.

    node src/build/vault.mjs sync OWNER/REPO /PRIVATE/FOLDER EXACT_CACHE_KEY
    node src/build/vault.mjs restore OWNER/REPO /PRIVATE/FOLDER EXACT_CACHE_KEY

Keep **one verified checkpoint**. Run sync with the exact key of a successful
compile before the cache expires. It checks the build commit, branch and attempt,
and searches up to 100 live branch entries for that key. Sync never imports
the entire cache history. It exports the encrypted objects.gpg in 64 MiB
parts, using sequential link requests and one spare link for the outer cache
wrapper. A second runner downloads the numbered parts, verifies the full SHA-256,
decrypts and checks the Ninja file index. It populates a missing cache under the
original key. Restore also checks a live cache without replacing it. Only use a
checkpoint with its original inputs or a reviewed compatible revision. The
existing compile workflow still controls eligibility. Restore never launches a
build. Keep OHOS_BUILD_CACHE_KEY available in the native secret store. Losing it
makes the archives unusable.

During replacement, allow room for both snapshots. Sync keeps the previous
snapshot until the replacement passes a fresh restore, the new receipt is saved
and both folder inventories still match. It sends only the older verified folder
to Dropbox trash and checks the result. Run IDs and attempts determine order.
Restore alone never retires a checkpoint. If a prior backup has a different
branch, more than one predecessor exists, or a folder contains unexpected data,
resolve the inventory before retrying. Never edit the folder during a transfer.
The controller rechecks the path before removal but cannot lock a Dropbox folder.

The controller polls every three seconds. Each transfer gets a unique OHOS_PARTS_
secret with temporary links. On interruption inspect the run before retrying,
remove any orphan transfer secret after the run and retry the same exact key.
An incomplete upload without a manifest needs inspection of the staging
folder before another attempt. Never overwrite partial uploads. The
manifest pins the provider revisions, run, branch, source key and ciphertext hash.
A successful restore receipt records the verifying run. Keep the manifest and
parts together. Transfer batches must fit the 48 KiB GitHub secret limit.
Run node --test test/build/checkpoint.mjs test/build/vault.mjs before use.
The part size follows the existing runtime delivery procedure. Dropbox controls
link expiration. Content hashes follow Dropbox's [4 MiB blocks](https://www.dropbox.com/developers/reference/content-hash).
The controller follows the [cache endpoint page limit](https://docs.github.com/rest/actions/cache#list-github-actions-caches-for-a-repository)
and the [Actions secret size limit](https://docs.github.com/actions/security-for-github-actions/security-guides/using-secrets-in-github-actions#storing-large-secrets).
