# GITADORA Audio Player

A browser player for local modern GITADORA (M32) audio files. The interface starts in Japanese, with English, Korean, Simplified Chinese, and Traditional Chinese available from the language menu.

The site's fonts are unmodified [Adobe Source Han Sans 2.005R](https://github.com/adobe-fonts/source-han-sans/releases/tag/2.005R) WOFF2 files under the [SIL Open Font License](public/licenses/source-han-sans.txt). Japanese and English use the JP face, and Korean, Simplified Chinese, and Traditional Chinese use their respective regional faces. Song titles use the Japanese face across all interface languages.

Choose a `contents` or `data` folder to browse its song library, or open one or more IFS, BIN, SQ3, and VA3 files. To render a chart opened as individual files, also select its backing track and VA3 bank. The player reads IFS members directly, including playable charts from supplemental sequence archives.

On browsers that support the read-only directory picker, folder selection grants local read access. Other browsers use their built-in folder input, whose confirmation may say “Upload.” The player opens the returned files locally in a Web Worker.

Select a track, then press Play. The controls support seeking, a waveform, four guitar/bass effects, simulated mispicks, volume, and WAV export. The WAV contains the rendered mix at its source sample rate. Files are processed in the browser and can be selected again after a reload.

## Development

With Node.js 24 and npm, run:

```sh
npm ci
npm test
npm run dev
```

Run `npm run build` to create the static site in `dist/` and `npm run preview` to serve that build locally. Browser decoding and mixing run in a Web Worker. Tests generate their own binary fixtures.

For GitHub Pages, select **GitHub Actions** as the source in repository settings. The workflow tests and builds the site, then deploys `dist/` from the main branch. Relative asset URLs support project sites. Serve the same build over HTTPS on another static host if desired.

Repository contributions should contain player source, documentation, build files, or synthetic fixtures. Real game files and local validation data belong outside this project.
