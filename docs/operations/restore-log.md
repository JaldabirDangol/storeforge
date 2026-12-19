# Restore log

Every restore drill is recorded here, newest first. A backup counts as working only after a restore from it has succeeded; a failed drill is fixed before the next release. How to run one: [../deployment/backup-and-restore.md](../deployment/backup-and-restore.md#restore-drill-recovery-test).

| Date (UTC) | Release or commit | Where | Snapshot and age | Restore time | Result | Run by |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-12-19 | main at 9d4bbb5 plus the task 31 commit (release package 0.0.0-drill) | Cloud workspace, `restore-drill.sh`; off-site repository on a local S3-compatible container | 6b3a4a40, under 1 minute old | In place 14 s; disaster recovery 25 s (PostgreSQL start, restore, full stack up) | Passed, 38 of 38 checks | Claude (drill script) |

## 2026-12-19: first drill

- Data before the backup: 1 store, 1 owner, 1 product with 1 image (2 files on disk), stock, a delivery zone, 1 cash-on-delivery order.
- Same result on two runs (main at 8a8bf04 and at 9d4bbb5). Backup: `backup.sh --init`, then `backup.sh` (5 s). The manifest counted 1 order and 1 product image.
- A refused restore (unknown snapshot id) left the database unchanged.
- In-place restore after adding a second order and a second image: the second order answered 404 and its image was no longer served; order 1 and the first image came back byte for byte; every file checksum matched; the replaced database (with both orders) and files were kept aside.
- Disaster recovery after deleting every volume: all 11 row counts equal to the manifest; health 200 over HTTPS; the owner signed in with the password set before the backup; order 1, the product and its image unchanged; a new order could be placed.
- Not covered by this run: a real off-site bucket, a real VPS, a store with many images (download time), multi mode with a cross-store check, and writes during the backup.
