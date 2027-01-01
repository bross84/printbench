# Custom features in this fork

## Live scan status

Open **Manage → Libraries** and choose **Scan** or **Deep scan**. Each card updates automatically, including after you leave and return.

- **Scan queued** means the worker has yet to start or is waiting to retry. If the message persists, check `docker compose logs --tail=50 worker`.
- **Scanning** shows files seen and models processed. The worker walks the folders before processing models, so the model count can stay at zero at first. Short scans can go straight to completion between updates.
- **Completed** shows the scan duration, finish time, files seen and models added, updated or missing.
- **Rendering** counts pending file previews across that library, including earlier work. Rendering can continue after indexing finishes. Failed previews are counted separately.
- **Scan failed** shows the recorded reason when available. A safety stop keeps the existing index intact. Check the drive or network mount before confirming any deletions.

Update both the web and worker containers for live counts. No database migration is needed for this feature.

## CAD and printable models

Open **CAD** to browse SolidCraft (.sc), STEP, IGES, OpenSCAD, Fusion 360 (.f3d), FreeCAD, Blender, Rhino and DXF files. CAD-only projects stay out of **Models**. Projects with both CAD sources and printable models appear in both sections. Both cards open the same project. Search covers both sections.

Use **File type** to show projects containing a specific extension, such as **SolidCraft (.sc)**. Each project appears once, even if several files match. The card shows the matching CAD extension. The filter carries across pages and is saved in the URL. Choose **All file types** to reset it.

To store sources and exports separately, add each folder as a separate library and scan both. Linking files keeps them in place.

1. Open either project. Under **CAD and print files**, choose **Link a CAD file to an STL or 3MF**.
2. Select a file in this project. Search by library, project or filename to find its counterpart.
3. Choose **Link** next to the matching file. Repeat for additional exports.

The link appears on both projects. Select it to open the other project or use the download icon to get that exact file. **Unlink** removes the connection from both sides and keeps both files. Linking and unlinking require permission to edit models.

### Upgrading

Apply the database migrations through 0035 before linking files. For a source checkout, run `npm run db:migrate`. Existing indexed files appear in the appropriate sections automatically. Create links explicitly, even if the filenames match.

## CAD previews

CAD cards count only matching CAD files and show their combined size. Mixed projects still appear in both sections. The CAD card opens the matching source and omits print dimensions.

The worker generates grid thumbnails from STEP and IGES surfaces, SolidCraft display data, and saved Fusion 360 and FreeCAD images. Existing pending previews are picked up in background maintenance batches. The dashboard follows pending CAD thumbnails until they are ready. Use **Deep scan** to retry failed or skipped CAD thumbnails after upgrading, including Fusion 360 archives with Zstandard-compressed previews. Update both the web and worker containers. Files larger than 64 MiB, unsupported formats and designs without usable preview data may show project artwork or an unavailable preview. You can still open the project.

Open a CAD project and select the source file in the preview strip. A single file opens automatically within the viewer's size limit.

- **STEP (.step, .stp) and IGES (.iges, .igs).** Drag to orbit and scroll to zoom. The browser converts surfaces to triangles for display. Large assemblies can take time and memory. Drawings made entirely of curves may have no displayable surfaces.
- **Fusion 360 (.f3d) and FreeCAD (.fcstd).** PrintBench displays a saved PNG when the project includes one. For an interactive view, link a printable export or open a STEP export.

