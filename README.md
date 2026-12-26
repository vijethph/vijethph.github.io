# vijethph.github.io

Personal portfolio for Vijeth P H. The site uses a pixel art theme built on Bootstrap 5.3.9.
It works as a Progressive Web App (PWA), so visitors can install it and read it offline.

Live site: https://vijethph.github.io

### Set the resume URL environment variable

The build script gets resume data from a JSON Resume file hosted as a gist. It reads the gist address from the `RESUME_GIST_URL` environment variable. 

For local builds, export the variable in your terminal before you run the fetch command:

```bash
export RESUME_GIST_URL="<your gist link>"
node scripts/build.mjs --fetch
```

The script accepts either a gist page link or a raw file link. It saves a local `resume.json` copy that `.gitignore` excludes from git.

### Update the resume content

You need Node.js 18 or newer.

If you update the resume gist, run these commands in this order:

```bash
export RESUME_GIST_URL="<your gist link>"
node scripts/build.mjs --fetch
node scripts/verify.mjs
```

Then commit and push `index.html` and `sw.js`. If you changed images, CSS or JS without fetching new resume data, run `node scripts/build.mjs` first to sync the precache list.

### Credits

- Based on the MIT licensed [Freelancer theme](https://startbootstrap.com/theme/freelancer) by Start Bootstrap.
- Built with [Bootstrap 5](https://getbootstrap.com/) (MIT).
- Icons from [Font Awesome 6 Free](https://fontawesome.com/) (CC BY 4.0 for icons, SIL OFL 1.1 for fonts, MIT for code) and [Devicons](https://devicon.dev/).
- Effects from [pixelfx](https://github.com/patch-gg/pixelfx) (MIT), with parts adapted from open source effects by Sprite Fusion (MIT).
- Fonts: [Press Start 2P](https://fonts.google.com/specimen/Press+Start+2P) and [VT323](https://fonts.google.com/specimen/VT323) under the SIL Open Font License. See `assets/fonts/OFL-*.txt`.
- Pixel art authored in the [pixelart.studio](https://pixelart.studio) `.px` scene language.
