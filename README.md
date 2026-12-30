# DuoStation

A two-pane file manager for selected folders on Synology DSM. Press **Shift+/** for shortcuts or **Shift+T** for themes.

## Working with folders

- **Ctrl+Shift+N** creates an empty folder even when items are selected. In the file list, **Ctrl+Cmd+N** wraps selected files and folders in a new folder. Right-click a selected item to choose **Wrap**. All selected items must share a parent folder. The new folder is created there, even inside an expanded folder. Type the folder name and press **Enter** to create it and move the selection. **Escape** cancels before creation. A selected folder includes its entire contents, even when expanded. Undoing a same-disk move restores the items and leaves the new folder in place.

- Open a folder in each pane and click **Compare** in either status bar. Badges identify entries found only on that side or with different types, sizes or modification times (to the second). Search only filters the display. Use the same hidden-file setting in both panes. Comparison reads metadata and cannot verify file contents.
- Select **Include subfolders** to check matching directories, up to 500 pairs and 64 levels. Links, inaccessible entries and skipped folders are marked **Unchecked**. Click **Compare** again to stop. Refreshing or navigating ends the comparison.
- Use **Shift+X** or the bookmark icon beside the tree icon to toggle bookmarks in both sidebars. Press **Shift+D** to add or remove the current folder’s bookmark. With a folder’s context menu open, the shortcut toggles that folder instead. The **+** and **−** buttons in the Bookmarks heading do the same for the current folder. A solid toolbar icon marks a saved location. Click a bookmark to open it in that pane, or **×** to remove it. **Shift+Z** hides or restores the entire active sidebar, including its bookmarks. Refresh both panes after reconnecting a drive.
- Both panes reopen at their last locations with their view modes and expanded folders (up to 250 paths per tree or list). A missing folder falls back to the drive root. Bookmarks and locations are stored in the browser profile for this site, so users sharing a profile may see saved folder names. Folder access still requires permission.
- In either file view, type the beginning of a name to select it. Repeat a letter to cycle through matches. Pause briefly to start a new prefix. Use **/** to filter instead.

## Maintenance

Press **Shift+,** or click the gear at the right end of either status bar. The palette icon opens Themes and the eye toggles hidden items for that pane (**Shift+.**).

- **Release notes** shows the installed version and changes since 0.3.0-42. When preparing a release, update the version in `spk/INFO` and the summary in `app/web/index.html`, then add the newest release first. The package test checks both versions match.
- **Export preferences** downloads a versioned JSON file containing the theme, bookmarks, sidebar widths, view modes, last locations and expanded folders. Keep this file private because it contains folder names and paths. It excludes credentials, transfer identifiers, history and diagnostics.
- **Import preferences** accepts a DuoStation format 1 backup up to 2 MB. Review the summary before selecting **Replace and reload**. Export your current settings first if you want to keep them. Finish any active transfer before importing. Bookmarks for unavailable locations remain disabled until those locations are available again.
- **Diagnostic log** starts off. Turn it on, close Maintenance, reproduce the issue, then return and turn it off. Use **Export log** to save the last 200 events or **Clear** to discard them. The log records timestamps, operation types, response times, HTTP status codes and outcome counts in memory. It excludes file names, paths, credentials and request bodies. Reloading or closing the window discards the log. Nothing is uploaded automatically.

## Preview on a Mac

Use disposable folders. The preview writes to the local filesystem as your account and deletion is permanent.

```sh
preview=$(mktemp -d)
mkdir "$preview/Left" "$preview/Right"
python3 app/server.py --root "$preview/Left" --root "$preview/Right" --port 8080
```

