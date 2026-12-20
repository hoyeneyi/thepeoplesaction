// Event categories map to TPA's programs. Used by the calendar and the admin portal.
export const CATEGORIES = [
  { id: 'cvi', label: 'CVI Fellowship' },
  { id: 'community', label: 'Tuesday in the Community' },
  { id: 'adopt-the-block', label: 'Adopt The Block' },
  { id: 'athletics', label: 'CVI Athletics' },
  { id: 'mentoring', label: 'CVI in School Mentoring' },
  { id: 'meeting', label: 'Community Meeting' },
];
export const CHAPTERS = [
  { id: 'detroit', label: 'Detroit' },
  { id: 'houston', label: 'Houston' },
];
export const categoryLabel = (id) => CATEGORIES.find((c) => c.id === id)?.label || 'Community';
