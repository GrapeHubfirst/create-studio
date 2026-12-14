// What the Library's Upload files button takes (round 9, R5, brief M18; Christian, 2026-12-10, 11:07 pm: "they dont have the
// option to upload videos into the library", and 11:12 pm: "make it Upload Files"): the same photos as before (PNG, JPG, WEBP
// up to 30 MB, worker/refs.js) and the clips the chat's bar and Upscale take (MP4, MOV up to 50 MB, the video upscalers'
// limit in web/shared/models.js). A photo goes up as a reference (POST /api/references?source=library) and a clip into the
// person's uploads (PUT /api/inbox), and the Library lists both (worker/jobs.js taskPage merges refs and inbox videos).
export const LIBRARY_PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
export const LIBRARY_CLIP_TYPES = ['video/mp4', 'video/quicktime'];
export const LIBRARY_PHOTO_MAX = 30 * 1024 * 1024;
export const LIBRARY_CLIP_MAX = 50 * 1024 * 1024;
// The file input's accept list: the types and the extensions, so a MOV with no browser type is still offered.
export const LIBRARY_ACCEPT = [...LIBRARY_PHOTO_TYPES, ...LIBRARY_CLIP_TYPES, '.png', '.jpg', '.jpeg', '.webp', '.mp4', '.mov'].join(',');
export const LIBRARY_UPLOAD_LABEL = 'Upload files';
export const LIBRARY_SKIP_HINT = 'Use PNG, JPG or WEBP images up to 30 MB, or MP4 or MOV clips up to 50 MB';

// A file's type, with the extension standing in when the browser gives none (a MOV on Windows often has no type).
export const libraryFileType = (f) => String(f.type || '').split(';')[0].trim().toLowerCase()
  || (/\.mov$/i.test(f.name) ? 'video/quicktime' : /\.mp4$/i.test(f.name) ? 'video/mp4' : /\.png$/i.test(f.name) ? 'image/png' : /\.jpe?g$/i.test(f.name) ? 'image/jpeg' : /\.webp$/i.test(f.name) ? 'image/webp' : '');

// How one file goes up: { kind: 'photo' | 'clip', type }, or null when the Library does not take it (the wrong type, or too big).
export function libraryFileKind(f) {
  const type = libraryFileType(f);
  if (LIBRARY_PHOTO_TYPES.includes(type)) return f.size > LIBRARY_PHOTO_MAX ? null : { kind: 'photo', type };
  if (LIBRARY_CLIP_TYPES.includes(type)) return f.size > LIBRARY_CLIP_MAX ? null : { kind: 'clip', type };
  return null;
}

// The toast after a run of uploads: how many photos and clips went in.
export function libraryUploadedText(photos, clips) {
  const parts = [];
  if (photos) parts.push(photos === 1 ? '1 photo' : `${photos} photos`);
  if (clips) parts.push(clips === 1 ? '1 clip' : `${clips} clips`);
  return `${parts.join(' and ')} uploaded`;
}
