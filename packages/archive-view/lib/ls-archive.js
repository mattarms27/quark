const fs = require('fs')
const path = require('path')
const zlib = require('zlib')

const ZIP_EXTENSIONS = new Set([
  '.egg', '.epub', '.jar', '.love', '.nupkg', '.war', '.whl', '.xpi', '.zip'
])

class ArchiveEntry {
  constructor (entryPath, type) {
    this.path = entryPath
    this.type = type
    if (this.isDirectory()) this.children = []
  }

  getPath () { return this.path }
  getName () { return path.basename(this.path) }
  isFile () { return this.type === 'file' }
  isDirectory () { return this.type === 'directory' }
  isSymbolicLink () { return this.type === 'symlink' }
  toString () { return this.path }
}

// Calls `callback(error, entries)` with the top-level entries of the archive.
// Directories have the entries they contain as `children`.
exports.list = (archivePath, callback) => {
  const entries = []
  readEntries(archivePath, entry => { entries.push(entry) })
    .then(() => callback(null, convertToTree(entries)), callback)
}

// Calls `callback(error, contents)` with a {Buffer}.
exports.readFile = (archivePath, filePath, callback) => {
  let contents = null
  readEntries(archivePath, async (entry, read) => {
    if (contents || !entry.isFile() || entry.getPath() !== filePath) return
    contents = await read()
  }).then(() => {
    if (contents) {
      callback(null, contents)
    } else {
      callback(new Error(`${filePath} is not a file in the archive: ${archivePath}`))
    }
  }, callback)
}

function readEntries (archivePath, onEntry) {
  const extension = path.extname(archivePath)
  if (ZIP_EXTENSIONS.has(extension)) return readZip(archivePath, onEntry)
  if (extension === '.tar') return readTar(archivePath, false, onEntry)
  if (extension === '.tgz' || path.extname(path.basename(archivePath, '.gz')) === '.tar') {
    return readTar(archivePath, true, onEntry)
  }
  return Promise.reject(new Error(`'${extension}' files are not supported`))
}

function normalizePath (entryPath) {
  return entryPath.replace(/\/$/, '').replace(/\//g, path.sep)
}

async function collect (stream) {
  const chunks = []
  for await (const chunk of stream) chunks.push(chunk)
  return Buffer.concat(chunks)
}

function readZip (archivePath, onEntry) {
  const yauzl = require('yauzl')
  return new Promise((resolve, reject) => {
    yauzl.open(archivePath, {lazyEntries: true}, (error, zipFile) => {
      if (error) return reject(error)

      zipFile.on('error', reject)
      zipFile.on('end', resolve)
      zipFile.on('entry', async zipEntry => {
        try {
          const type = zipEntry.fileName.endsWith('/') ? 'directory' : 'file'
          const read = async () => collect(await new Promise((resolve, reject) => {
            zipFile.openReadStream(zipEntry, (error, stream) => error ? reject(error) : resolve(stream))
          }))
          await onEntry(new ArchiveEntry(normalizePath(zipEntry.fileName), type), read)
          zipFile.readEntry()
        } catch (error) {
          reject(error)
        }
      })
      zipFile.readEntry()
    })
  })
}

const TAR_TYPES = {
  Directory: 'directory',
  File: 'file',
  OldFile: 'file',
  SymbolicLink: 'symlink'
}

async function readTar (archivePath, isGzipped, onEntry) {
  const {Parser} = require('tar')
  const pending = []

  await new Promise((resolve, reject) => {
    const parser = new Parser({
      strict: true,
      onReadEntry: tarEntry => {
        const entry = new ArchiveEntry(normalizePath(tarEntry.path), TAR_TYPES[tarEntry.type])
        pending.push(onEntry(entry, () => collect(tarEntry)))
        // Skips the contents if `onEntry` has not started reading them.
        if (!tarEntry.flowing) tarEntry.resume()
      }
    })
    parser.on('error', reject)
    parser.on('end', resolve)

    const file = fs.createReadStream(archivePath).on('error', reject)
    const input = isGzipped ? file.pipe(zlib.createGunzip()).on('error', reject) : file
    input.pipe(parser)
  })

  await Promise.all(pending)
}

function convertToTree (entries) {
  const root = {children: []}

  const findOrCreateDirectory = directoryPath => {
    if (directoryPath === '.') return root
    const siblings = findOrCreateDirectory(path.dirname(directoryPath)).children
    let directory = siblings.find(sibling => sibling.getPath() === directoryPath)
    if (!directory) {
      directory = new ArchiveEntry(directoryPath, 'directory')
      siblings.push(directory)
    }
    // A file can't contain entries, but nothing stops an archive from saying so.
    if (!directory.children) directory.children = []
    return directory
  }

  for (const entry of entries) {
    if (!entry.getPath() || entry.getPath() === '.') continue
    const {children} = findOrCreateDirectory(path.dirname(entry.getPath()))
    const existing = children.find(child => child.getPath() === entry.getPath())
    if (!existing) children.push(entry)
  }
  return root.children
}