Open [the local preview](http://127.0.0.1:8080). Keep the server on loopback. Anyone with access to this local service can operate on the selected folders. Stop it with Control+C when done. Two folders on one volume exercise same-disk moves.

## DSM installation

Install Python 3.9 or newer and File Station. The embedded package targets DSM 7.2 or newer. Check the NAS paths, share names and HTTPS origin in the selected JSON before building.

| Build command | Locations | Package suffix |
| --- | --- | --- |
| `./scripts/build-spk.sh` | DuoStation-NAS-Test and DuoStation-USB-Test | dsm-trial |
| `./scripts/build-spk.sh spk/dsm-full-config.json dsm-trial` | Entire Dune and usbshare2 shares | dsm-full-roots |
| `./scripts/build-spk.sh spk/trial-config.json trial` | Test folders via a standalone HTTPS reverse proxy | trial |

Packages appear in `dist/`. **Check for an existing override before testing.** At startup, `/var/packages/DuoStation/home/config.json` takes precedence over the packaged configuration, including in a restricted build. To change settings without rebuilding, use a complete copy of the appropriate JSON there and restart DuoStation after transfers finish.

- Each absolute path in `allowed_roots` maps to a two-element array in `file_station_shares`. Use the DSM share name followed by its relative subfolder, or an empty string for the share root. For example, `/volumeUSB2/usbshare` maps to `["usbshare2", ""]`. Names shown in the dropdown must be unique.
- Set `https_origin` to the exact browser origin, including a nonstandard port and no trailing slash. Use a trusted HTTPS certificate. The default embedded configuration uses port 5001. The optional standalone configuration uses a separate HTTPS proxy on 8430 pointing to 127.0.0.1 port 8310.
- DuoStation listens on loopback only. The embedded launcher uses DSM's same-origin `/duostation/` proxy and requests a token for the existing DSM session. The server sends authenticated File Station requests to the local DSM endpoint on port 5000. A standalone sign-in uses a separate in-memory session.
- File Station must accept the session and report the configured share location. A disconnected USB drive, changed mount path or missing permission can make a location unavailable. Refresh both panes with **Shift+R** after reconnecting. The package account needs filesystem access to inspect paths and read files for verification. File operations use the signed-in user's File Station permissions. Access failures stop the request.

Before an upgrade, finish transfers, close DuoStation and back up configuration changes. Use **Package Center → Manual Install**, then reload DSM. DuoStation declares the old `nas-file-manager` package as replaced. Do not run both together. The installer does not remove system accounts or change share permissions.

### Check the installation with disposable files

1. Start with the restricted package and confirm both locations are the intended test folders. Confirm a restricted DSM account cannot access an unapproved share.
2. Create and rename a folder. Copy a nested folder to USB and check its contents and timestamps. Verify a name collision leaves the existing file untouched.
3. Start a large transfer, dismiss the progress dialog and reload in the same browser session. Test cancellation and check both locations.
4. Move a disposable folder across disks, compare both locations and check that a failed copy leaves the originals. Test same-disk undo separately. Only confirm deletion on disposable data.

## File operations

- Dragging moves within one filesystem and copies across filesystems. Hold **Ctrl** to invert the choice. Dropping onto the current location does nothing. **Ctrl/Command+Z** undoes the last rename or eligible same-disk move in that pane. An altered item or occupied original location blocks undo. Retry after resolving a conflict to continue with outstanding items.
- Sync copies to the corresponding relative folder on the other share and creates missing parents. It does not mirror deletions. Normal DSM copies check file sizes and folder contents. Cross-disk moves and staged conflict resolutions also use SHA-256 content verification.
- A cross-disk move copies and checks the submitted batch before removing originals. A failed check, warning or cancellation retains originals. Cleanup rechecks individual entries and requests nonrecursive removal. Unexpected files or metadata may leave a source folder behind. Avoid concurrent edits during a move. Verification and removal are separate operations, and cleanup can stop partway through.
- Dismiss progress to keep working. A started server job can continue after the tab closes. Reopen in the same browser and session to reconnect. Browser-side queues that haven't started yet do not survive closing the tab. Jobs are held in memory. A package restart loses tracking, and session expiry can interrupt a job. Check both locations before retrying. Cancelling does not roll back completed work. Cancellation ends when original removal begins.
- **Treat confirmed deletions as permanent**, including folder contents. Recovery through DSM's recycle bin is not guaranteed. Protected system paths, backup repositories and symlinks are restricted.

## Sidebar, status and Quick Look

Drag the edge of either folder tree to resize it. Each pane remembers its width in this browser. Double-click the divider to reset it to 240 px. With the divider focused, use Left or Right to adjust it and Home to reset.

The bottom bar shows selected bytes, current folder size and available space. Selecting a parent and its children counts each file once. Nested folder totals run automatically for subfolders. Use **Calculate folder size** at the root to avoid scanning entire drives on launch. Click a total to refresh it. The total covers the folder independently of search and dotfile filters. Large calculations may time out after one minute.

Select a file in either view and press **Space** for Quick Look. Press Space again, Escape or the close button to dismiss. Images and PDFs are limited to 32 MB, UTF-8 text to 1 MB. The browser handles PDF rendering. DSM previews and folder totals use the signed-in File Station session. Double-clicking media still uses the Mac helper.

## Transfer reliability

- Click the clock icon or press **Shift+H** for transfer history. Expand a row for per-item outcomes, warnings and errors. The server keeps up to 100 finished jobs across sessions for one hour and shows only your current session. Restarting the package clears history.
- Before data is copied, DuoStation checks free space against the incoming file sizes for that batch. Skipped items and ordinary same-volume moves need no copy space. Concurrent writes, filesystem overhead and quotas can still exhaust the available space.
- Speed and estimated time remaining use recent byte counts for the current item. They appear once progress samples are available. Verification and cleanup time are excluded.
- **Skip** leaves both items untouched. **Rename** saves the incoming item under the numbered name shown. **Replace** replaces the entire destination item, including any destination-only children of a folder. It does not merge folders. **Apply to all** uses the same choice for remaining conflicts in that batch. Sync groups items by destination directory. An unanswered prompt expires after 15 minutes.
- Conflicting transfers stage a new copy before changing the existing destination, even for same-disk moves. They require room for that copy and are excluded from undo. Cancellation or failure may leave a `DuoStation-incoming-…` folder. If a replacement cannot finish or roll back, check any `DuoStation-backup-…` item before retrying. Avoid editing the affected files during a transfer.

## Open media on a Mac

Run `./scripts/build-mac-helper.sh` to create the locally signed app and `outputs/DuoStation-Media-Opener.zip`. Launch the app once, then mount the shares in Finder. Double-click media or press **Command+Down** to open it with the default player.

The helper defaults to the following settings. To override them, save the JSON at `~/Library/Application Support/DuoStation/media.json` and relaunch the helper.

```json
{"host":"192.168.1.100","shares":["Dune","usbshare2"]}
```

Use the host as mounted in Finder. The helper checks the mounted SMB location and resolved regular file type and extension. Other websites can also invoke the registered URL scheme for known media paths on those shares.

## Tests

Run from the project root. The Python suite uses temporary folders, local servers and simulated DSM responses. Its packaging check builds in a temporary directory. Browser tests require Node.js, Playwright and Chromium. Set `CHROME` to the browser executable when using a custom installation.

```sh
python3 -m unittest discover -s tests -q
node tests/test_dsm_window.js
sh tests/browser/run.sh
```

On macOS, run the helper checks with `swift mac-helper/main.swift --self-test`. The tests do not validate a live DSM session, a physical USB disk or SMB playback.
