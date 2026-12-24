// People who show hidden files also see the ones that make up the dmg window, on top of the picture. This puts them far below it.
// The dmg tool knows how to do it, but the settings of electron-builder have no word for it, so they are added after its check.
exports.default = ({ packager }) => {
  const list = packager.config.dmg?.contents
  if (!list || list.some((c) => c.type === 'position')) return
  ;['.background.tiff', '.VolumeIcon.icns', '.DS_Store', '.fseventsd', '.Trashes'].forEach((path, i) => list.push({ type: 'position', path, x: 100 + i * 130, y: 1000 }))
}
