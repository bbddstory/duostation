# DuoStation

DuoStation is a dual-pane file manager for Synology DSM. Browse two locations side by side, organize files with drag and drop, and compare folders across your NAS and connected drives.

## Features

- Browse folders in detailed or list view, with expandable folders and bookmarks.
- Copy, move, rename, delete and wrap selected items in a new folder.
- Compare open folders by name and metadata, with an option to include subfolders.
- Search the current folder, preview supported files and calculate folder sizes.
- Track and cancel transfers, view transfer history, and undo eligible same-disk moves and renames.
- Choose a theme and navigate with keyboard shortcuts. Press **Shift+/** to see the shortcuts.

Dragging moves items within a filesystem and copies them across filesystems. Hold **Ctrl** while dragging to switch the operation.

## Install on DSM

DuoStation requires DSM 7.2 or later, Python 3.9 or later, and File Station. Its DSM window uses the signed-in user's File Station permissions.

1. Configure your NAS locations in a copy of `spk/dsm-full-config.json`. Set `allowed_roots`, the matching `file_station_shares` entries and your DSM HTTPS origin. The example values are specific to the original development NAS.
2. Build an SPK from the project directory:

   ```sh
   ./scripts/build-spk.sh path/to/config.json dsm-trial
   ```

3. In DSM, open **Package Center → Manual Install** and select the SPK from `dist/`. Reload DSM and open DuoStation from the application menu.

An existing `/var/packages/DuoStation/home/config.json` overrides the configuration included in the package. Restart DuoStation after changing it.

Use disposable files to check the configured locations and permissions before working with important data. Confirmed deletions may be permanent. Folder comparison checks metadata, not file contents.

## macOS media opening

The optional media helper opens supported files from mounted SMB shares in your Mac's default player. Build it with:

```sh
./scripts/build-mac-helper.sh
```

Launch the generated app once and mount the shares in Finder. Configure your NAS host and share names in `~/Library/Application Support/DuoStation/media.json` if they differ from the defaults:

```json
{"host":"192.168.1.100","shares":["Dune","usbshare2"]}
```

Double-click a supported media file or press **Command+Down** to open it.

## Local development

Run a preview using disposable folders:

```sh
preview=$(mktemp -d)
mkdir "$preview/Left" "$preview/Right"
python3 app/server.py --root "$preview/Left" --root "$preview/Right" --port 8080
```

Open [localhost:8080](http://127.0.0.1:8080). The preview can modify and permanently delete files in its configured folders. Stop it with **Control+C**.

Run the Python and browser tests from the project directory:

```sh
python3 -m unittest discover -s tests -q
node tests/test_dsm_window.js
sh tests/browser/run.sh
```

Browser tests require Node.js, Playwright and Chromium. Set `CHROME` to the browser executable if needed.
