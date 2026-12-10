// How an uploaded photo's delete date reads in the Library and the viewer (PRD create-studio-photo-uploads §9.7).
// Uploads are deleted 30 days after upload; from 7 days out the tile carries a warning badge.

// "Dec 6"
export const shortDate = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

// The tile's line under the photo.
export const uploadMeta = (t) => `Your ${t.kind === 'video' ? 'video' : 'photo'} · Deletes ${shortDate(t.expires_at)}`;

// The warning badge's text, or null when the delete date is more than 7 days away.
export function deletesBadge(days) {
  if (days > 7) return null;
  if (days <= 0) return 'Deletes today';
  return days === 1 ? 'Deletes in 1 day' : `Deletes in ${days} days`;
}
