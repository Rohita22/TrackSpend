# Trackspend

A private spending and investment tracker that runs only on this computer. It reads PDF statements from OCBC, DBS and Tiger Brokers.

## Start it

You need [Node.js](https://nodejs.org) 22 or newer.

- **Mac:** double-click `start.command`.
- **Windows:** double-click `start.bat`. This has not been tested on a Windows computer yet.

The first start needs the internet and takes a minute or two. After that it works offline. Your browser opens by itself; if not, open the address shown in the window. Keep that window open while you use the app, and close it to stop.

## Every month

1. Download your new statements as PDFs.
2. Press **Upload** or drop them anywhere on the page. The app works out which bank each one is from.
3. Press **Save**, then answer the cards that pop up. Number keys pick a category and Enter saves.
4. Check the summary. If the app filed something wrongly, change it there and choose **Always** to teach it.

You can close the cards at any time and carry on later with **Finish cards**. Skipped cards go to Miscellaneous.

## Where your data lives

- `data/tracker.db` holds everything you have saved.
- `backups/` holds the backups.

Both stay on this computer and are kept out of git.

## Back up

The app makes a backup before every upload and before every restore, and keeps the last 20. You can also open **Backup** and press **Back up now**.

Those backups are on the same disk, so now and then copy the `backups` folder to a USB stick or another drive. To go back, open **Backup** and press **Restore** next to a backup, or choose **Restore from a file**.

To move to another computer, close the app, copy the whole folder without `node_modules` and `.next`, then start it there.
