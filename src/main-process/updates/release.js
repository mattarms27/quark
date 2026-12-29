const semver = require('semver');

// The names that `script/assemble` gives to what is attached to a release, and that
// the app looks for. Changing them keeps older versions from finding updates.
const getArchiveName = ({ version, platform, arch }) =>
  `Quark-${version}-${platform}-${arch}.zip`;

// What the archive contains.
const getAppFolderName = ({ platform, arch }) =>
  platform === 'darwin' ? 'Quark.app' : `Quark-${platform}-${arch}`;

// Asks GitHub for the latest release. Drafts and pre-releases don't count.
//
// Returns null if there is nothing newer than `version`. The `download` is null if
// the release has nothing for this kind of computer.
async function findUpdate({ url, version, platform, arch, fetch, signal }) {
  const response = await fetch(url, {
    headers: { Accept: 'application/vnd.github+json' },
    cache: 'no-store',
    signal,
  });
  // There are no releases yet.
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(`GitHub answered with the status ${response.status}.`);
  }

  const release = await response.json();
  const latest = semver.clean(String(release.tag_name));
  if (!latest || !semver.gt(latest, version)) return null;

  return {
    version: latest,
    notes: release.body || '',
    page: release.html_url,
    download: getDownload(
      release.assets || [],
      getArchiveName({ version: latest, platform, arch }),
    ),
  };
}

function getDownload(assets, archiveName) {
  const asset = assets.find(
    ({ name, state }) => name === archiveName && state === 'uploaded',
  );
  if (!asset) return null;
  // GitHub calculates this for every file. Without it, there is no telling whether
  // the download is complete and unchanged.
  const [, sha256] = /^sha256:([0-9a-f]{64})$/.exec(asset.digest) || [];
  if (!sha256) return null;
  return { url: asset.browser_download_url, size: asset.size, sha256 };
}

module.exports = { findUpdate, getAppFolderName, getArchiveName };
