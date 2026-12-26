# vijethph.github.io

Personal portfolio for Vijeth P H. The site uses a pixel art theme built on Bootstrap 5.3.9.
It works as a Progressive Web App (PWA), so visitors can install it and read it offline.

Live site: https://vijethph.github.io

## What is on the page

The page has these sections:
- Hero with the pixel avatar and the tagline.
- About with text that you can edit directly in `index.html`, plus the GitHub and blog buttons below the text and a Hobbies panel.
- Projects with cards and modals.
- Experience with cards and modals that show all highlights.
- Education with parchment cards and a horizontal timeline below them on wide screens.
- Certifications in their own section with provider icons.
- Skills grouped under Industry Knowledge, Interpersonal Skills and Tools and Technologies from both the resume data and the original portfolio site.
- Achievements.
- Volunteering with small cards and modals.
- Publications.
- Contact with the Static Forms form.

## Set the resume URL environment variable

The build script gets resume data from a JSON Resume file hosted as a gist. It reads the gist address from the `RESUME_GIST_URL` environment variable. No gist address is stored in this repository.

For local builds, export the variable in your terminal before you run the fetch command:

```bash
export RESUME_GIST_URL="<your gist link>"
node scripts/build.mjs --fetch
```

The script accepts either a gist page link or a raw file link. It saves a local `resume.json` copy that `.gitignore` excludes from git.

For GitHub Actions, create a repository variable or secret named `RESUME_GIST_URL`:
1. Open the repository on GitHub and go to Settings, then Secrets and variables, then Actions.
2. Create a variable named `RESUME_GIST_URL` under Variables and set it to your gist link. You can also store it as a repository secret with the same name.

The workflow reads the variable through `${{ vars.RESUME_GIST_URL || secrets.RESUME_GIST_URL }}` and passes it to the build script as `RESUME_GIST_URL`.

## Update the resume content

You need Node.js 18 or newer.

If you update the resume gist, run these commands in this order:

```bash
export RESUME_GIST_URL="<your gist link>"
node scripts/build.mjs --fetch
node scripts/verify.mjs
```

Then commit and push `index.html` and `sw.js`. If you changed images, CSS or JS without fetching new resume data, run `node scripts/build.mjs` first to sync the precache list.

The GitHub Actions workflow `.github/workflows/refresh-resume.yml` runs only when you start it by hand. Open the Actions tab, select "Refresh resume content" and click "Run workflow". The workflow fetches the resume using `RESUME_GIST_URL`, rebuilds `index.html`, runs `scripts/verify.mjs` and commits `index.html` and `sw.js` only when the content changes.

## Edit the About text and contact links

The build script does not touch the hand-written parts of `index.html`:
- Edit the About paragraphs and the GitHub and blog buttons between the comment `About: edit the text below directly in this file` and the `Hobbies` panel.
- Edit the contact links, form fields and footer directly in `index.html`.
- Run `node scripts/verify.mjs` after your edit to make sure the page still passes all checks.

## Replace modal images and covers

Project cards use cover images from `assets/img/covers/<slug>.png`.

Project modals use images from `assets/img/portfolio/`:
- Insight: `InsightArchitecture3.png`
- FeedHub: `FeedHubRSS.png`
- PlacementCell: `ide.png`
- Cinematics: `cinematicshomepage.jpg`
- The other 8 projects: `placeholder-<slug>.png` for each project

If you want to use your own image for a project, replace its `placeholder-<slug>.png` file and keep the same file name and PNG format. Then run `node scripts/build.mjs`. The build updates the image dimensions and the service worker precache list automatically.

## Contact form note

The form posts to `https://api.staticforms.xyz/submit` with your original `accessKey` value. Static Forms now documents a new endpoint, `https://api.staticforms.dev/submit`, and calls the key `apiKey`.

If form submissions stop working, update the form `action` in `index.html` to `https://api.staticforms.dev/submit`. Replace the `accessKey` hidden input with `<input type="hidden" name="apiKey" value="YOUR_NEW_API_KEY">` and put your current API key from Static Forms in `value`.

## Pixel art and icon scripts

The hero scene and the three side background strips were drawn with the `.px` scene language on pixelart.studio. Skills icons use self-hosted Font Awesome 6 Free and a small self-hosted Devicon subset.

If you change icon classes on the page, run these commands in this order:

```bash
node scripts/build.mjs
python3 scripts/subset-icons.py
python3 scripts/subset-devicon.py
node scripts/verify.mjs
```

You need `fonttools` and `brotli` for the two subset scripts (`pip install fonttools brotli`). `subset-devicon.py` downloads the official Devicon CSS and font from cdnjs, so it needs an internet connection. `subset-icons.py` keeps the full Font Awesome fonts as `*.full.woff2` in the repository.

## PWA details

- `manifest.json` sets `display` to `standalone`, theme color to `#f6c453` and background color to `#141a2e`. It uses the 192px and 512px icons plus a maskable icon.
- `sw.js` precaches the HTML, CSS, JS, fonts, icons and images.
- Page loads use the network first and fall back to the cached page when offline.
- The site hosts all icons and fonts locally, so the page renders offline after the first visit.

## Credits

- Based on the MIT licensed [Freelancer theme](https://startbootstrap.com/theme/freelancer) by Start Bootstrap.
- Built with [Bootstrap 5](https://getbootstrap.com/) (MIT).
- Icons from [Font Awesome 6 Free](https://fontawesome.com/) (CC BY 4.0 for icons, SIL OFL 1.1 for fonts, MIT for code) and [Devicons](https://devicon.dev/).
- Effects from [pixelfx](https://github.com/patch-gg/pixelfx) (MIT), with parts adapted from open source effects by Sprite Fusion (MIT).
- Fonts: [Press Start 2P](https://fonts.google.com/specimen/Press+Start+2P) and [VT323](https://fonts.google.com/specimen/VT323) under the SIL Open Font License. See `assets/fonts/OFL-*.txt`.
- Pixel art authored in the [pixelart.studio](https://pixelart.studio) `.px` scene language.
