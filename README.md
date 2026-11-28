# GITADORA Audio Player

[Open the player](https://jameslewisliu.github.io/gitadora-audio-player-web/)

- **Local** — Choose a game folder or open IFS, BIN, SQ3, and VA3 files. The browser reads them on your device.
- **Online** — Choose **Open URL** and enter a file or folder address. The source needs HTTPS, CORS, and HTTP byte ranges with `Content-Range` exposed. Folders need a Caddy-compatible JSON listing.

## HTTP or no CORS

With Node.js 24, run the following.

```sh
npm ci
npm run build
npm run online
```

Paste the source URL when prompted, then open the localhost link printed in the terminal. The bridge listens on `127.0.0.1` and reads from that source.

## Development

Use `npm run dev` to develop and `npm test` to test. GitHub Actions builds and deploys `dist/` to Pages. [Font license](public/licenses/source-han-sans.txt)