The browser loads [occt-import-js](https://github.com/kovacsv/occt-import-js) and its WebAssembly module from your PrintBench server when opening STEP or IGES. No third-party conversion service is involved. The standard npm development and build commands prepare these assets and their license files under `apps/web/public/cad/dist`. Rebuild the web app after upgrading from source.

## SolidCraft projects

Scan the folder containing your `.sc` files again after upgrading. Open **CAD** and select a project. The original file stays available for download and editing in SolidCraft.

- **Saved 3D preview.** Drag to orbit, scroll to zoom, or turn on wireframe and bounds. PrintBench reads the display mesh saved in the [SolidCraft container](https://github.com/tangency-labs/solidcraft/blob/main/docs/design-container.md). The view reflects the saved mesh and does not rebuild the feature history.
- **Saved image only.** If the file contains only a thumbnail, PrintBench shows it as a still image. Try saving again in SolidCraft with the finished model visible to include a 3D preview.
- **No saved preview.** Older JSON designs and some large projects have no display cache. You can still download the project and link a printable export.

For any CAD format, [link an STL or 3MF](#cad-and-printable-models) to view the exported geometry on the project page. Choose the export in the preview strip when several previews are available. Exports can be older than the source design. Public shares do not include linked files from other projects.

## Local file recovery

Choose **Remove â†’ Remove from library** to leave the original files on disk. To delete local files instead, an administrator must first [enable deletion for that library](deployment.md#delete-and-recover-local-model-files). The source deployment's `docker-compose.yml` passes `LIBRARY_DELETE_IDS` to the web service. The quick-start file omits it, so use the source deployment for this setup.

With model deletion permission, choose **Delete â†’ Move to recycle bin** and confirm the model name. Open **Manage â†’ Recycle bin** and select **Restore files** within 30 days. PrintBench restores the files to their original library and queues a scan. Keep the original folder writable and resolve any filename conflicts before retrying.

**Recovery covers files only.** Deletion loses tags, collection membership and print history. S3 deletions are permanent and bypass the local recycle bin.

## Custom Docker image

The [image workflow](../.github/workflows/custom-image.yml) runs on pushes to `main` in `bross84/printbench`. A successful build publishes the web and worker image for Linux AMD64 and ARM64 to GitHub Container Registry.

Use `ghcr.io/bross84/printbench:custom` to follow the latest successful build or `ghcr.io/bross84/printbench:sha-<full-commit-sha>` to pin a particular build. The [quick start](../README.md#quick-start) uses the same image for both services and keeps the upstream nginx image.

## Updating from upstream

Use the separate source checkout, not the live Docker Compose directory. Git remembers each
upstream merge, so a subsequent release adds only commits which are not already in this fork.

### One-command upgrade preparation

The tool requires Git, Node.js 22 or newer, and an authenticated GitHub CLI (`gh auth login`).
It operates on a clean clone of `bross84/printbench` with its original repository as `upstream`.

```bash
./sync-upstream.sh
```

This finds the latest stable upstream GitHub release, fetches the tag and customized `origin/main`,
validates migration history, and creates a `chore/sync-upstream-vX-Y-Z` working branch. It never
force-pushes, modifies the production database, or merges a pull request. If the merge has no
remaining conflicts, it updates the README's upstream version, commits the merge, pushes the
branch to this fork, and opens a pull request for GitHub CI.

Use `./sync-upstream.sh --dry-run` to check availability and the migration plan without
creating a branch or PR. A dry run fetches refs and adds the standard upstream remote if it is
missing. Use `./sync-upstream.sh v0.21.0` to select a particular stable release.

The migration tool preserves all existing fork SQL, timestamps and filenames. The extra
`0035` CAD migration means upstream migrations after it are shifted by one in this fork
(for example upstream `0040–0048` are fork `0041–0049`). New upstream SQL is appended
unchanged and each new schema snapshot includes the existing CAD links table. If historical
SQL or metadata changes, a new timestamp is not later than the fork history, or a snapshot
has an unfamiliar schema difference, the tool stops for manual review rather than guessing.

### Review and deploy

If Git reports application or documentation conflicts, the tool leaves the merge in progress
on the working branch, with a list of unresolved paths. Resolve and stage those files, then
run `./sync-upstream.sh --resume`. If migration validation stops, do not bypass it; resolve
the migration history and schema deliberately with a maintainer. The tool will not overwrite
an existing upgrade branch. If publishing the committed branch or creating its PR fails,
`--resume` safely retries that operation.

Wait for all checks on the PR, including browser, integration and Docker checks. If the
test-policy guard flags intentional upstream test-rule changes, follow the maintainer review
process in [Testing policy](testing.md); the script never applies an approval label.

Merge using a **merge commit**, not squash or rebase, to retain upstream ancestry. Wait for
the custom image build for the merged commit to succeed. The next sync will fast-forward the
local `main` from the fork and start a new branch.

Before deploying, back up PostgreSQL and the data volume. From the production Compose
directory, pull the new fork image and update web and worker together:

```bash
docker compose pull web worker nginx
docker compose up -d --wait
```

Migrations are forward-only. To roll back across migrations, restore the pre-upgrade
database backup and redeploy the corresponding old fork image. Do not switch to a stock
upstream image: it lacks the fork's CAD migration and other custom features.
