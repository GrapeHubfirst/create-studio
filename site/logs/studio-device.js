import { privateApi, deviceKey, enablePlayback } from './device.js';
import { getToken } from '../auth.js';
import { restoreVideoKey } from '../video-recovery.js';
async function setup() {
  if (!(await getToken())) return;
  const identity = await privateApi('identity');
  if (!identity.public_jwk) return;
  if (await deviceKey(identity)) {
    await enablePlayback();
    return;
  }
  const a = document.createElement('a');
  a.id = 'restore-video-key';
  a.href = '/video-access/';
  a.className = 'pill-btn';
  a.textContent = 'Restore your video key';
  const host = document.querySelector('header') || document.body;
  host.append(a);
}
setup().catch(() => {});
window.addEventListener('rendr-video-key-restored', () => {
  document.getElementById('restore-video-key')?.remove();
});

const checkingVideo = new WeakSet();
document.addEventListener('error', async (event) => {
  const video = event.target;
  // Tiles preload their thumbnails. Only an open player should interrupt the user.
  if (!(video instanceof HTMLVideoElement) || !(video.controls || video.classList.contains('ved-video'))
    || !video.getClientRects().length || checkingVideo.has(video)) return;
  const source = video.currentSrc;
  if (!source) return;
  const url = new URL(source);
  if (url.origin !== location.origin || !url.pathname.startsWith('/dl/')) return;
  checkingVideo.add(video);
  try {
    const probe = await fetch(url, {
      method: 'HEAD', headers: { Range: 'bytes=0-0', 'X-Rendr-Key-Challenge': '1' }, cache: 'no-store',
    });
    if (probe.status !== 423 || !video.isConnected || video.currentSrc !== source || !video.getClientRects().length) return;
    if (!await restoreVideoKey() || !video.isConnected || video.currentSrc !== source || !video.getClientRects().length) return;
    video.load();
    if (video.autoplay || video.id === 'edit-play') video.play().catch(() => {});
  } catch {
    // Keep the existing player error and the Video Access link if recovery is unavailable.
  } finally {
    checkingVideo.delete(video);
  }
}, true);

window.addEventListener('rendr-private-unlock', (event) => {
  const url = new URL(event.detail, location.href);
  if (url.origin !== location.origin || url.pathname !== '/video-access/') return;
  let link = document.querySelector('#private-job-link');
  if (!link) {
    link = document.createElement('a');
    link.id = 'private-job-link';
    link.className = 'pill-btn';
    link.target = '_blank';
    link.rel = 'noopener';
    (document.querySelector('header') || document.body).append(link);
  }
  link.textContent = !url.searchParams.has('edit') && !url.searchParams.has('operation') ? 'Set up your video key' : 'Unlock edit';
  link.href = url.href;
});
