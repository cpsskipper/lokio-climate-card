# Installation

## HACS custom repository

The recommended installation method is HACS.

### 1. Publish on GitHub

Create a **public** GitHub repository named exactly:

```text
lokio-climate-card
```

Upload the contents of this project so that `README.md`, `hacs.json`, `lokio-climate-card.js` and `dist/` are in the repository root.

Recommended GitHub repository description:

```text
Standalone multi-room climate card for Home Assistant dashboards.
```

Recommended topics:

```text
home-assistant
homeassistant
hacs
lovelace
lovelace-card
climate
thermostat
```

Enable **Issues** in the repository settings. The included HACS validation workflow checks repository metadata such as the description, topics, issues and `hacs.json`.

### 2. Create a release

After pushing the repository, create a GitHub Release:

```text
Tag: v0.3.17
Title: Lokio Climate Card v0.3.17
```

Do not create only a tag if you want HACS to treat it as a release version; publish an actual GitHub Release.

### 3. Add the custom repository to HACS

In Home Assistant:

1. Open **HACS → Dashboard**.
2. Open the menu and select **Custom repositories**.
3. Repository: `https://github.com/<github-username>/lokio-climate-card`
4. Category: **Dashboard**.
5. Add the repository, open it and choose **Download**.

The HACS backend calls this repository type a `plugin`; the HACS UI calls it **Dashboard**.

### 4. Resource URL

HACS normally registers the resource automatically. If resources are managed manually, use:

```yaml
url: /hacsfiles/lokio-climate-card/lokio-climate-card.js
type: module
```

Do not keep an old `/local/lokio-climate-card.js` resource active at the same time, because loading the card twice can cause custom-element registration errors.

## Manual installation

Copy:

```text
dist/lokio-climate-card.js
```

to:

```text
/config/www/lokio-climate-card.js
```

Then register:

```yaml
url: /local/lokio-climate-card.js?v=0.3.17
type: module
```

Reload the browser after updating the resource.

## Updating a GitHub/HACS release

For the next release:

1. update both `lokio-climate-card.js` and `dist/lokio-climate-card.js`;
2. update the version in the runtime and `package.json`;
3. update `CHANGELOG.md`;
4. run `npm run check`;
5. commit and push;
6. publish a new GitHub Release, for example `v0.3.17`.

HACS will then expose the new release as an available update.
