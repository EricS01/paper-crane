# Paper Crane

Turn a message into a glowing paper crane made of its own letters, and send it to someone.

![A sheet of glowing letters folding into a paper crane](docs/preview.gif)

**[Make one in your browser](https://ericsamuel.dev/paper-crane/play)** (works on phones, nothing to install)

There are two versions here:

- **Web:** write a message, pick a color or mix your own, and send a link. They open it and watch it fold.
- **Python:** renders a vertical video (1080×1920) for Reels, TikTok or Shorts.

---

## Web version

No build step and no libraries. Serve the folder and open it:

```bash
python3 -m http.server 8000
```

Then go to <http://localhost:8000>. Opening `index.html` directly does not work, because browsers block modules in plain files.

**Where does the message go?** Into the link itself, after the `#`. Browsers do not send that part to a server, and nothing is saved. Anyone who has the link can read the message.

| File | What it does |
|---|---|
| `src/crane.js` | The paper, the folding and the glow (WebGL 2) |
| `src/app.js` | The editor, the link and the page they open |
| `src/style.css` | The look of the page around the crane |

Run the link tests with `npm test` (needs Node).

---

## Python version

You need Python 3.10 or newer. [ffmpeg](https://ffmpeg.org) is optional, but gives a better-looking file.

```bash
python3 -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python paper_crane.py
```

It asks for your message and a color, then renders the video. Or skip the questions:

```bash
python paper_crane.py --message "Dinner on Friday? I'll cook." --theme rose
```

| Option | What it does |
|---|---|
| `--message` | The words the crane is made of (up to 180 characters) |
| `--opening` | The line at the top |
| `--sender` | A signature under the message |
| `--handle` | The small text above the code. Put your own here, or `""` for none |
| `--theme` | `ice`, `gold`, `rose`, `violet` or `mono` |
| `--no-code` | Hides the scrolling code |
| `--draft` | Half size, much faster |
| `--shape vinyl` | A bonus: a spinning record instead of a crane |

Everything is also in the `SETTINGS` block at the top of the file. To change more than that, paste the script into an AI chat and describe what you want.

---

## How it folds

The sheet is 33 points joined into 40 triangles, and every letter is pinned to a triangle. The first fold is exact paper geometry. The last step, from the narrow base into the crane, is a smooth blend rather than real origami.

---

Made by [Eric Samuel](https://ericsamuel.dev). If you send one to somebody, a star would make my day.

MIT License
