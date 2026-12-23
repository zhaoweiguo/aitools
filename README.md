# AITools

A collection of browser-local developer tools, published at
<https://aitool.zhaoweiguo.com/>.

## Tools

| Route | Description |
|---|---|
| `/` | Tool portal and index for future utilities |
| `/entry/` | Directory alias of the tool portal |
| `/atif-view/` | ATIF v1.x trajectory viewer with file upload and paste import |
| `/run-view/` | `opencode run --format json` JSONL viewer with file upload and paste import |
| `/json-view/` | JSON and JSONL formatter, validator, and tolerant repair preview |
| `/markdown-view/` | Markdown editor, YAML front matter, and live GFM preview |
| `/time-view/` | Unix timestamp, Gregorian, and lunar calendar converter |
| `/model-check/` | Model capability and availability checker for GPT-Live-1.2 and OpenAI-compatible endpoints |

All file parsing happens in the browser. Uploaded content is not sent to an
application server.

To create a log for Open Code流式输出轨迹:

```bash
opencode run --format json "Explain this repository" > opencode-run.jsonl
```

## Structure

```text
entry/          Portal source
atif-view/      ATIF trajectory viewer
run-view/       OpenCode JSONL event viewer
json-view/      JSON and JSONL formatter
markdown-view/  Markdown editor and live preview
time-view/      Timestamp and calendar converter
model-check/    Model capability and availability checker
public/         Shared static assets
```

The portal is available from both `index.html` and `entry/index.html`. Vite
builds every tool entry into `dist/`.

## Development

```bash
npm install
npm run dev
```

Local routes:

- <http://localhost:5173/>
- <http://localhost:5173/entry/>
- <http://localhost:5173/atif-view/>
- <http://localhost:5173/run-view/>
- <http://localhost:5173/json-view/>
- <http://localhost:5173/markdown-view/>
- <http://localhost:5173/time-view/>
- <http://localhost:5173/model-check/>

## Verification

```bash
npm test
npm run build
```

## Deployment

Pushing to `master` triggers `.github/workflows/deploy.yml`, which tests,
builds all routes, and publishes `dist/` to Netlify.

Netlify project: `xinxi-aitool`

- Build command: `npm run build`
- Publish directory: `dist`
- Node version: 22
- Production domain: `aitool.zhaoweiguo.com`
- Netlify origin: <https://xinxi-aitool.netlify.app/>
- GitHub secret: `NETLIFY_AUTH_TOKEN`
